//! The copies of the runtime's library this server loads from, never the
//! build output itself: where each is made, and those an earlier process
//! left swept away (`runtime.rs`).

use std::borrow::Cow;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

static COPIES: AtomicU32 = AtomicU32::new(0);

/// The prefix every copy this server loads from carries.
pub(crate) const COPY_PREFIX: &str = "xmip-lsp-";

/// The folder every copy is made in and swept from: the system's temporary
/// folder.
#[expect(
    clippy::disallowed_methods,
    reason = "the language server's copies of the runtime it loads are one of the places \
              rust-style.md 5f allows the system's temporary folder: a copy outlives the \
              process that made it while it is locked, so no folder of its own may hold it"
)]
pub(crate) fn copies() -> PathBuf {
    std::env::temp_dir()
}

/// Remove every copy another process's load left that is no longer in use;
/// one a process still holds stays, its removal refused, and is tried again
/// next time. This process's own are its own to remove.
pub(crate) fn sweep_copies() {
    let Ok(entries) = std::fs::read_dir(copies()) else {
        return;
    };
    let own = format!("{COPY_PREFIX}{}-", std::process::id());
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with(COPY_PREFIX) && !name.starts_with(&own) {
            #[expect(
                clippy::let_underscore_must_use,
                reason = "a copy another process still holds is refused, and tried again at the \
                          next load"
            )]
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// A copy of the library at `path` no other load of this process made.
pub(crate) fn temporary_copy_path(path: &Path) -> PathBuf {
    let name = path
        .file_name()
        .map_or(Cow::Borrowed("runtime"), OsStr::to_string_lossy);
    let sequence = COPIES.fetch_add(1, Ordering::Relaxed);

    copies().join(format!(
        "{COPY_PREFIX}{}-{sequence}-{name}",
        std::process::id()
    ))
}
