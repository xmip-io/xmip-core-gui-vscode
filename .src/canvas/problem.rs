//! What stands between a design and its publication, and what is still open
//! in it, each on the part, line or integration it is of: the runtime's
//! problems first, which keep it from being published, then what a part
//! lacks, which does not.

use serde::Serialize;
use serde_json::Value;

use super::part::{self, Part, id_of};
use super::{Frame, Scene};
use crate::designer::Unanswered;
use crate::diagnostic::{self, ERROR, INFORMATION};
use crate::reading::Problem;
use crate::runtime::Runtime;

/// One of them, as the canvas shows it.
#[derive(Debug, Serialize)]
pub(super) struct Issue<'d> {
    said: &'d str,
    nodes: &'d [String],
    /// Whether it keeps the design from being published.
    error: bool,
    /// The part, line or frame it is of.
    #[serde(skip_serializing_if = "Option::is_none")]
    owner: Option<&'d str>,
    /// What a person calls that part, line or frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    called: Option<&'d str>,
    /// The table and key it is put right in.
    section: &'d [String],
    key: &'d [String],
    /// The line of the text it is on.
    line: usize,
}

impl<'d> Issue<'d> {
    /// What `mark` says is still open on `part`, at the line `line`.
    pub(super) fn open(part: &'d Part, mark: &'d part::Mark, line: usize) -> Self {
        Self {
            said: &mark.said,
            nodes: &[],
            error: false,
            owner: Some(&part.id),
            called: Some(&part.name),
            section: &mark.section,
            key: &mark.key,
            line,
        }
    }
}

/// Everything of `scene`, the design `text`.
pub(super) fn issues<'d>(scene: &'d Scene, problems: &'d [Problem], text: &str) -> Vec<Issue<'d>> {
    let row = |at: Option<[usize; 2]>| {
        let before = at.and_then(|[start, _]| text.get(..start));
        before.map_or(0, |before| before.matches('\n').count())
    };
    let wrong = problems.iter().map(|one| {
        let owner = owner(scene, &one.section);
        Issue {
            said: &one.said,
            nodes: &one.nodes,
            error: true,
            owner,
            called: owner.and_then(|owner| called(scene, owner)),
            section: &one.section,
            key: &one.key,
            line: row(one.at),
        }
    });
    let open =
        open(&scene.parts, problems).map(|(part, mark)| Issue::open(part, mark, row(mark.at)));
    wrong.chain(open).collect()
}

/// What a person calls the part, line or frame drawn as `id`.
fn called<'s>(scene: &'s Scene, id: &str) -> Option<&'s str> {
    let parts = scene.parts.iter().map(|part| (&part.id, &part.name));
    let lines = scene.lines.iter().map(|line| (&line.id, &line.name));
    let frames = scene.frames.iter();
    let frames = frames.filter_map(|frame| Some((frame.id.as_ref()?, &frame.name)));
    let mut every = parts.chain(lines).chain(frames);
    every
        .find(|(held, _)| *held == id)
        .map(|(_, name)| name.as_str())
}

/// What each part lacks, but for what a problem already asks of the same
/// key.
fn open<'d>(
    parts: &'d [Part],
    problems: &'d [Problem],
) -> impl Iterator<Item = (&'d Part, &'d part::Mark)> {
    let asked = |mark: &part::Mark| {
        let same = |one: &Problem| one.section == mark.section && one.key == mark.key;
        !mark.key.is_empty() && problems.iter().any(same)
    };
    parts
        .iter()
        .flat_map(|part| part.marks.iter().map(move |mark| (part, mark)))
        .filter(move |(_, mark)| !asked(mark))
}

/// What is drawn for the table at `section`, or for the nearest one it is
/// beneath.
fn owner<'s>(scene: &'s Scene, section: &[String]) -> Option<&'s str> {
    let once = scene.parts.iter().filter(|part| part.of.is_none());
    let parts = once.flat_map(|part| {
        let sections = part.sections.iter();
        sections.map(|held| (held.as_slice(), part.id.as_str()))
    });
    let lines = scene
        .lines
        .iter()
        .filter_map(|line| Some((line.section.as_deref()?, line.id.as_str())));
    let framed = |frame: &'s Frame| Some((frame.section.as_deref()?, frame.id.as_deref()?));
    let bound = scene.frames.iter().filter_map(framed);
    let nearest = parts
        .chain(lines)
        .chain(bound)
        .filter(|(held, _)| !held.is_empty() && section.starts_with(held))
        .max_by_key(|(held, _)| held.len());
    nearest.map(|(_, id)| id).or_else(|| {
        // The binding of an integration is drawn as the integration.
        let [list, name, ..] = section else {
            return None;
        };
        let binds = list == super::design::BINDINGS;
        let id = binds.then(|| id_of(&super::design::path(&[super::design::INTEGRATIONS, name])));
        let mut ids = scene.frames.iter().filter_map(|frame| frame.id.as_deref());
        ids.find(|held| Some(*held) == id.as_deref())
    })
}

/// All of it as the editor's Problems, over the text itself: what the
/// runtime finds as errors, what is open as information.
///
/// # Errors
/// The runtime could not be asked.
pub(crate) fn diagnostics(runtime: &Runtime, text: &str) -> Result<Vec<Value>, Unanswered> {
    let problems = runtime.problems(text)?;
    let mut found: Vec<Value> = problems
        .iter()
        .map(|one| {
            let nodes = if one.nodes.is_empty() {
                String::new()
            } else {
                format!(" ({})", one.nodes.join(", "))
            };
            let said = format!("{}{nodes}", one.said);
            diagnostic::diagnostic(&said, ERROR, one.at, text)
        })
        .collect();
    // A text the views refuse draws no part; its problem is said above.
    let parts = match (runtime.reading(text), runtime.technologies()) {
        (Ok(read), Ok((_, technologies))) => part::parts(&read.design, &technologies),
        _ => Vec::new(),
    };
    found.extend(open(&parts, &problems).map(|(part, mark)| {
        let said = format!("{} '{}': {}", part.title, part.name, mark.said);
        diagnostic::diagnostic(&said, INFORMATION, mark.at, text)
    }));
    Ok(found)
}
