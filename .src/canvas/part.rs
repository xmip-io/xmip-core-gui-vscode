//! The parts of a design: every entry the canvas draws as a box, with what
//! it still lacks said on it. A Location or Port and what binds it to its
//! environment are one part; so is a Send Location, whichever node holds it.

mod lacking;

pub(crate) use lacking::absent;
use lacking::lacking;

use std::collections::BTreeMap;

use serde::Serialize;

use super::design::{
    ADDRESS, BINDINGS, DESTINATION, Design, Entry, INTEGRATIONS, Reference, SEND_LOCATIONS,
    SEND_PORTS, path,
};
use super::join::{
    INTEGRATION, PARTY, PUBLICATION, RECEIVE_LOCATION, RECEIVE_PORT, SEND_LOCATION, SEND_PORT,
    SEND_PORT_GROUP, STEPS, SUBSCRIPTION, WORK_PROCESS,
};
use super::technology::{Setting, Technologies};

/// The key saying that it takes Messages over a node's ceiling.
const LARGE: &str = "allow_large_message";
const CLUSTER: &str = "cluster";
/// The key naming the Party something is delivered to.
const DELIVERED: &str = "party";

/// One box of the canvas.
#[derive(Clone, Debug, Serialize)]
pub(crate) struct Part {
    pub id: String,
    /// The part of the design it is, where it is drawn on a node, or a
    /// second time as the Party something is delivered to.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub of: Option<String>,
    pub kind: String,
    /// What a person calls its kind.
    pub title: String,
    pub name: String,
    /// The integration it belongs to; none for the cluster's own.
    pub integration: Option<String>,
    /// The tables holding its properties, its own first.
    pub sections: Vec<Vec<String>>,

    /// The scheme of its transport.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transport: Option<String>,
    /// The settings its transport declares and it does not write.
    pub settings: Vec<Setting>,
    /// Whether it needs an address and has none.
    pub unaddressed: bool,
    /// What it lacks, each told among the canvas's issues.
    #[serde(skip)]
    pub marks: Vec<Mark>,
    pub large: bool,
    /// The file a Work Process is drawn in, where the places say one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drawing: Option<String>,
    /// Whether it stands outside the frames, as a Party an integration names.
    pub outside: bool,
    pub x: f64,
    pub y: f64,
    /// The part of the design it is.
    #[serde(skip)]
    pub path: Vec<String>,
    /// What names it in the places kept: its path, but for a Party where
    /// something is delivered to it.
    #[serde(skip)]
    pub place: Vec<String>,
}

/// One thing a part lacks, and the table and key it is given in.
#[derive(Clone, Debug, Default)]
pub(crate) struct Mark {
    pub said: String,
    pub section: Vec<String>,
    pub key: Vec<String>,
    /// The bytes of what names the table, where it is written.
    pub at: Option<[usize; 2]>,
}

impl Mark {
    fn new(said: impl Into<String>, section: &[String], key: &[&str]) -> Self {
        Self {
            said: said.into(),
            section: section.to_vec(),
            key: path(key),
            at: None,
        }
    }
}

/// The id of the part or line at `path`.
pub(crate) fn id_of(path: &[String]) -> String {
    serde_json::Value::from(path.to_vec()).to_string()
}

impl Part {
    fn new(kind: &str, title: &str, name: &str, integration: Option<&str>, at: &[String]) -> Self {
        Self {
            id: id_of(at),
            of: None,
            kind: kind.to_string(),
            title: title.to_string(),
            name: name.to_string(),
            integration: integration.map(str::to_string),
            sections: Vec::new(),
            transport: None,
            settings: Vec::new(),
            unaddressed: false,
            marks: Vec::new(),
            large: false,
            drawing: None,
            outside: false,
            x: 0.0,
            y: 0.0,
            path: at.to_vec(),
            place: at.to_vec(),
        }
    }

    /// Whether it is a Party drawn where what leaves goes.
    pub(crate) fn delivered(&self) -> bool {
        self.place != self.path
    }

    /// Where every Message published in `integration` is asked of.
    pub(crate) fn publication(integration: &str, at: &[String]) -> Self {
        let name = "Published Messages";
        Self::new(PUBLICATION, "Publication", name, Some(integration), at)
    }
}

/// The integration the entry at `section` is designed in.
fn designed_in(section: &[String]) -> Option<&str> {
    match section {
        [list, integration, _, _] if list == INTEGRATIONS => Some(integration),
        _ => None,
    }
}

/// Every part of `design`, unplaced, in the file's order kind by kind.
pub(crate) fn parts(design: &Design, technologies: &Technologies) -> Vec<Part> {
    let mut found = Vec::new();
    for view in &design.views {
        if [CLUSTER, INTEGRATION].contains(&view.kind.as_str()) {
            continue;
        }
        if view.kind == SEND_LOCATION {
            found.extend(send_locations(design, &view.title));
            continue;
        }
        for entry in &view.entries {
            let bound = entry.section.iter().rev().nth(3);
            let integration = designed_in(&entry.section);
            if integration.is_none() && bound.is_some_and(|list| list == BINDINGS) {
                continue;
            }
            let mut part = Part::new(
                &view.kind,
                &view.title,
                &entry.name,
                integration,
                &entry.section,
            );
            part.sections.push(entry.section.clone());
            if let [_, integration, list, name] = &entry.section[..]
                && part.integration.is_some()
            {
                let binding = design.bound(integration, list, name);
                part.sections
                    .extend(binding.map(|entry| entry.section.clone()));
            }
            found.push(part);
        }
    }
    found.extend(adrift(design));

    for part in &mut found {
        part.large = part.sections.iter().any(|section| {
            let entry = design.entry(section);
            entry.is_some_and(|entry| entry.value(&[LARGE]) == Some("true"))
        });
        lacking(design, technologies, part);
        for mark in &mut part.marks {
            let table = design
                .written
                .iter()
                .find(|one| one.section == mark.section);
            mark.at = table.and_then(|table| table.name.or(table.header));
        }
    }
    let designed: Vec<&Vec<String>> = found
        .iter()
        .filter(|part| part.integration.is_some())
        .flat_map(|part| &part.sections)
        .collect();
    let named: Vec<(&Vec<String>, bool)> = design
        .references
        .iter()
        .filter(|one| designed.contains(&&one.holder))
        .filter_map(|one| Some((one.target.as_ref()?, delivers(one))))
        .collect();
    let sides: Vec<[bool; 2]> = found
        .iter()
        .map(|part| {
            let party = part.kind == PARTY;
            [false, true].map(|side| party && named.contains(&(&part.path, side)))
        })
        .collect();
    for (at, [sends, delivered]) in sides.into_iter().enumerate() {
        let part = &mut found[at];
        part.outside = sends || delivered;
        if !delivered {
            continue;
        }
        let place = [part.path.as_slice(), &path(&[DELIVERED])].concat();
        if sends {
            let second = Part {
                id: id_of(&place),
                of: Some(part.id.clone()),
                marks: Vec::new(),
                place,
                ..part.clone()
            };
            found.push(second);
        } else {
            part.place = place;
        }
    }
    found
}

/// Whether `reference` names the Party something is delivered to.
fn delivers(reference: &Reference) -> bool {
    reference.key.first().is_some_and(|key| key == DELIVERED)
}

/// The part `reference` leads to: of a Party that both sends and is
/// delivered to, the one on its side.
pub(crate) fn reached(parts: &[Part], reference: &Reference) -> Option<usize> {
    let target = reference.target.as_ref()?;
    let is = |part: &Part| part.sections.contains(target);
    let beside = |part: &Part| is(part) && part.delivered() == delivers(reference);
    let on_its_side = parts.iter().position(beside);
    on_its_side.or_else(|| parts.iter().position(is))
}

/// Each Send Location once by its name: those declared, on any node, and
/// those a Send Port names and nothing declares yet.
fn send_locations(design: &Design, title: &str) -> Vec<Part> {
    let mut named: BTreeMap<&str, usize> = BTreeMap::new();
    let mut found: Vec<Part> = Vec::new();
    let ports = design.entries(SEND_PORT).iter().filter_map(|port| {
        let integration = designed_in(&port.section)?;
        Some((integration, port.names(SEND_LOCATIONS)))
    });
    let ports: Vec<_> = ports.collect();
    let held = ports
        .iter()
        .flat_map(|(integration, names)| names.iter().map(|name| (Some(*integration), name, None)));
    let declared = design
        .entries(SEND_LOCATION)
        .iter()
        .map(|entry| (None, &entry.name, Some(&entry.section)));
    for (integration, name, section) in held.chain(declared) {
        let at = *named.entry(name).or_insert_with(|| {
            let id = path(&[SEND_LOCATIONS, name]);
            found.push(Part::new(SEND_LOCATION, title, name, integration, &id));
            found.len() - 1
        });
        found[at].sections.extend(section.cloned());
    }
    found
}

/// Each Subscription whose destination the design does not hold.
fn adrift(design: &Design) -> Vec<Part> {
    let mut found: BTreeMap<&[String], Option<String>> = BTreeMap::new();
    let mut routed: Vec<&[String]> = Vec::new();
    for reference in design.references.iter().filter(|one| one.routes()) {
        if reference.target.is_some() {
            routed.push(&reference.holder);
        }
        let mark = reference
            .name
            .as_ref()
            .map(|name| absent(&reference.names, name));
        let held = found.entry(&reference.holder).or_default();
        *held = held.take().or(mark);
    }
    found
        .into_iter()
        .filter(|(holder, _)| !routed.contains(holder))
        .filter_map(|(holder, mark)| {
            let [_, integration, _, name] = holder else {
                return None;
            };
            let mut part = Part::new(
                SUBSCRIPTION,
                "Subscription",
                name,
                Some(integration),
                holder,
            );
            part.sections.push(holder.to_vec());
            let said = mark.unwrap_or_else(|| "It routes to nothing yet.".to_string());
            part.marks.push(Mark::new(said, holder, &[DESTINATION]));
            Some(part)
        })
        .collect()
}
