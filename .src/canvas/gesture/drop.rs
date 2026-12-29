//! What a tool makes where it is let go: the part at once, under a free
//! name typed over in place, joined to the part that took it. Where nothing
//! takes it the part stands alone, and what it lacks is marked on it.

use serde_json::{Value, json};

use super::draft::Draft;
use super::{Left, Point, connect};
use crate::canvas::arrange::COLUMN;
use crate::canvas::design::{
    ADDRESS, BINDINGS, INTEGRATIONS, SEND_LOCATIONS, free_name, path, quoted,
};
use crate::canvas::join::{
    INTEGRATION, NODE, RECEIVE_LOCATION, RECEIVE_PORT, SEND_LOCATION, SEND_PORT, WORK_PROCESS,
    join, joined,
};
use crate::canvas::toolbox::{Tool, unit_kind};
use crate::designer::Unanswered;

/// Where a new part goes: beside the part that took it, or at a point.
struct Spot {
    /// The part that took it.
    on: Option<Vec<String>>,
    on_kind: String,
    at: (f64, f64),
}

pub(super) fn dropped(
    draft: &mut Draft<'_>,
    tool: &Tool,
    on: Option<&str>,
    [x, y]: Point,
) -> Result<Left, Unanswered> {
    let mut spot = Spot {
        on: None,
        on_kind: String::new(),
        at: (x, y),
    };
    if let Some(on) = on {
        let part = draft.part(on)?;
        spot = Spot {
            on: Some(part.path.clone()),
            on_kind: part.kind.clone(),
            at: (part.x, part.y),
        };
    }
    draft.pin();
    match tool {
        Tool::Kind(kind) => {
            let title = draft.design.view(kind).map(|view| view.title.clone());
            let title = title.ok_or_else(|| unknown(kind))?;
            let title = if kind == INTEGRATION {
                "Integration".to_string()
            } else {
                title
            };
            let made = part(draft, kind, &title, &spot, &[])?;
            Ok(Left::naming(&made))
        }
        Tool::Transport(scheme) => transport(draft, scheme, &spot),
        Tool::Contract(name) => {
            let taking = spot.on.clone();
            let taking =
                taking.filter(|_| [RECEIVE_PORT, RECEIVE_LOCATION].contains(&&*spot.on_kind));
            if let Some(on) = taking {
                draft.edit(&[connect::write(&on, &["contract"], &quoted(name))])?;
                return Ok(Left::selected(&[on]));
            }
            let given = [("contract", quoted(name))];
            let made = part(draft, RECEIVE_PORT, "Receive Port", &spot, &given)?;
            Ok(Left::naming(&made))
        }
        Tool::Unit { module, unit } => {
            let kind = unit_kind(&draft.design, module, unit).ok_or_else(|| unknown(unit))?;
            let given = [("module", quoted(module)), ("unit", quoted(unit))];
            let made = part(draft, &kind, unit, &spot, &given)?;
            Ok(Left::naming(&made))
        }
        Tool::Process(section) => {
            if draft.drawn(section).is_none() {
                return Err(unknown(section.last().map_or("", String::as_str)));
            }
            let publishes = [RECEIVE_PORT, WORK_PROCESS].contains(&&*spot.on_kind);
            if let Some(on) = spot.on.filter(|_| publishes) {
                let made = connect::connect(draft, &on, section)?;
                return Ok(Left::selected(&[made]));
            }
            draft.places.put(section, (x, y));
            Ok(Left::selected(std::slice::from_ref(section)))
        }
    }
}

fn unknown(what: &str) -> Unanswered {
    Unanswered::Refused(format!("the design knows no '{what}'"))
}

/// Make a part of `kind` named after `base`, with the values `given`, at
/// `spot`, and join it to the part that took it.
fn part(
    draft: &mut Draft<'_>,
    kind: &str,
    base: &str,
    spot: &Spot,
    given: &[(&str, String)],
) -> Result<Vec<String>, Unanswered> {
    let name = free_name(base, &draft.design.taken(kind));
    let list = list(draft, kind, spot)?;
    let made: Vec<String> = [list.as_slice(), std::slice::from_ref(&name)].concat();
    let values: Vec<Value> = given
        .iter()
        .map(|(key, value)| json!({ "key": [key], "value": value }))
        .collect();
    draft.edit(&[if kind == NODE {
        json!({ "add-node": { "name": name } })
    } else {
        json!({ "add-entry": { "section": list, "name": name, "values": values } })
    }])?;

    let on = spot.on.as_ref().filter(|_| joined(&spot.on_kind, kind));
    let (x, y) = spot.at;
    let beside = match on {
        Some(_) if join(&spot.on_kind, kind).is_some() => (x + COLUMN, y),
        Some(_) => (x - COLUMN, y),
        // Let go over a part that does not take it: beside that part.
        None if spot.on.is_some() => (x, y + crate::canvas::arrange::ROW),
        None => (x, y),
    };
    draft.stand(&made, beside);
    if let Some(on) = on {
        connect::connect(draft, on, &made)?;
    }
    Ok(made)
}

/// The list a new part of `kind` goes into: of the integration it was let go
/// in, one begun where the design has none, or the cluster's own.
fn list(draft: &mut Draft<'_>, kind: &str, spot: &Spot) -> Result<Vec<String>, Unanswered> {
    if kind == INTEGRATION {
        return Ok(path(&[INTEGRATIONS]));
    }
    if kind == NODE {
        return Ok(path(&["nodes"]));
    }
    let designed = draft
        .design
        .view(kind)
        .is_some_and(|view| view.starts_section);
    if designed && draft.design.integrations().next().is_none() {
        let name = "Integration";
        draft.edit(&[json!({ "add-entry": { "section": [INTEGRATIONS], "name": name } })])?;
    }
    let within = integration_at(draft, spot);
    let places = draft.design.view(kind).map_or(&[][..], |view| &view.places);
    let of = |found: &dyn Fn(&[String]) -> bool| {
        let mut lists = places.iter().map(|place| &place.section);
        lists.find(|section| found(section)).cloned()
    };
    of(&|section| {
        matches!(section, [list, held, _] if list == INTEGRATIONS && Some(held) == within.as_ref())
    })
    .or_else(|| of(&|section| section.len() == 1))
    .ok_or_else(|| Unanswered::Refused(format!("the design has no place for a new {kind}")))
}

/// The integration `spot` is in: the part's that took it, else the one whose
/// frame it is in or nearest to.
pub(super) fn nearest(draft: &Draft<'_>, (x, y): (f64, f64)) -> Option<String> {
    let away = |from: f64, length: f64, at: f64| (from - at).max(at - from - length).max(0.0);
    draft
        .scene
        .frames
        .iter()
        .filter(|frame| frame.section.is_some())
        .map(|frame| {
            let across = away(frame.x, frame.width, x);
            (across.hypot(away(frame.y, frame.height, y)), frame)
        })
        .min_by(|(one, _), (other, _)| one.total_cmp(other))
        .map(|(_, frame)| frame.name.clone())
}

fn integration_at(draft: &Draft<'_>, spot: &Spot) -> Option<String> {
    let on = spot.on.as_ref().and_then(|on| draft.drawn(on));
    on.and_then(|part| part.integration.clone())
        .or_else(|| nearest(draft, spot.at))
        .or_else(|| {
            draft
                .design
                .integrations()
                .next()
                .map(|one| one.name.clone())
        })
}

/// A Location over the transport of `scheme`: at the Port it was let go on;
/// a Location it was let go on takes the transport itself; and elsewhere a
/// Port is made with it, receiving in the left half of its integration.
fn transport(draft: &mut Draft<'_>, scheme: &str, spot: &Spot) -> Result<Left, Unanswered> {
    let address = quoted(&format!("{scheme}://"));
    match (&spot.on, spot.on_kind.as_str()) {
        (Some(on), RECEIVE_LOCATION | SEND_LOCATION) => {
            readdress(draft, on, |held| {
                let place = held.split_once("://").map_or(held, |(_, place)| place);
                format!("{scheme}://{place}")
            })?;
            return Ok(Left::selected(std::slice::from_ref(on)));
        }
        (Some(_), RECEIVE_PORT) => {
            let made = part(draft, RECEIVE_LOCATION, "Receive Location", spot, &[])?;
            bind(draft, &made, &address)?;
            return Ok(Left::naming(&made));
        }
        (Some(_), SEND_PORT) => {
            let given = [(ADDRESS, address)];
            let made = part(draft, SEND_LOCATION, "Send Location", spot, &given)?;
            return Ok(Left::naming(&made));
        }
        _ => {}
    }
    let held = nearest(draft, spot.at);
    let mut frames = draft.scene.frames.iter();
    let receives = frames
        .find(|frame| Some(&frame.name) == held.as_ref())
        .is_none_or(|frame| spot.at.0 < frame.x + frame.width / 2.0);
    let (kind, title) = if receives {
        (RECEIVE_PORT, "Receive Port")
    } else {
        (SEND_PORT, "Send Port")
    };
    let port = part(draft, kind, title, spot, &[])?;
    let at = Spot {
        at: draft.places.of(&port).unwrap_or(spot.at),
        on: Some(port.clone()),
        on_kind: kind.to_string(),
    };
    transport(draft, scheme, &at)?;
    Ok(Left::naming(&port))
}

/// Give the designed Location or Port at `location` the address `address`, in
/// TOML, in its integration's binding, begun where there is none.
fn bind(draft: &mut Draft<'_>, location: &[String], address: &str) -> Result<(), Unanswered> {
    let list = binding(draft, location, &location[2])?;
    let name = location.last();
    let values = json!([{ "key": [ADDRESS], "value": address }]);
    draft.edit(&[json!({ "add-entry": { "section": list, "name": name, "values": values } })])
}

/// The list `list` of the binding of the integration `part` is designed in.
pub(super) fn binding(
    draft: &mut Draft<'_>,
    part: &[String],
    list: &str,
) -> Result<Vec<String>, Unanswered> {
    let integration = part.get(1).cloned().unwrap_or_default();
    let mut routes = draft.design.entries(INTEGRATION).iter();
    let held = routes
        .find(|entry| {
            matches!(&entry.section[..], [.., bindings, name]
                if bindings == BINDINGS && *name == integration)
        })
        .map(|entry| entry.section.clone());
    let mut held = if let Some(held) = held {
        held
    } else {
        let begun = json!({ "add-entry": { "section": [BINDINGS], "name": integration } });
        draft.edit(&[begun])?;
        path(&[BINDINGS, &integration])
    };
    held.push(list.to_string());
    Ok(held)
}

/// Give the Location at `location` the address `new` makes of the one it
/// has, where it is written or where it belongs.
pub(super) fn readdress(
    draft: &mut Draft<'_>,
    location: &[String],
    new: impl Fn(&str) -> String,
) -> Result<(), Unanswered> {
    let sections = draft
        .drawn(location)
        .map_or_else(Vec::new, |part| part.sections.clone());
    let held = sections.iter().find_map(|section| {
        let address = draft.design.entry(section)?.text(&[ADDRESS])?;
        Some((section, address))
    });
    if let Some((section, address)) = held {
        let address = quoted(&new(&address));
        return draft.edit(&[connect::write(section, &[ADDRESS], &address)]);
    }
    let address = quoted(&new(""));
    // Every table but a design's own holds an address.
    let bound = sections
        .iter()
        .find(|section| section.first().is_none_or(|list| list != INTEGRATIONS));
    if let Some(section) = bound {
        return draft.edit(&[connect::write(section, &[ADDRESS], &address)]);
    }
    if let [list, _, _, _] = location
        && list == INTEGRATIONS
    {
        return bind(draft, location, &address);
    }
    let values = json!([{ "key": [ADDRESS], "value": address }]);
    let name = location.last();
    draft.edit(&[json!({ "add-entry": {
        "section": [SEND_LOCATIONS], "name": name, "values": values } })])
}
