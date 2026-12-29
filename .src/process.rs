//! The Work Process designer's requests (ADR-0066, amendment 2026-10-22):
//! what the VS Code extension's webview asks of a `.bpmn` design, answered
//! by the runtime's library through `xmip_operate.h` section 31, the one
//! place a design is read for every surface.
//!
//! - `xmip/process` `{ text }` — the design as it is drawn: every step with
//!   its shape, every flow with its waypoints, what keeps it from compiling
//!   and the kinds a palette offers;
//! - `xmip/processEdit` `{ text, edit }` — an edit made in place, answered
//!   as the one text edit that makes it, so the webview never writes XML;
//! - `xmip/processCompile` `{ text, design, module, format?, version? }` —
//!   the design compiled into its Work Process unit: the folder it is
//!   written in and each file there, by its path.
//!
//! A refusal is each request's result, `{ refused }` (`server.rs`).
//!
//! What a design means, how it is drawn and edited and what it compiles to
//! are the design format's, which the server links and hands the library
//! (`Runtime::carry_formats`), and `xmip-core-process`'s; nothing here is a
//! rule.

use abi::operate::process_design::{
    PROCESS_DESIGN_COMPILE_ENTRYPOINT, PROCESS_DESIGN_EDIT_ENTRYPOINT,
    PROCESS_DESIGN_VIEW_ENTRYPOINT,
};
use serde_json::{Value, json};

use crate::designer::{Unanswered, ask, parsed, text_edit};
use crate::runtime::Runtime;

/// The methods this file answers.
pub(crate) const METHODS: [&str; 3] = [VIEW, EDIT, COMPILE];

const VIEW: &str = "xmip/process";
const EDIT: &str = "xmip/processEdit";
const COMPILE: &str = "xmip/processCompile";

/// Answer `method` over `params`; `document` is the design's text.
///
/// # Errors
/// [`Unanswered`], saying which of the three it was.
pub(crate) fn answer(
    runtime: &Runtime,
    method: &str,
    params: &Value,
    document: Option<&str>,
) -> Result<Value, Unanswered> {
    let (text, entrypoint, argument) = asked(method, params, document)?;
    let answered = ask(runtime, entrypoint, text, &argument)?;
    if method == EDIT {
        return Ok(text_edit(text, &answered));
    }
    parsed(&answered)
}

/// The export `method` asks, with the design's text and its argument.
fn asked<'a>(
    method: &str,
    params: &Value,
    document: Option<&'a str>,
) -> Result<(&'a str, &'static str, String), Unanswered> {
    let needed = |key: &str| Unanswered::Params(format!("{method} needs {key}"));
    let text = document.ok_or_else(|| needed("a text or an open uri"))?;
    let (entrypoint, argument) = match method {
        VIEW => (PROCESS_DESIGN_VIEW_ENTRYPOINT, String::new()),
        EDIT => {
            let edit = params.get("edit").ok_or_else(|| needed("an edit"))?;
            let argument = json!({ "edit": edit }).to_string();
            (PROCESS_DESIGN_EDIT_ENTRYPOINT, argument)
        }
        COMPILE => {
            let asked = compile_argument(params).ok_or_else(|| needed("a design and a module"))?;
            (PROCESS_DESIGN_COMPILE_ENTRYPOINT, asked.to_string())
        }
        _ => {
            return Err(Unanswered::Params(format!(
                "{method} is not a Work Process designer request"
            )));
        }
    };
    Ok((text, entrypoint, argument))
}

/// What a compile is asked with, from the request's parameters.
fn compile_argument(params: &Value) -> Option<Value> {
    let design = params["design"].as_str()?;
    let module = params["module"].as_str()?;
    let mut asked = json!({ "design": design, "module": module });
    if let Some(format) = params["format"].as_str() {
        asked["format"] = format.into();
    }
    if let Some(version) = params.get("version").filter(|v| v.is_array()) {
        asked["version"] = version.clone();
    }
    Some(asked)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::assert_matches;

    const DESIGN: &str = "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" \
                          id=\"D\" targetNamespace=\"urn:example\"><process id=\"Orders\" \
                          isExecutable=\"true\"><startEvent id=\"S\"/><endEvent id=\"E\"/>\
                          <sequenceFlow id=\"F\" sourceRef=\"S\" targetRef=\"E\"/></process>\
                          </definitions>";

    #[test]
    fn a_compile_is_asked_with_what_the_request_gives_and_nothing_else() {
        let asked = compile_argument(&json!({
            "text": "<x/>",
            "design": "orders.bpmn",
            "module": "orders-flow",
            "version": [1, 2, 3],
        }))
        .expect("asked");
        assert_eq!(
            asked,
            json!({ "design": "orders.bpmn", "module": "orders-flow", "version": [1, 2, 3] })
        );
        assert_eq!(compile_argument(&json!({ "design": "a.bpmn" })), None);
    }

    #[test]
    fn a_request_with_no_design_text_is_refused_naming_what_it_needs() {
        let refused = asked(VIEW, &json!({}), None);
        assert_matches!(
            refused,
            Err(Unanswered::Params(ref said)) if said == "xmip/process needs a text or an open uri",
            "{refused:?}"
        );
    }

    /// The built runtime names no design format: it answers by the one the
    /// server carried to it.
    #[test]
    fn the_built_runtime_answers_each_request_by_the_format_the_server_carried() {
        let Some(path) = crate::built::runtime_library() else {
            return;
        };
        let runtime = Runtime::load(&path).expect("loads");
        runtime.carry_formats().expect("carried");
        let answered = |method, params: Value| answer(&runtime, method, &params, Some(DESIGN));

        let drawn = answered(VIEW, json!({})).expect("drawn");
        assert_eq!(drawn["process"], "Orders");
        assert_eq!(drawn["nodes"].as_array().map(Vec::len), Some(2));

        let rename = json!({ "edit": { "edit": "rename", "id": "S", "name": "Order in" } });
        let edit = answered(EDIT, rename).expect("edited");
        assert!(
            edit["newText"]
                .as_str()
                .is_some_and(|t| t.contains("Order in")),
            "{edit}"
        );

        let compiled = answered(
            COMPILE,
            json!({ "design": "orders.bpmn", "module": "orders-flow" }),
        )
        .expect("compiled");
        assert_eq!(compiled["crate"], "orders-flow");
        assert_eq!(compiled["files"].as_array().map(Vec::len), Some(3));

        for (method, params, said) in [
            (
                EDIT,
                json!({ "edit": { "edit": "explode" } }),
                "not a design edit: ",
            ),
            (EDIT, json!({ "edit": 1 }), "invalid type"),
            (
                COMPILE,
                json!({ "design": "a.bpmn", "module": "1st" }),
                "cannot begin with a digit",
            ),
        ] {
            let refused = answered(method, params);
            assert_matches!(
                refused,
                Err(Unanswered::Refused(ref why)) if why.contains(said),
                "{refused:?}"
            );
        }
    }
}
