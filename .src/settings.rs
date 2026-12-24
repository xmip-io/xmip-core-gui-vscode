//! A Location's settings in the text editor: completion and hover from what
//! each technology declares (ADR-0064, amendment 2026-09-26), and the
//! declarations themselves for the extension's Location form.
//!
//! Every word offered here — a contract's module name, a setting's name,
//! its kind, whether it is required, its default, what it means, the
//! schemes a transport is chosen by — is the technology's own, read from
//! the runtime's library through
//! `xmip_technology_catalogue_v1` (`xmip_operate.h` section 12). Nothing is
//! known here about any technology. What is here is the editor's part: where
//! the cursor is — which Location's table, on which side, naming which
//! technology — read from the lines around it, and the protocol's shapes.
//!
//! One custom request, for the form the next slice draws:
//! `xmip/technologies` `{ technology? }` — the catalogue, or one
//! technology's declaration, as the runtime answers it.

use std::borrow::Cow;

use abi::ffi::status;
use serde_json::{Value, json};

use crate::designer::Unanswered;
use crate::model::Joined;
use crate::runtime::Runtime;
use crate::unavailable::Unavailable;

/// The custom request answering the catalogue.
pub(crate) const TECHNOLOGIES: &str = "xmip/technologies";
const COMPLETION: &str = "textDocument/completion";
const HOVER: &str = "textDocument/hover";

/// The request this file answers itself; its completion and hover are
/// answered through `language.rs`, beside the cluster file's own.
pub(crate) const METHODS: [&str; 1] = [TECHNOLOGIES];

/// What `method` answers when the runtime cannot: nothing offered, for a
/// completion or a hover; `None` for the request, which says why.
#[must_use]
pub(crate) fn quiet(method: &str) -> Option<Value> {
    match method {
        COMPLETION => Some(json!([])),
        HOVER => Some(Value::Null),
        _ => None,
    }
}

/// Answer `method` over `params`, `document` the text the server holds for
/// the params' uri.
///
/// # Errors
/// The runtime could not be asked, or refused a technology it does not
/// carry.
pub(crate) fn answer(
    runtime: &Runtime,
    method: &str,
    params: &Value,
    document: Option<&str>,
    units: &[Value],
) -> Result<Value, Unanswered> {
    if method == TECHNOLOGIES {
        return catalogue(runtime, params["technology"].as_str().unwrap_or_default());
    }

    let position = &params["position"];
    let at = document
        .zip(position["line"].as_u64())
        .zip(position["character"].as_u64());
    let Some(((text, line), character)) = at else {
        return Ok(quiet(method).unwrap_or_default());
    };
    let line = usize::try_from(line).unwrap_or(usize::MAX);
    let character = usize::try_from(character).unwrap_or(usize::MAX);
    if method == HOVER
        && let Some(port) = destination_port(text, line)
    {
        let value = format!(
            "Configured destination port {port}. The Permission, Firewall & Proxy \
            report uses this port before the protocol default. No connection has been tested."
        );
        return Ok(json!({"contents": {"kind": "plaintext", "value": value}}));
    }
    let Some(place) = place(text, line, character) else {
        return Ok(quiet(method).unwrap_or_default());
    };
    let mut catalogue = catalogue(runtime, "")?;
    if catalogue["technologies"].is_null() {
        catalogue["technologies"] = json!([]);
    }
    // Beside the technologies the runtime carries, every compiled unit the
    // file's modules declare, in the same declaration shape.
    if let Some(technologies) = catalogue["technologies"].as_array_mut() {
        technologies.extend(units.iter().filter_map(|unit| {
            let settings = unit.get("settings")?;
            Some(
                json!({ "technology": settings["technology"], "capability": unit["capability"],
                         "settings": settings["settings"] }),
            )
        }));
    }

    Ok(if method == COMPLETION {
        Value::Array(completion(&catalogue, &place))
    } else {
        let written = text.lines().nth(line).unwrap_or_default();
        hover(&catalogue, &place, written).unwrap_or(Value::Null)
    })
}

/// The runtime's catalogue answer, parsed.
fn catalogue(runtime: &Runtime, technology: &str) -> Result<Value, Unanswered> {
    let answer = runtime
        .catalogue(technology)
        .map_err(Unanswered::Unavailable)?;
    if answer.status != status::OK {
        return Err(Unanswered::Refused(answer.text));
    }
    serde_json::from_str(&answer.text)
        .map_err(|error| Unanswered::Unavailable(Unavailable::CatalogueNotJson(error)))
}

/// Which table the cursor is in, as far as settings go: its words borrowed
/// from the text, but the scheme and a unit's name, which are made.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Place<'t> {
    /// On the value of a Location's `contract` key: the contracts are
    /// offered. A transport is named by no key: the scheme a Location's
    /// address is entered with chooses it (ADR-0064, amendment 2026-10-28).
    Naming { capability: &'static str },
    /// In a Location's `settings` or `contract_settings` table.
    Settings {
        /// `receive` or `send`, as a declaration's `applies` says it.
        side: &'static str,
        /// The contract the Location names for this table, or the scheme its
        /// address is entered with for its transport's (`net::scheme_of`).
        technology: Option<Cow<'t, str>>,
        /// The keys already written in the table.
        written: Vec<&'t str>,
    },
}

/// The four arrays a Location is written in, and the side each is on.
const LOCATIONS: [(&str, &str); 4] = [
    ("receive_locations", "receive"),
    ("send_locations", "send"),
    ("applications.receive_locations", "receive"),
    ("applications.send_ports", "send"),
];

/// The lists of calls to compiled units, whose `settings` their unit
/// declares (ADR-0066, amendment 2026-10-22).
const CALLS: [&str; 6] = [
    "preparation_steps",
    "promotions",
    "demotions",
    "transformations",
    "debatches",
    "work_processes",
];

/// An array as a node's own table holds it, without `nodes.<name>.`: a
/// node's own Location is written in the same arrays as the cluster's.
fn own(array: &str) -> &str {
    array
        .strip_prefix("nodes.")
        .and_then(|rest| rest.split_once('.'))
        .map_or(array, |(_, own)| own)
}

/// Where `line`, at `character`, is in `text`.
#[must_use]
pub(crate) fn place(text: &str, line: usize, character: usize) -> Option<Place<'_>> {
    let lines: Vec<&str> = text.lines().collect();
    let current = lines.get(line).copied().unwrap_or_default();
    let before = current
        .char_indices()
        .nth(character)
        .map_or(current, |(at, _)| &current[..at]);

    if let Some((name, value)) = before.split_once('=')
        && name.trim() == "contract"
        && value.trim_start().starts_with('"')
    {
        return Some(Place::Naming {
            capability: "contract",
        });
    }

    let (header_line, header) = lines[..line.saturating_add(1).min(lines.len())]
        .iter()
        .enumerate()
        .rev()
        .find(|(_, text)| text.trim_start().starts_with('['))?;
    let table = header
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim();

    let (array, key) = if let Some(array) = table.strip_suffix(".contract_settings") {
        (array, "contract")
    } else {
        (table.strip_suffix(".settings")?, "transport")
    };
    // Back to the line opening the entry, `[[<array>]]`.
    let entry = lines[..header_line]
        .iter()
        .copied()
        .rev()
        .take_while(|text| {
            text.trim()
                .strip_prefix("[[")
                .and_then(|opened| opened.strip_suffix("]]"))
                != Some(array)
        });
    let held = own(array);
    let called = held.strip_prefix("xmip_applications.").unwrap_or(held);
    let (side, technology) = if CALLS.contains(&called) && key == "transport" {
        // A call to a compiled unit: its unit's declaration, by the name
        // the runtime's views give it, `<module> unit <unit>`.
        let entry: Vec<&str> = entry.collect();
        let module = entry.iter().find_map(|text| value_of(text, "module"));
        let unit = entry.iter().find_map(|text| value_of(text, "unit"));
        (
            "both",
            module
                .zip(unit)
                .map(|(module, unit)| Cow::Owned(format!("{module} unit {unit}"))),
        )
    } else {
        let side = LOCATIONS
            .iter()
            .find(|(name, _)| *name == held)
            .map(|(_, side)| *side)?;
        let mut entry = entry;
        let named = if key == "transport" {
            entry
                .find_map(|text| value_of(text, "address"))
                .map(|address| Cow::Owned(net::scheme_of(address)))
        } else {
            entry
                .find_map(|text| value_of(text, key))
                .map(Cow::Borrowed)
        };
        (side, named)
    };
    let written = lines[header_line + 1..]
        .iter()
        .copied()
        .take_while(|text| !text.trim_start().starts_with('['))
        .filter_map(|text| text.split_once('=').map(|(name, _)| name.trim()))
        .collect();

    Some(Place::Settings {
        side,
        technology,
        written,
    })
}

/// Read only the explicit port. Never echo the URI or its user information.
fn destination_port(text: &str, line: usize) -> Option<u16> {
    let mut lines = text.lines();
    let mut table = "";
    for previous in lines.by_ref().take(line) {
        if previous.trim_start().starts_with('[') {
            table = previous.trim().trim_matches(['[', ']']).trim();
        }
    }
    if !LOCATIONS.contains(&(own(table), "send")) {
        return None;
    }
    let address = value_of(lines.next()?, "address")?;
    let target = net::Target::parse(address.trim_matches('\'')).ok()?;
    target.host_and_port().ok()?.1
}

/// The string `key = "…"` holds on `line`, where it is that key's line.
fn value_of<'l>(line: &'l str, key: &str) -> Option<&'l str> {
    let (name, value) = line.split_once('=')?;
    if name.trim() != key {
        return None;
    }
    Some(value.trim().trim_matches('"'))
}

/// The technologies of a catalogue answer.
fn technologies(catalogue: &Value) -> &[Value] {
    catalogue["technologies"]
        .as_array()
        .map_or(&[], Vec::as_slice)
}

/// The declaration of `technology` in the catalogue: the technology of
/// that name, or the transport chosen by that scheme.
fn declaration<'a>(catalogue: &'a Value, technology: &str) -> Option<&'a Value> {
    technologies(catalogue).iter().find(|entry| {
        entry["technology"] == technology
            || entry["schemes"]
                .as_array()
                .is_some_and(|schemes| schemes.iter().any(|scheme| scheme == technology))
    })
}

/// Whether a setting applies on `side`.
fn applies(setting: &Value, side: &str) -> bool {
    matches!(setting["applies"].as_str(), Some("both")) || setting["applies"] == side
}

/// A setting's kind, presence and side in one line, as a form's hint and a
/// completion's detail say it.
fn summary(setting: &Value) -> String {
    let kind = setting["kind"].as_str().unwrap_or("text");
    let side = setting["applies"].as_str().unwrap_or("both");
    match setting["presence"].as_str() {
        Some("default") => format!("{kind} · default {} · {side}", setting["default"]),
        presence => format!("{kind} · {} · {side}", presence.unwrap_or_default()),
    }
}

/// What is written after `name = ` for a setting of this kind: a snippet
/// whose placeholder is the default, where there is one.
fn snippet(setting: &Value) -> Cow<'static, str> {
    let placeholder = match &setting["default"] {
        Value::Null => Cow::Borrowed(""),
        Value::String(text) => Cow::Borrowed(text.as_str()),
        other => Cow::Owned(other.to_string()),
    };
    match setting["kind"].as_str() {
        Some("integer") => Cow::Owned(format!(
            "${{1:{}}}",
            if placeholder.is_empty() {
                "0"
            } else {
                &placeholder
            }
        )),
        Some("boolean") => Cow::Borrowed("${1|true,false|}"),
        Some("table") => Cow::Borrowed("{ ${1:key} = \"${2}\" }"),
        Some("choice") => {
            let choices: Vec<&str> = setting["choices"]
                .as_array()
                .map_or_default(|all| all.iter().filter_map(Value::as_str).collect());
            Cow::Owned(format!("\"${{1|{}|}}\"", Joined(&choices, ",")))
        }
        _ => Cow::Owned(format!("\"${{1:{placeholder}}}\"")),
    }
}

/// The completion items at `place`, from `catalogue`.
#[must_use]
pub(crate) fn completion(catalogue: &Value, place: &Place<'_>) -> Vec<Value> {
    match place {
        Place::Naming { capability } => technologies(catalogue)
            .iter()
            .filter(|entry| entry["capability"] == *capability)
            .map(|entry| {
                let count = entry["settings"].as_array().map_or(0, Vec::len);
                json!({
                    "label": entry["technology"],
                    "kind": 9,
                    "detail": format!("{capability} · {count} settings"),
                })
            })
            .collect(),
        Place::Settings {
            side,
            technology: Some(technology),
            written,
        } => declaration(catalogue, technology)
            .and_then(|entry| entry["settings"].as_array())
            .map_or_default(|settings| {
                settings
                    .iter()
                    .filter(|setting| applies(setting, side))
                    .filter(|setting| !written.iter().any(|name| setting["name"] == *name))
                    .map(|setting| {
                        json!({
                            "label": setting["name"],
                            "kind": 10,
                            "detail": summary(setting),
                            "documentation": setting["meaning"],
                            "insertText": format!("{} = {}", setting["name"].as_str()
                                .unwrap_or_default(), snippet(setting)),
                            "insertTextFormat": 2,
                        })
                    })
                    .collect()
            }),
        Place::Settings { .. } => Vec::new(),
    }
}

/// The hover for the key written on `line` at `place`, from `catalogue`:
/// what the technology declares of that setting.
#[must_use]
pub(crate) fn hover(catalogue: &Value, place: &Place<'_>, line: &str) -> Option<Value> {
    let Place::Settings {
        technology: Some(technology),
        ..
    } = place
    else {
        return None;
    };
    let (name, _) = line.split_once('=')?;
    let declared = declaration(catalogue, technology)?;
    let technology = declared["technology"].as_str().unwrap_or(technology);
    let setting = declared["settings"]
        .as_array()?
        .iter()
        .find(|setting| setting["name"] == name.trim())?;
    let meaning = setting["meaning"].as_str().unwrap_or_default();
    Some(json!({
        "contents": {
            "kind": "markdown",
            "value": format!(
                "**{}** — {}\n\n{meaning}\n\n*Declared by {technology}.*",
                name.trim(),
                summary(setting)
            ),
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_send_address_with_an_explicit_port_offers_probe_guidance() {
        let text = "[[applications.send_ports]]\naddress = \"sftp://user@[::1]:2222/out\"";
        assert_eq!(destination_port(text, 1), Some(2222));
        assert_eq!(destination_port(&text.replace(":2222", ""), 1), None);
        assert_eq!(
            destination_port(&text.replace("send_ports", "receive_locations"), 1),
            None
        );
        assert_eq!(destination_port(text, usize::MAX), None);
    }

    fn catalogue() -> Value {
        json!({"technologies": [
            {"capability": "transport", "technology": "xmip-core-transport-kafka",
             "schemes": ["kafka"], "settings": [
                {"name": "topic", "kind": "text", "presence": "required",
                 "meaning": "The topic a Location reads or writes.", "applies": "both"},
                {"name": "group", "kind": "text", "presence": "optional",
                 "meaning": "The consumer group.", "applies": "receive"},
                {"name": "acks", "kind": "choice", "choices": ["none", "all"],
                 "presence": "default", "default": "all",
                 "meaning": "Who acknowledges a send.", "applies": "send"}]},
            {"capability": "contract", "technology": "xmip-core-contract-json-schema",
             "settings": []}
        ]})
    }

    const NODE: &str = "[[send_locations]]\nname = \"out\"\n\
        address = \"KAFKA://b:9092\"\n\
        [send_locations.settings]\ntopic = \"orders\"\n\n";

    #[test]
    fn a_settings_table_knows_its_side_technology_and_written_keys() {
        let place = place(NODE, 5, 0).expect("in the table");
        assert_eq!(
            place,
            Place::Settings {
                side: "send",
                technology: Some("kafka".into()),
                written: vec!["topic"],
            }
        );
        assert_eq!(place_outside(), None);
    }

    #[test]
    fn a_calls_settings_table_is_its_units_declaration() {
        let text = "[[xmip_applications.preparation_steps]]\nname = \"Unzip\"\n\
                    module = \"codecs\"\nunit = \"Codec\"\n\
                    [xmip_applications.preparation_steps.settings]\n\n";
        let place = place(text, 5, 0).expect("in the table");
        assert_eq!(
            place,
            Place::Settings {
                side: "both",
                technology: Some("codecs unit Codec".into()),
                written: Vec::new(),
            }
        );
        let catalogue = json!({ "technologies": [{ "technology": "codecs unit Codec",
            "settings": [{ "name": "format", "kind": "text", "presence": "optional",
                           "meaning": "How it is compressed.", "applies": "both" }] }] });
        let items = completion(&catalogue, &place);
        assert_eq!(items[0]["label"], "format");
    }

    #[test]
    fn completion_before_the_first_character_has_no_settings_context() {
        assert!(place("", 0, 0).is_none());
        assert!(place("", usize::MAX, usize::MAX).is_none());
        assert!(place("\n", 1, 0).is_none());
    }

    fn place_outside() -> Option<Place<'static>> {
        place(NODE, 1, 3)
    }

    #[test]
    fn completion_offers_what_applies_and_is_not_yet_written() {
        let items = completion(&catalogue(), &place(NODE, 5, 0).expect("in the table"));
        let labels: Vec<&str> = items.iter().filter_map(|i| i["label"].as_str()).collect();
        assert_eq!(
            labels,
            ["acks"],
            "group is a receive setting, topic is written"
        );
        assert_eq!(items[0]["insertText"], "acks = \"${1|none,all|}\"");
        assert_eq!(
            snippet(&json!({"kind": "table"})),
            "{ ${1:key} = \"${2}\" }"
        );
        assert!(
            items[0]["detail"]
                .as_str()
                .expect("detail")
                .contains("default")
        );
    }

    #[test]
    fn naming_a_contract_offers_the_contracts_carried_and_a_transport_is_named_by_none() {
        let place = place("contract = \"", 0, 12).expect("naming");
        assert_eq!(
            place,
            Place::Naming {
                capability: "contract"
            }
        );
        let items = completion(&catalogue(), &place);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0]["label"], "xmip-core-contract-json-schema");
        assert_eq!(
            super::place("transport = \"", 0, 13),
            None,
            "the scheme chooses it"
        );
    }

    #[test]
    fn a_completion_or_hover_without_a_runtime_offers_nothing_and_the_request_says_why() {
        assert_eq!(quiet(COMPLETION), Some(json!([])));
        assert_eq!(quiet(HOVER), Some(Value::Null));
        assert_eq!(quiet(TECHNOLOGIES), None);
    }

    #[test]
    fn hover_says_what_the_technology_declares() {
        let place = place(NODE, 4, 2).expect("in the table");
        let shown = hover(&catalogue(), &place, "topic = \"orders\"").expect("a hover");
        let value = shown["contents"]["value"].as_str().expect("markdown");
        assert!(value.contains("**topic**"), "{value}");
        assert!(value.contains("The topic a Location reads or writes."));
        assert!(value.contains("xmip-core-transport-kafka"));
    }
}
