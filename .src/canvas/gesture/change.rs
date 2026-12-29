//! What changes the parts there are: moved, renamed, taken away, given a
//! value.

use abi::operate::design::FILTER_TEXT_ENTRYPOINT;
use serde_json::{Value, json};

use super::connect::{gone, kind, name, unjoin, write};
use super::draft::Draft;
use super::{Left, Moved};
use crate::canvas::design::{SEND_LOCATIONS, array, plain, quoted};
use crate::canvas::join::{PUBLICATION, SEND_LOCATION, SEND_PORT, SUBSCRIPTION, WORK_PROCESS};
use crate::canvas::line::Line;
use crate::canvas::nodes::Running;
use crate::canvas::part::id_of;
use crate::designer::{Unanswered, ask};

/// The Work Process drawn as `id` is the one designed in `file`.
pub(super) fn draw(draft: &mut Draft<'_>, id: &str, file: &str) -> Result<Left, Unanswered> {
    let part = draft.part(id)?;
    if part.kind != WORK_PROCESS {
        return Err(Unanswered::Refused(format!(
            "'{}' is no Work Process, which is what a drawing is of",
            part.name
        )));
    }
    // Beside the design or beneath it: the two are moved together.
    let beneath = !file.is_empty()
        && file
            .split('/')
            .all(|step| !["", ".", ".."].contains(&step) && !step.contains(['\\', ':']));
    if !beneath {
        return Err(Unanswered::Refused(format!(
            "'{file}' is not beside the design or in a folder beneath it"
        )));
    }
    let process = part.path.clone();
    draft.places.draw_in(&process, file);
    Ok(Left::selected(&[process]))
}

/// The parts drawn as `ids` run on the node `to` instead of the node each is
/// drawn on; on none where `to` is.
pub(super) fn run(
    draft: &mut Draft<'_>,
    ids: &[String],
    to: Option<&str>,
) -> Result<Left, Unanswered> {
    let mut selected = Vec::with_capacity(ids.len());
    let mut edits = Vec::with_capacity(ids.len());
    for id in ids {
        let section = draft.part(id)?.path.clone();
        let from = Running::read(id).and_then(|running| running.node);
        if from.as_deref() != to {
            edits.push(json!({ "run": { "section": section, "from": from, "to": to } }));
        }
        let node = to.map(str::to_string);
        selected.push(Running { section, node }.id());
    }
    draft.edit(&edits)?;
    Ok(Left {
        selected,
        ..Left::default()
    })
}

pub(super) fn moved(draft: &mut Draft<'_>, parts: &[Moved]) -> Result<Left, Unanswered> {
    draft.pin();
    let mut selected = Vec::with_capacity(parts.len());
    for moved in parts {
        let part = draft.part(&moved.id)?.clone();
        draft.places.keep(&part, (moved.x, moved.y));
        selected.push(moved.id.clone());
    }
    Ok(Left {
        selected,
        ..Left::default()
    })
}

/// The table named on the canvas as `id`: a part's, a Subscription's or an
/// integration's.
pub(super) fn table(draft: &Draft<'_>, id: &str) -> Result<Vec<String>, Unanswered> {
    let line = draft.scene.lines.iter().find(|line| line.id == id);
    let frames = draft.scene.frames.iter();
    let section = line.and_then(|line| line.section.clone()).or_else(|| {
        frames
            .filter_map(|one| one.section.clone())
            .find(|at| id_of(at) == id)
    });
    match section {
        Some(section) => Ok(section),
        None => Ok(draft.part(id)?.path.clone()),
    }
}

/// Every Send Port of the design naming the Send Location `location`, with
/// the names it lists.
fn senders(draft: &Draft<'_>, location: &str) -> Vec<(Vec<String>, Vec<String>)> {
    let ports = draft.design.entries(SEND_PORT).iter();
    ports
        .map(|port| (port.section.clone(), port.names(SEND_LOCATIONS)))
        .filter(|(_, names)| names.iter().any(|name| name == location))
        .collect()
}

pub(super) fn rename(draft: &mut Draft<'_>, id: &str, new: &str) -> Result<Left, Unanswered> {
    let old = table(draft, id)?;
    let mut renamed = old.clone();
    if let Some(last) = renamed.last_mut() {
        *last = new.to_string();
    }
    if old == renamed {
        return Ok(Left::selected(&[old]));
    }
    if new.is_empty() {
        return Err(Unanswered::Refused("a name cannot be empty".to_string()));
    }
    let of = kind(draft, &old);
    if of == PUBLICATION {
        return Err(Unanswered::Refused(
            "Published Messages is no table of the design".to_string(),
        ));
    }
    let rename = |section: &[String]| json!({ "rename": { "section": section, "name": new } });
    let edits = if of == SEND_LOCATION {
        if draft.drawn(&renamed).is_some() {
            return Err(Unanswered::Refused(format!(
                "there is already a Send Location '{new}'"
            )));
        }
        let declared = draft.part(id)?.sections.iter().map(|at| rename(at));
        let was = name(&old);
        let listed = senders(draft, was).into_iter().map(|(port, mut names)| {
            for one in names.iter_mut().filter(|one| *one == was) {
                *one = new.to_string();
            }
            write(&port, &[SEND_LOCATIONS], &array(&names))
        });
        declared.chain(listed).collect()
    } else {
        vec![rename(&old)]
    };
    draft.edit(&edits)?;
    draft.places.renamed(&old, &renamed);
    Ok(Left::selected(&[renamed]))
}

pub(super) fn delete(draft: &mut Draft<'_>, ids: &[String]) -> Result<Left, Unanswered> {
    draft.pin();
    // The lines first: a part takes the lines it holds with it.
    let lines: Vec<Line> = draft
        .scene
        .lines
        .iter()
        .filter(|line| ids.contains(&line.id))
        .cloned()
        .collect();
    for line in &lines {
        unjoin(draft, line)?;
    }
    for id in ids
        .iter()
        .filter(|id| !lines.iter().any(|line| line.id == **id))
    {
        let at = table(draft, id)?;
        if kind(draft, &at) == SEND_LOCATION {
            let was = name(&at);
            let mut edits: Vec<Value> = senders(draft, was)
                .into_iter()
                .map(|(port, mut names)| {
                    names.retain(|name| name != was);
                    write(&port, &[SEND_LOCATIONS], &array(&names))
                })
                .collect();
            edits.extend(draft.part(id)?.sections.iter().map(|at| gone(at)));
            draft.edit(&edits)?;
        } else if kind(draft, &at) == PUBLICATION {
            return Err(Unanswered::Refused(
                "Published Messages goes when no Subscription is drawn from it".to_string(),
            ));
        } else if draft.design.entry(&at).is_some() || kind(draft, &at) == SUBSCRIPTION {
            draft.edit(&[gone(&at)])?;
        }
    }
    Ok(Left::default())
}

/// Write what was typed at `key`: text as text, names between commas as a
/// list, and any other kind as TOML says it. Nothing typed takes the key
/// away.
pub(super) fn set(
    draft: &mut Draft<'_>,
    section: &[String],
    key: &[String],
    kind: &str,
    value: &str,
) -> Result<Left, Unanswered> {
    let selected = draft
        .scene
        .parts
        .iter()
        .find(|part| part.sections.iter().any(|at| at == section))
        .map_or_else(|| section.to_vec(), |part| part.path.clone());
    let said = value.trim();
    let edit = if said.is_empty() {
        json!({ "remove": { "section": section, "key": key } })
    } else {
        let value = written(kind, said);
        json!({ "set": { "section": section, "key": key, "value": value } })
    };
    draft.edit(&[edit])?;
    Ok(Left::selected(&[selected]))
}

/// What was typed for a value of `kind`, in TOML.
fn written(kind: &str, said: &str) -> String {
    match kind {
        "array" if !said.starts_with('[') => {
            let names: Vec<String> = said
                .split(',')
                .map(|name| name.trim().to_string())
                .filter(|name| !name.is_empty())
                .collect();
            array(&names)
        }
        "integer" | "float" | "boolean" | "table" | "list" | "free" | "variant" | "array" => {
            said.to_string()
        }
        // Text typed with its quotes is that text.
        "any" if said.parse::<toml::Value>().is_ok() => said.to_string(),
        _ => quoted(&plain(said).unwrap_or_else(|| said.to_string())),
    }
}

pub(super) fn filter(
    draft: &mut Draft<'_>,
    line: &str,
    filter: &Value,
) -> Result<Left, Unanswered> {
    let section = table(draft, line)?;
    filtered(draft, &section, filter)?;
    Ok(Left::selected(&[section]))
}

/// Give the Subscription at `section` the filter the rows and groups say.
pub(super) fn filtered(
    draft: &mut Draft<'_>,
    section: &[String],
    filter: &Value,
) -> Result<(), Unanswered> {
    let text = ask(
        draft.runtime,
        FILTER_TEXT_ENTRYPOINT,
        &filter.to_string(),
        "",
    )?;
    draft.edit(&[write(section, &["filter"], &quoted(&text))])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_typed_is_written_as_its_kind_and_never_breaks_out_of_it() {
        assert_eq!(written("text", "a \"b\" ]"), quoted("a \"b\" ]"));
        assert_eq!(written("address", "\"file:///in\""), "\"file:///in\"");
        assert_eq!(written("integer", "4"), "4");
        assert_eq!(written("array", "One, Two ,,"), "[\"One\", \"Two\"]");
        let roles = written("roles", "receiving, sending");
        assert_eq!(
            roles, "\"receiving, sending\"",
            "a node's roles are one text"
        );
        assert_eq!(written("any", "true"), "true");
        assert_eq!(written("any", "words"), "\"words\"");
        let hostile = "x\"\n[service]\nname = \"y";
        assert_eq!(plain(&written("text", hostile)).as_deref(), Some(hostile));
    }
}
