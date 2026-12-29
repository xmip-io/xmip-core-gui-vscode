//! What a gesture on the canvas means: `xmip/gesture` `{ text, places, view,
//! gesture }`, answered with the one text edit that makes it, the file of
//! places it leaves, and what is selected after it. The webview says what
//! was done with the mouse or the keys; what that writes is decided here,
//! over the joins of the canvas and the edits of the runtime.

mod change;
mod connect;
mod copy;
mod draft;
mod drop;
mod port;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::designer::{NODES, Unanswered, text_edit};
use crate::runtime::Runtime;

use super::join::{RECEIVE_LOCATION, SEND_LOCATION, SEND_PORT};
use super::port::Side;
use super::toolbox::Tool;
use draft::Draft;

/// A point of the canvas.
type Point = [f64; 2];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
enum Gesture {
    /// A tool let go at `at`, over the part `on` where it takes it.
    Drop {
        tool: Tool,
        #[serde(default)]
        on: Option<String>,
        at: Point,
    },
    /// A line drawn from one part to another.
    Connect {
        from: String,
        to: String,
    },
    /// An end of a line let go over another part.
    Retarget {
        line: String,
        end: End,
        to: String,
    },
    /// A port of a Work Process added, or its Subscriptions led to `end`.
    Port {
        process: String,
        side: Side,
        #[serde(default)]
        subscriptions: Vec<String>,
        #[serde(default)]
        end: Option<String>,
    },
    /// Parts let go where they were dragged.
    Move {
        parts: Vec<Moved>,
    },
    /// Parts let go in another node's frame.
    Run {
        parts: Vec<String>,
        #[serde(default)]
        to: Option<String>,
    },
    /// A Work Process said to be drawn in `file`, from the design's folder.
    Draw {
        id: String,
        file: String,
    },
    /// Every part arranged anew.
    Arrange,
    /// A part, a Subscription or an integration given another name.
    Rename {
        id: String,
        name: String,
    },
    Delete {
        ids: Vec<String>,
    },
    Copy {
        ids: Vec<String>,
    },
    Paste {
        clip: String,
        at: Point,
    },
    /// A property given a value; none takes it away.
    Set {
        section: Vec<String>,
        key: Vec<String>,
        kind: String,
        value: String,
    },
    /// A Location, or a Port that is its own, given its address.
    Address {
        id: String,
        address: String,
    },
    /// A Subscription given another filter, as rows and groups.
    Filter {
        line: String,
        filter: Value,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum End {
    From,
    To,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Moved {
    id: String,
    x: f64,
    y: f64,
}

/// What a gesture leaves beside the text and the places.
#[derive(Debug, Default, Serialize)]
struct Left {
    /// The parts and lines selected after it.
    selected: Vec<String>,
    /// The part whose name is typed over next.
    #[serde(skip_serializing_if = "Option::is_none")]
    naming: Option<String>,
    /// What was copied, for the clipboard.
    #[serde(skip_serializing_if = "Option::is_none")]
    clip: Option<String>,
}

impl Left {
    fn selected(paths: &[Vec<String>]) -> Self {
        Self {
            selected: paths.iter().map(|path| super::part::id_of(path)).collect(),
            ..Self::default()
        }
    }

    /// A new part, its name selected for typing over.
    fn naming(path: &[String]) -> Self {
        let id = super::part::id_of(path);
        Self {
            naming: Some(id.clone()),
            selected: vec![id],
            clip: None,
        }
    }
}

/// Make the gesture of `params` to the file `text`.
///
/// # Errors
/// The gesture is not one, the runtime could not be asked, or it refused.
pub(crate) fn answer(runtime: &Runtime, params: &Value, text: &str) -> Result<Value, Unanswered> {
    let gesture = params.get("gesture").cloned().unwrap_or_default();
    let gesture: Gesture = serde_json::from_value(gesture)
        .map_err(|error| Unanswered::Params(format!("xmip/gesture needs a gesture: {error}")))?;
    let places = params["places"].as_str().unwrap_or_default();
    let mut draft = Draft::open(runtime, text, places)?;
    // On its nodes a part stands where its node puts it, never where a
    // gesture was made; only a renamed part takes its place with it, a Work
    // Process its drawing, and a port what its Subscriptions come from.
    let keeps = matches!(
        gesture,
        Gesture::Rename { .. } | Gesture::Draw { .. } | Gesture::Port { .. }
    );
    let stays = params["view"] == NODES && !keeps;

    let left = match gesture {
        Gesture::Drop { tool, on, at } => drop::dropped(&mut draft, &tool, on.as_deref(), at)?,
        Gesture::Connect { from, to } => {
            let (from, to) = (
                draft.part(&from)?.path.clone(),
                draft.part(&to)?.path.clone(),
            );
            Left::selected(&[connect::connect(&mut draft, &from, &to)?])
        }
        Gesture::Retarget { line, end, to } => connect::retarget(&mut draft, &line, end, &to)?,
        Gesture::Port {
            process,
            side,
            subscriptions,
            end,
        } => port::port(&mut draft, &process, side, &subscriptions, end.as_deref())?,
        Gesture::Move { parts } => change::moved(&mut draft, &parts)?,
        Gesture::Run { parts, to } => change::run(&mut draft, &parts, to.as_deref())?,
        Gesture::Draw { id, file } => change::draw(&mut draft, &id, &file)?,
        Gesture::Arrange => {
            draft.places.clear();
            Left::default()
        }
        Gesture::Rename { id, name } => change::rename(&mut draft, &id, name.trim())?,
        Gesture::Delete { ids } => change::delete(&mut draft, &ids)?,
        Gesture::Copy { ids } => copy::copied(&draft, &ids)?,
        Gesture::Paste { clip, at } => copy::pasted(&mut draft, &clip, at)?,
        Gesture::Set {
            section,
            key,
            kind,
            value,
        } => change::set(&mut draft, &section, &key, &kind, &value)?,
        Gesture::Address { id, address } => {
            let part = draft.part(&id)?;
            let addressed = [RECEIVE_LOCATION, SEND_LOCATION, SEND_PORT];
            if !addressed.contains(&part.kind.as_str()) {
                return Err(Unanswered::Refused(format!(
                    "'{}' takes no address",
                    part.name
                )));
            }
            let location = part.path.clone();
            drop::readdress(&mut draft, &location, |_| address.trim().to_string())?;
            Left::selected(&[location])
        }
        Gesture::Filter { line, filter } => change::filter(&mut draft, &line, &filter)?,
    };

    if stays {
        draft.places = draft.opened.clone();
    }
    let mut answered = json!(left);
    if draft.text != text {
        answered["edit"] = text_edit(text, &draft.text);
    }
    let kept = draft.places.text()?;
    if draft.places != draft.opened {
        answered["places"] = Value::from(kept);
    }
    Ok(answered)
}
