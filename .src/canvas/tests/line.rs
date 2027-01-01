//! Lines drawn on the canvas, and what a Subscription that lost its
//! destination becomes.

use super::*;

#[test]
fn a_part_is_joined_to_the_one_that_takes_it() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    desk.drop(&kind("transformation"), Some("In"), [0.0, 0.0]);
    assert!(
        desk.text.contains("transform = \"Transformation\""),
        "{}",
        desk.text
    );
    desk.drop(&kind("send-location"), Some("Billing"), [0.0, 0.0]);
    let order = "send_locations = [\"First\", \"Send Location\"]";
    assert!(desk.text.contains(order), "{}", desk.text);
    desk.drop(&kind("work-process"), Some("In"), [0.0, 0.0]);
    let lines = desk.lines("subscription");
    assert!(
        lines
            .iter()
            .any(|line| line["name"] == "In to Work Process"),
        "{lines:?}"
    );
    desk.drop(&kind("party"), Some("Pickup"), [0.0, 0.0]);
    assert!(
        desk.text.contains("from_party = \"Party\""),
        "{}",
        desk.text
    );
    assert!(desk.text.contains("name = \"In\" # kept"), "comments stay");
}

#[test]
fn a_drawn_line_is_a_subscription_with_its_own_filter_and_ends_that_are_led() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let made = desk.connect("In", "Approval");
    let line = desk.lines("subscription").pop().expect("a line");
    assert_eq!(made["selected"], json!([line["id"]]));
    assert_eq!(line["from"], desk.part("In")["id"]);

    let filter = json!({ "shape": "condition", "property": "message.Amount", "operator": ">",
                         "value": "1000", "kind": "integer" });
    desk.done(&json!({ "filter": { "line": line["id"], "filter": filter } }));
    assert!(
        desk.text.contains("filter = \"message.Amount > 1000\""),
        "{}",
        desk.text
    );

    let to = desk.part("Billing")["id"].clone();
    desk.done(&json!({ "retarget": { "line": line["id"], "end": "to", "to": to } }));
    assert!(
        !desk.text.contains("work-process = \"Approval\""),
        "{}",
        desk.text
    );
    let from = desk.part("Approval")["id"].clone();
    let before = desk.text.clone();
    desk.done(&json!({ "retarget": { "line": line["id"], "end": "from", "to": from } }));
    assert_eq!(
        desk.text, before,
        "where a line is drawn from is no part of the design"
    );
    let line = desk.lines("subscription").pop().expect("a line");
    assert_eq!(line["from"], from);
    assert_eq!(line["summary"], "message.Amount > 1000", "{line}");

    desk.drop(&kind("send-port-group"), None, [600.0, 500.0]);
    desk.connect("In", "Send Port Group");
    assert!(
        desk.text.contains("{ send-group = \"Send Port Group\" }"),
        "{}",
        desk.text
    );
}

#[test]
fn a_line_that_means_nothing_is_refused_and_changes_nothing() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let id = |desk: &Desk, name: &str| desk.part(name)["id"].clone();
    let across = json!({ "connect": { "from": id(&desk, "Pickup"), "to": id(&desk, "Billing") } });
    assert!(desk.refused(&across).contains("nothing in a design joins"));
    let line = desk.lines("subscription").pop().expect("a line")["id"].clone();
    let wrong = json!({ "retarget": { "line": line, "end": "to", "to": id(&desk, "Pickup") } });
    assert!(desk.refused(&wrong).contains("cannot lead to"));
    assert!(
        desk.refused(&json!({ "delete": { "ids": ["gone"] } }))
            .contains("no longer")
    );
    desk.drop(&kind("route"), None, [0.0, 900.0]);
    desk.drop(&kind("send-port"), None, [0.0, 900.0]);
    let apart = json!({ "connect": { "from": id(&desk, "In"), "to": id(&desk, "Send Port") } });
    let port = desk.part("Send Port");
    if port["integration"] != "Orders" {
        assert!(desk.refused(&apart).contains("stays within one"));
    }
    let params =
        json!({ "gesture": { "drop": { "tool": { "kind": "[[service]]" }, "at": [0, 0] } } });
    let hostile = gesture(&desk.runtime, &params, ORDERS);
    assert!(hostile.is_err(), "{hostile:?}");
}

#[test]
fn a_subscription_that_lost_its_destination_is_a_part_and_is_routed_again() {
    let text = ORDERS.replace("send-port = \"Billing\"", "send-port = \"Gone\"");
    let Some(mut desk) = Desk::new(&text) else {
        return;
    };
    let lost = desk.part("bills");
    assert!(
        marked(&lost, "Send Port 'Gone' is not in the design"),
        "{lost}"
    );
    desk.connect("bills", "Approval");
    assert!(
        desk.text.contains("{ work-process = \"Approval\" }"),
        "{}",
        desk.text
    );
    assert_eq!(desk.lines("subscription").len(), 1);
}
