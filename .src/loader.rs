//! The runtime library the server was told, loaded the first time a request
//! needs it and tried again on every request until it loads, because the
//! developer may build the runtime after opening the editor.
//!
//! What it does to the runtime is audited (ADR-0062): a library loaded as
//! `load-runtime`, and a library that could not be loaded or a validation
//! the runtime could not answer as a failure of `load-runtime` or `validate`,
//! and a design format it would not take as one of `carry-design-format`
//! — once per reason, because the server retries on every keystroke and the
//! same reason a hundred times is one failure.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use xaudit::AuditError;
use xaudit::emit::AuditOutcome;
use xaudit::program_audit::ProgramAudit;
use xcore::{ExecutionPhase, Severity};

use crate::runtime::{Runtime, Validation};
use crate::unavailable::Unavailable;

/// The runtime library: where it is, the runtime once it loaded, and what
/// loading and asking it audits.
pub(crate) struct Loader {
    path: Option<PathBuf>,
    runtime: Option<Runtime>,
    audit: ProgramAudit,
    /// The last failure audited, so one repeated on every validation is
    /// recorded once; cleared when the runtime loads.
    audited: Option<String>,
}

impl Loader {
    /// A loader of the library at `path`, none when no path was named; what
    /// it does to the runtime is recorded in `audit`.
    pub(crate) fn new(path: Option<PathBuf>, audit: ProgramAudit) -> Self {
        Self {
            path,
            runtime: None,
            audit,
            audited: None,
        }
    }

    /// The runtime, loaded now where it is not yet.
    ///
    /// # Errors
    /// No library was named, or the one named could not be loaded: audited
    /// as the failure to `load-runtime`.
    pub(crate) fn runtime(&mut self) -> Result<&Runtime, Unavailable> {
        let runtime = match self.runtime.take() {
            Some(runtime) => runtime,
            None => self.load()?,
        };
        Ok(self.runtime.insert(runtime))
    }

    fn load(&mut self) -> Result<Runtime, Unavailable> {
        let loading = match &self.path {
            Some(path) => Runtime::load(path),
            None => Err(Unavailable::NotNamed),
        };
        let loaded = match loading {
            Ok(loaded) => loaded,
            Err(reason) => {
                self.failed("load-runtime", &reason);
                return Err(reason);
            }
        };
        let library = loaded.source().display().to_string();
        crate::said(format_args!("loaded {library}"));
        kept(self.audit.record(
            "load-runtime",
            ExecutionPhase::Finished,
            Severity::Information,
            None,
            BTreeMap::from([("library".to_owned(), library)]),
        ));
        self.audited = None;
        // A runtime built before design formats were carried still validates
        // and answers the rest, so it is kept.
        if let Err(reason) = loaded.carry_formats() {
            crate::said(format_args!("{reason}"));
            self.failed("carry-design-format", &reason);
        }
        Ok(loaded)
    }

    /// What the runtime said of `text`, and the library that said it.
    ///
    /// # Errors
    /// The runtime could not be loaded or could not answer: audited as the
    /// failure to `load-runtime` or to `validate`.
    pub(crate) fn validated(&mut self, text: &str) -> Result<(Validation, &Path), Unavailable> {
        let answered = self.runtime()?.validate(text);
        if let Err(reason) = &answered {
            self.failed("validate", reason);
        }
        // Loaded above, so asked again it is only borrowed.
        let source = self.runtime()?.source();
        answered.map(|validation| (validation, source))
    }

    /// Audit `reason` as the failure of `action`, unless it is the failure
    /// audited last.
    pub(crate) fn failed(&mut self, action: &str, reason: &Unavailable) {
        let said = reason.to_string();
        if self.audited.as_deref() == Some(said.as_str()) {
            return;
        }
        kept(self.audit.failed(action, &said));
        self.audited = Some(said);
    }
}

/// A record neither the audit sink nor the operating system's log kept is
/// said on stderr, which the editor shows in the server's output channel.
pub(crate) fn kept(outcome: Result<AuditOutcome, AuditError>) {
    if let Err(error) = outcome {
        crate::said(format_args!("audit: {error}"));
    }
}
