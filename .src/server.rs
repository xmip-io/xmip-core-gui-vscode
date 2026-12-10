//! The language server: what it answers and what it publishes.
//!
//! A message in, zero or more messages out, and the process ends when the
//! client says so. Documents are held whole — the server asks for full
//! synchronization — because validation needs the whole text and a
//! cluster's file or a node configuration is small. Only documents named
//! `.xmip` are validated, and the runtime tells the two apart; the rest are
//! held and never reported on. The designer's requests, over the cluster's
//! one `cluster.xmip`, are `designer.rs`'s (ADR-0064, amendment 2026-10-03).
//!
//! What it does to the runtime is audited (ADR-0062), by the runtime's
//! loader (`loader.rs`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use xaudit::program_audit::ProgramAudit;

use crate::designer::{self, Unanswered};
use crate::diagnostic;
use crate::loader::Loader;
use crate::model::Model;
use crate::{language, process, settings};
use net::rpc::code::{INVALID_PARAMS, METHOD_NOT_FOUND};
use net::rpc::{error, notification, response};

/// The name the server reports to the client.
pub(crate) const NAME: &str = "xmip-lsp";

/// The runtime library could not be reached; the message says why.
pub(crate) const RUNTIME_UNAVAILABLE: i64 = -32001;
/// The runtime refused what the designer asked; the message is its sentence.
pub(crate) const REFUSED: i64 = -32002;

/// What every validation says when no runtime library was named.
pub(crate) const NOT_NAMED: &str = "no runtime library was named: set the setting \
    xmip.runtime.library to the full path of the runtime's native library — \
    xmip_core_operate.dll on Windows, libxmip_core_operate.so on Linux, \
    libxmip_core_operate.dylib on macOS — which cargo build leaves in target/debug at the \
    estate's root; or start the server with --runtime <path>";

/// The server's state between messages.
pub(crate) struct Server {
    /// The runtime library, loaded the first time a request needs it.
    pub(crate) loader: Loader,
    pub(crate) documents: HashMap<String, String>,
    /// The runtime's reading of each document, read again when it changes.
    pub(crate) models: HashMap<String, Model>,
    /// The id of the next request the server sends the client.
    pub(crate) asked: u64,
    shut_down: bool,
}

impl Server {
    /// A server that will load the runtime library at `runtime_path` the
    /// first time a document needs validating — and try again on every
    /// validation until it succeeds, because the developer may build the
    /// runtime after opening the editor. With no path, every validation says
    /// that none was named: the server is told where the runtime is and
    /// finds nothing on its own (ADR-0052, amendment 2026-09-24). What it
    /// does to the runtime is recorded in `audit`.
    #[must_use]
    pub(crate) fn new(runtime_path: Option<PathBuf>, audit: ProgramAudit) -> Self {
        Self {
            loader: Loader::new(runtime_path, audit),
            documents: HashMap::new(),
            models: HashMap::new(),
            asked: 0,
            shut_down: false,
        }
    }

    /// Whether the client has asked the server to shut down.
    #[must_use]
    pub(crate) fn is_shut_down(&self) -> bool {
        self.shut_down
    }

    /// Handle one message, appending what goes back to the client to `out`.
    /// `Some(code)` when the client has said `exit`: 0 after a shutdown,
    /// 1 without one, as the protocol specifies.
    pub(crate) fn handle(&mut self, message: &Value, out: &mut Vec<Value>) -> Option<i32> {
        let method = message["method"].as_str().unwrap_or_default();
        let params = &message["params"];
        let id = message.get("id").filter(|id| !id.is_null());

        match method {
            "initialize" => out.push(response(id, &initialize_result())),
            "shutdown" => {
                self.shut_down = true;
                out.push(response(id, &Value::Null));
            }
            "exit" => return Some(i32::from(!self.shut_down)),
            "textDocument/didOpen" => {
                let text = params["textDocument"]["text"].as_str().unwrap_or_default();
                self.held(uri_of(params), Some(text), out);
            }
            // Full synchronization: the last change carries the whole text.
            "textDocument/didChange" => {
                let text = params["contentChanges"]
                    .as_array()
                    .and_then(|changes| changes.last())
                    .and_then(|change| change["text"].as_str());
                self.held(uri_of(params), text, out);
            }
            "textDocument/didSave" => self.held(uri_of(params), params["text"].as_str(), out),
            "textDocument/didClose" => self.closed(uri_of(params), out),
            "xmip/validate" => out.push(self.validate_request(id, params)),
            // A client's answer to what the server asked (an edit applied):
            // nothing more to do.
            "" => {}
            method if language::METHODS.contains(&method) => {
                self.language_request(method, id, params, out);
            }
            method if settings::METHODS.contains(&method) => {
                out.push(self.settings_request(method, id, params));
            }
            method if designer::METHODS.contains(&method) || process::METHODS.contains(&method) => {
                out.push(self.design_request(method, id, params));
            }
            _ => {
                if let Some(id) = id {
                    let reason = format!("{method} is not a method xmip-lsp handles");
                    out.push(error(Some(id), METHOD_NOT_FOUND, &reason));
                }
            }
        }

        None
    }

    /// Hold `text`, where the message carries one, as the document at
    /// `uri` — in the room the document already has — and publish what the
    /// runtime says of it.
    fn held(&mut self, uri: &str, text: Option<&str>, out: &mut Vec<Value>) {
        if let Some(text) = text {
            if let Some(held) = self.documents.get_mut(uri) {
                held.clear();
                held.push_str(text);
            } else {
                self.documents.insert(uri.to_owned(), text.to_owned());
            }
        }

        self.publish(uri, out);
    }

    fn closed(&mut self, uri: &str, out: &mut Vec<Value>) {
        self.models.remove(uri);
        if self.documents.remove(uri).is_some() && is_toml(uri) {
            out.push(publish_diagnostics(uri, &[]));
        }
    }

    /// Validate the document at `uri` and publish what the runtime said,
    /// or the one diagnostic that says the runtime could not be reached.
    fn publish(&mut self, uri: &str, out: &mut Vec<Value>) {
        if !is_toml(uri) {
            return;
        }

        let Some(text) = self.documents.get(uri) else {
            return;
        };

        let diagnostics = match self.loader.validated(text) {
            Ok((validation, _)) => diagnostic::diagnostics(&validation.report, text),
            Err(reason) => {
                let message = format!("{NAME}: {reason}");
                vec![diagnostic::diagnostic(
                    &message,
                    &diagnostic::range(0, 0, text),
                )]
            }
        };

        out.push(publish_diagnostics(uri, &diagnostics));
    }

    /// `xmip/validate`: the raw report for the text in the params, or for
    /// the document the params name. The extension's command reads this.
    fn validate_request(&mut self, id: Option<&Value>, params: &Value) -> Value {
        let text = params["text"]
            .as_str()
            .or_else(|| self.documents.get(uri_of(params)).map(String::as_str));

        let Some(text) = text else {
            return error(
                id,
                INVALID_PARAMS,
                "xmip/validate needs a text or an open uri",
            );
        };

        match self.loader.validated(text) {
            Ok((validation, source)) => response(
                id,
                &json!({
                    "status": validation.status,
                    "valid": validation.is_valid(),
                    "report": validation.report,
                    "runtime": source.display().to_string(),
                }),
            ),
            Err(reason) => error(id, RUNTIME_UNAVAILABLE, &reason.to_string()),
        }
    }

    /// One of the designer's requests (ADR-0064), over the text in
    /// the params or the document the params name.
    fn design_request(&mut self, method: &str, id: Option<&Value>, params: &Value) -> Value {
        let document = params["text"]
            .as_str()
            .or_else(|| self.documents.get(uri_of(params)).map(String::as_str));
        // The Work Process designer needs no runtime: its design formats are
        // the language server's own (`process_design`).
        let answered = if process::METHODS.contains(&method) {
            process::answer(method, params, document)
        } else {
            match self.loader.runtime() {
                Ok(runtime) => designer::answer(runtime, method, params, document),
                Err(reason) => return response(id, &refused(&reason.to_string())),
            }
        };

        match answered {
            Ok(result) => response(id, &result),
            Err(Unanswered::Params(reason)) => error(id, INVALID_PARAMS, &reason),
            Err(Unanswered::Refused(reason)) => response(id, &refused(&reason)),
            Err(Unanswered::Unavailable(reason)) => {
                self.loader.failed("design", &reason);
                response(id, &refused(&reason.to_string()))
            }
        }
    }

    /// A Location's settings in the editor (`settings.rs`, ADR-0064
    /// amendment 2026-09-26): completion, hover and `xmip/technologies`,
    /// over the document the params name.
    fn settings_request(&mut self, method: &str, id: Option<&Value>, params: &Value) -> Value {
        let document = self.documents.get(uri_of(params)).map(String::as_str);
        let answered = match self.loader.runtime() {
            Ok(runtime) => settings::answer(runtime, method, params, document, &[]),
            Err(reason) => Err(Unanswered::Unavailable(reason)),
        };

        match answered {
            Ok(result) => response(id, &result),
            Err(why) => match settings::quiet(method) {
                // A completion or a hover the runtime cannot serve offers
                // nothing; the diagnostics already say why.
                Some(nothing) => response(id, &nothing),
                None => unanswered(id, &why),
            },
        }
    }
}

/// The error answering a request with `why`, its code saying which of the
/// three it was.
pub(crate) fn unanswered(id: Option<&Value>, why: &Unanswered) -> Value {
    match why {
        Unanswered::Params(reason) => error(id, INVALID_PARAMS, reason),
        Unanswered::Refused(reason) => error(id, REFUSED, reason),
        Unanswered::Unavailable(reason) => error(id, RUNTIME_UNAVAILABLE, &reason.to_string()),
    }
}

fn initialize_result() -> Value {
    let mut capabilities = language::capabilities();
    capabilities["textDocumentSync"] =
        json!({ "openClose": true, "change": 1, "save": { "includeText": true } });
    json!({
        "capabilities": capabilities,
        "serverInfo": { "name": NAME, "version": env!("CARGO_PKG_VERSION") },
    })
}

/// A designer's request refused, by the design, the runtime or a runtime
/// that cannot be reached, answered as the result the extension reads:
/// a refusal is an answer the designer expects, never an error the client
/// throws (the owner, 2026-12-09: *.NET Exceptions might be expensive, try
/// to avoid them*). A request malformed is still `INVALID_PARAMS`.
fn refused(reason: &str) -> Value {
    json!({ "refused": reason })
}

/// The diagnostics of the document at `uri`, published to the client.
fn publish_diagnostics(uri: &str, diagnostics: &[Value]) -> Value {
    let params = json!({ "uri": uri, "diagnostics": diagnostics });

    notification("textDocument/publishDiagnostics", &params)
}

fn uri_of(params: &Value) -> &str {
    params["textDocument"]["uri"].as_str().unwrap_or_default()
}

pub(crate) fn is_toml(uri: &str) -> bool {
    Path::new(uri)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("xmip"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use audit_file::FileSink;
    use file::temporary::Folder;

    const NOWHERE: &str = "Z:/no/such/xmip_core_operate.dll";

    /// An audit into a folder of the test's own, so a test never writes to
    /// the operating system's log, and the folder, which the test holds
    /// while the audit writes.
    fn audit(name: &str) -> (ProgramAudit, Folder) {
        let folder = Folder::new(&format!("lsp-audit-{name}"));
        let audit = ProgramAudit::new(NAME, Some(FileSink::new(&*folder)));
        (audit, folder)
    }

    /// A server whose runtime is nowhere, so every validation reports that,
    /// and the folder its audit writes in.
    fn server() -> (Server, Folder) {
        let (audit, folder) = audit("server");
        (Server::new(Some(PathBuf::from(NOWHERE)), audit), folder)
    }

    fn handle(server: &mut Server, message: &Value) -> (Vec<Value>, Option<i32>) {
        let mut out = Vec::new();
        let exit = server.handle(message, &mut out);
        (out, exit)
    }

    #[test]
    fn initialize_answers_with_full_synchronization_and_the_server_name() {
        let (out, exit) = handle(
            &mut server().0,
            &json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}),
        );

        assert!(exit.is_none());
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["id"], 1);
        assert_eq!(
            out[0]["result"]["capabilities"]["textDocumentSync"]["change"],
            1
        );
        assert_eq!(out[0]["result"]["serverInfo"]["name"], "xmip-lsp");
    }

    #[test]
    fn exit_after_shutdown_is_zero_and_without_it_is_one() {
        let (mut fresh, _fresh) = server();
        assert_eq!(handle(&mut fresh, &json!({"method": "exit"})).1, Some(1));

        let (mut polite, _polite) = server();
        let (out, _) = handle(&mut polite, &json!({"id": 2, "method": "shutdown"}));
        assert_eq!(out[0]["result"], Value::Null);
        assert!(polite.is_shut_down());
        assert_eq!(handle(&mut polite, &json!({"method": "exit"})).1, Some(0));
    }

    #[test]
    fn an_unknown_request_is_refused_and_an_unknown_notification_ignored() {
        let (mut target, _audit) = server();
        let (out, _) = handle(
            &mut target,
            &json!({"id": 3, "method": "textDocument/formatting"}),
        );

        assert_eq!(out[0]["error"]["code"], METHOD_NOT_FOUND);

        let (out, _) = handle(&mut target, &json!({"method": "$/cancelRequest"}));
        assert_eq!(out, [] as [Value; 0]);
    }

    #[test]
    fn opening_a_toml_document_without_a_runtime_publishes_the_reason_at_line_zero() {
        let (out, _) = handle(
            &mut server().0,
            &json!({"method": "textDocument/didOpen", "params": {"textDocument": {
                "uri": "file:///c:/node/edge-01.xmip", "text": "[service]\n"}}}),
        );

        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["method"], "textDocument/publishDiagnostics");
        let diagnostics = out[0]["params"]["diagnostics"].as_array().expect("a list");
        assert_eq!(diagnostics.len(), 1);
        assert_eq!(diagnostics[0]["range"]["start"]["line"], 0);
        assert!(
            diagnostics[0]["message"]
                .as_str()
                .expect("text")
                .contains("no runtime library")
        );
    }

    #[test]
    fn a_document_that_is_not_toml_is_held_and_never_reported_on() {
        let (mut target, _audit) = server();
        let (out, _) = handle(
            &mut target,
            &json!({"method": "textDocument/didOpen", "params": {"textDocument": {
                "uri": "file:///c:/node/notes.md", "text": "# notes\n"}}}),
        );

        assert_eq!(out, [] as [Value; 0]);
        assert_eq!(target.documents.len(), 1);
    }

    #[test]
    fn change_and_save_republish_and_close_clears() {
        let (mut target, _audit) = server();
        let uri = "file:///c:/node/edge-01.xmip";
        handle(
            &mut target,
            &json!({"method": "textDocument/didOpen", "params": {"textDocument": {
                "uri": uri, "text": "a = 1\n"}}}),
        );

        let (out, _) = handle(
            &mut target,
            &json!({"method": "textDocument/didChange", "params": {"textDocument": {"uri": uri},
                "contentChanges": [{"text": "a = 1\nb = 2\n"}]}}),
        );
        assert_eq!(out.len(), 1);
        assert_eq!(target.documents[uri], "a = 1\nb = 2\n");

        let (out, _) = handle(
            &mut target,
            &json!({"method": "textDocument/didSave", "params": {"textDocument": {"uri": uri}}}),
        );
        assert_eq!(out[0]["method"], "textDocument/publishDiagnostics");

        let (out, _) = handle(
            &mut target,
            &json!({"method": "textDocument/didClose", "params": {"textDocument": {"uri": uri}}}),
        );
        assert_eq!(
            out[0]["params"]["diagnostics"]
                .as_array()
                .expect("a list")
                .as_slice(),
            [] as [Value; 0]
        );
        assert!(target.documents.is_empty());
    }

    #[test]
    fn validate_without_text_or_an_open_document_is_invalid_params() {
        let (out, _) = handle(
            &mut server().0,
            &json!({"id": 4, "method": "xmip/validate", "params": {"textDocument": {
                "uri": "file:///c:/node/none.xmip"}}}),
        );

        assert_eq!(out[0]["error"]["code"], INVALID_PARAMS);
    }

    #[test]
    fn validate_with_text_and_no_runtime_says_the_runtime_is_unavailable() {
        let (out, _) = handle(
            &mut server().0,
            &json!({"id": 5, "method": "xmip/validate", "params": {"text": "[service]\n"}}),
        );

        assert_eq!(out[0]["id"], 5);
        assert_eq!(out[0]["error"]["code"], RUNTIME_UNAVAILABLE);
    }

    #[test]
    fn a_server_told_no_runtime_says_so_and_looks_nowhere() {
        let (audit, _audit) = audit("none");
        let mut target = Server::new(None, audit);
        let (out, _) = handle(
            &mut target,
            &json!({"id": 7, "method": "xmip/validate", "params": {"text": "[service]\n"}}),
        );

        assert_eq!(out[0]["error"]["code"], RUNTIME_UNAVAILABLE);
        assert_eq!(out[0]["error"]["message"], NOT_NAMED);
    }

    /// A designer's refusal is its result, never an error: by the design
    /// format, and by a runtime the server was told none of.
    #[test]
    fn a_designer_request_refused_answers_the_refusal_as_its_result() {
        let (audit, _audit) = audit("refused");
        let mut target = Server::new(None, audit);
        let (out, _) = handle(
            &mut target,
            &json!({"id": 8, "method": "xmip/process", "params": {"text": "<not-bpmn/>"}}),
        );
        assert_eq!(out[0]["id"], 8);
        assert!(out[0]["error"].is_null(), "{}", out[0]);
        assert!(
            out[0]["result"]["refused"]
                .as_str()
                .is_some_and(|why| !why.is_empty())
        );

        let (out, _) = handle(
            &mut target,
            &json!({"id": 9, "method": "xmip/views", "params": {"text": "[service]\n"}}),
        );
        assert_eq!(out[0]["result"]["refused"], NOT_NAMED);
    }

    /// ADR-0062: a runtime that cannot be loaded is audited, and the retry
    /// every validation makes is not a new failure each time.
    #[test]
    fn a_runtime_that_cannot_be_loaded_is_audited_once_per_reason() {
        let folder = Folder::new("lsp-audit-unloadable");
        let sink = FileSink::new(&*folder);
        let audit = ProgramAudit::new(NAME, Some(sink.clone()));
        let mut target = Server::new(Some(PathBuf::from(NOWHERE)), audit);
        for id in 0..3 {
            let request = json!({"id": id, "method": "xmip/validate", "params": {"text": "x"}});
            handle(&mut target, &request);
        }

        let file = sink.path();
        let text = std::fs::read_to_string(&file).expect("the failure was recorded");
        assert_eq!(
            text.matches("action = \"load-runtime\"").count(),
            1,
            "{text}"
        );
        // The phase's word is xmip-core's, never spelled here.
        let failure = format!("phase = \"{}\"", xcore::ExecutionPhase::Failure.word());
        assert!(text.contains(&failure), "{text}");
        assert!(text.contains("no runtime library at"), "{text}");
    }

    #[test]
    fn validate_over_the_built_runtime_returns_the_raw_report() {
        let Some(path) = crate::built::runtime_library() else {
            return;
        };

        let (audit, _audit) = audit("built");
        let mut target = Server::new(Some(path), audit);
        let (out, _) = handle(
            &mut target,
            &json!({"id": 6, "method": "xmip/validate", "params": {"text": "[service]\n"}}),
        );

        assert_eq!(out[0]["result"]["valid"], false);
        assert_ne!(out[0]["result"]["report"].as_str().expect("text"), "");
    }
}
