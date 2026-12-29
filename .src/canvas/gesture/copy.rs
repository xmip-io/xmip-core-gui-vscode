//! Copy and paste: the tables of the parts as text on the clipboard, and
//! made again under free names, what the copied parts named among
//! themselves naming the new ones.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::draft::Draft;
use super::{Left, Point, change, connect, drop};
use crate::canvas::design::{Entry, Field, INTEGRATIONS, array, free_name, listed, plain, quoted};
use crate::canvas::join::{NODE, PUBLICATION, SEND_LOCATION, SUBSCRIPTION, named_at};
use crate::canvas::line::Relation;
use crate::canvas::nodes::Running;
use crate::designer::Unanswered;

/// What the clipboard holds.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Clip {
    xmip_parts: Vec<Copied>,
    subscriptions: Vec<Routed>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Copied {
    kind: String,
    /// The list it stood in, within its integration or in the cluster.
    list: String,
    name: String,
    x: f64,
    y: f64,
    values: Vec<Value>,
    /// What bound it: the list and the values.
    #[serde(default)]
    bound: Option<(String, Vec<Value>)>,
}

/// A Subscription between two copied parts, by their places in the copy.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Routed {
    from: usize,
    to: usize,
    filter: Option<Value>,
}

/// The values of `entry` but for what names it.
fn values(entry: &Entry) -> Vec<Value> {
    let named = |field: &&Field| !matches!(&field.key[..], [key] if key == "name" || key == "id");
    entry
        .fields
        .iter()
        .filter(named)
        .map(|field| json!({ "key": field.key, "value": field.value }))
        .collect()
}

pub(super) fn copied(draft: &Draft<'_>, ids: &[String]) -> Result<Left, Unanswered> {
    let mut clip = Clip {
        xmip_parts: Vec::new(),
        subscriptions: Vec::new(),
    };
    let mut kept = Vec::new();
    let on_nodes: Vec<Vec<String>> = ids
        .iter()
        .filter_map(|id| Running::read(id))
        .map(|running| running.section)
        .collect();
    for (at, part) in draft.scene.parts.iter().enumerate() {
        let alone = [NODE, PUBLICATION, SUBSCRIPTION].contains(&part.kind.as_str());
        // A Party drawn on both sides is copied once.
        let copied = |one: &usize| draft.scene.parts[*one].path == part.path;
        if !ids.contains(&part.id) && !on_nodes.contains(&part.path)
            || alone
            || kept.iter().any(copied)
        {
            continue;
        }
        let mut entries = part
            .sections
            .iter()
            .filter_map(|section| draft.design.entry(section));
        let own = entries.next().map_or_else(Vec::new, values);
        let bound = entries.next().and_then(|entry| {
            let list = entry.section.iter().rev().nth(1)?;
            Some((list.clone(), values(entry)))
        });
        kept.push(at);
        clip.xmip_parts.push(Copied {
            kind: part.kind.clone(),
            list: part.path.iter().rev().nth(1).cloned().unwrap_or_default(),
            name: part.name.clone(),
            x: part.x,
            y: part.y,
            values: own,
            bound: bound.filter(|_| part.kind != SEND_LOCATION),
        });
    }
    if kept.is_empty() {
        return Err(Unanswered::Refused(
            "select what to copy: parts of the design, not a node or an integration".to_string(),
        ));
    }
    for line in &draft.scene.lines {
        let ends = line.ends.map(|end| kept.iter().position(|at| *at == end));
        if let ([Some(from), Some(to)], Relation::Subscription) = (ends, line.relation) {
            clip.subscriptions.push(Routed {
                from,
                to,
                filter: line.filter.clone(),
            });
        }
    }
    let selected = kept.iter().map(|at| draft.scene.parts[*at].id.clone());
    Ok(Left {
        selected: selected.collect(),
        naming: None,
        clip: Some(json!(clip).to_string()),
    })
}

pub(super) fn pasted(draft: &mut Draft<'_>, clip: &str, at: Point) -> Result<Left, Unanswered> {
    let clip: Clip = serde_json::from_str(clip).map_err(|error| {
        Unanswered::Refused(format!("the clipboard holds no parts of a design: {error}"))
    })?;
    draft.pin();
    let left = clip
        .xmip_parts
        .iter()
        .map(|part| part.x)
        .fold(f64::INFINITY, f64::min);
    let top = clip
        .xmip_parts
        .iter()
        .map(|part| part.y)
        .fold(f64::INFINITY, f64::min);

    // Every new name first, so that one may name another made after it.
    let mut names: BTreeMap<(&str, &str), String> = BTreeMap::new();
    let mut fresh = Vec::with_capacity(clip.xmip_parts.len());
    for part in &clip.xmip_parts {
        let mut taken = draft.design.taken(&part.kind);
        taken.extend(names.values().map(String::as_str));
        let name = free_name(&part.name, &taken);
        names.insert((&part.kind, &part.name), name.clone());
        fresh.push(name);
    }

    let mut made = Vec::with_capacity(fresh.len());
    for (part, name) in clip.xmip_parts.iter().zip(&fresh) {
        let list = draft
            .design
            .view(&part.kind)
            .map_or(&[][..], |view| &view.places)
            .iter()
            .map(|place| &place.section)
            .filter(|section| section.last() == Some(&part.list));
        let within = drop::nearest(draft, (at[0], at[1]));
        let list = list
            .min_by_key(|section| match &section[..] {
                [list, held, _] if list == INTEGRATIONS && Some(held) == within.as_ref() => 0,
                [_] => 1,
                _ => 2,
            })
            .cloned()
            .ok_or_else(|| {
                Unanswered::Refused(format!("the design has no place for '{}'", part.name))
            })?;
        let section = [list.as_slice(), std::slice::from_ref(name)].concat();
        let values = renamed(&part.values, &names);
        draft.edit(&[json!({ "add-entry": {
            "section": list, "name": name, "values": values } })])?;
        if let Some((list, values)) = &part.bound
            && section.len() == 4
        {
            let list = drop::binding(draft, &section, list)?;
            let values = renamed(values, &names);
            draft.edit(&[json!({ "add-entry": {
                "section": list, "name": name, "values": values } })])?;
        }
        draft.stand(&section, (part.x - left + at[0], part.y - top + at[1]));
        made.push(section);
    }
    for one in &clip.subscriptions {
        let (Some(from), Some(to)) = (made.get(one.from), made.get(one.to)) else {
            continue;
        };
        let section = connect::connect(draft, from, to)?;
        if let Some(filter) = &one.filter {
            change::filtered(draft, &section, filter)?;
        }
    }
    Ok(match &made[..] {
        [one] => Left::naming(one),
        _ => Left::selected(&made),
    })
}

/// `values`, each name of a copied part the new one's.
fn renamed(values: &[Value], names: &BTreeMap<(&str, &str), String>) -> Vec<Value> {
    let new = |key: &str, name: &str| {
        named_at(key)
            .and_then(|kind| names.get(&(kind, name)))
            .cloned()
            .unwrap_or_else(|| name.to_string())
    };
    values
        .iter()
        .map(|given| {
            let (Some(key), Some(value)) = (given["key"][0].as_str(), given["value"].as_str())
            else {
                return given.clone();
            };
            let value = if named_at(key).is_none() {
                value.to_string()
            } else if let Some(name) = plain(value) {
                quoted(&new(key, &name))
            } else if let held @ [_, ..] = &listed(value)[..] {
                let held: Vec<String> = held.iter().map(|name| new(key, name)).collect();
                array(&held)
            } else {
                // No name and no list of them: the runtime reads it, or refuses.
                value.to_string()
            };
            json!({ "key": given["key"], "value": value })
        })
        .collect()
}
