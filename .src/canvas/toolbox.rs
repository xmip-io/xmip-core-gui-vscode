//! The toolboxes beside the canvas: what may be dropped on it, each tool
//! with the kinds of part that take it. A tool is given back as it was
//! offered, so what it means is read here and never by its name.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use super::design::Design;
use super::join::{
    self, CORRELATION, INTEGRATION, MODULE, NODE, PARTY, RECEIVE_LOCATION, RECEIVE_PORT,
    SEND_LOCATION, SEND_PORT, SEND_PORT_GROUP, STEPS, WORK_PROCESS,
};
use super::technology::Technologies;

const CONTRACT: &str = "contract";

/// What a tool makes where it is dropped.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub(crate) enum Tool {
    /// A new part of the kind.
    Kind(String),
    /// A Location over the transport of the scheme.
    Transport(String),
    /// The Contract, on a Port or Location that receives.
    Contract(String),
    /// A part calling the compiled unit.
    Unit { module: String, unit: String },
    /// The Work Process at the section, routed to.
    Process(Vec<String>),
}

/// One entry of a toolbox.
#[derive(Debug, Serialize)]
pub(crate) struct Offer {
    pub label: String,
    /// The kind whose shape it is drawn as.
    pub kind: String,
    pub hint: String,
    pub tool: Tool,
    /// The kinds of part it joins or changes when dropped on one.
    pub takes: Vec<&'static str>,
}

#[derive(Debug, Serialize)]
pub(crate) struct Toolbox {
    pub title: &'static str,
    pub offers: Vec<Offer>,
}

/// The kinds a tool is taken by.
fn takes(design: &Design, tool: &Tool) -> Vec<&'static str> {
    match tool {
        Tool::Kind(kind) => join::takers(kind),
        Tool::Transport(_) => vec![RECEIVE_PORT, SEND_PORT, RECEIVE_LOCATION, SEND_LOCATION],
        Tool::Contract(_) => vec![RECEIVE_PORT, RECEIVE_LOCATION],
        Tool::Unit { module, unit } => {
            unit_kind(design, module, unit).map_or_else(Vec::new, |kind| join::takers(&kind))
        }
        // A Work Process is routed to by what publishes.
        Tool::Process(_) => vec![RECEIVE_PORT, WORK_PROCESS],
    }
}

/// The kind of part that calls `unit` of `module`: its capability's.
pub(crate) fn unit_kind(design: &Design, module: &str, unit: &str) -> Option<String> {
    design
        .units
        .iter()
        .find(|known| known.module == module && known.name == unit)
        .map(|known| known.capability.clone())
        .filter(|kind| design.view(kind).is_some())
}

/// The tools of the canvas that shows what runs where: a new node.
pub(crate) fn on_nodes(design: &Design) -> Vec<Toolbox> {
    let node = Tool::Kind(NODE.to_string());
    let title = design.view(NODE).map(|view| &view.title);
    let new = title.map(|title| offer(design, title, NODE, format!("A new {title}"), node));
    vec![Toolbox {
        title: "Cluster",
        offers: new.into_iter().collect(),
    }]
}

/// Every toolbox of `design`; one with nothing in it is not shown.
pub(crate) fn toolboxes(design: &Design, technologies: &Technologies) -> Vec<Toolbox> {
    let steps = STEPS.map(|(kind, _)| kind);
    let kinds = |title: &'static str, kinds: &[&str]| Toolbox {
        title,
        offers: kinds
            .iter()
            .filter_map(|kind| {
                let title = &design.view(kind)?.title;
                // What the design calls a route is an integration to a person.
                let title = if *kind == INTEGRATION {
                    "Integration"
                } else {
                    title
                };
                Some(offer(
                    design,
                    title,
                    kind,
                    format!("A new {title}"),
                    Tool::Kind((*kind).to_string()),
                ))
            })
            .collect(),
    };
    let mut found = vec![
        kinds("Receiving", &[RECEIVE_PORT, RECEIVE_LOCATION]),
        kinds(
            "Work Processing",
            &[&[WORK_PROCESS][..], &steps[..]].concat(),
        ),
        kinds("Sending", &[SEND_PORT, SEND_PORT_GROUP, SEND_LOCATION]),
        kinds("Cluster", &[INTEGRATION, PARTY, CORRELATION, NODE, MODULE]),
    ];

    let mut schemes: Vec<(&str, Vec<&str>)> = technologies
        .transports()
        .flat_map(|one| {
            let required: Vec<&str> = one.required().collect();
            one.schemes
                .iter()
                .map(move |scheme| (scheme.as_str(), required.clone()))
        })
        .collect();
    schemes.sort_unstable();
    schemes.dedup_by(|one, other| one.0 == other.0);
    let transports = schemes.into_iter().map(|(scheme, required)| {
        let hint = if required.is_empty() {
            format!("A Location over {scheme}")
        } else {
            format!("A Location over {scheme}; it needs {}", required.join(", "))
        };
        let tool = Tool::Transport(scheme.to_string());
        offer(design, scheme, RECEIVE_LOCATION, hint, tool)
    });
    found.push(Toolbox {
        title: "Transports",
        offers: transports.collect(),
    });

    let contracts: BTreeSet<String> = design
        .views
        .iter()
        .flat_map(|view| &view.entries)
        .filter_map(|entry| entry.text(&[CONTRACT]))
        .collect();
    let contracts = contracts.into_iter().map(|name| {
        let hint = format!("What is received is of the Contract {name}");
        offer(design, &name, CONTRACT, hint, Tool::Contract(name.clone()))
    });
    found.push(Toolbox {
        title: "Contracts",
        offers: contracts.collect(),
    });

    let declared = design.entries(WORK_PROCESS).iter().map(|entry| {
        let hint = "Dropped on what publishes, a Subscription routes to it".to_string();
        let tool = Tool::Process(entry.section.clone());
        offer(design, &entry.name, WORK_PROCESS, hint, tool)
    });
    let (processes, others): (Vec<_>, Vec<_>) = design
        .units
        .iter()
        .filter_map(|unit| {
            let tool = Tool::Unit {
                module: unit.module.clone(),
                unit: unit.name.clone(),
            };
            let kind = unit_kind(design, &unit.module, &unit.name)?;
            let hint = format!("Calls {} of the module {}", unit.name, unit.module);
            Some(offer(design, &unit.name, &kind, hint, tool))
        })
        .partition(|offer| offer.kind == WORK_PROCESS);
    found.push(Toolbox {
        title: "Work Processes",
        offers: declared.chain(processes).collect(),
    });
    found.push(Toolbox {
        title: "Compiled units",
        offers: others,
    });
    found.retain(|toolbox| !toolbox.offers.is_empty());
    found
}

fn offer(design: &Design, label: &str, kind: &str, hint: String, tool: Tool) -> Offer {
    Offer {
        label: label.to_string(),
        kind: kind.to_string(),
        hint,
        takes: takes(design, &tool),
        tool,
    }
}
