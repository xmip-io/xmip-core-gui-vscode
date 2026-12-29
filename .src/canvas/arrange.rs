//! Where a part nobody has moved stands: an integration within its frame in
//! the order a Message goes, as the Operations Topology draws a cluster —
//! receiving to the left, Work Processes in the middle, sending to the
//! right, the Parties that send outside to the left and those delivered to
//! outside to the right — and beneath the integrations what the cluster
//! itself holds.

use observe::topology::drawn_line::{HALF_HEIGHT, HALF_WIDTH};

use super::design::Design;
use super::join::{
    PARTY, PUBLICATION, RECEIVE_LOCATION, RECEIVE_PORT, SEND_LOCATION, SEND_PORT, SEND_PORT_GROUP,
    STEPS, SUBSCRIPTION, WORK_PROCESS,
};
use super::part::{Part, reached};
use super::places::Places;

/// From one column to the next.
pub(crate) const COLUMN: f64 = 160.0;
/// From one row to the next.
pub(crate) const ROW: f64 = 84.0;
/// The columns of an integration, by the kinds that stand in each.
const COLUMNS: [&[&str]; 7] = [
    &[RECEIVE_LOCATION],
    &[RECEIVE_PORT],
    &[PUBLICATION, SUBSCRIPTION],
    &[WORK_PROCESS],
    &[SEND_PORT_GROUP],
    &[SEND_PORT],
    &[SEND_LOCATION],
];
/// Where a Party stands: outside the frame of what it sends to or receives.
const OUTSIDE: f64 = 170.0;
/// From one frame's lowest part to the next frame's first.
const APART: f64 = 190.0;
/// The free space kept between two boxes.
const FREE: f64 = 20.0;

/// The column a part of `kind` stands in, across the integration.
pub(crate) fn across(kind: &str) -> f64 {
    COLUMNS
        .iter()
        .position(|kinds| kinds.contains(&kind))
        .map_or(0.0, |column| f64::from(count(column)) * COLUMN)
}

/// The width of an integration, from its first column to its last.
fn width() -> f64 {
    across(SEND_LOCATION)
}

fn count(number: usize) -> u32 {
    u32::try_from(number).unwrap_or(u32::MAX)
}

/// The nearest place at or beneath `at` where a box stands clear of `boxes`.
pub(crate) fn free((x, mut y): (f64, f64), boxes: &[(f64, f64)]) -> (f64, f64) {
    let in_the_way = |y: f64| {
        boxes
            .iter()
            .filter(|(other, _)| (other - x).abs() < 2.0 * HALF_WIDTH + FREE)
            .map(|(_, other)| *other)
            .find(|other| (other - y).abs() < 2.0 * HALF_HEIGHT + FREE)
    };
    // Each step passes one box for good, so there are no more than boxes.
    for _ in 0..boxes.len() {
        match in_the_way(y) {
            Some(other) => y = other + ROW,
            None => break,
        }
    }
    (x, y)
}

/// Stand every one of `parts`: where `places` keeps it, else arranged, and
/// clear of what stands already. Answers the height each integration starts at.
pub(crate) fn stand(design: &Design, parts: &mut [Part], places: &Places) -> Vec<f64> {
    let mut boxes = Vec::with_capacity(parts.len());
    let mut stood = vec![false; parts.len()];
    for (part, stood) in parts.iter_mut().zip(&mut stood) {
        if let Some(at) = places.at(part) {
            (part.x, part.y) = at;
            *stood = true;
            boxes.push(at);
        }
    }
    let mut put = |parts: &mut [Part], at: usize, wanted: (f64, f64)| {
        if !std::mem::replace(&mut stood[at], true) {
            let found = free(wanted, &boxes);
            (parts[at].x, parts[at].y) = found;
            boxes.push(found);
        }
        parts[at].y
    };

    let mut top = 0.0;
    let mut tops = Vec::new();
    for integration in design.integrations() {
        tops.push(top);
        let own: Vec<usize> = (0..parts.len())
            .filter(|at| parts[*at].integration.as_deref() == Some(&integration.name))
            .collect();
        let mut lowest = columns(design, parts, &own, top, &mut put);
        for (left, party) in parties(design, parts, &own) {
            let (x, y) = (if left { -OUTSIDE } else { width() + OUTSIDE }, party.1);
            lowest = put(parts, party.0, (x, y)).max(lowest);
        }
        top = lowest + APART;
    }

    let rest: Vec<usize> = (0..parts.len())
        .filter(|at| parts[*at].integration.is_none() && !parts[*at].outside)
        .filter(|at| places.at(&parts[*at]).is_none())
        .collect();
    let (mut column, mut row) = (0_usize, 0_usize);
    let mut kind = String::new();
    for at in rest {
        if column == COLUMNS.len() || column > 0 && parts[at].kind != kind {
            (column, row) = (0, row + 1);
        }
        kind.clone_from(&parts[at].kind);
        let x = f64::from(count(column)) * COLUMN;
        put(parts, at, (x, f64::from(count(row)).mul_add(ROW, top)));
        column += 1;
    }
    tops
}

/// Stand an integration's own parts from `top` down, each column centered on
/// the tallest, and its steps in rows beneath. Answers the lowest it reached.
fn columns(
    design: &Design,
    parts: &mut [Part],
    own: &[usize],
    top: f64,
    put: &mut impl FnMut(&mut [Part], usize, (f64, f64)) -> f64,
) -> f64 {
    let columns: Vec<Vec<usize>> = COLUMNS
        .iter()
        .map(|kinds| {
            let mut column: Vec<usize> = own
                .iter()
                .copied()
                .filter(|at| kinds.contains(&parts[*at].kind.as_str()))
                .collect();
            column.sort_by_key(|at| joined_at(design, &parts[*at]));
            column
        })
        .collect();
    let tallest = columns.iter().map(Vec::len).max().unwrap_or_default();
    let middle = f64::from(count(tallest.saturating_sub(1))) / 2.0;
    let mut lowest = top;
    for (x, column) in (0_u32..).zip(&columns) {
        let first = middle - f64::from(count(column.len().saturating_sub(1))) / 2.0;
        for (row, at) in (0_u32..).zip(column) {
            let y = (first + f64::from(row)).mul_add(ROW, top);
            lowest = put(parts, *at, (f64::from(x) * COLUMN, y)).max(lowest);
        }
    }
    let beneath = if tallest == 0 { top } else { lowest + ROW };
    let steps: Vec<usize> = own
        .iter()
        .copied()
        .filter(|at| STEPS.iter().any(|(kind, _)| *kind == parts[*at].kind))
        .collect();
    for (number, at) in steps.into_iter().enumerate() {
        let (row, column) = (number / COLUMNS.len(), number % COLUMNS.len());
        let y = f64::from(count(row)).mul_add(ROW, beneath);
        let x = f64::from(count(column)) * COLUMN;
        lowest = put(parts, at, (x, y)).max(lowest);
    }
    lowest
}

/// What a Location is ordered by in its column: the place of the Port it is
/// joined to, so their lines do not cross.
fn joined_at(design: &Design, part: &Part) -> Option<usize> {
    match part.kind.as_str() {
        RECEIVE_LOCATION => {
            let at = design
                .references
                .iter()
                .find(|one| one.holder == part.path && one.key == ["receive_port"])?
                .target
                .as_ref()?;
            design
                .entries(RECEIVE_PORT)
                .iter()
                .position(|entry| entry.section == *at)
        }
        SEND_LOCATION => design
            .entries(SEND_PORT)
            .iter()
            .position(|port| port.delivery_order.contains(&part.name)),
        _ => None,
    }
}

/// The Parties the parts of `own` name, each with whether it stands to the
/// left, and the height of the first part naming it.
fn parties(design: &Design, parts: &[Part], own: &[usize]) -> Vec<(bool, (usize, f64))> {
    let named = |at: usize| {
        design
            .references
            .iter()
            .filter(|one| one.target.as_ref() == Some(&parts[at].path))
            .filter(|one| reached(parts, one) == Some(at))
            .find_map(|one| {
                own.iter()
                    .find(|at| parts[**at].sections.contains(&one.holder))
            })
    };
    parts
        .iter()
        .enumerate()
        .filter(|(_, party)| party.kind == PARTY)
        .filter_map(|(at, party)| {
            let y = parts[*named(at)?].y;
            Some((!party.delivered(), (at, y)))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_box_put_on_another_stands_beneath_it() {
        let boxes = [(0.0, 0.0), (0.0, 84.0), (300.0, 168.0)];
        assert_eq!(free((10.0, 5.0), &boxes), (10.0, 168.0));
        assert_eq!(free((160.0, 0.0), &boxes), (160.0, 0.0));
        assert_eq!(free((0.0, 0.0), &[]), (0.0, 0.0));
        let crowded = [(0.0, 0.0); 3];
        assert_eq!(free((0.0, 0.0), &crowded), (0.0, 84.0));
    }

    #[test]
    fn the_columns_follow_the_way_a_message_goes() {
        let kinds = [
            RECEIVE_LOCATION,
            RECEIVE_PORT,
            WORK_PROCESS,
            SEND_PORT,
            SEND_LOCATION,
        ];
        let places = kinds.map(across);
        assert!(places.is_sorted_by(|one, next| one < next), "{places:?}");
    }
}
