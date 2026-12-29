//! The technologies the runtime carries, as the canvas offers them: each
//! transport by its scheme, and the settings a Location over it takes
//! (`xmip_technology_catalogue_v1`).

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::design::{Entry, SETTINGS};
use crate::designer::Unanswered;
use crate::unavailable::Unavailable;

const TRANSPORT: &str = "transport";

#[derive(Debug, Default, Deserialize)]
pub(crate) struct Technologies {
    pub technologies: Vec<Technology>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct Technology {
    capability: String,
    #[serde(default)]
    pub schemes: Vec<String>,
    #[serde(default)]
    settings: Vec<Declared>,
}

/// A setting as its technology declares it.
#[derive(Debug, Deserialize)]
struct Declared {
    name: String,
    kind: String,
    presence: String,
    #[serde(default)]
    default: Value,
    meaning: String,
    applies: String,
    #[serde(default)]
    choices: Vec<String>,
}

/// A setting a part may still be given.
#[derive(Clone, Debug, Serialize)]
pub(crate) struct Setting {
    /// The table it is written in.
    pub section: Vec<String>,
    pub key: Vec<String>,
    #[serde(skip)]
    pub name: String,
    pub kind: String,
    pub required: bool,
    #[serde(skip_serializing_if = "Value::is_null")]
    pub default: Value,
    pub meaning: String,
    pub choices: Vec<String>,
}

impl Technologies {
    /// The runtime's catalogue, read.
    ///
    /// # Errors
    /// The answer is not a catalogue.
    pub(crate) fn read(catalogue: &Value) -> Result<Self, Unanswered> {
        Self::deserialize(catalogue)
            .map_err(|error| Unanswered::Unavailable(Unavailable::CatalogueNotJson(error)))
    }

    pub(crate) fn transports(&self) -> impl Iterator<Item = &Technology> {
        self.technologies
            .iter()
            .filter(|one| one.capability == TRANSPORT)
    }

    /// What the transport of `scheme` declares and `entry` does not write,
    /// for the side it is on.
    pub(crate) fn unwritten(&self, scheme: &str, receives: bool, entry: &Entry) -> Vec<Setting> {
        let side = if receives { "receive" } else { "send" };
        self.transports()
            .filter(|one| one.schemes.iter().any(|known| known == scheme))
            .flat_map(|one| &one.settings)
            .filter(|setting| setting.applies == side || setting.applies == "both")
            .filter(|setting| {
                !entry.fields.iter().any(|field| {
                    matches!(&field.key[..], [table, name, ..]
                        if table == SETTINGS && *name == setting.name)
                })
            })
            .map(|setting| Setting {
                section: entry.section.clone(),
                key: vec![SETTINGS.to_string(), setting.name.clone()],
                name: setting.name.clone(),
                kind: setting.kind.clone(),
                required: setting.presence == "required",
                default: setting.default.clone(),
                meaning: setting.meaning.clone(),
                choices: setting.choices.clone(),
            })
            .collect()
    }
}

impl Technology {
    /// The settings a Location over it cannot be without.
    pub(crate) fn required(&self) -> impl Iterator<Item = &str> {
        self.settings
            .iter()
            .filter(|setting| setting.presence == "required")
            .map(|setting| setting.name.as_str())
    }
}
