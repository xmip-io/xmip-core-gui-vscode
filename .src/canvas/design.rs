//! The cluster's file as the canvas reads it: the runtime's views of it
//! (`xmip_cluster_views_v1`), typed for what is drawn and what a gesture
//! changes. What an entry is, where one may be added and what names what are
//! the runtime's; here they are only looked up.

use std::collections::BTreeSet;

use serde::Deserialize;
use serde_json::Value;

use crate::designer::Unanswered;
use crate::unavailable::Unavailable;

/// The list holding the integrations, each a Xmip Application's section.
pub(crate) const INTEGRATIONS: &str = "xmip_applications";
/// The list binding each integration to its environment.
pub(crate) const BINDINGS: &str = "applications";
pub(crate) const SUBSCRIPTIONS: &str = "subscriptions";
pub(crate) const SEND_LOCATIONS: &str = "send_locations";
pub(crate) const SEND_PORTS: &str = "send_ports";
pub(crate) const ADDRESS: &str = "address";
pub(crate) const SETTINGS: &str = "settings";
/// The key a Subscription's destination is written under.
pub(crate) const DESTINATION: &str = "destination";

/// The runtime's views of one cluster's file.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Design {
    pub views: Vec<View>,
    #[serde(default)]
    pub references: Vec<Reference>,
    #[serde(default)]
    pub units: Vec<Unit>,
    #[serde(default)]
    pub written: Vec<Written>,
}

/// The entries of one kind, and the lists a new one may be added to.
#[derive(Debug, Deserialize)]
pub(crate) struct View {
    pub kind: String,
    pub title: String,
    #[serde(default)]
    pub starts_section: bool,
    pub entries: Vec<Entry>,
    #[serde(default)]
    pub places: Vec<Listed>,
}

/// A list a new entry may be added to.
#[derive(Debug, Deserialize)]
pub(crate) struct Listed {
    pub section: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct Entry {
    pub section: Vec<String>,
    pub name: String,
    #[serde(default)]
    pub fields: Vec<Field>,
    #[serde(default)]
    pub offered: Vec<Offered>,
    #[serde(default)]
    pub delivery_order: Vec<String>,
    #[serde(default)]
    pub routes: Option<Routes>,
}

/// A value the entry writes, in TOML.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct Field {
    pub key: Vec<String>,
    pub value: String,
}

/// A key the entry may be given and does not write.
#[derive(Debug, Deserialize)]
pub(crate) struct Offered {
    pub key: String,
    pub kind: String,
    pub required: bool,
    #[serde(default)]
    pub elements: Vec<Value>,
}

/// An integration's routes, where its section reads as an Application.
#[derive(Debug, Deserialize)]
pub(crate) struct Routes {
    pub nodes: Vec<RouteNode>,
    pub operators: Value,
    pub kinds: Value,
}

#[derive(Debug, Deserialize)]
pub(crate) struct RouteNode {
    pub kind: String,
    pub name: String,
    #[serde(default)]
    pub filter: Option<Value>,
    #[serde(default)]
    pub summary: Option<String>,
}

/// One name in the file that stands for something declared.
#[derive(Debug, Deserialize)]
pub(crate) struct Reference {
    pub holder: Vec<String>,
    pub key: Vec<String>,
    #[serde(default)]
    pub index: Option<usize>,
    #[serde(default)]
    pub name: Option<String>,
    pub names: String,
    #[serde(default)]
    pub target: Option<Vec<String>>,
}

/// A compiled unit one of the file's modules declares.
#[derive(Debug, Deserialize)]
pub(crate) struct Unit {
    pub module: String,
    pub name: String,
    pub capability: String,
}

/// Where one table is in the text, in bytes.
#[derive(Debug, Deserialize)]
pub(crate) struct Written {
    pub section: Vec<String>,
    /// What names it, or the header that opens it.
    #[serde(default)]
    pub name: Option<[usize; 2]>,
    #[serde(default)]
    pub header: Option<[usize; 2]>,
}

impl Entry {
    /// The value written at `key`, in TOML.
    pub(crate) fn value(&self, key: &[&str]) -> Option<&str> {
        self.fields
            .iter()
            .find(|field| field.key == key)
            .map(|field| field.value.as_str())
    }

    /// The text written at `key`.
    pub(crate) fn text(&self, key: &[&str]) -> Option<String> {
        self.value(key).and_then(plain)
    }

    /// The names written in the array at `key`.
    pub(crate) fn names(&self, key: &str) -> Vec<String> {
        self.value(&[key]).map_or_else(Vec::new, listed)
    }
}

impl Reference {
    /// Whether it is a Subscription's destination.
    pub(crate) fn routes(&self) -> bool {
        self.holder.get(2).is_some_and(|list| list == SUBSCRIPTIONS)
            && self.key.first().is_some_and(|key| key == DESTINATION)
    }
}

impl Design {
    /// The runtime's answer, read.
    ///
    /// # Errors
    /// The answer is not the views this server knows.
    pub(crate) fn read(views: &Value) -> Result<Self, Unanswered> {
        Self::deserialize(views)
            .map_err(|error| Unanswered::Unavailable(Unavailable::NoJson(error)))
    }

    pub(crate) fn view(&self, kind: &str) -> Option<&View> {
        self.views.iter().find(|view| view.kind == kind)
    }

    pub(crate) fn entries(&self, kind: &str) -> &[Entry] {
        self.view(kind).map_or(&[], |view| view.entries.as_slice())
    }

    pub(crate) fn entry(&self, section: &[String]) -> Option<&Entry> {
        self.views
            .iter()
            .flat_map(|view| &view.entries)
            .find(|entry| entry.section == section)
    }

    /// The integrations, by name, in the file's order.
    pub(crate) fn integrations(&self) -> impl Iterator<Item = &Entry> {
        self.entries("route")
            .iter()
            .filter(|entry| matches!(&entry.section[..], [list, _] if list == INTEGRATIONS))
    }

    pub(crate) fn routes(&self, integration: &str) -> Option<&Routes> {
        self.integrations()
            .find(|entry| entry.name == integration)
            .and_then(|entry| entry.routes.as_ref())
    }

    /// Each binding of the entry `name` of `list` in `integration`.
    pub(crate) fn bound<'d>(
        &'d self,
        integration: &'d str,
        list: &'d str,
        name: &'d str,
    ) -> impl Iterator<Item = &'d Entry> {
        self.views
            .iter()
            .flat_map(|view| &view.entries)
            .filter(move |entry| {
                matches!(&entry.section[..], [.., bindings, held, at, called]
                    if bindings == BINDINGS && held == integration && at == list && called == name)
            })
    }

    /// The names nothing new of `kind` may take: every one of its kind in the
    /// file. A Send Port naming no Location leaves by one of its own name, so
    /// the two share their names.
    pub(crate) fn taken(&self, kind: &str) -> BTreeSet<&str> {
        let own = self.entries(kind).iter().map(|entry| entry.name.as_str());
        let sends = ["send-port", "send-location"];
        let shared = sends
            .iter()
            .filter(|_| sends.contains(&kind))
            .flat_map(|kind| self.entries(kind))
            .flat_map(|entry| {
                std::iter::once(entry.name.as_str())
                    .chain(entry.delivery_order.iter().map(String::as_str))
            });
        own.chain(shared).collect()
    }
}

/// `base`, or `base 2`, `base 3` … where it is taken, as an explorer names a
/// new file.
pub(crate) fn free_name(base: &str, taken: &BTreeSet<&str>) -> String {
    if !taken.contains(base) {
        return base.to_string();
    }
    // One of as many names as are taken, and one more, is free.
    (2..=taken.len() + 2)
        .map(|number| format!("{base} {number}"))
        .find(|name| !taken.contains(name.as_str()))
        .unwrap_or_default()
}

/// The text a TOML string holds; none for any other value.
pub(crate) fn plain(value: &str) -> Option<String> {
    match value.parse::<toml::Value>().ok()? {
        toml::Value::String(text) => Some(text),
        _ => None,
    }
}

/// The names a TOML array of text holds.
pub(crate) fn listed(value: &str) -> Vec<String> {
    match value.parse::<toml::Value>() {
        Ok(toml::Value::Array(names)) => names
            .iter()
            .filter_map(|name| name.as_str().map(str::to_string))
            .collect(),
        _ => Vec::new(),
    }
}

/// `text` as a TOML string.
pub(crate) fn quoted(text: &str) -> String {
    toml::Value::from(text).to_string()
}

/// `names` as a TOML array.
pub(crate) fn array(names: &[String]) -> String {
    toml::Value::from(names.to_vec()).to_string()
}

/// `steps` as an entry's path.
pub(crate) fn path(steps: &[&str]) -> Vec<String> {
    steps.iter().map(ToString::to_string).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_free_name_counts_on_as_an_explorer_does() {
        let taken = BTreeSet::from(["Receive Port", "Receive Port 2"]);
        assert_eq!(free_name("Send Port", &taken), "Send Port");
        assert_eq!(free_name("Receive Port", &taken), "Receive Port 3");
    }

    #[test]
    fn a_name_with_every_quote_goes_into_toml_and_back() {
        let hostile = "a \"b\" 'c' ]] \\ \u{7f} \n = {";
        assert_eq!(plain(&quoted(hostile)).as_deref(), Some(hostile));
        assert_eq!(
            listed(&array(&[hostile.to_string(), "x".to_string()])),
            [hostile, "x"]
        );
        assert_eq!(listed("not toml ["), Vec::<String>::new());
        assert_eq!(plain("4"), None);
    }
}
