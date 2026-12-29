//! What runs where, on the same canvas: a frame for each node, standing as
//! the Operations Topology stands it by its roles, with the Receive
//! Locations, Send Ports and Work Processes it runs within, and a frame for
//! what no node runs yet. A Message is drawn going from node to node. Which
//! node runs what is the runtime's answer (`xmip_cluster_runs_v1`).

use abi::operate::publication::{band, column};
use observe::topology::drawn_line::{DrawnLine, Spot};
use serde::{Deserialize, Serialize};

use super::arrange::{COLUMN, ROW};
use super::design::path;
use super::join::{
    PUBLICATION, RECEIVE_LOCATION, RECEIVE_PORT, SEND_PORT, SEND_PORT_GROUP, WORK_PROCESS,
};
use super::line::{Line, Relation};
use super::part::{Mark, Part, id_of};
use super::{ABOVE, BENEATH, BESIDE, Frame, Scene, WIDE};

/// The kinds a node runs, in the order a Message goes through it.
const RUN: [&str; 3] = [RECEIVE_LOCATION, WORK_PROCESS, SEND_PORT];
/// The free way between two frames, for the lines.
const APART: f64 = 90.0;
/// The boxes beside each other in a frame, and where it holds many.
const FEW: usize = 2;
const MANY: usize = 4;

/// The runtime's answer, where the work of a design runs.
#[derive(Clone, Debug, Default, Deserialize)]
pub(crate) struct Runs {
    #[serde(default)]
    nodes: Vec<Stands>,
    #[serde(default)]
    work: Vec<Work>,
    #[serde(default)]
    refused: Vec<Refused>,
    #[serde(default)]
    unfit: Vec<Refused>,
}

/// A node, in its band and column of the Topology.
#[derive(Clone, Debug, Deserialize)]
struct Stands {
    node: String,
    roles: String,
    band: i32,
    column: i32,
}

#[derive(Clone, Debug, Deserialize)]
struct Work {
    section: Vec<String>,
    nodes: Vec<String>,
}

/// Why no node takes the work at `sections`, every piece where none.
#[derive(Clone, Debug, Deserialize)]
struct Refused {
    said: String,
    sections: Vec<Vec<String>>,
}

/// A part of the design as it is drawn on a node: the one on each.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Running {
    pub section: Vec<String>,
    pub node: Option<String>,
}

impl Running {
    /// The id it is drawn as.
    pub(crate) fn id(&self) -> String {
        serde_json::json!([self.section, self.node]).to_string()
    }

    /// The one drawn as `id`; none where `id` is a part's of the design.
    pub(crate) fn read(id: &str) -> Option<Self> {
        let (section, node) = serde_json::from_str(id).ok()?;
        Some(Self { section, node })
    }
}

impl Runs {
    /// The nodes the work at `section` runs on, each one the design declares.
    fn of(&self, section: &[String]) -> impl Iterator<Item = &str> {
        let work = self.work.iter().find(|work| work.section == section);
        let nodes = work.into_iter().flat_map(|work| &work.nodes);
        nodes
            .map(String::as_str)
            .filter(|node| self.nodes.iter().any(|one| one.node == *node))
    }
}

/// Whether a node runs `part`.
fn runs(part: &Part) -> bool {
    part.integration.is_some() && RUN.contains(&part.kind.as_str())
}

/// The parts of `whole`, the design as it is drawn, that a node runs, on the
/// nodes `runs` says.
pub(super) fn scene(whole: &Scene, runs: &Runs) -> Scene {
    let within = |node: Option<&str>| -> Vec<Part> {
        let mut found: Vec<Part> = whole
            .parts
            .iter()
            .filter(|part| self::runs(part))
            .filter(|part| match node {
                Some(node) => runs.of(&part.path).any(|one| one == node),
                None => runs.of(&part.path).next().is_none(),
            })
            .map(|part| {
                let section = part.path.clone();
                let node = node.map(str::to_string);
                Part {
                    id: Running { section, node }.id(),
                    of: Some(part.id.clone()),
                    ..part.clone()
                }
            })
            .collect();
        found.sort_by_key(|part| RUN.iter().position(|kind| *kind == part.kind));
        found
    };
    let adrift = within(None);
    let mut scene = Scene {
        parts: Vec::new(),
        lines: Vec::new(),
        frames: Vec::new(),
    };
    let mut top = 0.0;
    if !adrift.is_empty() {
        let held = Held::new(
            "On no node yet",
            "Drag each to the node that runs it",
            adrift,
        );
        let height = held.size().1;
        held.stand(&mut scene, (0.0, top));
        top += height + APART;
    }
    let boxed = |one: &Stands| {
        let roles = if one.roles.is_empty() {
            "Node of no role yet".to_string()
        } else {
            one.roles.clone()
        };
        let mut held = Held::new(&one.node, &roles, within(Some(&one.node)));
        let section = path(&["nodes", &one.node]);
        held.frame.id = Some(id_of(&section));
        held.frame.section = Some(section);
        held.frame.node = Some(one.node.clone());
        held
    };
    for in_band in runs.nodes.chunk_by(|one, next| one.band == next.band) {
        // Side by side in its band, and in a column of the path one beneath
        // the other.
        let piles: Vec<Vec<Held>> = if in_band.iter().all(|one| one.band == band::PATH) {
            [column::RECEIVING, column::WORK_PROCESSING, column::SENDING]
                .iter()
                .map(|at| in_band.iter().filter(|one| one.column == *at))
                .map(|column| column.map(boxed).collect())
                .collect()
        } else {
            in_band.iter().map(|one| vec![boxed(one)]).collect()
        };
        top += band_at(&mut scene, piles, top) + APART;
    }
    scene.lines = lines(whole, runs, &scene.frames);
    scene
}

/// Stand `piles` side by side about the middle, from `top` down, each
/// centered on the tallest. Answers the height of it.
fn band_at(scene: &mut Scene, piles: Vec<Vec<Held>>, top: f64) -> f64 {
    let size = |pile: &Vec<Held>| {
        pile.iter()
            .map(Held::size)
            .fold((WIDE, -APART), |(wide, high), (width, height)| {
                (width.max(wide), high + height + APART)
            })
    };
    let sizes: Vec<(f64, f64)> = piles.iter().map(size).collect();
    let height = sizes.iter().map(|(_, high)| *high).fold(0.0, f64::max);
    let width = sizes
        .iter()
        .map(|(wide, _)| wide + 2.0 * APART)
        .sum::<f64>();
    let mut left = APART - width / 2.0;
    for (pile, (wide, high)) in piles.into_iter().zip(sizes) {
        let mut y = top + (height - high) / 2.0;
        for held in pile {
            let size = held.size();
            held.stand(scene, (left + wide / 2.0, y));
            y += size.1 + APART;
        }
        left += wide + 2.0 * APART;
    }
    height
}

/// A frame and what stands within it, not yet placed.
struct Held {
    frame: Frame,
    parts: Vec<Part>,
}

impl Held {
    fn new(name: &str, kind: &str, parts: Vec<Part>) -> Self {
        let mut frame = Frame::around(name, kind, std::iter::empty(), 0.0);
        frame.node = Some(String::new());
        Self { frame, parts }
    }

    /// How many boxes stand beside each other in it.
    fn across(&self) -> usize {
        let many = self.parts.len() > MANY * FEW;
        self.parts.len().clamp(1, if many { MANY } else { FEW })
    }

    fn size(&self) -> (f64, f64) {
        let across = count(self.across() - 1).mul_add(COLUMN, 2.0 * BESIDE);
        let rows = self.parts.len().div_ceil(self.across()).max(1);
        let down = count(rows - 1).mul_add(ROW, ABOVE + BENEATH);
        (across.max(WIDE), down)
    }

    /// Stand it on `scene`, about `middle` from `top` down.
    fn stand(mut self, scene: &mut Scene, (middle, top): (f64, f64)) {
        let (width, height) = self.size();
        let across = self.across();
        let first = count(across - 1).mul_add(-COLUMN / 2.0, middle);
        for (at, part) in self.parts.iter_mut().enumerate() {
            part.x = count(at % across).mul_add(COLUMN, first);
            part.y = count(at / across).mul_add(ROW, top + ABOVE);
            part.outside = false;
        }
        let frame = &mut self.frame;
        (frame.x, frame.y) = (middle - width / 2.0, top);
        (frame.width, frame.height) = (width, height);
        scene.parts.append(&mut self.parts);
        scene.frames.push(self.frame);
    }
}

fn count(number: usize) -> f64 {
    f64::from(u32::try_from(number).unwrap_or(u32::MAX))
}

/// The way of the Messages from node to node, once for each two: from where
/// each Subscription's Messages are published to where they are routed.
fn lines(whole: &Scene, runs: &Runs, frames: &[Frame]) -> Vec<Line> {
    let mut found: Vec<Line> = Vec::new();
    let subscribed = whole.lines.iter();
    for line in subscribed.filter(|line| line.relation == Relation::Subscription) {
        for from in on_nodes(whole, runs, line.ends[0]) {
            for to in on_nodes(whole, runs, line.ends[1]) {
                let at = |node: &str| {
                    let mut frames = frames.iter();
                    frames.position(|frame| frame.node.as_deref() == Some(node))
                };
                let (Some(from), Some(to)) = (at(from), at(to)) else {
                    continue;
                };
                if from != to && !found.iter().any(|one| one.ends == [from, to]) {
                    found.push(crossing(frames, from, to));
                }
            }
        }
    }
    found
}

/// The line from the frame at `from` to the one at `to`.
fn crossing(frames: &[Frame], from: usize, to: usize) -> Line {
    let spot = |frame: &Frame| Spot {
        x: frame.x + frame.width / 2.0,
        y: frame.y + frame.height / 2.0,
        half_width: frame.width / 2.0,
        half_height: frame.height / 2.0,
        outside: false,
    };
    let others: Vec<Spot> = frames
        .iter()
        .enumerate()
        .filter(|(at, _)| ![from, to].contains(at))
        .map(|(_, frame)| spot(frame))
        .collect();
    let way = DrawnLine::new(&spot(&frames[from]), &spot(&frames[to]), &others);
    let [one, other] = [from, to].map(|at| frames[at].id.clone().unwrap_or_default());
    let (x, y) = way.at(0.5);
    Line {
        id: serde_json::json!([one, other]).to_string(),
        relation: Relation::Flow,
        from: one,
        to: other,
        name: "hands Messages to".to_string(),
        section: None,
        filter: None,
        summary: None,
        path: way.path(),
        x,
        y,
        led: false,
        writes: None,
        ends: [from, to],
    }
}

/// The nodes running what the part at `at` of the design stands for: its own,
/// those of the Receive Locations at a Receive Port or of its integration,
/// and those of the Send Ports a group gathers.
fn on_nodes<'r>(whole: &Scene, runs: &'r Runs, at: usize) -> Vec<&'r str> {
    let part = &whole.parts[at];
    let joined = |end: usize, other: usize, kind: &str| -> Vec<usize> {
        let lines = whole.lines.iter();
        let ends = lines
            .filter(|line| line.ends[end] == at)
            .map(|line| line.ends[other]);
        ends.filter(|one| whole.parts[*one].kind == kind).collect()
    };
    let parts: Vec<usize> = match part.kind.as_str() {
        RECEIVE_PORT => joined(1, 0, RECEIVE_LOCATION),
        SEND_PORT_GROUP => joined(0, 1, SEND_PORT)
            .into_iter()
            .chain(joined(1, 0, SEND_PORT))
            .collect(),
        PUBLICATION => (0..whole.parts.len())
            .filter(|one| whole.parts[*one].kind == RECEIVE_LOCATION)
            .filter(|one| whole.parts[*one].integration == part.integration)
            .collect(),
        _ => vec![at],
    };
    let nodes = parts
        .iter()
        .flat_map(|one| runs.of(&whole.parts[*one].path));
    nodes.collect()
}

/// What says why no node takes a part of `whole`, or why the one it is on
/// does not serve it, with the part.
pub(super) fn untaken<'w>(whole: &'w Scene, runs: &Runs) -> Vec<(&'w Part, Mark)> {
    let parts = whole.parts.iter().filter(|part| self::runs(part));
    let of = |part: &'w Part| {
        let refused = runs.refused.iter().map(|one| ("No node runs it", one));
        let unfit = runs.unfit.iter();
        let mut every = refused.chain(unfit.map(|one| ("Its node does not serve it", one)));
        let (what, refused) =
            every.find(|(_, one)| one.sections.is_empty() || one.sections.contains(&part.path))?;
        let mark = Mark {
            said: format!("{what}: {}", refused.said),
            section: part.path.clone(),
            ..Mark::default()
        };
        Some((part, mark))
    };
    parts.filter_map(of).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_on_a_node_is_told_from_the_same_on_another_and_from_a_design_s() {
        let hostile = path(&["xmip_applications", "O\"], null]", "send_ports", "x"]);
        let one = Running {
            section: hostile.clone(),
            node: Some("n\"]".to_string()),
        };
        let none = Running {
            section: hostile.clone(),
            node: None,
        };
        assert_ne!(one.id(), none.id());
        assert_eq!(Running::read(&one.id()), Some(one));
        assert_eq!(Running::read(&none.id()), Some(none));
        assert_eq!(Running::read(&id_of(&hostile)), None);
        assert_eq!(Running::read("[["), None);
    }
}
