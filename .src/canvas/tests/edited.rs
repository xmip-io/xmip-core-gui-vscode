//! A part renamed, deleted, copied and pasted, with all that names it.

use super::*;

#[test]
fn a_part_is_renamed_with_all_that_names_it_and_keeps_its_place() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let rename = |desk: &Desk, old: &str, new: &str| {
        let id = &desk.part(old)["id"];
        json!({ "rename": { "id": id, "name": new } })
    };
    desk.done(&json!({ "move": { "parts": [
        { "id": desk.part("In")["id"], "x": 700.0, "y": 700.0 }] } }));
    let step = rename(&desk, "In", "Orders \"in\"");
    desk.done(&step);
    assert_eq!(desk.part("Orders \"in\"")["x"], 700.0);
    let step = rename(&desk, "First", "Archive");
    desk.done(&step);
    assert!(
        desk.text.contains("send_locations = [\"Archive\"]"),
        "{}",
        desk.text
    );
    let step = rename(&desk, "Billing", "  ");
    assert!(desk.refused(&step).contains("empty"));
    let line = desk.lines("subscription")[0]["id"].clone();
    desk.done(&json!({ "rename": { "id": line, "name": "All bills" } }));
    assert!(desk.text.contains("id = \"All bills\""), "{}", desk.text);
}

#[test]
fn deleting_takes_what_named_the_part_with_it() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let ids: Vec<Value> = ["Billing", "First", "In"]
        .iter()
        .map(|name| desk.part(name)["id"].clone())
        .collect();
    desk.done(&json!({ "delete": { "ids": ids } }));
    for gone in [
        "Billing",
        "First",
        "name = \"In\"",
        "bills",
        "receive_port =",
    ] {
        assert!(!desk.text.contains(gone), "{gone} in {}", desk.text);
    }
    assert!(marked(&desk.part("Pickup"), "names no receive_port"));
}

#[test]
fn copied_parts_are_pasted_under_new_names_joined_as_they_were() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let ids: Vec<Value> = ["Pickup", "In", "Billing", "First"]
        .iter()
        .map(|name| desk.part(name)["id"].clone())
        .collect();
    let copied = desk.done(&json!({ "copy": { "ids": ids } }));
    assert!(copied.get("edit").is_none());
    let clip = copied["clip"].as_str().expect("a clip").to_string();
    let pasted = desk.done(&json!({ "paste": { "clip": clip, "at": [0.0, 600.0] } }));
    assert_eq!(pasted["selected"].as_array().map(Vec::len), Some(4));
    assert!(
        desk.text.contains("receive_port = \"In 2\""),
        "{}",
        desk.text
    );
    assert!(
        desk.text.contains("send_locations = [\"First 2\"]"),
        "{}",
        desk.text
    );
    assert_eq!(
        desk.text
            .matches("message.MessageType == \"Order\"")
            .count(),
        2,
        "{}",
        desk.text
    );

    for hostile in ["", "words", "{}", "{\"xmip_parts\":4,\"subscriptions\":[]}"] {
        let paste = json!({ "paste": { "clip": hostile, "at": [0, 0] } });
        assert!(desk.refused(&paste).contains("no parts"), "{hostile}");
    }
    let bad = clip.replace("\\\"In\\\"", "] broken");
    let paste = json!({ "paste": { "clip": bad, "at": [0, 0] } });
    if bad != clip {
        assert!(desk.tried(&paste).is_err(), "{bad}");
    }
}
