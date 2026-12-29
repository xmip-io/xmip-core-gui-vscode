//! What is wrong with a text as Language Server Protocol diagnostics.
//!
//! The runtime says each problem and where in the text it is put right
//! (`xmip_cluster_check_v1`), in bytes; the canvas adds what a design still
//! lacks. Here each becomes a diagnostic the editor shows at that place, or
//! over the first line where the whole file has it.

use serde_json::{Value, json};

use crate::text::range;

/// The runtime would not start a node with it: the protocol's Error.
pub(crate) const ERROR: u8 = 1;
/// Something still open that keeps nothing from running: Information.
pub(crate) const INFORMATION: u8 = 3;

/// `message` as a diagnostic at the bytes `at` of `text`.
#[must_use]
pub(crate) fn diagnostic(message: &str, severity: u8, at: Option<[usize; 2]>, text: &str) -> Value {
    let at = at.unwrap_or_else(|| [0, text.lines().next().map_or(0, str::len)]);
    json!({
        "range": range(text, at),
        "severity": severity,
        "source": "xmip",
        "message": message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOCUMENT: &str = "[service]\nname = \"édge\"\n";

    #[test]
    fn a_problem_is_shown_at_its_bytes_in_the_editor_s_positions() {
        let found = diagnostic("said", ERROR, Some([17, 24]), DOCUMENT);
        assert_eq!(
            found["range"]["start"],
            json!({ "line": 1, "character": 7 })
        );
        assert_eq!(found["range"]["end"], json!({ "line": 1, "character": 13 }));
        assert_eq!(
            (&found["severity"], &found["message"]),
            (&json!(1), &json!("said"))
        );
    }

    #[test]
    fn one_with_no_place_or_a_place_beyond_the_text_is_still_shown() {
        let whole = diagnostic("said", INFORMATION, None, DOCUMENT);
        assert_eq!(whole["range"]["end"], json!({ "line": 0, "character": 9 }));
        let beyond = diagnostic("said", ERROR, Some([18, 900]), DOCUMENT);
        assert_eq!(beyond["range"]["end"], json!({ "line": 2, "character": 0 }));
        let empty = diagnostic("said", ERROR, None, "");
        assert_eq!(empty["range"]["end"], json!({ "line": 0, "character": 0 }));
    }
}
