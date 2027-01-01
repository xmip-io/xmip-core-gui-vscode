//! The ports of a Work Process: read from the Subscriptions, and each act on
//! one written as a Subscription.

use super::*;

impl Desk {
    fn ports(&self, of: &Value) -> Value {
        let params = json!({ "places": self.places, "of": of });
        let answer =
            crate::designer::answer(&self.runtime, "xmip/ports", &params, Some(&self.text));
        answer.expect("ports")["ports"].clone()
    }

    fn of(&self, name: &str) -> Value {
        self.ports(&json!({ "id": self.part(name)["id"] }))
    }

    /// A port of `process` on `side`, holding `held` and led to `end`.
    fn port(&mut self, process: &str, side: &str, held: &[&Value], end: Option<&str>) -> Value {
        let made = json!({ "port": { "process": self.part(process)["id"], "side": side,
            "subscriptions": held, "end": end.map(|end| self.part(end)["id"].clone()) } });
        self.done(&made)
    }
}

fn count(ports: &Value) -> usize {
    ports.as_array().map_or(0, Vec::len)
}

fn says(open: &Value, words: &str) -> bool {
    open.as_str().is_some_and(|said| said.contains(words))
}

#[test]
fn an_end_chosen_for_a_port_is_the_subscription_a_drawn_line_would_be() {
    let (Some(mut desk), Some(mut drawn)) = (Desk::new(ORDERS), Desk::new(ORDERS)) else {
        return;
    };
    desk.port("Approval", "receives", &[], Some("In"));
    drawn.connect("In", "Approval");
    assert_eq!((&desk.text, &desk.places), (&drawn.text, &drawn.places));
    desk.port("Approval", "publishes", &[], Some("Billing"));
    drawn.connect("Approval", "Billing");
    assert_eq!((&desk.text, &desk.places), (&drawn.text, &drawn.places));

    let ports = desk.of("Approval");
    let (left, right) = (&ports["receives"][0], &ports["publishes"][0]);
    assert_eq!(
        (&left["name"], &left["title"]),
        (&json!("In"), &json!("Receive Port"))
    );
    assert_eq!(right["name"], "Billing");
    let one = &right["subscriptions"][0];
    assert!(says(&one["open"], "takes every Message"), "{one}");
    // A second one to the same end stands in the same port.
    desk.port("Approval", "publishes", &[], Some("Billing"));
    let ports = desk.of("Approval");
    assert_eq!(count(&ports["publishes"]), 1);
    assert_eq!(count(&ports["publishes"][0]["subscriptions"]), 2);
}

#[test]
fn a_port_left_for_later_is_not_published_until_its_end_is_chosen() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    for (side, field) in [("receives", "filter"), ("publishes", "destination")] {
        let made = desk.port("Approval", side, &[], None);
        let ports = desk.of("Approval");
        let port = &ports[side][0];
        assert!(port.get("end").is_none(), "{port}");
        assert!(says(&port["open"], "Choose"), "{port}");
        assert_eq!(port["subscriptions"][0]["id"], made["selected"][0]);
        let missing = format!("missing field `{field}`");
        assert!(!issue(&desk.drawn(), &missing).is_null());
        // The others keep their filters meanwhile.
        let bills = desk.lines("subscription");
        let bills = bills.iter().find(|line| line["name"] == "bills");
        assert_eq!(
            bills.expect("bills")["summary"],
            "message.MessageType == \"Order\""
        );

        let end = if side == "receives" { "In" } else { "Billing" };
        desk.port("Approval", side, &[&made["selected"][0]], Some(end));
        let ports = desk.of("Approval");
        assert_eq!(ports[side][0]["name"], end, "{ports}");
        assert_eq!(ports[side][0]["subscriptions"][0]["summary"], "true");
        let said = desk.drawn()["issues"].to_string();
        assert!(!said.contains(&missing), "{said}");
    }
}

#[test]
fn a_subscription_between_two_work_processes_is_one_in_a_port_of_each() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    desk.drop(&kind("work-process"), None, [400.0, 400.0]);
    desk.port("Approval", "publishes", &[], Some("Work Process"));
    assert_eq!(desk.text.matches("work-process = ").count(), 1);
    let (first, second) = (desk.of("Approval"), desk.of("Work Process"));
    let held = |ports: &Value| ports[0]["subscriptions"][0]["id"].clone();
    assert_eq!(held(&first["publishes"]), held(&second["receives"]));
    assert_eq!(second["receives"][0]["name"], "Approval");
    // Its filter, set from either, is the one filter.
    let filter = json!({ "shape": "condition", "property": "message.Amount", "operator": ">",
                         "value": "4", "kind": "integer" });
    desk.done(&json!({ "filter": { "line": held(&first["publishes"]), "filter": filter } }));
    let one = desk.of("Work Process")["receives"][0]["subscriptions"][0].clone();
    assert_eq!(one["summary"], "message.Amount > 4");
    assert!(one.get("open").is_none(), "{one}");
}

#[test]
fn what_nothing_is_said_to_publish_is_listed_and_taken_by_the_one_that_does() {
    let text = ORDERS.replace(
        "[[xmip_applications.receive_locations]]",
        "[[xmip_applications.receive_ports]]\nname = \"Other\"\n\n\
         [[xmip_applications.receive_locations]]",
    );
    let Some(mut desk) = Desk::new(&text) else {
        return;
    };
    let ports = desk.of("Approval");
    assert_eq!(count(&ports["publishes"]), 0);
    let bills = &ports["unassigned"][0]["subscriptions"][0]["id"];
    assert_eq!(ports["unassigned"][0]["name"], "Billing");
    desk.port("Approval", "publishes", &[bills], None);
    assert_eq!(
        desk.text, text,
        "what publishes it is no part of the design"
    );
    let ports = desk.of("Approval");
    assert_eq!(count(&ports["unassigned"]), 0);
    assert_eq!(ports["publishes"][0]["subscriptions"][0]["name"], "bills");
}

#[test]
fn a_drawing_finds_its_work_process_by_the_places_and_then_by_its_unit() {
    let text = ORDERS.replace(
        "name = \"Approval\"\n",
        "name = \"Approval\"\nmodule = \"flows\"\nunit = \"approve\"\n",
    );
    let Some(mut desk) = Desk::new(&text) else {
        return;
    };
    let drawing = |file: &str, process: &str| json!({ "file": file, "process": process });
    let named = |ports: Value| ports["process"]["name"].clone();
    assert_eq!(named(desk.ports(&drawing("a.bpmn", "approve"))), "Approval");
    assert!(desk.ports(&drawing("a.bpmn", "other")).is_null());
    let id = desk.part("Approval")["id"].clone();
    desk.done(&json!({ "draw": { "id": id, "file": "b.bpmn" } }));
    assert_eq!(named(desk.ports(&drawing("b.bpmn", "other"))), "Approval");
    assert!(desk.ports(&drawing("a.bpmn", "approve")).is_null());
}

#[test]
fn a_port_takes_what_a_work_process_receives_from_or_publishes_to_and_nothing_else() {
    let Some(desk) = Desk::new(ORDERS) else {
        return;
    };
    let id = |name: &str| desk.part(name)["id"].clone();
    let ports = desk.of("Approval");
    let names = |ends: &Value| {
        let ends = ends.as_array().expect("ends").iter();
        ends.map(|end| end["name"].clone()).collect::<Vec<_>>()
    };
    assert_eq!(names(&ports["offers"]["receives"]), ["In"]);
    assert_eq!(names(&ports["offers"]["publishes"]), ["Billing"]);
    let port = |process: &str, side: &str, end: &str| json!({ "port": { "process": id(process), "side": side, "end": id(end) } });
    let said = desk.refused(&port("Approval", "receives", "Billing"));
    assert!(said.contains("receives nothing from"), "{said}");
    let said = desk.refused(&port("Billing", "receives", "In"));
    assert!(said.contains("no Work Process"), "{said}");
    let held = json!({ "port": { "process": id("Approval"), "side": "publishes",
        "subscriptions": [id("Pickup")], "end": id("Billing") } });
    assert!(desk.refused(&held).contains("no Subscription"));
}
