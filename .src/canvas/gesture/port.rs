//! What a port of a Work Process writes: the Subscriptions it holds
//! (`canvas::port`), through the same joins as a line drawn on the canvas.

use serde_json::{Value, json};

use super::Left;
use super::change::table;
use super::connect::{self, kind, name, write};
use super::draft::Draft;
use crate::canvas::design::{INTEGRATIONS, SUBSCRIPTIONS, path, quoted};
use crate::canvas::join::{SUBSCRIPTION, WORK_PROCESS};
use crate::canvas::line::subscription;
use crate::canvas::port::Side;
use crate::designer::Unanswered;

/// On the `side` of the Work Process `process`: the Subscriptions `held` led
/// to `end`, or a new one where none is given, left for later where no end
/// is chosen. Those of no known source given with no end on the right are
/// said to take what the Work Process publishes.
pub(super) fn port(
    draft: &mut Draft<'_>,
    process: &str,
    side: Side,
    held: &[String],
    end: Option<&str>,
) -> Result<Left, Unanswered> {
    let part = draft.part(process)?;
    if part.kind != WORK_PROCESS {
        return Err(Unanswered::Refused(format!(
            "'{}' is no Work Process, which is what has ports",
            part.name
        )));
    }
    let process = part.path.clone();
    let end = end.map(|end| draft.part(end).cloned()).transpose()?;
    if let Some(end) = &end
        && !(side.takes(&end.kind) && end.path.get(1) == process.get(1))
    {
        let words = match side {
            Side::Receives => "receives nothing from",
            Side::Publishes => "publishes nothing to",
        };
        return Err(Unanswered::Refused(format!(
            "'{}' {words} '{}'",
            name(&process),
            end.name
        )));
    }
    let sections = held
        .iter()
        .map(|id| table(draft, id))
        .collect::<Result<Vec<_>, _>>()?;
    if let Some(other) = sections.iter().find(|at| kind(draft, at) != SUBSCRIPTION) {
        return Err(Unanswered::Refused(format!(
            "'{}' is no Subscription, which is what a port holds",
            name(other)
        )));
    }
    draft.pin();
    if sections.is_empty() {
        let made = match (&end, side) {
            (Some(end), Side::Receives) => connect::connect(draft, &end.path, &process)?,
            (Some(end), Side::Publishes) => connect::connect(draft, &process, &end.path)?,
            (None, _) => begin(draft, &process, side)?,
        };
        return Ok(Left::selected(&[made]));
    }
    for section in &sections {
        match (&end, side) {
            (Some(end), Side::Receives) => draft.places.draw_from(section, &end.path),
            (Some(end), Side::Publishes) => connect::route(draft, section, &end.path)?,
            (None, Side::Publishes) => {
                draft.places.draw_from(section, &process);
                continue;
            }
            (None, Side::Receives) => {
                return Err(Unanswered::Refused(
                    "choose what the port receives from".to_string(),
                ));
            }
        }
        asking(draft, section)?;
    }
    Ok(Left::selected(&sections))
}

/// A port left for later: a Subscription that says only the end at the Work
/// Process.
fn begin(draft: &mut Draft<'_>, process: &[String], side: Side) -> Result<Vec<String>, Unanswered> {
    let integration = process.get(1).cloned().unwrap_or_default();
    let base = match side {
        Side::Receives => format!("To {}", name(process)),
        Side::Publishes => format!("From {}", name(process)),
    };
    let id = connect::unused(draft, &integration, &base);
    let list = path(&[INTEGRATIONS, &integration, SUBSCRIPTIONS]);
    let section = subscription(&integration, &id);
    let none: [Value; 0] = [];
    draft.edit(&[json!({ "add-entry": { "section": list, "name": id, "values": none } })])?;
    match side {
        Side::Receives => connect::route(draft, &section, process)?,
        Side::Publishes => draft.places.draw_from(&section, process),
    }
    Ok(section)
}

/// Give the Subscription at `section` a filter where it has none: an end
/// chosen makes it whole, and it takes every Message until it says which.
fn asking(draft: &mut Draft<'_>, section: &[String]) -> Result<(), Unanswered> {
    let integration = section.get(1).map_or("", String::as_str);
    let unasked = draft.design.routes(integration).is_some_and(|routes| {
        let mut nodes = routes.nodes.iter();
        nodes.any(|node| {
            node.kind == SUBSCRIPTION && node.name == name(section) && node.summary.is_none()
        })
    });
    if unasked {
        draft.edit(&[write(section, &["filter"], &quoted("true"))])?;
    }
    Ok(())
}
