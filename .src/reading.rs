//! What the runtime answered of a text, held so that it is asked once: the
//! views a canvas is drawn from and a gesture is made in, the problems the
//! runtime finds, and the technologies it carries. A text is its own key, so
//! a document changed is another text and read again; a few are held, the
//! last asked for, which is the document as it is and as the gesture made
//! leaves it.

use std::sync::{Arc, Mutex};

use abi::operate::design::{
    CLUSTER_CHECK_ENTRYPOINT, CLUSTER_RUNS_ENTRYPOINT, CLUSTER_VIEWS_ENTRYPOINT,
};
use serde::Deserialize;
use serde_json::Value;
use xcore::lock::Locked;

use crate::canvas::{Design, Runs, Technologies};
use crate::designer::{Unanswered, ask, parsed, said_plainly};
use crate::runtime::Runtime;
use crate::unavailable::Unavailable;

/// The most texts held at once.
const MOST: usize = 4;

/// The runtime's views of one text, as it answered them and as the canvas
/// reads them.
#[derive(Clone, Debug)]
pub(crate) struct Reading {
    pub(crate) views: Arc<Value>,
    pub(crate) design: Arc<Design>,
}

/// One problem the runtime finds, and where the text is changed to be rid
/// of it (`xmip_cluster_check_v1`).
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub(crate) struct Problem {
    pub(crate) said: String,
    pub(crate) nodes: Vec<String>,
    pub(crate) section: Vec<String>,
    pub(crate) key: Vec<String>,
    #[serde(default)]
    pub(crate) at: Option<[usize; 2]>,
}

/// What is held, one runtime's.
#[derive(Debug, Default)]
pub(crate) struct Held {
    texts: Mutex<Vec<Text>>,
    catalogue: Mutex<Option<(Arc<Value>, Arc<Technologies>)>>,
}

#[derive(Debug, Default)]
struct Text {
    of: String,
    read: Option<Reading>,
    problems: Option<Arc<[Problem]>>,
    runs: Option<Arc<Runs>>,
}

impl Held {
    /// What `take` finds held of `text`.
    fn of<T>(&self, text: &str, take: impl Fn(&Text) -> Option<T>) -> Option<T> {
        let texts = self.texts.locked();
        texts.iter().find(|one| one.of == text).and_then(take)
    }

    /// Hold what `put` puts of `text`, letting go of the text asked for
    /// longest ago where there are too many.
    fn hold(&self, text: &str, put: impl FnOnce(&mut Text)) {
        let mut texts = self.texts.locked();
        let found = texts.iter().position(|one| one.of == text);
        let mut one = found.map_or_else(
            || Text {
                of: text.to_string(),
                ..Text::default()
            },
            |at| texts.remove(at),
        );
        put(&mut one);
        texts.push(one);
        let over = texts.len().saturating_sub(MOST);
        texts.drain(..over);
    }
}

impl Runtime {
    /// The views of `text`, asked for where they are not held.
    ///
    /// # Errors
    /// The runtime could not be asked, or refused the text.
    pub(crate) fn reading(&self, text: &str) -> Result<Reading, Unanswered> {
        if let Some(read) = self.held().of(text, |one| one.read.clone()) {
            return Ok(read);
        }
        let views = said_plainly(parsed(&ask(self, CLUSTER_VIEWS_ENTRYPOINT, text, "")?)?);
        let read = Reading {
            design: Arc::new(Design::read(&views)?),
            views: Arc::new(views),
        };
        self.held().hold(text, |one| one.read = Some(read.clone()));
        Ok(read)
    }

    /// Everything the runtime finds wrong with `text`, asked for where it is
    /// not held.
    ///
    /// # Errors
    /// The runtime could not be asked, or its answer does not read.
    pub(crate) fn problems(&self, text: &str) -> Result<Arc<[Problem]>, Unanswered> {
        #[derive(Deserialize)]
        struct Checked {
            problems: Vec<Problem>,
        }
        if let Some(problems) = self.held().of(text, |one| one.problems.clone()) {
            return Ok(problems);
        }
        let checked = ask(self, CLUSTER_CHECK_ENTRYPOINT, text, "")?;
        let checked: Checked = serde_json::from_str(&checked)
            .map_err(|error| Unanswered::Unavailable(Unavailable::NoJson(error)))?;
        let problems: Arc<[Problem]> = checked.problems.into();
        self.held().hold(text, |one| {
            one.problems = Some(Arc::<[Problem]>::clone(&problems));
        });
        Ok(problems)
    }

    /// Which nodes run the work of `text`, asked for where it is not held.
    ///
    /// # Errors
    /// The runtime could not be asked, or its answer does not read.
    pub(crate) fn runs(&self, text: &str) -> Result<Arc<Runs>, Unanswered> {
        if let Some(runs) = self.held().of(text, |one| one.runs.clone()) {
            return Ok(runs);
        }
        let runs = ask(self, CLUSTER_RUNS_ENTRYPOINT, text, "")?;
        let runs: Arc<Runs> = serde_json::from_str(&runs)
            .map(Arc::new)
            .map_err(|error| Unanswered::Unavailable(Unavailable::NoJson(error)))?;
        self.held()
            .hold(text, |one| one.runs = Some(Arc::<Runs>::clone(&runs)));
        Ok(runs)
    }

    /// Every technology the runtime carries, as it answers them and as the
    /// canvas offers them: the same for as long as it is loaded.
    ///
    /// # Errors
    /// The runtime could not be asked, or its answer does not read.
    pub(crate) fn technologies(&self) -> Result<(Arc<Value>, Arc<Technologies>), Unanswered> {
        let held = self.held().catalogue.locked().clone();
        if let Some(held) = held {
            return Ok(held);
        }
        let catalogue = crate::settings::catalogue(self, "")?;
        let read = Arc::new(Technologies::read(&catalogue)?);
        let every = (Arc::new(catalogue), read);
        *self.held().catalogue.locked() = Some(every.clone());
        Ok(every)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_is_held_by_its_every_byte_and_only_the_last_few_are() {
        let held = Held::default();
        let problems = |text: &str| held.of(text, |one| one.problems.clone());
        for text in ["a", "b", "c", "a", "d", "e"] {
            held.hold(text, |one| one.problems = Some(Arc::default()));
        }
        assert_eq!(held.texts.locked().len(), MOST);
        assert!(problems("a").is_some(), "asked for again after c");
        assert!(problems("b").is_none(), "asked for longest ago");
        assert!(problems("a ").is_none() && problems("").is_none());
        held.hold("a", |_| {});
        assert!(problems("a").is_some(), "holding more takes nothing away");
    }
}
