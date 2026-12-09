//! A document as the runtime reads it, for the editor's suggestions and
//! lookups (ADR-0064, amendment 2026-10-13).
//!
//! One call: `xmip_cluster_views_v1` (`xmip_operate.h` section 10), whose
//! answer is `xmip-core-configure`'s — the views, where each table and key is
//! written, what names what, and every key a table may hold — with the
//! runtime's `[tuning]` declaration beside it. Nothing here knows a key or a
//! kind: this finds, in that answer, what is at a byte of the text, and
//! which entry a table belongs to. The server keeps one per open document
//! and reads it again when the text changes. What it finds is borrowed from
//! the answer: a section is the answer's own words.

use std::borrow::Cow;
use std::fmt::{self, Display, Formatter};

use abi::operate::design::CLUSTER_VIEWS_ENTRYPOINT;
use serde_json::Value;

use crate::designer::{Unanswered, ask, parsed};
use crate::runtime::Runtime;
use crate::text::{holds, unquoted};

/// What an entry no view lists holds of its values: nothing the views say.
static NOTHING: Value = Value::Null;

/// The runtime's reading of one text.
#[derive(Debug)]
pub(crate) struct Model {
    pub(crate) text: String,
    pub(crate) answer: Value,
}

/// An entry of the views: a Xmip Application, a Port, a Location, a node,
/// a cluster's table.
#[derive(Clone, Debug)]
pub(crate) struct Entry<'m> {
    /// Its view's kind, `send-port`, and title, `Send Port`.
    pub(crate) kind: &'m str,
    pub(crate) title: Cow<'m, str>,
    pub(crate) section: Vec<&'m str>,
    pub(crate) name: &'m str,
    pub(crate) scope: &'m str,
    /// The entry as the views answer it, its fields among it.
    pub(crate) value: &'m Value,
}

impl Model {
    /// Ask the runtime to read `text`.
    ///
    /// # Errors
    /// The runtime could not be asked, or refused the text.
    pub(crate) fn read(runtime: &Runtime, text: &str) -> Result<Self, Unanswered> {
        let views = ask(runtime, CLUSTER_VIEWS_ENTRYPOINT, text, "")?;
        Ok(Self {
            text: text.to_owned(),
            answer: parsed(&views)?,
        })
    }

    /// Read `text`; while it does not read, read it with the line holding
    /// `offset` blank — its bytes kept, so every place stays where it is —
    /// so a line half typed still has its table around it.
    ///
    /// # Errors
    /// As [`Model::read`], when neither reads.
    pub(crate) fn read_around(
        runtime: &Runtime,
        text: &str,
        offset: usize,
    ) -> Result<Self, Unanswered> {
        let refused = match Self::read(runtime, text) {
            Ok(model) => return Ok(model),
            Err(refused) => refused,
        };
        let offset = text.floor_char_boundary(offset);
        let start = text[..offset].rfind('\n').map_or(0, |at| at + 1);
        let end = text[offset..]
            .find('\n')
            .map_or(text.len(), |at| offset + at);
        let mut blank = String::with_capacity(text.len());
        blank.push_str(&text[..start]);
        blank.extend(std::iter::repeat_n(' ', end - start));
        blank.push_str(&text[end..]);
        let answer = match Self::read(runtime, &blank) {
            Ok(around) => around.answer,
            // The text as written is the developer's, and so is its
            // refusal; the blanked text's is of a text nobody wrote.
            Err(_blanked) => return Err(refused),
        };
        Ok(Self {
            text: text.to_owned(),
            answer,
        })
    }

    /// Every table as written.
    pub(crate) fn written(&self) -> &[Value] {
        list(&self.answer["written"])
    }

    /// What names what.
    pub(crate) fn references(&self) -> &[Value] {
        list(&self.answer["references"])
    }

    /// Every compiled unit the file's modules declare, each with what a
    /// call to it may give.
    pub(crate) fn units(&self) -> &[Value] {
        list(&self.answer["units"])
    }

    /// The runtime's declaration of `[tuning]`.
    pub(crate) fn tuning(&self) -> &Value {
        &self.answer["tuning"]
    }

    /// The table written at `section`.
    pub(crate) fn table(&self, section: &[&str]) -> Option<&Value> {
        self.written()
            .iter()
            .find(|written| says(&written["section"], section))
    }

    /// The table whose text holds `offset`: the one whose header opens it,
    /// or the top of the file before any header.
    pub(crate) fn table_at(&self, offset: usize) -> Option<&Value> {
        self.written()
            .iter()
            .filter(|written| !written["header"].is_null() || list(&written["section"]).is_empty())
            .filter(|written| {
                bytes(&written["extent"]).is_some_and(|at| at[0] <= offset && offset < at[1])
            })
            .max_by_key(|written| bytes(&written["extent"]).map_or(0, |at| at[0]))
            .or_else(|| self.table(&[]))
    }

    /// The keys a table written as `table` may hold, a node's name standing
    /// where the keys say `*`.
    pub(crate) fn keys_of(&self, table: &[&str]) -> Vec<&Value> {
        list(&self.answer["keys"])
            .iter()
            .filter(|key| {
                let pattern = list(&key["table"]);
                pattern.len() == table.len()
                    && pattern
                        .iter()
                        .zip(table)
                        .all(|(said, step)| said == "*" || said.as_str() == Some(*step))
            })
            .collect()
    }

    /// The entry of the views at `section`; or, for a list's entry no view
    /// lists (a Subscription), the entry the file writes, titled by its list.
    pub(crate) fn entry<'m>(&'m self, section: &[&'m str]) -> Option<Entry<'m>> {
        self.viewed(section).or_else(|| {
            let written = self.table(section)?;
            let table = list(&written["table"]);
            let listed = table.last()?.as_str()?;
            let name = section.last()?;
            let is_entry = section.len() >= 2 && listed != *name && !written["name"].is_null();
            is_entry.then(|| Entry {
                kind: listed,
                title: Cow::Owned(title_of(listed)),
                section: section.to_vec(),
                name: bytes(&written["name"]).map_or("", |at| {
                    &self.text[unquoted(&self.text, at)[0]..unquoted(&self.text, at)[1]]
                }),
                scope: "",
                value: &NOTHING,
            })
        })
    }

    fn viewed<'m>(&'m self, section: &[&'m str]) -> Option<Entry<'m>> {
        list(&self.answer["views"]).iter().find_map(|view| {
            list(&view["entries"])
                .iter()
                .find(|entry| says(&entry["section"], section))
                .map(|entry| Entry {
                    kind: view["kind"].as_str().unwrap_or_default(),
                    title: Cow::Borrowed(view["title"].as_str().unwrap_or_default()),
                    section: section.to_vec(),
                    name: entry["name"].as_str().unwrap_or_default(),
                    scope: entry["scope"].as_str().unwrap_or_default(),
                    value: entry,
                })
        })
    }

    /// The entry a table at `section` belongs to: itself, or the nearest
    /// entry it is within.
    pub(crate) fn owner<'m>(&'m self, section: &[&'m str]) -> Option<Entry<'m>> {
        (1..=section.len())
            .rev()
            .find_map(|length| self.entry(&section[..length]))
    }

    /// Every entry the file writes, in the order it writes them.
    pub(crate) fn entries(&self) -> Vec<Entry<'_>> {
        self.written()
            .iter()
            .filter_map(|written| self.entry(&strings(&written["section"])))
            .collect()
    }

    /// Where a reference's name is written.
    pub(crate) fn value_of(&self, reference: &Value) -> Option<[usize; 2]> {
        let table = self.table(&strings(&reference["holder"]))?;
        list(&table["keys"])
            .iter()
            .find(|key| key["key"] == reference["key"] && key["index"] == reference["index"])
            .and_then(|key| bytes(&key["value"]))
    }

    /// The written reference whose name holds `offset`, and where it is.
    pub(crate) fn reference_at(&self, offset: usize) -> Option<(&Value, [usize; 2])> {
        self.references()
            .iter()
            .filter(|reference| !reference["name"].is_null())
            .find_map(|reference| {
                let at = self.value_of(reference)?;
                holds(at, offset).then_some((reference, at))
            })
    }

    /// The entry whose name or header holds `offset`.
    pub(crate) fn declaration_at(&self, offset: usize) -> Option<Entry<'_>> {
        self.written().iter().find_map(|written| {
            let on = |at: &Value| bytes(at).is_some_and(|at| holds(at, offset));
            if on(&written["name"]) || on(&written["header"]) {
                self.entry(&strings(&written["section"]))
            } else {
                None
            }
        })
    }

    /// The references naming what is declared at `section`.
    pub(crate) fn referring(&self, section: &[&str]) -> Vec<&Value> {
        self.references()
            .iter()
            .filter(|reference| says(&reference["target"], section))
            .collect()
    }

    /// What names `entry` in the file: its name's bytes.
    pub(crate) fn name_of(&self, section: &[&str]) -> Option<[usize; 2]> {
        let written = self.table(section)?;
        bytes(&written["name"]).or_else(|| bytes(&written["header"]))
    }
}

/// How a person reads a list's key as one of its entries:
/// `subscriptions`, a Subscription.
fn title_of(list: &str) -> String {
    let one = list.strip_suffix('s').unwrap_or(list);
    let mut title = String::with_capacity(one.len());
    for (at, word) in one.split('_').enumerate() {
        if at > 0 {
            title.push(' ');
        }
        let mut letters = word.chars();
        if let Some(first) = letters.next() {
            title.extend(first.to_uppercase());
            title.push_str(letters.as_str());
        }
    }
    title
}

/// A JSON array's items, or none.
pub(crate) fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

/// A JSON array of strings, each borrowed from it.
pub(crate) fn strings(value: &Value) -> Vec<&str> {
    list(value).iter().filter_map(Value::as_str).collect()
}

/// Whether a JSON array of strings says `words`, in their order.
pub(crate) fn says(value: &Value, words: &[&str]) -> bool {
    list(value)
        .iter()
        .filter_map(Value::as_str)
        .eq(words.iter().copied())
}

/// A `[start, end]` of bytes.
pub(crate) fn bytes(value: &Value) -> Option<[usize; 2]> {
    let pair = value.as_array()?;
    let at = |index: usize| usize::try_from(pair.get(index)?.as_u64()?).ok();
    Some([at(0)?, at(1)?])
}

/// Words written one after another with the second between them where
/// they are said, never joined into a String of their own: a section's
/// steps by dots, a list of choices by commas.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Joined<'w>(pub(crate) &'w [&'w str], pub(crate) &'w str);

impl Display for Joined<'_> {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        let Self(words, between) = *self;
        for (at, word) in words.iter().enumerate() {
            if at > 0 {
                f.write_str(between)?;
            }
            f.write_str(word)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_list_reads_as_its_entry_and_words_are_joined_where_said() {
        assert_eq!(title_of("receive_locations"), "Receive Location");
        assert_eq!(title_of("subscriptions"), "Subscription");
        assert_eq!(title_of("a__b"), "A  B");
        let section = json!(["xmip_applications", "Orders", 1]);
        assert_eq!(strings(&section), ["xmip_applications", "Orders"]);
        assert!(says(&section, &["xmip_applications", "Orders"]));
        assert!(!says(&section, &["xmip_applications"]));
        assert_eq!(Joined(&["a", "b", "c"], "`, `").to_string(), "a`, `b`, `c");
        assert_eq!(Joined(&[], ".").to_string(), "");
    }
}
