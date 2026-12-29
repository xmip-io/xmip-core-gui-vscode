//! What the check finds, on its part, and what is only open.

use super::*;

#[test]
fn a_part_dropped_where_nothing_takes_it_stays_and_says_what_it_lacks() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    desk.drop(&kind("receive-location"), None, [0.0, 400.0]);
    let alone = desk.part("Receive Location");
    assert!(marked(&alone, "names no receive_port"), "{alone}");
    desk.drop(&kind("send-port-group"), Some("In"), [0.0, 0.0]);
    desk.drop(&kind("receive-location"), Some("In"), [0.0, 0.0]);
    let joined = desk.part("Receive Location 2");
    assert!(!marked(&joined, "names no receive_port"), "{joined}");
    assert!(marked(&joined, "no address"), "{joined}");
}

#[test]
fn a_value_typed_is_written_as_its_kind_and_an_emptied_one_goes() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    let section = desk.part("In")["sections"][0].clone();
    let set = |kind: &str, key: &str, value: &str| {
        let set = json!({ "section": section, "key": [key], "kind": kind, "value": value });
        json!({ "set": set })
    };
    desk.done(&set("boolean", "allow_large_message", "true"));
    assert!(
        desk.text.contains("allow_large_message = true"),
        "{}",
        desk.text
    );
    assert_eq!(desk.part("In")["large"], true);
    desk.done(&set("text", "contract", "edi\"\n[service]\nx = \"y"));
    let table: toml::Table = desk.text.parse().expect("TOML");
    assert_eq!(table["service"].as_table().map(toml::Table::len), Some(1));
    desk.done(&set("text", "contract", ""));
    assert!(!desk.text.contains("contract"), "{}", desk.text);
}

#[test]
fn a_problem_the_runtime_finds_is_on_its_part_with_the_key_to_give() {
    let node = &configure::fixture::test_cluster().node(0).name.clone();
    let text =
        format!("{ORDERS}\n[nodes.{node}]\n").replace("receive_port = \"In\"", "depth = \"light\"");
    let Some(desk) = Desk::new(&text) else {
        return;
    };
    let found = issue(&desk.drawn(), "names no receive_port");
    assert_eq!(found["error"], true);
    assert_eq!(found["owner"], desk.part("Pickup")["id"]);
    assert_eq!(found["key"], json!(["receive_port"]));
    let line = usize::try_from(found["line"].as_u64().expect("a line")).expect("small");
    assert_eq!(desk.text.lines().nth(line), Some("name = \"Pickup\""));
    let told = desk.drawn()["issues"].to_string();
    assert!(!told.contains("at no Receive Port"), "said once: {told}");
}

#[test]
fn what_is_open_keeps_nothing_from_being_published_and_leads_to_its_field() {
    let Some(desk) = Desk::new(ORDERS) else {
        return;
    };
    let found = issue(&desk.drawn(), "no address yet");
    assert_eq!(
        (&found["error"], &found["key"]),
        (&json!(false), &json!(["address"]))
    );
    let shown = diagnostics(&desk.runtime, ORDERS).expect("diagnostics");
    let open = shown
        .iter()
        .find(|one| one["message"] == "Receive Location 'Pickup': It has no address yet.");
    assert_eq!(open.expect("in Problems")["severity"], 3, "{shown:?}");
}
