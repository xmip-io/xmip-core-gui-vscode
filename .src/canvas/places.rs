//! Where the parts of a design stand on the canvas, kept in a TOML file
//! beside it and never in it: `cluster.xmip` is the same whoever moved what.
//! A part the file does not name is arranged; one it names and the design
//! no longer holds is left there, so an undone edit finds its place again.

use serde::{Deserialize, Serialize};

use super::part::Part;
use crate::designer::Unanswered;

/// What the file says of itself.
const HEAD: &str = "# Where the parts of the design beside this file stand on Xmip's canvas.\n\
                    # Arrange clears it. Nothing here changes what the design means.\n";
/// The grid a part stands on.
const GRID: f64 = 10.0;
/// How far from the origin a part may stand.
const FAR: f64 = 100_000.0;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Places {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    parts: Vec<Stands>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    lines: Vec<Leaves>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    drawings: Vec<Drawing>,
}

/// The file beside the design a Work Process is drawn in, where it is not
/// told by the unit it compiles to.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Drawing {
    process: Vec<String>,
    file: String,
}

/// Where one part's center stands.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Stands {
    part: Vec<String>,
    x: f64,
    y: f64,
}

/// The part a Subscription is drawn from. Routing asks every Subscription of
/// every Message published in its integration, whatever it is drawn from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Leaves {
    subscription: Vec<String>,
    from: Vec<String>,
}

impl Places {
    /// The file `text`; none yet is nothing placed.
    ///
    /// # Errors
    /// It is not the file the canvas writes.
    pub(crate) fn read(text: &str) -> Result<Self, Unanswered> {
        let mut read: Self = toml::from_str(text).map_err(|error| {
            Unanswered::Refused(format!(
                "the file keeping the canvas's places does not read: {}",
                error.message()
            ))
        })?;
        for one in &mut read.parts {
            (one.x, one.y) = standing((one.x, one.y));
        }
        Ok(read)
    }

    /// The file's text.
    ///
    /// # Errors
    /// The places cannot be written as TOML.
    pub(crate) fn text(&self) -> Result<String, Unanswered> {
        let places = toml::to_string(self).map_err(|error| {
            Unanswered::Refused(format!("the canvas's places cannot be written: {error}"))
        })?;
        Ok(format!("{HEAD}\n{places}"))
    }

    pub(crate) fn of(&self, part: &[String]) -> Option<(f64, f64)> {
        self.parts
            .iter()
            .find(|one| one.part == part)
            .map(|one| (one.x, one.y))
    }

    /// Where `part` stands, where it is kept: a Party is found by its own
    /// path too, as it was put before anything was delivered to it.
    pub(crate) fn at(&self, part: &Part) -> Option<(f64, f64)> {
        self.of(&part.place)
            .or_else(|| part.of.is_none().then(|| self.of(&part.path))?)
    }

    /// Stand `part` at `at`. A Party on the side of what leaves gives up the
    /// place on the other, for the day it sends as well.
    pub(crate) fn keep(&mut self, part: &Part, at: (f64, f64)) {
        if part.delivered() && part.of.is_none() {
            self.parts.retain(|one| one.part != part.path);
        }
        self.put(&part.place, at);
    }

    pub(crate) fn put(&mut self, part: &[String], at: (f64, f64)) {
        let (x, y) = standing(at);
        if let Some(one) = self.parts.iter_mut().find(|one| one.part == part) {
            (one.x, one.y) = (x, y);
        } else {
            self.parts.push(Stands {
                part: part.to_vec(),
                x,
                y,
            });
        }
    }

    /// Every part arranged anew; what a line is drawn from stays.
    pub(crate) fn clear(&mut self) {
        self.parts.clear();
    }

    pub(crate) fn source(&self, subscription: &[String]) -> Option<&[String]> {
        self.lines
            .iter()
            .find(|line| line.subscription == subscription)
            .map(|line| line.from.as_slice())
    }

    pub(crate) fn draw_from(&mut self, subscription: &[String], from: &[String]) {
        self.lines.retain(|line| line.subscription != subscription);
        self.lines.push(Leaves {
            subscription: subscription.to_vec(),
            from: from.to_vec(),
        });
    }

    /// The file the Work Process at `process` is drawn in, from the design's
    /// folder.
    pub(crate) fn drawing(&self, process: &[String]) -> Option<&str> {
        let mut drawings = self.drawings.iter();
        let drawing = drawings.find(|one| one.process == process);
        drawing.map(|one| one.file.as_str())
    }

    pub(crate) fn draw_in(&mut self, process: &[String], file: &str) {
        self.drawings.retain(|one| one.process != process);
        self.drawings.push(Drawing {
            process: process.to_vec(),
            file: file.to_string(),
        });
    }

    /// What stood as `old`, and all beneath it, standing as `new` too: the
    /// old name keeps its place for an undone rename.
    pub(crate) fn renamed(&mut self, old: &[String], new: &[String]) {
        let moved = |path: &[String]| {
            path.strip_prefix(old)
                .map(|beneath| [new, beneath].concat())
        };
        let parts: Vec<_> = self
            .parts
            .iter()
            .filter_map(|one| Some((moved(&one.part)?, (one.x, one.y))))
            .collect();
        for (part, at) in parts {
            self.put(&part, at);
        }
        let drawings: Vec<_> = self
            .drawings
            .iter()
            .filter_map(|one| Some((moved(&one.process)?, one.file.clone())))
            .collect();
        for (process, file) in drawings {
            self.draw_in(&process, &file);
        }
        let lines: Vec<_> = self
            .lines
            .iter()
            .filter_map(|line| {
                let (subscription, from) = (moved(&line.subscription), moved(&line.from));
                (subscription.is_some() || from.is_some()).then(|| {
                    (
                        subscription.unwrap_or_else(|| line.subscription.clone()),
                        from.unwrap_or_else(|| line.from.clone()),
                    )
                })
            })
            .collect();
        for (subscription, from) in lines {
            self.draw_from(&subscription, &from);
        }
    }
}

/// `at` on the canvas's grid, and on the canvas whatever was asked.
fn standing((x, y): (f64, f64)) -> (f64, f64) {
    let one = |value: f64| {
        if value.is_finite() {
            ((value / GRID).round() * GRID).clamp(-FAR, FAR)
        } else {
            0.0
        }
    };
    (one(x), one(y))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::canvas::design::path;

    #[test]
    fn places_go_into_their_file_and_back_on_the_grid() {
        let mut places = Places::default();
        let part = path(&["xmip_applications", "O\"r'ders", "send_ports", "a.b"]);
        places.put(&part, (123.4, f64::NAN));
        places.put(&part, (126.0, -8.0));
        places.draw_from(&path(&["s"]), &part);
        let text = places.text().unwrap_or_default();
        assert!(text.starts_with("# Where"), "{text}");
        let back = Places::read(&text).unwrap_or_default();
        assert_eq!(back, places);
        assert_eq!(back.of(&part), Some((130.0, -10.0)));
        assert_eq!(Places::read("").unwrap_or_default(), Places::default());
    }

    #[test]
    fn a_file_that_is_not_its_own_is_refused_and_a_far_place_is_brought_back() {
        assert!(Places::read("parts = 4").is_err());
        assert!(Places::read("[service]\nname = 'x'").is_err());
        let far = Places::read("[[parts]]\npart = ['a']\nx = 1e300\ny = nan\n");
        assert_eq!(
            far.unwrap_or_default().of(&path(&["a"])),
            Some((100_000.0, 0.0))
        );
    }

    #[test]
    fn a_renamed_integration_takes_every_place_beneath_it() {
        let mut places = Places::default();
        let port = path(&["xmip_applications", "Old", "send_ports", "Out"]);
        let line = path(&["xmip_applications", "Old", "subscriptions", "S"]);
        places.put(&port, (10.0, 20.0));
        places.draw_from(&line, &port);
        places.draw_in(&port, "flows/a \"b\".bpmn");
        places.renamed(
            &path(&["xmip_applications", "Old"]),
            &path(&["xmip_applications", "New"]),
        );
        let new = path(&["xmip_applications", "New", "send_ports", "Out"]);
        assert_eq!(places.of(&new), Some((10.0, 20.0)));
        assert_eq!(places.drawing(&new), Some("flows/a \"b\".bpmn"));
        assert_eq!(places.of(&port), Some((10.0, 20.0)), "for an undone rename");
        let drawn = path(&["xmip_applications", "New", "subscriptions", "S"]);
        assert_eq!(places.source(&drawn), Some(new.as_slice()));
    }
}
