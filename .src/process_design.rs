//! A Work Process design read, edited and compiled for the Work Process
//! designer (ADR-0066, amendment 2026-10-22). Here and not in the
//! runtime's library: a platform service names no technology
//! (`architecture.toml`), and the design formats are technologies, which
//! the developer's tooling carries.
//!
//! Nothing here is a rule. How a design is drawn and edited is its
//! format's (`xmip-core-process-bpmn`'s diagram and edits); what it
//! compiles to is `xmip-core-process`'s program and the unit generated
//! from it. This picks the format a design names, BPMN 2.0 where it names
//! none, and writes the answers as JSON, in memory only.

use std::error::Error;
use std::fmt::{self, Display, Formatter};

use process::design::{DEFAULT_FORMAT, DesignFormat, NoResources, Refusal, chosen};
use process::generate::{Origin, unit};
use process_bpmn::Bpmn;
use process_bpmn::edit::Edit;
use serde::{Deserialize, Serialize};

/// The design formats this runtime carries: BPMN 2.0, the default.
pub(crate) const FORMATS: [&dyn DesignFormat; 1] = [&Bpmn];

/// Why a design was not drawn, edited or compiled, in the words the
/// designer shows.
#[derive(Debug)]
pub(crate) enum Unmade {
    /// The design format's or the generator's own sentence.
    Said(String),
    /// What was asked does not read as `what`: a design edit, a compile.
    Unread {
        what: &'static str,
        cause: serde_json::Error,
    },
    /// The design does not compile: each refusal, by its element.
    Refused(Vec<Refusal>),
    /// The answer could not be written as JSON.
    Unwritten(serde_json::Error),
}

impl Display for Unmade {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::Said(said) => f.write_str(said),
            Self::Unread { what, cause } => write!(f, "not a {what}: {cause}"),
            Self::Refused(refusals) => {
                for (at, refusal) in refusals.iter().enumerate() {
                    if at > 0 {
                        f.write_str("\n")?;
                    }
                    Display::fmt(refusal, f)?;
                }
                Ok(())
            }
            Self::Unwritten(cause) => Display::fmt(cause, f),
        }
    }
}

impl Error for Unmade {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Unread { cause, .. } | Self::Unwritten(cause) => Some(cause),
            Self::Said(_) | Self::Refused(_) => None,
        }
    }
}

/// A BPMN design as the designer draws it ([`process_bpmn::diagram`]).
///
/// # Errors
/// The design does not read as one.
pub(crate) fn view(design: &str) -> Result<String, Unmade> {
    let drawn = process_bpmn::diagram::diagram(design).map_err(Unmade::Said)?;
    serde_json::to_string(&drawn).map_err(Unmade::Unwritten)
}

/// A BPMN design with an edit made to it ([`process_bpmn::edit`]).
///
/// # Errors
/// The JSON is not an edit, or the design refuses it.
pub(crate) fn edit(design: &str, edit: &str) -> Result<String, Unmade> {
    let edit: Edit = serde_json::from_str(edit).map_err(|cause| Unmade::Unread {
        what: "design edit",
        cause,
    })?;
    process_bpmn::edit::apply(design, &edit).map_err(Unmade::Said)
}

/// What a compile is asked with: the design's file, its format where it
/// names one, the module's name and version.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Asked {
    design: String,
    #[serde(default)]
    format: Option<String>,
    module: String,
    #[serde(default = "first_version")]
    version: (u32, u32, u32),
}

const fn first_version() -> (u32, u32, u32) {
    (0, 1, 0)
}

/// What a compile answers, borrowed from what the generator made: its keys
/// in the order a JSON object of them sorts in.
#[derive(Serialize)]
struct Compiled<'g> {
    #[serde(rename = "crate")]
    named: String,
    files: [UnitFile<'g>; 3],
}

/// A file of a compiled unit: its path in the unit's folder, and its text.
#[derive(Serialize)]
struct UnitFile<'g> {
    path: &'static str,
    text: &'g str,
}

/// A design compiled into its Work Process unit: `{crate, files}`, the
/// folder the unit is written in, named for its crate, and each file in it
/// by its path there: the crate's `Cargo.toml` and `src/lib.rs`, and
/// `module.toml`, its `[[modules]]` entry for `cluster.xmip`
/// ([`process::generate`]). The extension writes each as it is named and
/// knows no file of a unit.
///
/// # Errors
/// The JSON is not a compile's, no format of its name is carried, the
/// design does not compile — every refusal said, each by its element — or
/// the module's name makes a crate cargo refuses, said in its words
/// ([`process::generate::refusal`], the one check of a name, which the
/// extension relies on).
pub(crate) fn compile(design: &str, asked: &str) -> Result<String, Unmade> {
    let asked: Asked = serde_json::from_str(asked).map_err(|cause| Unmade::Unread {
        what: "compile",
        cause,
    })?;
    let format = chosen(&FORMATS, asked.format.as_deref()).map_err(Unmade::Said)?;
    let program = format
        .compile(design, &NoResources)
        .map_err(Unmade::Refused)?;
    let generated = unit(
        &program,
        &Origin {
            design: &asked.design,
            format: asked.format.as_deref().unwrap_or(DEFAULT_FORMAT),
            module: &asked.module,
            version: asked.version,
        },
    )
    .map_err(Unmade::Said)?;
    serde_json::to_string(&Compiled {
        named: process::generate::crate_name(&asked.module),
        files: [
            UnitFile {
                path: "Cargo.toml",
                text: &generated.cargo,
            },
            UnitFile {
                path: "src/lib.rs",
                text: &generated.library,
            },
            UnitFile {
                path: "module.toml",
                text: &generated.module,
            },
        ],
    })
    .map_err(Unmade::Unwritten)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DESIGN: &str = "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" \
                          id=\"D\" targetNamespace=\"urn:example\"><process id=\"Orders\" \
                          isExecutable=\"true\"><startEvent id=\"S\"/><endEvent id=\"E\"/>\
                          <sequenceFlow id=\"F\" sourceRef=\"S\" targetRef=\"E\"/></process>\
                          </definitions>";

    /// The text of the file a compile answers at `path` in the unit's folder.
    fn file<'a>(compiled: &'a serde_json::Value, path: &str) -> Option<&'a str> {
        compiled["files"]
            .as_array()?
            .iter()
            .find(|file| file["path"] == path)?["text"]
            .as_str()
    }

    #[test]
    fn a_design_is_drawn_edited_and_compiled_to_its_unit() {
        let drawn: serde_json::Value =
            serde_json::from_str(&view(DESIGN).expect("drawn")).expect("JSON");
        assert_eq!(drawn["process"], "Orders");
        assert_eq!(drawn["nodes"].as_array().map(Vec::len), Some(2));
        let renamed =
            edit(DESIGN, r#"{"edit":"rename","id":"S","name":"Order in"}"#).expect("edited");
        assert!(renamed.contains("name=\"Order in\""), "{renamed}");
        let compiled: serde_json::Value = serde_json::from_str(
            &compile(DESIGN, r#"{"design":"orders.bpmn","module":"orders-flow"}"#)
                .expect("compiled"),
        )
        .expect("JSON");
        assert!(file(&compiled, "src/lib.rs").is_some_and(|l| l.contains("export_work_process!")));
        assert!(file(&compiled, "module.toml").is_some_and(|m| m.contains("offline = true")));
        assert!(file(&compiled, "Cargo.toml").is_some_and(|c| c.contains("[package]")));
        assert_eq!(compiled["files"].as_array().map(Vec::len), Some(3));
        assert_eq!(compiled["crate"], "orders-flow");
    }

    #[test]
    fn a_format_not_carried_and_a_design_that_does_not_compile_are_refused() {
        let asked = r#"{"design":"a.sw","format":"open-workflow","module":"m"}"#;
        let refused = compile(DESIGN, asked).expect_err("refused").to_string();
        assert!(
            refused.contains("no Work Process design format 'open-workflow'"),
            "{refused}"
        );
        let broken = DESIGN.replace(
            "<sequenceFlow id=\"F\" sourceRef=\"S\" targetRef=\"E\"/>",
            "",
        );
        let refused = compile(&broken, r#"{"design":"a.bpmn","module":"m"}"#)
            .expect_err("no")
            .to_string();
        assert!(refused.contains("S: leads nowhere"), "{refused}");
    }

    /// The extension checks nothing of a name: a blank one and one cargo
    /// refuses are refused here, in the generator's words, and a name of
    /// any other characters compiles.
    #[test]
    fn a_module_name_cargo_refuses_is_refused_in_words() {
        for (module, said) in [
            ("  ", "a Work Process unit needs a module name"),
            ("1st", "cannot begin with a digit"),
            ("fn", "is a Rust keyword"),
        ] {
            let asked = serde_json::json!({ "design": "orders.bpmn", "module": module });
            let refused = compile(DESIGN, &asked.to_string())
                .expect_err("refused")
                .to_string();
            assert!(refused.contains(said), "{module:?}: {refused}");
        }
        let asked = serde_json::json!({ "design": "a \"b\"\n.bpmn", "module": "Order \"flow\"" });
        let compiled: serde_json::Value =
            serde_json::from_str(&compile(DESIGN, &asked.to_string()).expect("compiled"))
                .expect("JSON");
        assert_eq!(compiled["crate"], "order-flow");
        assert!(
            file(&compiled, "module.toml")
                .is_some_and(|m| m.contains(r#"name = "Order \"flow\"""#)),
            "{compiled}"
        );
    }
}
