//! The designer's requests (ADR-0064, amendment 2026-10-03): what the VS
//! Code extension's webview asks of the cluster's one `cluster.xmip`, answered
//! from the runtime's library.
//!
//! The custom requests over `xmip_operate.h` section 10's exports:
//!
//! - `xmip/views` `{ text, file, view }` — the cluster's file as one view per
//!   artifact kind, each entry what may be set on it, as the runtime offers
//!   it; `canvas`, what they are drawn as, on their nodes where `view` is
//!   `nodes`; and `named`, the cluster as every
//!   surface shows it and its tooltip, `file`
//!   being the file as the editor names it (`xmip_cluster_said_v1`; ADR-0028,
//!   amendment 2026-11-28);
//! - `xmip/filterStructure` `{ filter }` — a filter's text as rows and groups;
//! - `xmip/filterText` `{ structure }` — rows and groups as the filter's text;
//! - `xmip/edit` `{ text, edit }` — an edit to the file, answered as the one
//!   text edit that makes it, so the webview never writes TOML.
//! - `xmip/gesture` `{ text, places, view, gesture }` — what was done on the canvas,
//!   answered as that text edit and the places it leaves (`canvas::gesture`);
//! - `xmip/ports` `{ text, places, of }` — the ports of one Work Process,
//!   its Subscriptions by what is at their other end (`canvas::port`), `of`
//!   naming its part or the drawing it is of; null where the design has none;
//! - `xmip/publish` `{ text, directory }` — the design given to every node of
//!   its cluster, each its signed slice in the folder, or refused while the
//!   runtime finds a problem (`xmip_cluster_publish_v1`).
//!
//! What the file and its design mean is `xmip-core-configure`'s, behind the
//! runtime's library. What is here is the language server's part: the
//! canvas, what a gesture on it means, and the text edit, in the protocol's
//! positions.

use std::error::Error;
use std::fmt::{self, Display, Formatter};

use abi::ffi::status;
use abi::operate::design::{
    CLUSTER_PUBLISH_ENTRYPOINT, FILTER_STRUCTURE_ENTRYPOINT, FILTER_TEXT_ENTRYPOINT,
};
use abi::operate::words::CLUSTER_SAID_ENTRYPOINT;
use serde_json::{Value, json};

use crate::runtime::Runtime;
use crate::text::position;
use crate::unavailable::Unavailable;

/// The methods this file answers.
pub(crate) const METHODS: [&str; 9] = [
    VIEWS,
    PORTS,
    GESTURE,
    FILTER_STRUCTURE,
    FILTER_TEXT,
    EDIT,
    INTEGRATION,
    PUBLISH,
    crate::verification::METHOD,
];

const INTEGRATION: &str = "xmip/integration";

const VIEWS: &str = "xmip/views";
/// The view showing what runs where, in place of the design.
pub(crate) const NODES: &str = "nodes";
const PORTS: &str = "xmip/ports";
const GESTURE: &str = "xmip/gesture";
const FILTER_STRUCTURE: &str = "xmip/filterStructure";
const FILTER_TEXT: &str = "xmip/filterText";
const EDIT: &str = "xmip/edit";
const PUBLISH: &str = "xmip/publish";

/// Why a request was not answered.
#[derive(Debug)]
pub(crate) enum Unanswered {
    /// The parameters are not what the method takes.
    Params(String),
    /// The runtime could not be asked.
    Unavailable(Unavailable),
    /// The runtime refused, in its own sentence.
    Refused(String),
}

impl Display for Unanswered {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::Params(said) | Self::Refused(said) => f.write_str(said),
            Self::Unavailable(why) => Display::fmt(why, f),
        }
    }
}

impl Error for Unanswered {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Unavailable(why) => why.source(),
            Self::Params(_) | Self::Refused(_) => None,
        }
    }
}

/// Answer `method` over `params`. `document` is the cluster's file, the
/// text the request carries or the one the server holds for its uri.
///
/// # Errors
/// [`Unanswered`], saying which of the three it was.
pub(crate) fn answer(
    runtime: &Runtime,
    method: &str,
    params: &Value,
    document: Option<&str>,
) -> Result<Value, Unanswered> {
    let needed = |key: &str| Unanswered::Params(format!("{method} needs {key}"));

    match method {
        crate::verification::METHOD => crate::verification::answer(runtime, params),
        INTEGRATION => {
            let text = document.ok_or_else(|| needed("a text or an open uri"))?;
            let request = params
                .get("request")
                .ok_or_else(|| needed("an Integration request"))?;
            let answer = ask(
                runtime,
                abi::operate::design::INTEGRATION_ENTRYPOINT,
                text,
                &request.to_string(),
            )?;
            if request["action"] == "list" {
                Ok(json!({"names": parsed(&answer)?}))
            } else {
                Ok(json!({"document": answer}))
            }
        }
        VIEWS => {
            let text = document.ok_or_else(|| needed("a text or an open uri"))?;
            let read = runtime.reading(text)?;
            let views = &read.views;
            let cluster = json!({
                "name": views["cluster"],
                "short_name": views["short_name"],
                "file": params["file"].as_str().unwrap_or_default(),
            });
            let named = ask(runtime, CLUSTER_SAID_ENTRYPOINT, &cluster.to_string(), "")?;
            let (_, technologies) = runtime.technologies()?;
            let problems = runtime.problems(text)?;
            let places = params["places"].as_str().unwrap_or_default();
            let on_nodes = params["view"] == NODES;
            let runs = on_nodes.then(|| runtime.runs(text)).transpose()?;
            let runs = runs.as_deref();
            let canvas = crate::canvas::drawn(&read, &technologies, &problems, places, text, runs)?;
            Ok(json!({
                "cluster": views["cluster"],
                "document": views["document"],
                "views": views["views"],
                "references": views["references"],
                "named": parsed(&named)?,
                "canvas": canvas,
            }))
        }
        PORTS => {
            let text = document.ok_or_else(|| needed("a text or an open uri"))?;
            let asked: crate::canvas::Asked = serde_json::from_value(params["of"].clone())
                .map_err(|error| Unanswered::Params(format!("{method} needs of: {error}")))?;
            let (_, technologies) = runtime.technologies()?;
            let design = runtime.reading(text)?.design;
            let places = params["places"].as_str().unwrap_or_default();
            let ports = crate::canvas::ports(&design, &technologies, places, &asked)?;
            Ok(json!({ "ports": ports }))
        }
        PUBLISH => {
            let text = document.ok_or_else(|| needed("a text or an open uri"))?;
            let directory = params["directory"]
                .as_str()
                .ok_or_else(|| needed("a directory"))?;
            let to = json!({ "directory": directory }).to_string();
            parsed(&ask(runtime, CLUSTER_PUBLISH_ENTRYPOINT, text, &to)?)
        }
        GESTURE => {
            let text = document.ok_or_else(|| needed("a text or an open uri"))?;
            crate::canvas::gesture(runtime, params, text)
        }
        FILTER_STRUCTURE => {
            let filter = params["filter"]
                .as_str()
                .ok_or_else(|| needed("a filter"))?;
            parsed(&ask(runtime, FILTER_STRUCTURE_ENTRYPOINT, filter, "")?)
        }
        FILTER_TEXT => {
            let structure = params
                .get("structure")
                .ok_or_else(|| needed("a structure"))?;
            let text = ask(runtime, FILTER_TEXT_ENTRYPOINT, &structure.to_string(), "")?;
            Ok(json!({ "text": text }))
        }
        EDIT => {
            let text = document.ok_or_else(|| needed("a text or an open uri"))?;
            let edit = params.get("edit").ok_or_else(|| needed("an edit"))?;
            let edited = crate::edit::made(runtime, text, edit)?;
            Ok(text_edit(text, &edited))
        }
        _ => Err(Unanswered::Params(format!(
            "{method} is not a designer request"
        ))),
    }
}

pub(crate) fn ask(
    runtime: &Runtime,
    entrypoint: &'static str,
    input: &str,
    argument: &str,
) -> Result<String, Unanswered> {
    let answer = runtime
        .design(entrypoint, input, argument)
        .map_err(Unanswered::Unavailable)?;

    if answer.status == status::OK {
        Ok(answer.text)
    } else {
        Err(Unanswered::Refused(answer.text))
    }
}

pub(crate) fn parsed(text: &str) -> Result<Value, Unanswered> {
    serde_json::from_str(text).map_err(|error| Unanswered::Unavailable(Unavailable::NoJson(error)))
}

/// The views, each value that is text said without its quotes too, as a
/// person types it.
pub(crate) fn said_plainly(mut views: Value) -> Value {
    let entries = views["views"]
        .as_array_mut()
        .into_iter()
        .flatten()
        .filter_map(|view| view["entries"].as_array_mut())
        .flatten();
    for field in entries
        .filter_map(|entry| entry["fields"].as_array_mut())
        .flatten()
    {
        if let Some(plain) = field["value"].as_str().and_then(crate::canvas::plain) {
            field["plain"] = Value::from(plain);
        }
    }
    views
}

/// The one text edit that turns `old` into `new`: what lies between the
/// text they share at the start and at the end, in the protocol's
/// positions — lines, and UTF-16 code units within a line.
#[must_use]
pub(crate) fn text_edit(old: &str, new: &str) -> Value {
    let mut prefix = old
        .bytes()
        .zip(new.bytes())
        .take_while(|(a, b)| a == b)
        .count();
    while !old.is_char_boundary(prefix) || !new.is_char_boundary(prefix) {
        prefix -= 1;
    }

    let most = old.len().min(new.len()) - prefix;
    let mut suffix = old
        .bytes()
        .rev()
        .zip(new.bytes().rev())
        .take(most)
        .take_while(|(a, b)| a == b)
        .count();
    while !old.is_char_boundary(old.len() - suffix) || !new.is_char_boundary(new.len() - suffix) {
        suffix -= 1;
    }

    json!({
        "range": {
            "start": position(old, prefix),
            "end": position(old, old.len() - suffix),
        },
        "newText": &new[prefix..new.len() - suffix],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::assert_matches;

    /// The runtime the estate built, when it built one.
    fn built() -> Option<Runtime> {
        crate::built::runtime_library()
            .map(|path| Runtime::load(&path).expect("the built runtime loads"))
    }

    /// A cluster's file holding one Xmip Application as a section. It
    /// declares no node, so it names none.
    const ORDERS: &str = "# The cluster's one file.\n[service]\nname = \"xmip\"\n\n\
                          [[receive_locations]]\nname = \"drop\"\n\
                          address = \"/in\"\n\n\
                          [[xmip_applications]]\nname = \"Orders\"\n\n\
                          [[xmip_applications.receive_ports]]\nname = \"Orders\"\n\n\
                          [[xmip_applications.receive_locations]]\nname = \"OrdersIn\"\n\
                          receive_port = \"Orders\"\ndepth = \"light\"\n\n\
                          [[xmip_applications.work_processes]]\nname = \"Approval\"\n\n\
                          [[xmip_applications.send_ports]]\nname = \"Billing\"\n\n\
                          [[xmip_applications.subscriptions]]\nid = \"billing\"\n\
                          destination = { send-port = \"Billing\" }\n\
                          filter = 'message.MessageType == \"Order\"'\n";

    fn edited(runtime: &Runtime, edit: &Value) -> String {
        let answered =
            answer(runtime, EDIT, &json!({ "edit": edit }), Some(ORDERS)).expect("edits");
        applied(ORDERS, &answered)
    }

    /// One of the Application's own edits, made to its section.
    fn of_orders(edit: &Value) -> Value {
        json!({ "application": { "application": "Orders", "edit": edit } })
    }

    /// The text edit applied the way an editor applies it.
    fn applied(text: &str, edit: &Value) -> String {
        let offset = |at: &Value| {
            let line = usize::try_from(at["line"].as_u64().expect("a line")).expect("fits");
            let character = at["character"].as_u64().expect("a character");
            let start: usize = text.split_inclusive('\n').take(line).map(str::len).sum();
            let within = text[start..].chars().scan(0u64, |units, c| {
                let here = *units;
                *units += u64::try_from(c.len_utf16()).expect("fits");
                Some((here, c.len_utf8()))
            });
            start
                + within
                    .take_while(|(units, _)| *units < character)
                    .map(|(_, n)| n)
                    .sum::<usize>()
        };
        let (from, to) = (
            offset(&edit["range"]["start"]),
            offset(&edit["range"]["end"]),
        );
        format!(
            "{}{}{}",
            &text[..from],
            edit["newText"].as_str().expect("text"),
            &text[to..]
        )
    }

    #[test]
    fn a_text_edit_is_what_lies_between_the_shared_start_and_end() {
        let edit = text_edit("a = 1\nb = 2\n", "a = 1\nb = 3\n");

        assert_eq!(edit["range"]["start"], json!({ "line": 1, "character": 4 }));
        assert_eq!(edit["range"]["end"], json!({ "line": 1, "character": 5 }));
        assert_eq!(edit["newText"], "3");

        let wide = "name = \"\u{1F600}x\"\n";
        let edit = text_edit(wide, "name = \"\u{1F600}y\"\n");
        assert_eq!(edit["range"]["start"]["character"], 10, "UTF-16 units");
        assert_eq!(applied(wide, &edit), "name = \"\u{1F600}y\"\n");
        assert_eq!(applied("abc", &text_edit("abc", "abc")), "abc");
    }

    #[test]
    fn the_views_come_from_the_runtime_with_the_canvas_they_are_drawn_on() {
        let Some(runtime) = built() else { return };
        let views = answer(&runtime, VIEWS, &json!({}), Some(ORDERS)).expect("views");

        // The cluster as every surface shows it, by the runtime's rule: the
        // file here names no cluster and declares no short name.
        assert_eq!(views["named"]["shown"], "");
        let named = ORDERS.replace("[service]\n", "[service]\nshort_name = \"Ab\"\n");
        let file = json!({ "file": "c/a.xmip" });
        let said = answer(&runtime, VIEWS, &file, Some(&named)).expect("views");
        assert_eq!(said["named"]["shown"], "Ab");
        // A file declaring a short name and no cluster_name names its
        // cluster by it (`configure::cluster::cluster_name`), so the
        // tooltip says it once, as the cluster's (`ClusterNamed::title`).
        assert_eq!(said["named"]["title"], "a · cluster Ab · from c/a.xmip");

        let kinds = views["views"].as_array().expect("views").iter();
        let kinds = kinds
            .map(|view| view["kind"].as_str().expect("kind"))
            .collect::<Vec<_>>();
        // The kinds and their order are the runtime's, held by xmip-core-configure's
        // own test; here the designer only needs the views it draws.
        assert_eq!(kinds[0], "cluster");
        let of = |wanted: &str| {
            let at = kinds.iter().position(|kind| *kind == wanted).expect(wanted);
            &views["views"][at]
        };
        let route = of("route");
        let routes = &route["entries"][0]["routes"];

        let ids = routes["nodes"].as_array().expect("nodes").iter();
        let ids = ids
            .map(|node| node["id"].as_str().expect("id"))
            .collect::<Vec<_>>();
        assert_eq!(
            ids,
            [
                "receive-location:OrdersIn",
                "subscription:billing",
                "work-process:Approval",
                "send-port:Billing"
            ]
        );
        assert_eq!(
            routes["nodes"][1]["summary"],
            "message.MessageType == \"Order\""
        );
        assert_eq!(routes["edges"].as_array().expect("edges").len(), 2);
        assert_eq!(routes["operators"][0], "==");
        assert_eq!(routes["kinds"][4], "expression");
        assert_eq!(
            of("receive-location")["entries"][0]["section"],
            json!(["receive_locations", "drop"])
        );
        assert!(
            of("receive-location")["entries"][0]["offered"].is_array(),
            "offered"
        );
        assert_eq!(
            of("receive-port")["entries"][0]["section"],
            json!(["xmip_applications", "Orders", "receive_ports", "Orders"])
        );
    }

    /// The large Message switch reaches the designer from the runtime with
    /// no code here: offered with its meaning where a Receive Port does not
    /// write it, explained where a Send Port does, each route node saying
    /// whether it takes large Messages and the graph what that means, the
    /// one meaning throughout (ADR-0018, amendment 2026-12-03).
    #[test]
    fn the_large_message_switch_arrives_offered_explained_and_marked() {
        const SWITCH: &str = "allow_large_message";
        let Some(runtime) = built() else { return };
        let switched = ORDERS.replace(
            "name = \"Billing\"\n",
            &format!("name = \"Billing\"\n{SWITCH} = true\n"),
        );
        let views = answer(&runtime, VIEWS, &json!({}), Some(&switched)).expect("views");
        let of = |kind: &str| {
            let views = views["views"].as_array().expect("views").iter();
            views
                .filter(|view| view["kind"] == kind)
                .flat_map(|view| view["entries"].as_array().expect("entries"))
                .next()
                .unwrap_or_else(|| panic!("an entry of {kind}"))
                .clone()
        };
        let named = |entry: &Value, list: &str, key: &Value| {
            entry[list]
                .as_array()
                .expect(list)
                .iter()
                .find(|one| one["key"] == *key)
                .cloned()
                .unwrap_or_else(|| panic!("{key} among the {list} of {entry}"))
        };

        let offered = named(&of("receive-port"), "offered", &json!(SWITCH));
        assert_eq!(offered["kind"], "boolean");
        let meaning = offered["meaning"].as_str().unwrap_or_default();
        assert!(meaning.contains("large Messages"), "{offered}");
        let written = named(&of("send-port"), "fields", &json!([SWITCH]));
        assert_eq!(written["meaning"], meaning);

        let route = of("route");
        let routes = &route["routes"];
        let large = routes["nodes"].as_array().expect("nodes").iter();
        let large = large
            .filter(|node| node["large"] == true)
            .map(|node| node["id"].as_str().expect("id"))
            .collect::<Vec<_>>();
        assert_eq!(large, ["send-port:Billing"]);
        assert_eq!(routes["large_meaning"], meaning);
    }

    #[test]
    fn a_filter_goes_to_its_structure_and_back_byte_for_byte() {
        let Some(runtime) = built() else { return };
        let filter = "message.Urgent.is_some() || !(message.Amount < 10)";

        let structure = answer(
            &runtime,
            FILTER_STRUCTURE,
            &json!({ "filter": filter }),
            None,
        )
        .expect("structure");
        assert_eq!(structure["shape"], "group");
        assert_eq!(structure["join"], "or");

        let text = answer(
            &runtime,
            FILTER_TEXT,
            &json!({ "structure": structure }),
            None,
        )
        .expect("text");
        assert_eq!(text["text"], filter);

        let refused = answer(
            &runtime,
            FILTER_STRUCTURE,
            &json!({ "filter": "{ x = 1 }" }),
            None,
        );
        assert_matches!(refused, Err(Unanswered::Refused(_)), "{refused:?}");
    }

    #[test]
    fn each_edit_comes_back_as_the_text_edit_that_makes_it() {
        let Some(runtime) = built() else { return };

        let added = edited(
            &runtime,
            &of_orders(&json!({ "add-subscription": {
            "id": "approval", "target": "work-process:Approval" } })),
        );
        assert!(
            added.ends_with(
                "\n[[xmip_applications.subscriptions]]\nid = \"approval\"\n\
            destination = { work-process = \"Approval\" }\nfilter = \"true\"\n"
            ),
            "{added}"
        );

        let filtered = edited(
            &runtime,
            &of_orders(&json!({ "set-filter": { "subscription": "billing",
            "filter": { "shape": "condition", "property": "message.Amount", "operator": ">",
                        "value": "1000", "kind": "integer" } } })),
        );
        assert!(
            filtered.contains("filter = \"message.Amount > 1000\"\n"),
            "{filtered}"
        );

        let connected = edited(
            &runtime,
            &of_orders(&json!({ "connect": {
            "subscription": "billing", "target": "work-process:Approval" } })),
        );
        assert_eq!(
            connected,
            ORDERS.replace(
                "{ send-port = \"Billing\" }",
                "{ work-process = \"Approval\" }"
            )
        );

        for (edit, name) in [
            ("add-receive-location", "Drop"),
            ("add-work-process", "Audit"),
            ("add-send-port", "Ledger"),
        ] {
            let added = edited(&runtime, &of_orders(&json!({ edit: { "name": name } })));
            assert!(added.contains(&format!("name = \"{name}\"\n")), "{added}");
        }

        let moved = edited(
            &runtime,
            &json!({ "set": { "section": ["receive_locations", "drop"],
                              "key": ["address"], "value": "\"/srv/in\"" } }),
        );
        assert_eq!(moved, ORDERS.replace("\"/in\"", "\"/srv/in\""));

        let refused = answer(
            &runtime,
            EDIT,
            &json!({ "edit": of_orders(&json!({ "connect": {
            "subscription": "billing", "target": "send-port:Audit" } })) }),
            Some(ORDERS),
        );
        assert_matches!(refused, Err(Unanswered::Refused(_)), "{refused:?}");
    }
}
