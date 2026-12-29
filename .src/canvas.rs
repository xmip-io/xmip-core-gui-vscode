//! The canvas of the cluster's one file: its parts where they stand, the
//! lines between them, the frame of each integration, the toolboxes beside
//! it, and what a gesture on any of them does to the file. It is drawn as
//! the Operations Topology is; the webview draws what is answered here and
//! sends gestures back, and decides nothing.

mod arrange;
mod design;
mod gesture;
mod join;
mod line;
mod nodes;
mod part;
mod places;
mod port;
mod problem;
mod technology;
mod toolbox;

use observe::topology::drawn_line::{HALF_HEIGHT, HALF_WIDTH};
use serde::Serialize;
use serde_json::{Value, json};

pub(crate) use design::{Design, plain};
pub(crate) use gesture::answer as gesture;
pub(crate) use nodes::Runs;
pub(crate) use port::{Asked, ports};
pub(crate) use problem::diagnostics;
pub(crate) use technology::Technologies;

use crate::designer::Unanswered;
use crate::reading::{Problem, Reading};
use line::Line;
use part::Part;
use places::Places;

/// How far a frame reaches beyond the middle of the parts within it: to
/// either side, above and beneath, as the Topology's.
const BESIDE: f64 = 84.0;
const ABOVE: f64 = 72.0;
const BENEATH: f64 = 64.0;
/// The least a frame is wide, so that its name is read.
const WIDE: f64 = 320.0;
/// The free space around everything drawn.
const MARGIN: f64 = 24.0;

/// The frame around one integration, or around what the cluster holds.
#[derive(Debug, Serialize)]
struct Frame {
    /// What a gesture names it by; none for the cluster's frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<String>,
    name: String,
    kind: String,
    /// The integration's own table; none for the cluster's frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    section: Option<Vec<String>>,
    /// The node what stands within runs on, an empty name being none; none
    /// for a frame of the design.
    #[serde(skip_serializing_if = "Option::is_none")]
    node: Option<String>,
    /// The words of a filter's condition, for the Subscriptions within.
    operators: Value,
    kinds: Value,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// The design as it is drawn.
struct Scene {
    parts: Vec<Part>,
    lines: Vec<Line>,
    frames: Vec<Frame>,
}

impl Scene {
    /// `design` drawn with `places` kept.
    fn draw(design: &Design, technologies: &Technologies, places: &Places) -> Self {
        let mut parts = part::parts(design, technologies);
        let publications = line::publications(design, &parts, places);
        parts.extend(publications);
        for part in &mut parts {
            part.drawing = places.drawing(&part.path).map(str::to_string);
        }
        let tops = arrange::stand(design, &mut parts, places);
        let lines = line::lines(design, &parts, places);
        let mut frames: Vec<Frame> = design
            .integrations()
            .zip(tops)
            .map(|(entry, top)| {
                let within = parts
                    .iter()
                    .filter(|part| part.integration.as_ref() == Some(&entry.name));
                let routes = entry.routes.as_ref();

                Frame {
                    id: Some(part::id_of(&entry.section)),
                    section: Some(entry.section.clone()),

                    operators: routes.map_or(Value::Null, |routes| routes.operators.clone()),
                    kinds: routes.map_or(Value::Null, |routes| routes.kinds.clone()),
                    ..Frame::around(&entry.name, "Integration", within, top)
                }
            })
            .collect();
        let rest = |part: &&Part| part.integration.is_none() && !part.outside;
        if let Some(first) = parts.iter().find(rest) {
            let top = first.y;
            let within = parts.iter().filter(rest);
            frames.push(Frame::around(
                "Cluster",
                "Shared by every integration",
                within,
                top,
            ));
        }
        Self {
            parts,
            lines,
            frames,
        }
    }

    /// The left, top, width and height of everything drawn.
    fn reach(&self) -> [f64; 4] {
        let parts = self.parts.iter().map(|part| {
            let (x, y) = (part.x, part.y);
            [
                x - HALF_WIDTH,
                y - HALF_HEIGHT,
                x + HALF_WIDTH,
                y + HALF_HEIGHT,
            ]
        });
        let frames = self
            .frames
            .iter()
            .map(|one| [one.x, one.y, one.x + one.width, one.y + one.height]);
        let every = parts
            .chain(frames)
            .reduce(|[l, t, r, b], [x, y, right, bottom]| {
                [l.min(x), t.min(y), r.max(right), b.max(bottom)]
            });
        let [left, top, right, bottom] = every.unwrap_or_default();
        [
            left - MARGIN,
            top - MARGIN,
            2.0f64.mul_add(MARGIN, right - left),
            2.0f64.mul_add(MARGIN, bottom - top),
        ]
    }
}

impl Frame {
    /// The frame around `within`, standing at `top` where it holds nothing.
    fn around<'p>(
        name: &str,
        kind: &str,
        within: impl Iterator<Item = &'p Part>,
        top: f64,
    ) -> Self {
        let reach = within
            .map(|part| [part.x, part.y, part.x, part.y])
            .reduce(|[l, t, r, b], [x, y, ..]| [l.min(x), t.min(y), r.max(x), b.max(y)]);
        let [left, top, right, bottom] = reach.unwrap_or([0.0, top, 0.0, top]);
        Self {
            id: None,
            name: name.to_string(),
            kind: kind.to_string(),
            section: None,
            node: None,
            operators: Value::Null,
            kinds: Value::Null,
            x: left - BESIDE,
            y: top - ABOVE,
            width: 2.0f64.mul_add(BESIDE, right - left).max(WIDE),
            height: bottom - top + ABOVE + BENEATH,
        }
    }
}

/// What the webview draws of the runtime's reading of `text`, the parts
/// standing where the file `places` keeps them, or, given where they run, on
/// their nodes; and `problems` told of what they are of.
///
/// # Errors
/// The places do not read.
pub(crate) fn drawn(
    read: &Reading,
    technologies: &Technologies,
    problems: &[Problem],
    places: &str,
    text: &str,
    runs: Option<&Runs>,
) -> Result<Value, Unanswered> {
    let design = &read.design;
    let whole = Scene::draw(design, technologies, &Places::read(places)?);
    let mut issues = problem::issues(&whole, problems, text);
    let on_nodes = runs.map(|runs| nodes::scene(&whole, runs));
    let refused = runs.map_or_else(Vec::new, |runs| nodes::untaken(&whole, runs));
    let refused = refused
        .iter()
        .map(|(part, mark)| problem::Issue::open(part, mark, 0));
    issues.extend(refused);
    let scene = on_nodes.as_ref().unwrap_or(&whole);
    Ok(json!({
        "issues": issues,
        "parts": scene.parts,
        "lines": scene.lines,
        "frames": scene.frames,
        "reach": scene.reach(),
        "toolboxes": runs.map_or_else(
            || toolbox::toolboxes(design, technologies),
            |_| toolbox::on_nodes(design),
        ),
        // Where a part runs joins it to nothing: only its design does.
        "joins": if runs.is_none() { json!(join::table()) } else { json!({}) },
    }))
}

#[cfg(test)]
mod tests;
