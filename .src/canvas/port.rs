//! The ports of a Work Process. A port is a container of Subscriptions: on
//! the left those that lead to it, one port for each part that publishes to
//! it; on the right those that take what it publishes, one for each part
//! they lead to. Nothing is kept of a port itself: each is read from the
//! Subscriptions of `cluster.xmip`, so one between two Work Processes is the
//! same Subscription on the right of the first and the left of the second.
//! A port left for later is a Subscription not finished yet, which the
//! runtime does not let be published.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::Scene;
use super::design::{Design, RouteNode};
use super::join::{self, Join, PUBLICATION, SUBSCRIPTION, WORK_PROCESS};
use super::line;
use super::part::{self, Part, id_of};
use super::places::Places;
use super::technology::Technologies;
use crate::designer::Unanswered;

/// The side of the drawing a port stands on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Side {
    /// The left: what the Work Process receives.
    Receives,
    /// The right: what it publishes.
    Publishes,
}

impl Side {
    /// Whether a part of `kind` may be at the other end of a port here.
    pub(crate) fn takes(self, kind: &str) -> bool {
        let written = match self {
            Self::Receives if kind == PUBLICATION => None,
            Self::Receives => join::join(kind, WORK_PROCESS),
            Self::Publishes => join::join(WORK_PROCESS, kind),
        };
        written == Some(Join::Subscribe)
    }
}

/// The Work Process asked of: a part, or the one a drawing is of.
#[derive(Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Asked {
    id: Option<String>,
    /// The drawing, from the design's folder.
    file: Option<String>,
    /// The process it draws, which is the unit a Work Process runs.
    process: Option<String>,
}

/// A part at the other end of a port.
#[derive(Clone, Debug, Serialize)]
struct End {
    id: String,
    name: String,
    title: String,
}

/// One Subscription in a port.
#[derive(Debug, Serialize)]
struct Held {
    id: String,
    name: String,
    section: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    filter: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    summary: Option<String>,
    /// What is still open in it.
    #[serde(skip_serializing_if = "Option::is_none")]
    open: Option<String>,
}

#[derive(Debug, Serialize)]
struct Port {
    /// What a person calls it: the part at its other end.
    name: String,
    title: String,
    /// The part at its other end; none while none is chosen.
    #[serde(skip_serializing_if = "Option::is_none")]
    end: Option<String>,
    /// What is still open in the port itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    open: Option<String>,
    subscriptions: Vec<Held>,
}

/// The parts that may be chosen for a port, side by side.
#[derive(Debug, Serialize)]
struct Offers {
    receives: Vec<End>,
    publishes: Vec<End>,
}

#[derive(Debug, Serialize)]
pub(crate) struct Ports {
    process: End,
    /// Every Work Process the drawing asked of is of, where they are more
    /// than one.
    drawn: Vec<End>,
    receives: Vec<Port>,
    publishes: Vec<Port>,
    /// The Subscriptions no part is said to publish to, each a port by where
    /// it leads.
    unassigned: Vec<Port>,
    offers: Offers,
    /// The words of a filter's condition.
    operators: Value,
    kinds: Value,
}

/// A Subscription as the design writes it: its table, the part it leads to,
/// and what stands in the way of that.
struct Written<'d> {
    section: &'d [String],
    to: Option<&'d Part>,
    /// The name it leads to, where the design holds none of it.
    lost: Option<String>,
}

impl End {
    fn of(part: &Part) -> Self {
        Self {
            id: part.id.clone(),
            name: part.name.clone(),
            title: part.title.clone(),
        }
    }
}

/// The ports of the Work Process asked of; none where the design has none
/// that the drawing is of.
///
/// # Errors
/// The places do not read.
pub(crate) fn ports(
    design: &Design,
    technologies: &Technologies,
    places: &str,
    asked: &Asked,
) -> Result<Option<Ports>, Unanswered> {
    let places = Places::read(places)?;
    let scene = Scene::draw(design, technologies, &places);
    let found = drawn(design, &scene.parts, asked);
    let Some(process) = found.first().copied() else {
        return Ok(None);
    };
    let Some(integration) = process.integration.as_deref() else {
        return Ok(None);
    };
    let routes = design.routes(integration);
    let mut ports = Ports {
        process: End::of(process),
        drawn: if found.len() > 1 {
            found.into_iter().map(End::of).collect()
        } else {
            Vec::new()
        },
        receives: Vec::new(),
        publishes: Vec::new(),
        unassigned: Vec::new(),
        offers: Offers {
            receives: offers(&scene.parts, process, Side::Receives),
            publishes: offers(&scene.parts, process, Side::Publishes),
        },
        operators: routes.map_or(Value::Null, |routes| routes.operators.clone()),
        kinds: routes.map_or(Value::Null, |routes| routes.kinds.clone()),
    };
    for one in written(design, &scene.parts, integration) {
        let node = routes.and_then(|routes| {
            let mut nodes = routes.nodes.iter();
            nodes.find(|node| node.kind == SUBSCRIPTION && Some(&node.name) == one.section.last())
        });
        let from = line::source(one.section, integration, &scene.parts, &places);
        let from = from.map(|at| &scene.parts[at]);
        let here = |part: Option<&Part>| part.is_some_and(|part| part.path == process.path);
        if here(one.to) {
            receives(&mut ports.receives, &one, node, from, &places);
        }
        if here(from) {
            leads(&mut ports.publishes, &one, node);
        }
        if from.is_none() && !here(one.to) {
            leads(&mut ports.unassigned, &one, node);
        }
    }
    Ok(Some(ports))
}

/// The Work Processes `asked` of: the part of its id, else each the drawing
/// is kept as of, else each running the unit it draws and drawn nowhere else.
fn drawn<'p>(design: &Design, parts: &'p [Part], asked: &Asked) -> Vec<&'p Part> {
    let processes = || parts.iter().filter(|part| part.kind == WORK_PROCESS);
    if let Some(id) = &asked.id {
        return processes().filter(|part| part.id == *id).collect();
    }
    let kept: Vec<&Part> = processes()
        .filter(|part| part.drawing.is_some() && part.drawing == asked.file)
        .collect();
    if !kept.is_empty() {
        return kept;
    }
    let runs = |part: &Part| {
        let mut sections = part.sections.iter();
        sections.find_map(|at| design.entry(at)?.text(&["unit"]))
    };
    processes()
        .filter(|part| part.drawing.is_none())
        .filter(|part| asked.process.is_some() && runs(part) == asked.process)
        .collect()
}

fn offers(parts: &[Part], process: &Part, side: Side) -> Vec<End> {
    let takes = |part: &&Part| {
        part.path != process.path
            && part.integration == process.integration
            && side.takes(&part.kind)
    };
    parts.iter().filter(takes).map(End::of).collect()
}

/// Every Subscription of `integration`, in the file's order.
fn written<'d>(design: &'d Design, parts: &'d [Part], integration: &str) -> Vec<Written<'d>> {
    let mut found: Vec<Written<'d>> = Vec::new();
    let routing = design.references.iter().filter(|one| one.routes());
    for one in routing.filter(|one| one.holder.get(1).is_some_and(|name| name == integration)) {
        let known = found.iter().position(|held| held.section == one.holder);
        let at = known.unwrap_or_else(|| {
            found.push(Written {
                section: &one.holder,
                to: None,
                lost: None,
            });
            found.len() - 1
        });
        let to = one.target.as_ref();
        let to = to.and_then(|target| parts.iter().find(|part| part.path == *target));
        if to.is_some() {
            found[at].to = to;
        } else if let Some(name) = &one.name {
            found[at].lost = Some(part::absent(&one.names, name));
        }
    }
    found
}

/// `one` as it stands in a port. `node` is the runtime's reading of it.
fn held(one: &Written<'_>, node: Option<&RouteNode>) -> Held {
    let every = |filter: &Value| {
        filter["shape"] == "group" && filter["parts"].as_array().is_some_and(Vec::is_empty)
    };
    let open = node.and_then(|node| match (&node.filter, &node.summary) {
        (Some(filter), _) if every(filter) => {
            Some("It takes every Message published until its filter is set.")
        }
        (Some(_), _) => None,
        (None, Some(_)) => Some("Its filter does not read."),
        (None, None) => Some("It has no filter yet."),
    });
    Held {
        id: id_of(one.section),
        name: one.section.last().cloned().unwrap_or_default(),
        section: one.section.to_vec(),
        filter: node.and_then(|node| node.filter.clone()),
        summary: node.and_then(|node| node.summary.clone()),
        open: open.map(str::to_string),
    }
}

/// `one`, leading to the Work Process, in the port of the part it is `from`.
fn receives(
    ports: &mut Vec<Port>,
    one: &Written<'_>,
    node: Option<&RouteNode>,
    from: Option<&Part>,
    places: &Places,
) {
    let held = held(one, node);
    // Begun here and not chosen for: the only Receive Port is not meant yet.
    let unasked = node.is_some_and(|node| node.summary.is_none());
    let begun = unasked && places.source(one.section).is_none();
    if begun {
        let open = "Choose the Receive Port or Work Process it receives from.";
        ports.push(Port::unchosen(open.to_string(), held));
    } else if let Some(from) = from {
        Port::gather(ports, from, held);
    } else {
        let every = ports
            .iter_mut()
            .find(|port| port.end.is_none() && port.open.is_none());
        if let Some(port) = every {
            port.subscriptions.push(held);
        } else {
            ports.push(Port {
                name: "Published Messages".to_string(),
                title: "From no one part".to_string(),
                end: None,
                open: None,
                subscriptions: vec![held],
            });
        }
    }
}

/// `one` in the port of the part it leads to.
fn leads(ports: &mut Vec<Port>, one: &Written<'_>, node: Option<&RouteNode>) {
    let held = held(one, node);
    if let Some(to) = one.to {
        return Port::gather(ports, to, held);
    }
    let open = one.lost.clone().unwrap_or_else(|| {
        "Choose the Send Port, Send Port Group or Work Process it leads to.".to_string()
    });
    ports.push(Port::unchosen(open, held));
}

impl Port {
    fn unchosen(open: String, held: Held) -> Self {
        Self {
            name: "Not chosen yet".to_string(),
            title: "Port".to_string(),
            end: None,
            open: Some(open),
            subscriptions: vec![held],
        }
    }

    /// `held` in the one port of `ports` whose other end is `end`.
    fn gather(ports: &mut Vec<Self>, end: &Part, held: Held) {
        let known = ports
            .iter_mut()
            .find(|port| port.end.as_ref() == Some(&end.id));
        if let Some(port) = known {
            port.subscriptions.push(held);
            return;
        }
        ports.push(Self {
            name: end.name.clone(),
            title: end.title.clone(),
            end: Some(end.id.clone()),
            open: None,
            subscriptions: vec![held],
        });
    }
}
