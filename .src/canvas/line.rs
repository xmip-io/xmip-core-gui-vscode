//! The lines of the canvas: every name in the design that joins two parts,
//! and every Subscription, each drawn the way the Operations Topology draws
//! a line between two boxes.

use observe::topology::drawn_line::{DrawnLine, HALF_HEIGHT, Spot};
use serde::Serialize;
use serde_json::{Value, json};

use super::design::{Design, Reference, SEND_LOCATIONS, SUBSCRIPTIONS, path};
use super::join::{
    self, Holder, Join, PUBLICATION, RECEIVE_PORT, SEND_LOCATION, SEND_PORT, SUBSCRIPTION,
};
use super::part::{Part, id_of, reached};
use super::places::Places;

/// How far apart two lines between the same boxes leave them.
const FAN: f64 = 9.0;
/// The most a line leaves from beside its box's middle.
const WIDEST: f64 = 18.0;

/// What a line says of its two ends, which is how it is drawn.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Relation {
    /// The way a Message goes.
    Flow,
    /// A Subscription's.
    Subscription,
    /// One part uses the other.
    Uses,
}

/// One line.
#[derive(Clone, Debug, Serialize)]
pub(crate) struct Line {
    pub id: String,
    pub relation: Relation,
    /// The parts at its ends.
    pub from: String,
    pub to: String,
    /// What a person calls it: the Subscription's name, or the words between.
    pub name: String,
    /// The Subscription's own table, where it is one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub section: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filter: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,

    /// The way it is drawn, an SVG path's `d`, and where its words stand.
    pub path: String,
    pub x: f64,
    pub y: f64,
    /// Whether its ends may be led elsewhere.
    pub led: bool,
    /// What it writes, for a gesture on it; none for one that only shows.
    #[serde(skip)]
    pub writes: Option<Join>,
    #[serde(skip)]
    pub ends: [usize; 2],
}

/// The section of the Subscription named `id` in `integration`.
pub(crate) fn subscription(integration: &str, id: &str) -> Vec<String> {
    path(&[super::design::INTEGRATIONS, integration, SUBSCRIPTIONS, id])
}

/// The place a Subscription no one part is the source of is drawn from.
pub(crate) fn publication(integration: &str) -> Vec<String> {
    path(&[super::design::INTEGRATIONS, integration, PUBLICATION])
}

/// The parts Subscriptions are drawn from where no one part is their source,
/// one for each integration that needs it.
pub(crate) fn publications(design: &Design, parts: &[Part], places: &Places) -> Vec<Part> {
    let mut found: Vec<Part> = Vec::new();
    for one in design.references.iter().filter(|one| one.routes()) {
        let Some(integration) = one.holder.get(1).filter(|_| one.target.is_some()) else {
            continue;
        };
        let at = publication(integration);
        if source(&one.holder, integration, parts, places).is_none()
            && !found.iter().any(|known| known.path == at)
        {
            found.push(Part::publication(integration, &at));
        }
    }
    found
}

/// The part a Subscription is drawn from: the one it was drawn from, else
/// the only Receive Port there is.
pub(crate) fn source(
    subscription: &[String],
    integration: &str,
    parts: &[Part],
    places: &Places,
) -> Option<usize> {
    let kept = places.source(subscription).and_then(|from| {
        parts.iter().position(|part| {
            part.path == from && join::join(&part.kind, SEND_PORT) == Some(Join::Subscribe)
        })
    });
    let mut receiving = parts.iter().enumerate().filter(|(_, part)| {
        part.kind == RECEIVE_PORT && part.integration.as_deref() == Some(integration)
    });
    kept.or_else(|| match (receiving.next(), receiving.next()) {
        (Some((only, _)), None) => Some(only),
        _ => None,
    })
}

/// Every line between `parts`, which stand where they are drawn.
pub(crate) fn lines(design: &Design, parts: &[Part], places: &Places) -> Vec<Line> {
    let mut found: Vec<Line> = Vec::new();
    for reference in &design.references {
        let line = if reference.routes() {
            subscribed(design, parts, places, reference)
        } else {
            named(parts, reference)
        };
        found.extend(line);
    }
    for (at, part) in parts
        .iter()
        .enumerate()
        .filter(|(_, part)| part.kind == SEND_PORT)
    {
        let locations = design
            .entry(&part.path)
            .map(|entry| entry.names(SEND_LOCATIONS));
        for name in locations.unwrap_or_default() {
            let to = parts
                .iter()
                .position(|other| other.kind == SEND_LOCATION && other.path.last() == Some(&name));
            let id = json!([part.path, SEND_LOCATIONS, name]).to_string();
            found.extend(to.and_then(|to| between(parts, id, at, to)));
        }
    }
    for (at, part) in parts.iter().enumerate() {
        let to = part
            .integration
            .as_ref()
            .filter(|_| part.kind == RECEIVE_PORT);
        let to = to.map(|integration| publication(integration));
        let to = to.and_then(|to| parts.iter().position(|other| other.path == to));
        if let Some(to) = to {
            let id = json!([part.path, PUBLICATION]).to_string();
            found.push(Line::new(id, Relation::Flow, "publishes", [at, to], parts));
        }
    }
    for line in &mut found {
        line.led = line.writes.is_some();
    }
    drawn(parts, &mut found);
    found
}

impl Line {
    fn new(id: String, relation: Relation, name: &str, ends: [usize; 2], parts: &[Part]) -> Self {
        let [from, to] = ends.map(|at| parts[at].id.clone());
        Self {
            id,
            relation,
            from,
            to,
            name: name.to_string(),
            section: None,
            filter: None,
            summary: None,
            path: String::new(),
            x: 0.0,
            y: 0.0,
            led: false,
            writes: None,
            ends,
        }
    }
}

/// The line of one Subscription.
fn subscribed(
    design: &Design,
    parts: &[Part],
    places: &Places,
    reference: &Reference,
) -> Option<Line> {
    let target = reference.target.as_ref()?;
    let to = parts.iter().position(|part| part.path == *target)?;
    let [_, integration, _, name] = &reference.holder[..] else {
        return None;
    };
    let from = source(&reference.holder, integration, parts, places).or_else(|| {
        let at = publication(integration);
        parts.iter().position(|part| part.path == at)
    })?;
    let node = design.routes(integration).and_then(|routes| {
        let mut nodes = routes.nodes.iter();
        nodes.find(|node| node.kind == SUBSCRIPTION && node.name == *name)
    });
    let id = id_of(&reference.holder);
    Some(Line {
        section: Some(reference.holder.clone()),
        filter: node.and_then(|node| node.filter.clone()),
        summary: node.and_then(|node| node.summary.clone()),
        writes: Some(Join::Subscribe),
        ..Line::new(id, Relation::Subscription, name, [from, to], parts)
    })
}

/// The line of one name written in the design.
fn named(parts: &[Part], reference: &Reference) -> Option<Line> {
    let to = reached(parts, reference)?;
    let holder = parts
        .iter()
        .position(|part| part.sections.contains(&reference.holder))?;
    if holder == to {
        return None;
    }
    let id = json!([reference.holder, reference.key, reference.index]).to_string();
    let key = reference.key.first().map(String::as_str);
    let written = |ends: [usize; 2], end: Holder| {
        join::join(&parts[ends[0]].kind, &parts[ends[1]].kind).is_some_and(|join| match join {
            Join::One { holder, key: at } | Join::Many { holder, key: at } => {
                holder == end && Some(at) == key
            }
            Join::Subscribe | Join::Route => false,
        })
    };
    if written([holder, to], Holder::From) {
        between(parts, id, holder, to)
    } else if written([to, holder], Holder::To) {
        between(parts, id, to, holder)
    } else {
        let words = reference.key.join(".").replace('_', " ");
        Some(Line::new(id, Relation::Uses, &words, [holder, to], parts))
    }
}

/// The line a join of the canvas writes between two parts.
fn between(parts: &[Part], id: String, from: usize, to: usize) -> Option<Line> {
    let join = join::join(&parts[from].kind, &parts[to].kind)?;
    let (relation, words) = match join {
        Join::One {
            key: "correlation", ..
        } => (Relation::Uses, "correlates"),
        Join::One {
            key: "party" | "receive_port",
            ..
        } => (Relation::Flow, "delivers to"),
        Join::One {
            key: "from_party", ..
        } => (Relation::Flow, "sends to"),
        Join::Many {
            holder: Holder::From,
            ..
        } => (Relation::Flow, "sends through"),
        _ => (Relation::Uses, "is used by"),
    };
    Some(Line {
        writes: Some(join),
        ..Line::new(id, relation, words, [from, to], parts)
    })
}

/// Give every line its way, those between the same two boxes side by side.
fn drawn(parts: &[Part], lines: &mut [Line]) {
    let spots: Vec<Spot> = parts
        .iter()
        .map(|part| Spot::drawn((part.x, part.y), part.outside))
        .collect();
    let ends: Vec<[usize; 2]> = lines.iter().map(|line| line.ends).collect();
    for (at, line) in lines.iter_mut().enumerate() {
        let same = |others: &[[usize; 2]]| {
            let count = others.iter().filter(|other| **other == line.ends).count();
            f64::from(u32::try_from(count).unwrap_or(u32::MAX))
        };
        let (before, every) = (same(&ends[..at]), same(&ends));
        let step = FAN.min(2.0 * WIDEST / (every - 1.0).max(1.0));
        let aside = (every - 1.0).mul_add(-0.5, before) * step;
        let [from, to] = line.ends.map(|end| Spot {
            y: spots[end].y + aside,
            half_height: HALF_HEIGHT - aside.abs(),
            ..spots[end]
        });
        let others: Vec<Spot> = spots
            .iter()
            .enumerate()
            .filter(|(other, _)| !line.ends.contains(other))
            .map(|(_, spot)| *spot)
            .collect();
        let way = DrawnLine::new(&from, &to, &others);
        // The words of lines side by side stand one after the other.
        let along = (before + 1.0) / (every + 1.0);
        line.path = way.path();
        (line.x, line.y) = way.at(along);
    }
}
