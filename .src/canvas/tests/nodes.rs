//! What runs where, drawn over the built runtime, and a part dragged from
//! one node to another.

use super::*;
use configure::fixture::test_cluster;

/// Four nodes of the test cluster, in the order of their names.
fn names() -> [String; 4] {
    std::array::from_fn(|place| test_cluster().node(place).name.clone())
}

/// The frame of what runs on `node` in `drawn`, and the names within it.
fn within(drawn: &Value, node: &str) -> (Value, Vec<String>) {
    let frames = drawn["frames"].as_array().expect("frames").iter();
    let mut frames = frames.filter(|frame| frame["node"] == node);
    let frame = frames
        .next()
        .unwrap_or_else(|| panic!("no '{node}': {drawn}"));
    let at = |part: &Value, axis: &str, length: &str| {
        let inside = part[axis].as_f64().expect("a place") - frame[axis].as_f64().expect("a place");
        (0.0..frame[length].as_f64().expect("a length")).contains(&inside)
    };
    let parts = drawn["parts"].as_array().expect("parts").iter();
    let parts = parts.filter(|part| at(part, "x", "width") && at(part, "y", "height"));
    let names = parts.map(|part| part["name"].as_str().expect("a name").to_string());
    (frame.clone(), names.collect())
}

#[test]
fn the_nodes_show_what_runs_on_each_and_a_part_dragged_to_one_runs_there() {
    let [one, two, work, idle] = &names();
    let nodes = format!(
        "\n[nodes.{one}]\nroles = \"receiving\"\n[nodes.{two}]\nroles = \"receiving\"\n\
                 [nodes.{work}]\nroles = \"work-processing\"\n[nodes.\"o\\\"]ut\"]\n\
                 roles = \"sending\"\n[nodes.{idle}]\n"
    );
    let Some(mut desk) = Desk::new(&format!("{ORDERS}{nodes}")) else {
        return;
    };
    let drawn = desk.viewed("nodes");
    let (receiving, held) = within(&drawn, one);
    assert_eq!(held, ["Pickup"]);
    let (working, held) = within(&drawn, work);
    assert_eq!(held, ["Approval"]);
    let (out, held) = within(&drawn, "o\"]ut");
    assert_eq!(held, ["Billing"]);
    assert_eq!(within(&drawn, idle).1.len(), 0);
    let left = |frame: &Value| frame["x"].as_f64().expect("a place");
    assert!(
        left(&receiving) < left(&working) && left(&working) < left(&out),
        "{drawn}"
    );
    let ways: Vec<_> = drawn["lines"].as_array().expect("lines").iter().collect();
    let goes = |from: &Value, to: &Value| {
        ways.iter()
            .any(|way| way["from"] == from["id"] && way["to"] == to["id"])
    };
    assert!(goes(&receiving, &out), "{ways:?}");

    let places = desk.places.clone();
    let parts = drawn["parts"].as_array().expect("parts").iter();
    let mut pickup = parts.filter(|part| part["name"] == "Pickup");
    let id = pickup.next().expect("drawn")["id"].clone();
    let run = |to: Option<&str>, id: &Value| json!({ "run": { "parts": [id], "to": to } });
    let answer = desk.done(&run(Some(two), &id));
    assert_eq!(desk.places, places, "the design stands where it stood");
    let drawn = desk.viewed("nodes");
    assert_eq!(within(&drawn, one).1.len(), 0, "{}", desk.text);
    assert_eq!(within(&drawn, two).1, ["Pickup"]);
    assert_eq!(within(&drawn, work).1, ["Approval"], "{}", desk.text);
    let now = &answer["selected"][0];
    let parts = drawn["parts"].as_array().expect("parts");
    assert!(parts.iter().any(|part| part["id"] == *now), "{answer}");

    desk.done(&run(None, now));
    assert_eq!(within(&desk.viewed("nodes"), "").1, ["Pickup"]);
    assert!(
        desk.refused(&run(Some("gone"), now))
            .contains("no node 'gone'")
    );
    let port = desk.part("In")["id"].clone();
    assert!(desk.refused(&run(Some(one), &port)).contains("a node runs"));
}

#[test]
fn work_no_node_takes_says_why_and_is_open_not_wrong() {
    let [one, ..] = names();
    let Some(desk) = Desk::new(&format!("{ORDERS}\n[nodes.{one}]\nroles = \"receiving\"\n")) else {
        return;
    };
    let drawn = desk.viewed("nodes");
    assert_eq!(within(&drawn, "").1, ["Approval", "Billing"]);
    let why = issue(&drawn, "No node runs it");
    assert_eq!(why["error"], false, "{why}");
}
