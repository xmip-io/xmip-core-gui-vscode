//! What joins the parts: a line drawn, an end of one led elsewhere, and
//! what a line writes taken away.

use serde_json::{Value, json};

use super::draft::Draft;
use super::{End, Left};
use crate::canvas::design::{
    INTEGRATIONS, SEND_LOCATIONS, SEND_PORTS, SUBSCRIPTIONS, array, free_name, path, quoted,
};
use crate::canvas::join::{Holder, Join, PUBLICATION, SEND_LOCATION, SUBSCRIPTION, join};
use crate::canvas::line::{Line, publication, subscription};
use crate::designer::Unanswered;

/// The integration what stands at `path` is designed in.
fn integration(path: &[String]) -> Option<&str> {
    match path {
        [list, integration, _, ..] if list == INTEGRATIONS => Some(integration),
        _ => None,
    }
}

pub(super) fn name(path: &[String]) -> &str {
    path.last().map_or("", String::as_str)
}

/// The kind of what stands at `path` in the design as it is now.
pub(super) fn kind(draft: &Draft<'_>, at: &[String]) -> String {
    if integration(at).is_some_and(|integration| publication(integration) == at) {
        return PUBLICATION.to_string();
    }
    if matches!(at, [_, _, list, _] if list == SUBSCRIPTIONS) {
        return SUBSCRIPTION.to_string();
    }
    if matches!(at, [list, _] if list == SEND_LOCATIONS) {
        return SEND_LOCATION.to_string();
    }
    let views = &draft.design.views;
    let found = views
        .iter()
        .find(|view| view.entries.iter().any(|entry| entry.section == at));
    found.map_or_else(String::new, |view| view.kind.clone())
}

/// Join the parts at `one` and `other`, drawn from `one`; a line drawn
/// against the way a Message goes means the same. Answers what to select:
/// the Subscription, else the part the join is written on.
pub(super) fn connect(
    draft: &mut Draft<'_>,
    one: &[String],
    other: &[String],
) -> Result<Vec<String>, Unanswered> {
    let kinds = (kind(draft, one), kind(draft, other));
    let (from, to, written) = if let Some(written) = join(&kinds.0, &kinds.1) {
        (one, other, written)
    } else if let Some(written) = join(&kinds.1, &kinds.0) {
        (other, one, written)
    } else {
        return Err(Unanswered::Refused(format!(
            "nothing in a design joins '{}' to '{}'",
            name(one),
            name(other)
        )));
    };
    if let (Some(from), Some(to)) = (integration(from), integration(to))
        && from != to
    {
        return Err(Unanswered::Refused(format!(
            "'{from}' and '{to}' are integrations of their own: a line stays within one"
        )));
    }
    draft.pin();
    match written {
        Join::Subscribe => subscribe(draft, from, to),
        Join::Route => {
            route(draft, from, to)?;
            Ok(from.to_vec())
        }
        Join::One { holder, key } => {
            let (holder, named) = held(holder, from, to);
            draft.edit(&[write(holder, &[key], &quoted(name(named)))])?;
            Ok(holder.to_vec())
        }
        Join::Many { holder, key } => {
            let (holder, named) = held(holder, from, to);
            let mut every = listed(draft, holder, key);
            if !every.iter().any(|known| known == name(named)) {
                every.push(name(named).to_string());
            }
            draft.edit(&[write(holder, &[key], &array(&every))])?;
            Ok(holder.to_vec())
        }
    }
}

fn held<'p>(holder: Holder, from: &'p [String], to: &'p [String]) -> (&'p [String], &'p [String]) {
    match holder {
        Holder::From => (from, to),
        Holder::To => (to, from),
    }
}

pub(super) fn write(section: &[String], key: &[&str], value: &str) -> Value {
    json!({ "set": { "section": section, "key": key, "value": value } })
}

/// The names `holder` lists at `key`. A Send Port listing no Location and
/// bound to an address leaves by a Location of its own name, which stays the
/// first when another is added.
fn listed(draft: &Draft<'_>, holder: &[String], key: &str) -> Vec<String> {
    let names = draft
        .design
        .entry(holder)
        .map_or_else(Vec::new, |entry| entry.names(key));
    let own = name(holder);
    let bound = key == SEND_LOCATIONS
        && integration(holder).is_some_and(|integration| {
            let mut bound = draft.design.bound(integration, SEND_PORTS, own);
            bound.any(|entry| entry.value(&["address"]).is_some())
        });
    if names.is_empty() && bound {
        vec![own.to_string()]
    } else {
        names
    }
}

/// A Subscription drawn from `from`, routing every Message to `to` until it
/// is given a filter.
fn subscribe(
    draft: &mut Draft<'_>,
    from: &[String],
    to: &[String],
) -> Result<Vec<String>, Unanswered> {
    let integration = integration(to).unwrap_or_default().to_string();
    let source = if kind(draft, from) == PUBLICATION {
        name(to).to_string()
    } else {
        format!("{} to {}", name(from), name(to))
    };
    let list = path(&[INTEGRATIONS, &integration, SUBSCRIPTIONS]);
    let id = unused(draft, &integration, &source);
    let section = subscription(&integration, &id);
    let everything = json!([{ "key": ["filter"], "value": quoted("true") }]);
    draft.edit(&[json!({ "add-entry": {
        "section": list, "name": id, "values": everything } })])?;
    route(draft, &section, to)?;
    draft.places.draw_from(&section, from);
    Ok(section)
}

/// `base`, or the next free name after it, for a Subscription of `integration`.
pub(super) fn unused(draft: &Draft<'_>, integration: &str, base: &str) -> String {
    let list = path(&[INTEGRATIONS, integration, SUBSCRIPTIONS]);
    let holders = draft.design.references.iter().map(|one| &one.holder);
    let taken = holders
        .filter_map(|holder| holder.strip_prefix(list.as_slice())?.first())
        .map(String::as_str)
        .collect();
    free_name(base, &taken)
}

/// Route the Subscription at `section` to the part at `to`, by the word the
/// runtime names such a destination with.
pub(super) fn route(
    draft: &mut Draft<'_>,
    section: &[String],
    to: &[String],
) -> Result<(), Unanswered> {
    let kind = kind(draft, to);
    let title = draft.design.view(&kind).map(|view| view.title.as_str());
    let mut offered = draft.design.references.iter();
    let word = offered
        .find(|one| one.routes() && one.holder == section && Some(one.names.as_str()) == title)
        .and_then(|one| one.key.get(1));
    let Some(word) = word else {
        return Err(Unanswered::Refused(format!(
            "a Subscription cannot route to '{}'",
            name(to)
        )));
    };
    let destination = format!("{{ {word} = {} }}", quoted(name(to)));
    draft.edit(&[write(section, &["destination"], &destination)])
}

/// Lead the end `end` of the line `line` to the part `to`.
pub(super) fn retarget(
    draft: &mut Draft<'_>,
    line: &str,
    end: End,
    to: &str,
) -> Result<Left, Unanswered> {
    let held = draft.line(line)?.clone();
    let to = draft.part(to)?.path.clone();
    let [from, reached] = held.ends.map(|at| draft.scene.parts[at].path.clone());
    let (from, reached, stays) = match end {
        End::From => (to, reached.clone(), reached),
        End::To => (from.clone(), to, from),
    };
    let moved = if end == End::From { &from } else { &reached };
    let was = held.ends.map(|at| &draft.scene.parts[at].path);
    if was.contains(&moved) {
        return Ok(Left::selected(&[held.section.unwrap_or(stays)]));
    }
    let kinds = (kind(draft, &from), kind(draft, &reached));
    if held.writes.is_none() || join(&kinds.0, &kinds.1) != held.writes {
        return Err(Unanswered::Refused(format!(
            "the line '{}' cannot lead to '{}'",
            held.name,
            name(moved)
        )));
    }
    if integration(&from) != integration(&reached) && integration(moved).is_some() {
        return Err(Unanswered::Refused(
            "a line stays within its integration".to_string(),
        ));
    }
    draft.pin();
    if let Some(section) = held.section {
        if end == End::From {
            draft.places.draw_from(&section, &from);
        } else {
            route(draft, &section, &reached)?;
        }
        return Ok(Left::selected(&[section]));
    }
    unjoin(draft, &held)?;
    Ok(Left::selected(&[connect(draft, &from, &reached)?]))
}

/// Take away what the line `line` writes.
pub(super) fn unjoin(draft: &mut Draft<'_>, line: &Line) -> Result<(), Unanswered> {
    let [from, to] = line.ends.map(|at| draft.scene.parts[at].path.clone());
    if let Some(section) = &line.section {
        return draft.edit(&[gone(section)]);
    }
    let edit = match line.writes {
        Some(Join::One { holder, key }) => {
            // A Location's Party may be written on its binding.
            let (holder, _) = held(holder, &from, &to);
            let sections = draft.drawn(holder).map_or(&[][..], |part| &part.sections);
            let writes = sections.iter().find(|section| {
                let entry = draft.design.entry(section);
                entry.is_some_and(|entry| entry.value(&[key]).is_some())
            });
            writes.map(|section| json!({ "remove": { "section": section, "key": [key] } }))
        }
        Some(Join::Many { holder, key }) => {
            let (holder, named) = held(holder, &from, &to);
            let mut every = listed(draft, holder, key);
            every.retain(|known| known != name(named));
            Some(write(holder, &[key], &array(&every)))
        }
        _ => None,
    };
    let edit = edit.ok_or_else(|| {
        Unanswered::Refused(format!(
            "'{}' is changed in the properties of the part that says it",
            line.name
        ))
    })?;
    draft.edit(&[edit])
}

pub(super) fn gone(section: &[String]) -> Value {
    json!({ "remove-entry": { "section": section, "references": true } })
}
