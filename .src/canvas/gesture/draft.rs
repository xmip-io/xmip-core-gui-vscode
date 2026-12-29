//! The file as a gesture changes it: each edit made by the runtime, the
//! design read again after it, and every part kept where it stood.

use std::sync::Arc;

use serde_json::{Value, json};

use crate::canvas::Scene;
use crate::canvas::design::Design;
use crate::canvas::line::Line;
use crate::canvas::nodes::Running;
use crate::canvas::part::Part;
use crate::canvas::places::Places;
use crate::designer::Unanswered;
use crate::runtime::Runtime;

pub(super) struct Draft<'a> {
    pub runtime: &'a Runtime,
    pub text: String,
    pub design: Arc<Design>,
    pub places: Places,
    /// The places as they were opened.
    pub opened: Places,
    /// The canvas as it was drawn when the gesture was made.
    pub scene: Scene,
}

impl<'a> Draft<'a> {
    pub(super) fn open(runtime: &'a Runtime, text: &str, places: &str) -> Result<Self, Unanswered> {
        let design = runtime.reading(text)?.design;
        let places = Places::read(places)?;
        let (_, technologies) = runtime.technologies()?;
        Ok(Self {
            runtime,
            text: text.to_string(),
            scene: Scene::draw(&design, &technologies, &places),
            design,
            opened: places.clone(),
            places,
        })
    }

    /// Make `edits`, one after the other, and read the design again.
    pub(super) fn edit(&mut self, edits: &[Value]) -> Result<(), Unanswered> {
        if edits.is_empty() {
            return Ok(());
        }
        for edit in edits {
            let edit = json!({ "design": edit });
            self.text = crate::edit::made(self.runtime, &self.text, &edit)?;
        }
        self.design = self.runtime.reading(&self.text)?.design;
        Ok(())
    }

    /// Keep every part where it stands, so that none moves for a change to
    /// another.
    pub(super) fn pin(&mut self) {
        for part in &self.scene.parts {
            self.places.keep(part, (part.x, part.y));
        }
    }

    /// Stand the new part at `path` at `at`, clear of the others.
    pub(super) fn stand(&mut self, path: &[String], at: (f64, f64)) {
        let boxes: Vec<(f64, f64)> = self
            .scene
            .parts
            .iter()
            .map(|part| (part.x, part.y))
            .collect();
        let at = crate::canvas::arrange::free(at, &boxes);
        self.places.put(path, at);
    }

    /// The part drawn as `id`, in the design or on a node.
    pub(super) fn part(&self, id: &str) -> Result<&Part, Unanswered> {
        let running = Running::read(id);
        self.scene
            .parts
            .iter()
            .find(|part| match &running {
                Some(running) => part.path == running.section,
                None => part.id == id,
            })
            .ok_or_else(|| gone("part"))
    }

    pub(super) fn line(&self, id: &str) -> Result<&Line, Unanswered> {
        self.scene
            .lines
            .iter()
            .find(|line| line.id == id)
            .ok_or_else(|| gone("line"))
    }

    /// The part standing at `path`, as it was drawn.
    pub(super) fn drawn(&self, path: &[String]) -> Option<&Part> {
        self.scene.parts.iter().find(|part| part.path == path)
    }
}

fn gone(what: &str) -> Unanswered {
    Unanswered::Refused(format!("that {what} is no longer in the design"))
}
