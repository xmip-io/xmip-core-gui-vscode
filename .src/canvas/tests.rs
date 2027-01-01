//! The canvas over the built runtime: what is drawn of a file, and what
//! each gesture writes to it.

use super::*;
use crate::runtime::Runtime;

mod edited;
mod line;
mod nodes;
mod party;
mod port;
mod problem;

/// The runtime the estate built, when it built one.
fn built() -> Option<Runtime> {
    crate::built::runtime_library().map(|path| Runtime::load(&path).expect("the runtime loads"))
}

/// A design beside its places, as the editor holds the two.
struct Desk {
    runtime: Runtime,
    text: String,
    places: String,
}

impl Desk {
    fn new(text: &str) -> Option<Self> {
        Some(Self {
            runtime: built()?,
            text: text.to_string(),
            places: String::new(),
        })
    }

    fn drawn(&self) -> Value {
        self.viewed("")
    }

    fn viewed(&self, view: &str) -> Value {
        let params = json!({ "places": self.places, "view": view });
        let views = crate::designer::answer(&self.runtime, "xmip/views", &params, Some(&self.text));
        views.expect("views")["canvas"].clone()
    }

    fn tried(&self, made: &Value) -> Result<Value, Unanswered> {
        let params = json!({ "places": self.places, "gesture": made });
        gesture(&self.runtime, &params, &self.text)
    }

    /// `gesture` made, as the editor applies it.
    fn done(&mut self, gesture: &Value) -> Value {
        let answer = self
            .tried(gesture)
            .unwrap_or_else(|why| panic!("{gesture}: {why}"));
        if let Some(edit) = answer.get("edit") {
            let at = |end: &str| {
                crate::text::offset(&self.text, &edit["range"][end]).expect("a position")
            };
            let new = edit["newText"].as_str().expect("text");
            self.text.replace_range(at("start")..at("end"), new);
        }
        if let Some(places) = answer["places"].as_str() {
            self.places = places.to_string();
        }
        self.text
            .parse::<toml::Table>()
            .unwrap_or_else(|why| panic!("{why}\n{}", self.text));
        answer
    }

    fn refused(&self, gesture: &Value) -> String {
        match self.tried(gesture) {
            Err(Unanswered::Refused(said)) => said,
            other => panic!("{gesture} answered {other:?}"),
        }
    }

    fn part(&self, name: &str) -> Value {
        let drawn = self.drawn();
        let parts = drawn["parts"].as_array().expect("parts");
        let found = parts.iter().find(|part| part["name"] == name);
        let mut found = found
            .unwrap_or_else(|| panic!("no part '{name}' in {parts:?}"))
            .clone();
        // What is said of it, beside it.
        let issues = drawn["issues"].as_array().expect("issues").iter();
        let own = issues.filter(|issue| issue["owner"] == found["id"]);
        found["marks"] = own.map(|issue| issue["said"].clone()).collect();
        found
    }

    fn lines(&self, relation: &str) -> Vec<Value> {
        let drawn = self.drawn();
        let lines = drawn["lines"].as_array().expect("lines").iter();
        lines
            .filter(|line| line["relation"] == relation)
            .cloned()
            .collect()
    }

    fn drop(&mut self, tool: &Value, on: Option<&str>, at: [f64; 2]) -> Value {
        let on = on.map(|name| self.part(name)["id"].clone());
        self.done(&json!({ "drop": { "tool": tool, "on": on, "at": at } }))
    }

    fn connect(&mut self, from: &str, to: &str) -> Value {
        let (from, to) = (self.part(from)["id"].clone(), self.part(to)["id"].clone());
        self.done(&json!({ "connect": { "from": from, "to": to } }))
    }
}

fn kind(kind: &str) -> Value {
    json!({ "kind": kind })
}

const HEAD: &str = "# The cluster's one file.\n[service]\nshort_name = \"Demo\"\n";
const ORDERS: &str = "# The cluster's one file.\n[service]\nshort_name = \"Demo\"\n\n\
    [[xmip_applications]]\nname = \"Orders\"\n\n\
    [[xmip_applications.receive_ports]]\nname = \"In\" # kept\n\n\
    [[xmip_applications.receive_locations]]\nname = \"Pickup\"\nreceive_port = \"In\"\n\n\
    [[xmip_applications.work_processes]]\nname = \"Approval\"\n\n\
    [[xmip_applications.send_ports]]\nname = \"Billing\"\nsend_locations = [\"First\"]\n\n\
    [[xmip_applications.subscriptions]]\nid = \"bills\"\n\
    destination = { send-port = \"Billing\" }\nfilter = 'message.MessageType == \"Order\"'\n";

fn marked(part: &Value, words: &str) -> bool {
    let marks = part["marks"].as_array().expect("marks").iter();
    marks
        .filter_map(Value::as_str)
        .any(|mark| mark.contains(words))
}

#[test]
fn a_tool_dropped_on_an_empty_file_makes_the_part_there_with_its_name_to_type_over() {
    let Some(mut desk) = Desk::new(HEAD) else {
        return;
    };
    let answer = desk.drop(&kind("receive-port"), None, [203.0, 98.0]);
    let part = desk.part("Receive Port");
    assert_eq!(answer["naming"], part["id"]);
    assert_eq!(answer["selected"], json!([part["id"]]));
    assert_eq!((&part["x"], &part["y"]), (&json!(200.0), &json!(100.0)));
    assert!(desk.text.starts_with(HEAD), "{}", desk.text);

    desk.drop(&kind("receive-port"), None, [203.0, 98.0]);
    let second = desk.part("Receive Port 2");
    assert_eq!(second["y"], 180.0, "clear of the first");
}

#[test]
fn every_transport_the_runtime_carries_is_a_tool_and_makes_a_location_of_it() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let drawn = desk.drawn();
    let boxes = drawn["toolboxes"].as_array().expect("toolboxes");
    let of = |title: &str| {
        let found = boxes.iter().find(|one| one["title"] == title);
        found.map_or_else(Vec::new, |one| {
            one["offers"].as_array().cloned().unwrap_or_default()
        })
    };
    let transports = of("Transports");
    let sftp = transports
        .iter()
        .find(|one| one["label"] == "sftp")
        .expect("sftp");
    assert!(
        sftp["takes"]
            .as_array()
            .is_some_and(|takes| takes.contains(&json!("send-port")))
    );
    assert_eq!(of("Work Processes")[0]["label"], "Approval");

    desk.drop(&sftp["tool"], Some("In"), [0.0, 0.0]);
    let location = desk.part("Receive Location");
    assert_eq!(location["transport"], "sftp");
    assert!(marked(&location, "names no place"), "{location}");
    assert!(marked(&location, "missing field `node`"), "{location}");

    desk.drop(&sftp["tool"], Some("Billing"), [0.0, 0.0]);
    assert_eq!(desk.part("Send Location")["transport"], "sftp");
    desk.done(
        &json!({ "address": { "id": desk.part("Send Location")["id"],
        "address": "sftp://partner/in" } }),
    );
    let file = json!({ "transport": "file" });
    desk.drop(&file, Some("Send Location"), [0.0, 0.0]);
    assert!(
        desk.text.contains("address = \"file://partner/in\""),
        "{}",
        desk.text
    );

    // Each makes its Location in a design of its own.
    for one in &transports {
        desk.text = ORDERS.to_string();
        desk.places.clear();
        desk.drop(&one["tool"], Some("In"), [0.0, 0.0]);
        assert_eq!(desk.part("Receive Location")["transport"], one["label"]);
    }
}

#[test]
fn a_contract_and_a_work_process_of_the_design_are_tools() {
    let text = ORDERS.replace(
        "name = \"In\" # kept\n",
        "name = \"In\" # kept\ncontract = \"edi\"\n",
    );
    let Some(mut desk) = Desk::new(&text) else {
        return;
    };
    let drawn = desk.drawn();
    let boxes = drawn["toolboxes"].to_string();
    assert!(boxes.contains("\"contract\":\"edi\""), "{boxes}");
    desk.drop(&json!({ "contract": "edi" }), Some("Pickup"), [0.0, 0.0]);
    assert_eq!(desk.text.matches("contract = \"edi\"").count(), 2);
    let approval = desk.part("Approval");
    let section = &approval["sections"][0];
    desk.drop(&json!({ "process": section }), Some("In"), [0.0, 0.0]);
    let routed = desk.lines("subscription");
    assert!(
        routed.iter().any(|line| line["to"] == approval["id"]),
        "{routed:?}"
    );
}

#[test]
fn moved_parts_are_kept_beside_the_design_and_arranged_anew() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let arranged = desk.drawn();
    let id = desk.part("In")["id"].clone();
    let moved = desk.done(&json!({ "move": { "parts": [{ "id": id, "x": 512.0, "y": -3.0 }] } }));
    assert!(
        moved.get("edit").is_none(),
        "the design is untouched: {moved}"
    );
    let part = desk.part("In");
    assert_eq!((&part["x"], &part["y"]), (&json!(510.0), &json!(0.0)));
    desk.done(&json!("arrange"));
    assert_eq!(desk.drawn()["parts"], arranged["parts"]);
}

#[test]
fn no_two_arranged_boxes_stand_on_each_other() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    for tool in [
        "party",
        "correlation",
        "node",
        "module",
        "prepare",
        "debatch",
        "send-port",
    ] {
        for _ in 0..3 {
            desk.drop(&kind(tool), None, [300.0, 100.0]);
        }
    }
    desk.done(&json!("arrange"));
    let drawn = desk.drawn();
    let at: Vec<(f64, f64)> = drawn["parts"]
        .as_array()
        .expect("parts")
        .iter()
        .map(|part| {
            (
                part["x"].as_f64().expect("x"),
                part["y"].as_f64().expect("y"),
            )
        })
        .collect();
    for (nth, one) in at.iter().enumerate() {
        for other in &at[nth + 1..] {
            let apart = (one.0 - other.0).abs() >= 2.0 * HALF_WIDTH
                || (one.1 - other.1).abs() >= 2.0 * HALF_HEIGHT;
            assert!(apart, "{one:?} {other:?}");
        }
    }
}

#[test]
fn a_file_with_no_integration_and_places_that_do_not_read_are_answered() {
    let Some(mut desk) = Desk::new(HEAD) else {
        return;
    };
    assert_eq!(desk.drawn()["parts"], json!([]));
    desk.places = "not toml [".to_string();
    assert!(
        desk.refused(&json!("arrange"))
            .contains("places does not read")
    );
}

/// The issue saying `words`.
fn issue(drawn: &Value, words: &str) -> Value {
    let issues = drawn["issues"].as_array().expect("issues");
    let says = |one: &&Value| {
        one["said"]
            .as_str()
            .is_some_and(|said| said.contains(words))
    };
    let found = issues.iter().find(says);
    found
        .unwrap_or_else(|| panic!("nothing says '{words}' in {issues:?}"))
        .clone()
}

#[test]
fn a_work_process_keeps_the_file_it_is_drawn_in_and_none_outside_the_design_s_folder() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let text = desk.text.clone();
    let draw = |id: &Value, file: &str| json!({ "draw": { "id": id, "file": file } });
    let id = desk.part("Approval")["id"].clone();
    desk.done(&draw(&id, "flows/approval.bpmn"));
    assert_eq!(desk.part("Approval")["drawing"], "flows/approval.bpmn");
    assert_eq!(desk.text, text, "where it is drawn changes no design");
    for outside in [
        "../a.bpmn",
        "/a.bpmn",
        "C:/a.bpmn",
        "a\\..\\b.bpmn",
        "",
        "a//b",
    ] {
        let said = desk.refused(&draw(&id, outside));
        assert!(said.contains("not beside the design"), "{outside}: {said}");
    }
    let port = desk.part("In")["id"].clone();
    assert!(
        desk.refused(&draw(&port, "a.bpmn"))
            .contains("no Work Process")
    );
}

#[test]
fn a_text_with_the_editor_s_line_ends_keeps_them_through_a_gesture() {
    let Some(mut desk) = Desk::new(&ORDERS.replace('\n', "\r\n")) else {
        return;
    };
    desk.drop(&kind("receive-port"), None, [0.0, 0.0]);
    let bare = desk.text.replace("\r\n", "").contains('\n');
    assert!(!bare, "{:?}", desk.text);
}
