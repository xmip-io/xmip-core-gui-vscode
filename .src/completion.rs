//! Suggestions while `cluster.xmip` is typed (ADR-0064,
//! amendment 2026-10-13): a table's header, a table's keys, and a key's
//! value — a choice's words, a role word, the names a reference may take,
//! the properties and operators a filter is written with.
//!
//! Every word offered is the runtime's ([`Model`]): the keys each table may
//! hold and their kinds are `xmip-core-configure`'s readers' own, the names
//! a reference may take are what the file declares where it looks, a role
//! word is `node::NodeRole`'s (`xmip_role_words_v1`), and `[tuning]`'s keys
//! the runtime's declaration. What is here is where the cursor is, read
//! from the line it is on, and the protocol's shapes. A Location's
//! technology and settings are `settings.rs`'s. Every word is borrowed
//! from the runtime's answer or the line typed, and written once, into the
//! suggestion that offers it.

use std::borrow::Cow;
use std::collections::BTreeSet;

use serde_json::{Value, json};

use crate::model::{Joined, Model, list, says, strings};
use crate::text::{line_before, position};

/// The suggestions at `offset`; `roles` asks the runtime for the role words.
#[must_use]
pub(crate) fn completion(
    model: &Model,
    offset: usize,
    roles: &dyn Fn() -> Vec<String>,
) -> Vec<Value> {
    let before = line_before(&model.text, offset);
    if let Some(open) = before
        .find('[')
        .filter(|_| before.trim_start().starts_with('['))
    {
        let start = offset - (before.len() - open);
        return headers(model, start, offset);
    }
    let Some(table) = model.table_at(offset) else {
        return Vec::new();
    };
    let header = strings(&table["table"]);
    let section = strings(&table["section"]);
    let Some((outer, value)) = before.split_once('=') else {
        return keys(model, table, &header, &section, roles);
    };
    let outer = outer.trim();
    let inline = value.rfind(['{', ',']).map(|at| &value[at + 1..]);
    match inline {
        Some(inner) if !inner.contains('=') && value.contains('{') => {
            let cases = cases(model, &header, &section, outer);
            if !cases.is_empty() {
                return cases;
            }
            let mut within = header;
            within.push(outer);
            key_items(model, &within, &section, &BTreeSet::new(), roles)
        }
        Some(inner) if value.contains('{') => {
            let key = inner.split('=').next().unwrap_or_default().trim();
            values(model, &header, &section, &[outer, key], inner, roles)
        }
        _ => values(model, &header, &section, &[outer], value, roles),
    }
}

/// Every header the file may open, a node's tables for each node it
/// declares.
fn headers(model: &Model, start: usize, offset: usize) -> Vec<Value> {
    let nodes: Vec<&str> = model
        .entries()
        .into_iter()
        .filter(|entry| entry.kind == "node")
        .map(|entry| entry.name)
        .collect();
    let mut found = BTreeSet::new();
    for key in list(&model.answer["keys"]) {
        let kind = key["kind"].as_str().unwrap_or_default();
        if !matches!(kind, "table" | "list" | "free") || key["key"] == "nodes" {
            continue;
        }
        let mut path = strings(&key["table"]);
        path.push(key["key"].as_str().unwrap_or_default());
        let header = |steps: &[&str]| {
            if kind == "list" {
                format!("[[{}]]", Joined(steps, "."))
            } else {
                format!("[{}]", Joined(steps, "."))
            }
        };
        if path.contains(&"*") {
            for node in &nodes {
                let steps: Vec<&str> = path
                    .iter()
                    .map(|step| if *step == "*" { *node } else { *step })
                    .collect();
                found.insert(header(&steps));
            }
        } else {
            found.insert(header(&path));
        }
    }
    for node in &nodes {
        found.insert(format!("[nodes.{node}]"));
    }
    let range =
        json!({ "start": position(&model.text, start), "end": position(&model.text, offset) });
    found
        .into_iter()
        .map(|header| {
            let edit = json!({ "range": range, "newText": header });
            json!({ "label": header, "kind": 22, "textEdit": edit })
        })
        .collect()
}

/// The keys a table may hold that it does not write yet.
fn keys(
    model: &Model,
    table: &Value,
    header: &[&str],
    section: &[&str],
    roles: &dyn Fn() -> Vec<String>,
) -> Vec<Value> {
    let written: BTreeSet<&str> = list(&table["keys"])
        .iter()
        .filter_map(|key| list(&key["key"]).first().and_then(Value::as_str))
        .collect();
    if header.last() == Some(&"tuning") {
        return list(&model.tuning()["settings"])
            .iter()
            .filter(|setting| !written.contains(setting["name"].as_str().unwrap_or_default()))
            .map(|setting| {
                json!({
                    "label": setting["name"], "kind": 10,
                    "detail": format!("{} · {}", setting["kind"], setting["presence"]),
                    "documentation": setting["meaning"],
                    "insertText": format!("{} = ", setting["name"].as_str().unwrap_or_default()),
                })
            })
            .collect();
    }
    key_items(model, header, section, &written, roles)
}

fn key_items(
    model: &Model,
    header: &[&str],
    section: &[&str],
    written: &BTreeSet<&str>,
    roles: &dyn Fn() -> Vec<String>,
) -> Vec<Value> {
    model
        .keys_of(header)
        .into_iter()
        .filter(|key| !written.contains(key["key"].as_str().unwrap_or_default()))
        .filter(|key| !matches!(key["kind"].as_str(), Some("list" | "free")))
        .map(|key| {
            let name = key["key"].as_str().unwrap_or_default();
            let kind = key["kind"].as_str().unwrap_or_default();
            let inserted = match reference_choices(model, section, &[name]) {
                Some(names) => snippet(kind, &names),
                None if kind == "roles" => snippet(kind, &roles()),
                None => snippet(kind, &strings(&key["choices"])),
            };
            let required = if key["required"] == true {
                " · required"
            } else {
                ""
            };
            let documentation = match key["meaning"].as_str() {
                Some(meaning) => format!("{meaning}\n\nIn [{}]", Joined(header, ".")),
                None => format!("In [{}]", Joined(header, ".")),
            };
            json!({
                "label": name, "kind": 10,
                "detail": format!("{kind}{required}"),
                "documentation": documentation,
                "insertText": format!("{name} = {inserted}"),
                "insertTextFormat": 2,
            })
        })
        .collect()
}

/// The cases a one-key table such as a Subscription's `destination` is
/// keyed by, each with the names it may take.
fn cases(model: &Model, header: &[&str], section: &[&str], outer: &str) -> Vec<Value> {
    let Some(variant) = model
        .keys_of(header)
        .into_iter()
        .find(|key| key["key"] == outer && key["kind"] == "variant")
    else {
        return Vec::new();
    };
    strings(&variant["choices"])
        .into_iter()
        .map(|case| {
            let names = reference_choices(model, section, &[outer, case]).unwrap_or_default();
            json!({
                "label": case, "kind": 20,
                "insertText": format!("{case} = {}", snippet("text", &names)),
                "insertTextFormat": 2,
            })
        })
        .collect()
}

/// What follows `key = ` for a value of `kind`: a fixed snippet where there
/// are no choices, else the choices, each `,` and `|` in them escaped,
/// written once into the snippet that offers them.
fn snippet(kind: &str, choices: &[impl AsRef<str>]) -> Cow<'static, str> {
    if choices.is_empty() {
        return Cow::Borrowed(match kind {
            "boolean" => "${1|true,false|}",
            "integer" | "float" => "${1:0}",
            "array" => "[$1]",
            "table" => "{ $1 }",
            _ => "\"$1\"",
        });
    }
    let (open, close) = if kind == "variant" {
        ("{ ${1|", "|} = \"$2\" }")
    } else {
        ("\"${1|", "|}\"")
    };
    let mut written = String::from(open);
    for (at, choice) in choices.iter().enumerate() {
        if at > 0 {
            written.push(',');
        }
        for letter in choice.as_ref().chars() {
            if matches!(letter, ',' | '|') {
                written.push('\\');
            }
            written.push(letter);
        }
    }
    written.push_str(close);
    Cow::Owned(written)
}

/// The names a reference at `key` of the table at `section` may take; in a
/// sub-table, such as a Location's `[accept]`, the reference its entry holds
/// under the sub-table's key.
fn reference_choices<'m>(model: &'m Model, section: &[&str], key: &[&str]) -> Option<Vec<&'m str>> {
    (0..section.len()).rev().find_map(|keep| {
        let holder = &section[..=keep];
        let key = [&section[keep + 1..], key].concat();
        let found: BTreeSet<&str> = model
            .references()
            .iter()
            .filter(|reference| says(&reference["holder"], holder) && says(&reference["key"], &key))
            .flat_map(|reference| list(&reference["choices"]).iter().filter_map(Value::as_str))
            .collect();
        (!found.is_empty()).then(|| found.into_iter().collect())
    })
}

/// A key's value: the names a reference takes, a choice's words, a role
/// word, true or false, or a filter's properties and operators.
fn values(
    model: &Model,
    header: &[&str],
    section: &[&str],
    key: &[&str],
    typed: &str,
    roles: &dyn Fn() -> Vec<String>,
) -> Vec<Value> {
    let quoted =
        typed.trim_start().starts_with(['"', '\'']) || typed.contains('[') && typed.contains('"');
    let word = |text: &str, kind: u8| {
        let insert = if quoted {
            Cow::Borrowed(text)
        } else {
            Cow::Owned(format!("\"{text}\""))
        };
        json!({ "label": text, "kind": kind, "insertText": insert })
    };
    if key == ["filter"] {
        return filter_words(model)
            .into_iter()
            .map(|text| json!({ "label": text, "kind": 14 }))
            .collect();
    }
    if let Some(names) = reference_choices(model, section, key) {
        return names.iter().map(|name| word(name, 18)).collect();
    }
    let (name, within) = key.split_last().unwrap_or((&"", &[]));
    let table = [header, within].concat();
    let Some(declared) = model
        .keys_of(&table)
        .into_iter()
        .find(|known| known["key"] == *name)
    else {
        return Vec::new();
    };
    match declared["kind"].as_str() {
        Some("boolean") => ["true", "false"]
            .iter()
            .map(|b| json!({ "label": b, "kind": 12 }))
            .collect(),
        Some("roles") => roles().iter().map(|role| word(role, 20)).collect(),
        _ => list(&declared["choices"])
            .iter()
            .filter_map(Value::as_str)
            .map(|choice| word(choice, 20))
            .collect(),
    }
}

/// The properties the file's filters compare and the operators a filter
/// row offers, from every Xmip Application's routes, in order and once.
fn filter_words(model: &Model) -> BTreeSet<&str> {
    let mut words = BTreeSet::new();
    for view in list(&model.answer["views"]) {
        for entry in list(&view["entries"]) {
            let routes = &entry["routes"];
            words.extend(list(&routes["operators"]).iter().filter_map(Value::as_str));
            for node in list(&routes["nodes"]) {
                properties(&node["filter"], &mut words);
            }
        }
    }
    words
}

fn properties<'v>(part: &'v Value, words: &mut BTreeSet<&'v str>) {
    match part {
        Value::Object(fields) => {
            if let Some(Value::String(property)) = fields.get("property") {
                words.insert(property);
            }
            fields.values().for_each(|inner| properties(inner, words));
        }
        Value::Array(items) => items.iter().for_each(|inner| properties(inner, words)),
        _ => {}
    }
}
