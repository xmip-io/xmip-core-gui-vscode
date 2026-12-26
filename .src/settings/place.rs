//! Where the cursor is, as far as settings go: which Location's table, on
//! which side, naming which technology, read from the lines around it.

use std::borrow::Cow;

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
pub(super) fn destination_port(text: &str, line: usize) -> Option<u16> {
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
