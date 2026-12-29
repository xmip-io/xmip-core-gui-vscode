//! What a part lacks before it can be delivered (`super`).

use super::{
    ADDRESS, Design, Entry, Mark, Part, RECEIVE_LOCATION, RECEIVE_PORT, Reference, SEND_LOCATION,
    SEND_LOCATIONS, SEND_PORT, SEND_PORT_GROUP, SEND_PORTS, STEPS, Technologies, WORK_PROCESS,
};

pub(crate) fn absent(kind: &str, name: &str) -> String {
    format!("{kind} '{name}' is not in the design.")
}

/// What `part` lacks before it can be delivered, and its transport's
/// settings.
pub(super) fn lacking(design: &Design, technologies: &Technologies, part: &mut Part) {
    let entries: Vec<&Entry> = part
        .sections
        .iter()
        .filter_map(|section| design.entry(section))
        .collect();
    let mut marks = Vec::new();
    for entry in &entries {
        marks.extend(
            entry
                .offered
                .iter()
                .filter(|key| key.required && key.elements.is_empty())
                // A table missing here is the cluster's, sliced into each node.
                .filter(|key| key.key != ADDRESS && key.kind != "table")
                .map(|key| {
                    let said = format!("{} is missing.", key.key);
                    Mark::new(said, &entry.section, &[&key.key])
                }),
        );
    }
    let named = design.references.iter().filter(|one| !one.routes());
    for reference in named.filter(|one| part.sections.contains(&one.holder)) {
        if let (Some(name), None) = (&reference.name, &reference.target) {
            marks.push(Mark {
                said: absent(&reference.names, name),
                section: reference.holder.clone(),
                key: reference.key.clone(),
                at: None,
            });
        }
    }
    let names_a_location = entries.first().is_some_and(|entry| {
        entry
            .value(&[SEND_LOCATIONS])
            .is_some_and(|list| list != "[]")
    });
    let located = part.kind == RECEIVE_LOCATION
        || part.kind == SEND_LOCATION
        || part.kind == SEND_PORT && !names_a_location;
    if located {
        addressed(technologies, part, &entries, &mut marks);
    }
    marks.extend(alone(design, part, entries.first().copied()));
    part.marks.append(&mut marks);
}

/// The transport `part` is addressed by, and what of it is not written yet.
fn addressed(
    technologies: &Technologies,
    part: &mut Part,
    entries: &[&Entry],
    marks: &mut Vec<Mark>,
) {
    let held = entries
        .iter()
        .find_map(|entry| Some((*entry, entry.text(&[ADDRESS])?)));
    let Some((entry, address)) = held else {
        part.unaddressed = true;
        let own = part.sections.first().map_or(&[][..], Vec::as_slice);
        marks.push(Mark::new("It has no address yet.", own, &[ADDRESS]));
        return;
    };
    if address
        .split_once("://")
        .is_some_and(|(_, place)| place.is_empty())
    {
        let said = "Its address names no place yet.";
        marks.push(Mark::new(said, &entry.section, &[ADDRESS]));
    }
    let scheme = net::scheme_of(&address);
    let receives = part.kind == RECEIVE_LOCATION;
    part.settings = technologies.unwritten(&scheme, receives, entry);
    let required = part.settings.iter().filter(|setting| setting.required);
    marks.extend(required.map(|setting| Mark {
        said: format!("{} is missing.", setting.name),
        section: setting.section.clone(),
        key: setting.key.clone(),
        at: None,
    }));
    part.transport = Some(scheme);
}

/// What says that nothing joins `part` where it needs to be joined.
fn alone(design: &Design, part: &Part, entry: Option<&Entry>) -> Option<Mark> {
    let kind = part.kind.as_str();
    let at = part.sections.first().map_or(&[][..], Vec::as_slice);
    let designed = part.integration.is_some();
    if kind == RECEIVE_LOCATION && designed {
        let joined = entry.and_then(|entry| entry.value(&["receive_port"]));
        return joined
            .is_none()
            .then(|| Mark::new("It is at no Receive Port.", at, &["receive_port"]));
    }
    if kind == SEND_PORT_GROUP {
        let members = entry.map_or_else(Vec::new, |entry| entry.names(SEND_PORTS));
        return members
            .is_empty()
            .then(|| Mark::new("It gathers no Send Port.", at, &[SEND_PORTS]));
    }
    if kind == SEND_LOCATION {
        let unsent = !designed && design.integrations().next().is_some();
        return unsent.then(|| Mark::new("No Send Port sends through it.", at, &[]));
    }
    let step = STEPS.iter().any(|(step, _)| *step == kind);
    let said = match kind {
        _ if !designed => return None,
        RECEIVE_PORT => "No Receive Location is at it.",
        WORK_PROCESS | SEND_PORT => "No Subscription routes to it.",
        _ if step => "Nothing uses it yet.",
        _ => return None,
    };
    let named = |one: &Reference| {
        one.target.as_ref() == Some(&part.path) && !part.sections.contains(&one.holder)
    };
    (!design.references.iter().any(named)).then(|| Mark::new(said, at, &[]))
}
