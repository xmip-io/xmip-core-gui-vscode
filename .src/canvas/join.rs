//! What may be joined to what on the canvas, and what each join writes: the
//! one table a drop, a drawn line and the light on the parts that take one
//! are all decided by.

use serde_json::{Map, Value};

use super::design::{SEND_LOCATIONS, SEND_PORTS};

pub(crate) const RECEIVE_LOCATION: &str = "receive-location";
pub(crate) const RECEIVE_PORT: &str = "receive-port";
/// Where every Message published in an integration is asked of its
/// Subscriptions; drawn for those no one part is drawn as the source of.
pub(crate) const PUBLICATION: &str = "publication";
/// A Subscription whose destination the design does not hold: a part, since
/// no line can be drawn for it.
pub(crate) const SUBSCRIPTION: &str = "subscription";
pub(crate) const WORK_PROCESS: &str = "work-process";
pub(crate) const SEND_PORT_GROUP: &str = "send-port-group";
pub(crate) const SEND_PORT: &str = "send-port";
pub(crate) const SEND_LOCATION: &str = "send-location";
pub(crate) const PARTY: &str = "party";
pub(crate) const CORRELATION: &str = "correlation";
pub(crate) const NODE: &str = "node";
pub(crate) const MODULE: &str = "module";
/// The kind of an integration's own entry.
pub(crate) const INTEGRATION: &str = "route";
/// The calls to compiled units a Port or Location attaches, each by its key.
pub(crate) const STEPS: [(&str, &str); 5] = [
    ("prepare", "prepare"),
    ("promote", "promote"),
    ("demote", "demote"),
    ("transformation", "transform"),
    ("debatch", "debatch"),
];

/// Every kind a line may meet.
const JOINED: [&str; 15] = [
    SUBSCRIPTION,
    RECEIVE_LOCATION,
    RECEIVE_PORT,
    PUBLICATION,
    WORK_PROCESS,
    SEND_PORT_GROUP,
    SEND_PORT,
    SEND_LOCATION,
    PARTY,
    CORRELATION,
    "prepare",
    "promote",
    "demote",
    "transformation",
    "debatch",
];

/// The end of a line that writes the join.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Holder {
    From,
    To,
}

/// What a line between two parts writes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Join {
    /// `holder` names the other at `key`.
    One { holder: Holder, key: &'static str },
    /// `holder` lists the other at `key`.
    Many { holder: Holder, key: &'static str },
    /// A Subscription to what is published, routing to the line's end.
    Subscribe,
    /// A Subscription that routes to nothing yet, routed to the line's end.
    Route,
}

/// What a line from a part of kind `from` to one of kind `to` writes.
pub(crate) fn join(from: &str, to: &str) -> Option<Join> {
    use Holder::{From, To};
    let step = STEPS.iter().find(|(kind, _)| *kind == from);
    let attaches = [RECEIVE_PORT, RECEIVE_LOCATION, SEND_PORT].contains(&to);
    Some(match (from, to) {
        (RECEIVE_LOCATION, RECEIVE_PORT) => Join::One {
            holder: From,
            key: "receive_port",
        },
        (RECEIVE_PORT | WORK_PROCESS | PUBLICATION, WORK_PROCESS | SEND_PORT | SEND_PORT_GROUP) => {
            Join::Subscribe
        }
        (SUBSCRIPTION, WORK_PROCESS | SEND_PORT | SEND_PORT_GROUP) => Join::Route,
        (SEND_PORT_GROUP, SEND_PORT) => Join::Many {
            holder: From,
            key: SEND_PORTS,
        },
        (SEND_PORT, SEND_LOCATION) => Join::Many {
            holder: From,
            key: SEND_LOCATIONS,
        },
        (PARTY, RECEIVE_PORT | RECEIVE_LOCATION) => Join::One {
            holder: To,
            key: "from_party",
        },
        (SEND_PORT | SEND_PORT_GROUP, PARTY) => Join::One {
            holder: From,
            key: "party",
        },
        (
            CORRELATION,
            RECEIVE_PORT | RECEIVE_LOCATION | WORK_PROCESS | SEND_PORT | SEND_PORT_GROUP,
        ) => Join::One {
            holder: To,
            key: "correlation",
        },
        _ => match step {
            Some((_, key @ "prepare")) if attaches => Join::Many { holder: To, key },
            Some((_, key)) if attaches => Join::One { holder: To, key },
            _ => return None,
        },
    })
}

/// Whether a part of kind `one` may be joined to one of kind `other`, drawn
/// from either.
pub(crate) fn joined(one: &str, other: &str) -> bool {
    join(one, other).is_some() || join(other, one).is_some()
}

/// The kinds a new part of `kind`, or a line from one, is taken by.
pub(crate) fn takers(kind: &str) -> Vec<&'static str> {
    JOINED
        .into_iter()
        .filter(|other| joined(kind, other))
        .collect()
}

/// Each kind, and the kinds a line from it is taken by.
pub(crate) fn table() -> Value {
    let rows: Map<String, Value> = JOINED
        .into_iter()
        .map(|kind| (kind.to_string(), Value::from(takers(kind))))
        .collect();
    Value::Object(rows)
}

/// The kind a name written at `key` stands for, among the kinds copied
/// together.
pub(crate) fn named_at(key: &str) -> Option<&'static str> {
    match key {
        "receive_port" => Some(RECEIVE_PORT),
        SEND_PORTS => Some(SEND_PORT),
        SEND_LOCATIONS => Some(SEND_LOCATION),
        _ => STEPS
            .iter()
            .find(|(_, attached)| *attached == key)
            .map(|(kind, _)| *kind),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_is_taken_from_either_end_and_means_one_thing() {
        assert_eq!(join(RECEIVE_PORT, WORK_PROCESS), Some(Join::Subscribe));
        assert_eq!(join(WORK_PROCESS, WORK_PROCESS), Some(Join::Subscribe));
        assert_eq!(join(SEND_PORT, RECEIVE_PORT), None);
        assert!(joined(SEND_PORT, RECEIVE_PORT));
        assert!(!joined(RECEIVE_LOCATION, SEND_PORT));
        assert!(!joined(NODE, SEND_PORT));
        for one in JOINED {
            for other in JOINED {
                let both = one != other && join(one, other).is_some() && join(other, one).is_some();
                assert!(!both, "{one} and {other} join both ways");
            }
        }
    }

    #[test]
    fn a_transformation_is_taken_by_ports_and_locations_only() {
        assert_eq!(
            takers("transformation"),
            [RECEIVE_LOCATION, RECEIVE_PORT, SEND_PORT]
        );
        assert_eq!(takers("unknown"), Vec::<&str>::new());
    }
}
