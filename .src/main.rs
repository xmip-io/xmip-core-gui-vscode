//! `xmip-lsp`: the language server behind the VS Code extension, the
//! developer's face of the configuration tool (ADR-0014, amendment
//! 2026-09-10). It speaks the Language Server Protocol over stdio and
//! validates a cluster's `cluster.xmip`, its Xmip Applications among its
//! sections, or a node configuration through the runtime's C ABI — the
//! same `xmip_validate_v1`
//! the desktop GUI calls, reached by loading the runtime's native library
//! and nothing else — and answers the designer of the cluster's one file
//! from section 10 of the same header (ADR-0064, amendment 2026-10-03), and
//! the Work Process designer from its section 31, through the design format
//! the server links and carries to the library (ADR-0066).
//!
//! The library is the one `--runtime <path>` names, and nothing else: the
//! extension passes its `xmip.runtime.library` setting. The server finds no
//! library on its own. Runtime discovery is one rule, and it is the .NET
//! surfaces' (`RuntimeLibrary` in `Xmip.Surface`), because a surface must find
//! the runtime before it can call anything in it; a second writing of that
//! rule here was a copy, and it went (ADR-0052, amendment 2026-09-24).
//!
//! **It audits** (ADR-0062) through `xmip-core-audit`, as `xmip-lsp`: `start`
//! with the library it was told, `stop` with the exit code (a warning when
//! the client left without a shutdown), a refused argument as the failure to
//! `start`, a broken stdio stream as the failure to `serve`, every panic as
//! `unhandled`, and what `loader.rs` does to the runtime. It hands its audit
//! the file sink, `xmip-core-audit-file`'s, so the records go to
//! `XMIP_AUDIT_DIRECTORY`, and the operating system's log of its platform
//! for when they cannot: the Windows Event Log or the local syslog.

mod action;
#[cfg(test)]
mod built;
mod canvas;
mod completion;
mod copy;
mod designer;
mod diagnostic;
mod edit;
mod language;
mod loader;
mod lookup;
mod model;
mod process;
mod quickfix;
mod reading;
mod runtime;
mod server;
mod settings;
mod text;
mod unavailable;
mod verification;

use std::collections::BTreeMap;
use std::error::Error;
use std::fmt::{self, Display, Formatter};
use std::io::{self, Write};
use std::path::PathBuf;
use std::process::ExitCode;

use audit_file::FileSink;
use loader::kept;
use net::NetError;
use net::rpc::content_length;
use server::{NAME, NOT_NAMED, Server};
use xaudit::program_audit::ProgramAudit;
use xcore::{ExecutionPhase, Severity};

fn main() -> ExitCode {
    #[cfg(windows)]
    xaudit::operating_system_log::hand(audit_windows_event_log::WindowsEventLog);
    #[cfg(unix)]
    xaudit::operating_system_log::hand(audit_syslog::Syslog);
    let audit = ProgramAudit::new(NAME, FileSink::stated(None));
    audit.watch_panics();

    let path = match runtime_path(std::env::args().skip(1)) {
        Ok(path) => path,
        Err(unstarted) => {
            said(&unstarted);
            kept(audit.failed("start", &unstarted.to_string()));
            return ExitCode::from(2);
        }
    };

    let library = if let Some(path) = &path {
        said(format_args!("runtime library {}", path.display()));
        path.display().to_string()
    } else {
        said(NOT_NAMED);
        "none named".to_owned()
    };
    let told = BTreeMap::from([("library".to_owned(), library)]);
    kept(audit.record(
        "start",
        ExecutionPhase::Begin,
        Severity::Information,
        None,
        told,
    ));

    match serve(Server::new(path, audit.clone())) {
        Ok(code) => {
            // Exit without a shutdown is 1, which the protocol allows and
            // which is worth a reader's notice, not an error.
            let severity = if code == 0 {
                Severity::Information
            } else {
                Severity::Warning
            };
            let exit = BTreeMap::from([("exit".to_owned(), code.to_string())]);
            kept(audit.record("stop", ExecutionPhase::Finished, severity, None, exit));
            ExitCode::from(code)
        }
        Err(error) => {
            said(&error);
            kept(audit.failed("serve", &error.to_string()));
            ExitCode::from(1)
        }
    }
}

/// One line on stderr, `xmip-lsp: ` before it, written as it is formatted:
/// stdout is the protocol's, and stderr is what the editor shows in the
/// server's output channel. Every line the server says is said here.
fn said(line: impl Display) {
    #[expect(
        clippy::let_underscore_must_use,
        reason = "stderr is the last place a line can be said: one it refuses has nowhere else \
                  to go, and the server goes on serving the editor"
    )]
    let _ = writeln!(io::stderr().lock(), "{NAME}: {line}");
}

/// Read messages from stdin and answer on stdout until the client says
/// `exit` or the input ends.
/// Each message framed as the protocol's base protocol frames it, by a
/// `Content-Length` header, through `net::rpc::content_length`.
fn serve(mut server: Server) -> Result<u8, NetError> {
    let mut reader = io::stdin().lock();
    let mut writer = io::stdout().lock();
    let mut out = Vec::new();

    while let Some(message) = content_length::read(&mut reader)? {
        out.clear();
        let exit = server.handle(&message, &mut out);

        for reply in &out {
            content_length::write(&mut writer, reply)?;
        }

        if let Some(code) = exit {
            return Ok(u8::try_from(code).unwrap_or(1));
        }
    }

    writer
        .flush()
        .map_err(|failed| NetError::from_io("writing to the client", &failed))?;

    // The client went away without saying exit: clean only after a shutdown.
    Ok(u8::from(!server.is_shut_down()))
}

/// Why the server does not start: the line it says before it stops, and
/// the failure to `start` it audits.
#[derive(Debug)]
enum Unstarted {
    /// `--runtime` with nothing after it.
    NoPath,
    /// `--version`, answered with the server's name and version.
    Version,
    /// An argument this server does not take.
    Unknown(String),
}

impl Display for Unstarted {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoPath => f.write_str("--runtime needs a path after it"),
            Self::Version => write!(f, "{NAME} {}", env!("CARGO_PKG_VERSION")),
            Self::Unknown(argument) => {
                write!(f, "unknown argument {argument}; only --runtime <path>")
            }
        }
    }
}

impl Error for Unstarted {}

/// The runtime library the arguments name, or `None` when they name none.
///
/// # Errors
/// An argument this server does not take, or `--runtime` with nothing after it.
fn runtime_path(mut arguments: impl Iterator<Item = String>) -> Result<Option<PathBuf>, Unstarted> {
    let mut flag = None;

    while let Some(argument) = arguments.next() {
        match argument.as_str() {
            "--runtime" => {
                let value = arguments.next().ok_or(Unstarted::NoPath)?;
                flag = Some(PathBuf::from(value));
            }
            "--version" => return Err(Unstarted::Version),
            _ => match argument.strip_prefix("--runtime=") {
                Some(value) => flag = Some(PathBuf::from(value)),
                None => return Err(Unstarted::Unknown(argument)),
            },
        }
    }

    Ok(flag)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn arguments(list: &[&str]) -> impl Iterator<Item = String> {
        list.iter().map(|argument| (*argument).to_owned())
    }

    #[test]
    fn the_flag_names_the_library_and_nothing_else_does() {
        let flag = runtime_path(arguments(&["--runtime", "C:/a.dll"]));
        assert_eq!(flag.expect("a path"), Some(PathBuf::from("C:/a.dll")));

        let joined = runtime_path(arguments(&["--runtime=C:/c.dll"]));
        assert_eq!(joined.expect("a path"), Some(PathBuf::from("C:/c.dll")));

        assert_eq!(runtime_path(arguments(&[])).expect("no path"), None);
    }

    #[test]
    fn a_flag_without_a_path_and_an_unknown_argument_are_refused() {
        assert!(runtime_path(arguments(&["--runtime"])).is_err());
        assert!(runtime_path(arguments(&["--port", "1"])).is_err());
    }
}
