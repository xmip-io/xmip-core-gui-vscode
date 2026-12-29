//! A Party on the canvas: outside to the left where it sends, outside to
//! the right where something is delivered to it, and on both sides where it
//! does both.

use super::*;

/// The Party drawn as each side sees it: those that send, and those
/// delivered to, by where they stand beside `Pickup` and `Billing`.
fn sides(desk: &Desk) -> [Vec<Value>; 2] {
    let middle = |name: &str| desk.part(name)["x"].as_f64().expect("x");
    let (first, last) = (middle("Pickup"), middle("Billing"));
    let drawn = desk.drawn();
    let parties = drawn["parts"].as_array().expect("parts").iter();
    let parties: Vec<&Value> = parties.filter(|part| part["kind"] == "party").collect();
    let beyond = |is: &dyn Fn(f64) -> bool| -> Vec<Value> {
        let held = parties
            .iter()
            .filter(|part| is(part["x"].as_f64().expect("x")));
        held.map(|part| (*part).clone()).collect()
    };
    [beyond(&|x| x < first), beyond(&|x| x > last)]
}

/// Whether a line leads from the one part to the other, by their ids.
fn joined(desk: &Desk, from: &Value, to: &Value) -> bool {
    let mut lines = desk.lines("flow").into_iter();
    lines.any(|line| line["from"] == *from && line["to"] == *to)
}

/// A Party that sends to `Pickup` and that `Billing` delivers to.
fn both() -> Option<Desk> {
    let mut desk = Desk::new(ORDERS)?;
    desk.drop(&kind("party"), Some("Pickup"), [-200.0, 0.0]);
    desk.connect("Billing", "Party");
    Some(desk)
}

#[test]
fn a_party_that_sends_and_is_delivered_to_stands_on_both_sides_each_with_its_line() {
    let Some(mut desk) = both() else { return };
    let [left, right] = sides(&desk);
    let ([sends], [taken]) = (&left[..], &right[..]) else {
        panic!("{left:?} {right:?}");
    };
    assert_eq!(taken["of"], sends["id"], "one Party of the design");
    let (pickup, billing) = (desk.part("Pickup"), desk.part("Billing"));
    assert!(joined(&desk, &sends["id"], &pickup["id"]));
    assert!(joined(&desk, &billing["id"], &taken["id"]));
    assert_eq!(desk.text.matches("[[parties]]").count(), 1);

    // Moved, the one on the right alone goes, and stays there.
    let move_to = json!({ "move": { "parts": [{ "id": taken["id"], "x": 2000.0, "y": 50.0 }] } });
    let answer = desk.done(&move_to);
    assert_eq!(answer["selected"], json!([taken["id"]]));
    assert!(answer.get("edit").is_none(), "{answer}");
    let [left, right] = sides(&desk);
    assert_eq!((&left[0]["x"], &left[0]["y"]), (&sends["x"], &sends["y"]));
    assert_eq!(right[0]["x"], 2000.0);
}

#[test]
fn either_box_of_a_party_is_the_party_to_a_gesture() {
    let Some(mut desk) = both() else { return };
    let taken = sides(&desk)[1][0]["id"].clone();
    desk.done(&json!({ "rename": { "id": taken, "name": "Third" } }));
    assert!(
        desk.text.contains("from_party = \"Third\"") && desk.text.contains("party = \"Third\""),
        "{}",
        desk.text
    );
    let [left, right] = sides(&desk);
    let ids = [left[0]["id"].clone(), right[0]["id"].clone()];
    let copied = desk.done(&json!({ "copy": { "ids": ids } }));
    let clip = copied["clip"].as_str().expect("a clip");
    assert_eq!(clip.matches("Third").count(), 1, "{clip}");

    desk.done(&json!({ "delete": { "ids": ids } }));
    assert_eq!(sides(&desk), [Vec::<Value>::new(), Vec::new()]);
    assert!(!desk.text.contains("[[parties]]"), "{}", desk.text);
}

#[test]
fn a_party_delivered_to_stays_where_it_is_when_it_sends_as_well() {
    let Some(mut desk) = Desk::new(ORDERS) else {
        return;
    };
    desk.drop(&kind("party"), Some("Billing"), [1500.0, 0.0]);
    let [left, right] = sides(&desk);
    assert_eq!((left.len(), right.len()), (0, 1));
    desk.connect("Party", "Pickup");
    let [left, after] = sides(&desk);
    assert_eq!((left.len(), after.len()), (1, 1));
    assert_eq!(
        (&after[0]["x"], &after[0]["y"]),
        (&right[0]["x"], &right[0]["y"])
    );
}
