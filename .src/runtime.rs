//! The runtime's native library, loaded by path and asked to validate and
//! to answer the designer.
//!
//! This is the server's one route to Xmip: `xmip_validate_v1` and section
//! 10's and 31's designer exports (ADR-0064, ADR-0066) as
//! `include/xmip_operate.h` declares them, reached through the C ABI exactly as the
//! desktop GUI reaches it through `Xmip.Operate` (ADR-0014, amendment
//! 2026-09-10). The server does not link the runtime's crates and the extension does not run the `xmip`
//! command; the boundary is the header, and this file is the only one that
//! crosses it, so it is the only one that lowers the workspace's
//! `unsafe_code` lint.
//!
//! The shape mirrors `Operator.cs` in the .NET binding: the library is copied
//! to a temporary file before it is loaded, one call is made at a time, and
//! an answer that does not fit the room given is asked for again at its
//! true length, so nothing is truncated silently.
#![expect(
    unsafe_code,
    reason = "the one file crossing the C ABI: loading the runtime's library runs its \
              initialisers, and each export is trusted to have the type xmip_operate.h \
              gives it; nothing in Rust can check either"
)]

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use xcore::lock::Locked;

use abi::ffi::{Str, status};
use abi::operate::catalogue::{CatalogueFn, TECHNOLOGY_CATALOGUE_ENTRYPOINT};
use abi::operate::design::DesignFn;
use abi::operate::module_probe::{MODULE_CARRY_ENTRYPOINT, ModuleCarryFn};
use abi::operate::rule::{ROLE_WORDS_ENTRYPOINT, RoleWordsFn};
use abi::operate::{ValidateFn, XMIP_VALIDATE_ENTRYPOINT};
use libloading::{Library, Symbol};
use process_bpmn::Bpmn;

use crate::copy::{sweep_copies, temporary_copy_path};
use crate::reading::Held;
use crate::unavailable::Unavailable;

/// The export the header names for validation, section 6, as the binding
/// declares it: `xmip-core-abi`'s name and shape, never this crate's own
/// (open problem 25).
const ENTRYPOINT: &[u8] = XMIP_VALIDATE_ENTRYPOINT.as_bytes();

/// What one validation answered: the status the header defines and the
/// report text, one problem per line, empty when the configuration is good.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Validation {
    /// `XMIP_OK`, `XMIP_E_INVALID` or `XMIP_E_MALFORMED`.
    pub(crate) status: i32,
    /// The runtime's own words for what is wrong, or nothing.
    pub(crate) report: String,
}

impl Validation {
    /// Whether the runtime would start from this configuration.
    #[must_use]
    pub(crate) fn is_valid(&self) -> bool {
        self.status == status::OK
    }
}

/// What a designer export answered: `XMIP_OK` and its answer, or
/// `XMIP_E_INVALID` and the refusal, one sentence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Answer {
    pub(crate) status: i32,
    pub(crate) text: String,
}

/// A loaded runtime library. Dropping it unloads the library and removes the
/// temporary copy it was loaded from.
#[derive(Debug)]
pub(crate) struct Runtime {
    library: Option<Library>,
    copy: PathBuf,
    source: PathBuf,
    gate: Mutex<()>,
    /// The longest answer it gave, which the next is given room for.
    room: AtomicUsize,
    held: Held,
}

impl Runtime {
    /// Load the library at `path`. The reason, in words a developer reads in
    /// the editor, when it cannot be.
    ///
    /// # Errors
    /// No file at `path`; the copy could not be written; the library could
    /// not be loaded; or it does not export [`ENTRYPOINT`].
    pub(crate) fn load(path: &Path) -> Result<Self, Unavailable> {
        if !path.is_file() {
            return Err(Unavailable::NoLibrary(path.to_path_buf()));
        }

        // Load a copy, never the build output itself. A loaded library is
        // locked for as long as this process lives, and in development the
        // path is the estate's target/debug — an editor left open would
        // make the next `cargo build` fail on a locked file.
        sweep_copies();
        Self::load_copy(path, temporary_copy_path(path))
    }

    fn load_copy(path: &Path, copy: PathBuf) -> Result<Self, Unavailable> {
        // Own the temporary file before the first fallible operation. The
        // loader handle drops before this guard on every failed export check.
        let mut runtime = Self {
            library: None,
            copy,
            source: path.to_path_buf(),
            gate: Mutex::new(()),
            room: AtomicUsize::new(ROOM),
            held: Held::default(),
        };
        let copy = &runtime.copy;
        std::fs::copy(path, copy).map_err(|cause| Unavailable::NotCopied {
            library: path.to_path_buf(),
            cause,
        })?;

        // SAFETY: the file is a copy of the runtime the developer named, and
        // the estate's runtime has no load-time behavior beyond the loader's.
        let library = unsafe { Library::new(copy) }.map_err(|cause| Unavailable::NotLoaded {
            library: path.to_path_buf(),
            cause,
        })?;

        // SAFETY: only the export's presence is checked here; the type is the
        // header's, and the first call is where it is trusted.
        if let Err(cause) = unsafe { library.get::<ValidateFn>(ENTRYPOINT) } {
            return Err(Unavailable::NotExported {
                library: path.to_path_buf(),
                entrypoint: XMIP_VALIDATE_ENTRYPOINT,
                then: "",
                cause,
            });
        }

        runtime.library = Some(library);
        Ok(runtime)
    }

    /// What it answered of the texts asked about last.
    pub(crate) fn held(&self) -> &Held {
        &self.held
    }

    /// The path this runtime was loaded from, for a surface to show.
    #[must_use]
    pub(crate) fn source(&self) -> &Path {
        &self.source
    }

    /// Hand the runtime each design format this server links, BPMN 2.0,
    /// which it answers section 31 by from then on (section 26): the
    /// runtime names no format itself.
    ///
    /// # Errors
    /// When the library is unloaded, does not export the carrying — a
    /// runtime built before it — or refuses the format, in its words.
    pub(crate) fn carry_formats(&self) -> Result<(), Unavailable> {
        let _held = self.gate.locked();
        let library = self.library.as_ref().ok_or(Unavailable::Unloaded)?;

        // SAFETY: the header fixes the export's type.
        let carry: Symbol<'_, ModuleCarryFn> =
            unsafe { library.get(MODULE_CARRY_ENTRYPOINT.as_bytes()) }.map_err(|cause| {
                self.not_exported(
                    MODULE_CARRY_ENTRYPOINT,
                    ": build the runtime again for the Work Process designer",
                    cause,
                )
            })?;
        let format = process::export::design_format::<Bpmn>;

        // SAFETY: the entrypoint is this program's own, there as long as the
        // process; `asked` hands over a buffer and its true capacity.
        let (status, refusal) =
            self.asked(|out, cap, needed| unsafe { carry(Some(format), out, cap, needed) });

        if status == status::OK {
            Ok(())
        } else {
            Err(Unavailable::NotCarried(refusal))
        }
    }

    /// Validate configuration text without applying it: the same runtime
    /// that would start it, publishing nothing. ADR-0027 clause 9.
    ///
    /// # Errors
    /// When the library has been unloaded, which only a drop in progress can
    /// cause.
    // The call itself: a borrowed string in, a buffer and its capacity out,
    // exactly the contract xmip_operate.h states.
    pub(crate) fn validate(&self, configuration: &str) -> Result<Validation, Unavailable> {
        let _held = self.gate.locked();
        let library = self.library.as_ref().ok_or(Unavailable::Unloaded)?;

        // SAFETY: the export was found at load and the header fixes its type.
        let validate: Symbol<'_, ValidateFn> =
            unsafe { library.get(ENTRYPOINT) }.map_err(Unavailable::Gone)?;

        let text = Str::new(configuration);

        // SAFETY: `text` borrows `configuration` for the call; `asked` hands
        // over a buffer and its true capacity, as the header requires.
        let (status, report) =
            self.asked(|out, cap, needed| unsafe { validate(text, out, cap, needed) });

        Ok(Validation { status, report })
    }

    /// Ask one of section 10's or 31's exports: `input`, and `argument` where the
    /// export takes one, in; its answer or its refusal back.
    ///
    /// # Errors
    /// When the library is unloaded or does not export `entrypoint` — a
    /// runtime built before the designer existed.
    // The call itself, as for validate: two borrowed strings in, a buffer
    // and its capacity out, the contract xmip_operate.h section 10 states.
    pub(crate) fn design(
        &self,
        entrypoint: &'static str,
        input: &str,
        argument: &str,
    ) -> Result<Answer, Unavailable> {
        let _held = self.gate.locked();
        let library = self.library.as_ref().ok_or(Unavailable::Unloaded)?;

        // SAFETY: the header fixes the type of every export of sections 10 and 31.
        let design: Symbol<'_, DesignFn> =
            unsafe { library.get(entrypoint.as_bytes()) }.map_err(|cause| {
                self.not_exported(
                    entrypoint,
                    ": build the runtime again for the designer",
                    cause,
                )
            })?;
        let (input, argument) = (Str::new(input), Str::new(argument));

        // SAFETY: both texts borrow for the call; `asked` hands over a buffer
        // and its true capacity, as the header requires.
        let (status, text) =
            self.asked(|out, cap, needed| unsafe { design(input, argument, out, cap, needed) });

        Ok(Answer { status, text })
    }

    /// Ask section 12's export for the technologies the runtime carries and
    /// the settings each declares (ADR-0064, amendment 2026-09-26): every
    /// one when `technology` is empty, that one alone otherwise.
    ///
    /// # Errors
    /// When the library is unloaded or does not export the catalogue — a
    /// runtime built before the technologies declared their settings.
    // The call itself: a borrowed name in, a buffer and its capacity out,
    // the contract xmip_operate.h section 12 states.
    pub(crate) fn catalogue(&self, technology: &str) -> Result<Answer, Unavailable> {
        let _held = self.gate.locked();
        let library = self.library.as_ref().ok_or(Unavailable::Unloaded)?;

        // SAFETY: the header fixes the export's type.
        let catalogue: Symbol<'_, CatalogueFn> =
            unsafe { library.get(TECHNOLOGY_CATALOGUE_ENTRYPOINT.as_bytes()) }.map_err(
                |cause| {
                    self.not_exported(
                        TECHNOLOGY_CATALOGUE_ENTRYPOINT,
                        ": build the runtime again",
                        cause,
                    )
                },
            )?;
        let technology = Str::new(technology);

        // SAFETY: the name borrows for the call; `asked` hands over a buffer
        // and its true capacity, as the header requires.
        let (status, text) =
            self.asked(|out, cap, needed| unsafe { catalogue(technology, out, cap, needed) });

        Ok(Answer { status, text })
    }

    /// The words a node may declare as its roles, section 7's
    /// `xmip_role_words_v1` (`node::NodeRole`'s, ADR-0056).
    ///
    /// # Errors
    /// When the library is unloaded or does not export the words.
    // The call itself: room for the words in, static borrowed words out, in
    // the fill shape xmip_operate.h section 5 states.
    pub(crate) fn role_words(&self) -> Result<Vec<String>, Unavailable> {
        let _held = self.gate.locked();
        let library = self.library.as_ref().ok_or(Unavailable::Unloaded)?;

        // SAFETY: the header fixes the export's type.
        let words: Symbol<'_, RoleWordsFn> =
            unsafe { library.get(ROLE_WORDS_ENTRYPOINT.as_bytes()) }
                .map_err(|cause| self.not_exported(ROLE_WORDS_ENTRYPOINT, "", cause))?;
        let mut room = vec![Str::empty(); 16];
        let mut count = 0usize;
        loop {
            // SAFETY: `room` has room for its length of entries and `count`
            // is writable, as the fill shape requires.
            let status = unsafe { words(room.as_mut_ptr(), room.len(), &raw mut count) };
            if status != status::OK {
                return Err(Unavailable::Answered(status));
            }
            if count <= room.len() {
                break;
            }
            room.resize(count, Str::empty());
        }
        Ok(room[..count]
            .iter()
            .map(|word| {
                // SAFETY: each word is static UTF-8 the runtime owns, at its
                // stated length.
                let bytes = unsafe { std::slice::from_raw_parts(word.ptr, word.len) };
                String::from_utf8_lossy(bytes).into_owned()
            })
            .collect())
    }

    /// The header's text shape, asked so nothing is truncated: once with room
    /// for the longest answer yet, and again with room for its true length
    /// only when it did not fit — every call does the whole work again, and a
    /// second one doubles what the developer waits for.
    fn asked(&self, call: impl Fn(*mut u8, usize, *mut usize) -> i32) -> (i32, String) {
        let mut text = vec![0u8; self.room.load(Ordering::Relaxed)];
        let mut needed = 0usize;
        let mut status = call(text.as_mut_ptr(), text.len(), &raw mut needed);

        if needed > text.len() {
            text.resize(needed, 0);
            status = call(text.as_mut_ptr(), text.len(), &raw mut needed);
        }
        text.truncate(needed.min(text.len()));
        // A document grows as it is worked on: half as much again is room
        // for the next answer of it.
        self.room
            .fetch_max(needed.saturating_add(needed / 2), Ordering::Relaxed);

        (status, String::from_utf8_lossy_owned(text))
    }

    /// The library lacks `entrypoint`; `then` says what to do about it.
    fn not_exported(
        &self,
        entrypoint: &'static str,
        then: &'static str,
        cause: libloading::Error,
    ) -> Unavailable {
        Unavailable::NotExported {
            library: self.source.clone(),
            entrypoint,
            then,
            cause,
        }
    }
}

/// Room for a first answer.
const ROOM: usize = 64 * 1024;

impl Drop for Runtime {
    fn drop(&mut self) {
        // The runtime stays resident once loaded (ADR-0027, amendment
        // 2026-09-30), so on Windows its copy stays locked while this process
        // lives and is removed by a later load's sweep; elsewhere it goes now.
        drop(self.library.take());
        #[expect(
            clippy::let_underscore_must_use,
            reason = "a copy whose removal is refused, as Windows refuses one still locked, is \
                      removed by a later load's sweep; a drop has no one to tell"
        )]
        let _ = std::fs::remove_file(&self.copy);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::built::runtime_library as built_runtime;
    use crate::copy::{COPY_PREFIX, copies};

    /// The cluster the desktop GUI edits and starts a node of,
    /// `gui/samples/cluster.xmip` beside this repository: one fixture, shared,
    /// never copied (ADR-0052). Read at test time rather than included,
    /// because the sample is only where the built runtime is — in the estate
    /// — and a checkout of this repository alone must still compile its
    /// tests.
    fn sample_cluster() -> String {
        let sample = Path::new(env!("CARGO_MANIFEST_DIR")).join("../samples/cluster.xmip");

        std::fs::read_to_string(&sample)
            .unwrap_or_else(|error| panic!("no sample cluster at {}: {error}", sample.display()))
    }

    #[test]
    fn a_missing_library_is_refused_with_its_path() {
        let path = Path::new("Z:/no/such/xmip_core_operate.dll");
        let reason = Runtime::load(path).expect_err("refused").to_string();

        assert!(reason.starts_with("no runtime library at"), "{reason}");
        assert!(reason.contains("xmip_core_operate.dll"));
    }

    #[test]
    fn a_file_that_is_not_a_library_is_refused_and_its_copy_removed() {
        let folder = file::temporary::Folder::new("lsp-not-a-library");
        let path = folder.join("not-a-library.dll");
        std::fs::write(&path, b"not a library").expect("writes");

        let copy = folder.join("copy.dll");
        let reason = Runtime::load_copy(&path, copy.clone())
            .expect_err("refused")
            .to_string();
        assert!(!copy.exists());
        assert!(reason.contains("could not be loaded"), "{reason}");
    }

    #[test]
    fn the_built_runtime_validates_the_sample_cluster_and_refuses_a_broken_one() {
        let Some(path) = built_runtime() else {
            return;
        };
        let runtime = Runtime::load(&path).expect("loads");

        assert_eq!(runtime.source(), path);

        let good = runtime.validate(&sample_cluster()).expect("calls");
        assert!(good.is_valid(), "unexpected report: {}", good.report);
        assert_eq!(good.report, "");

        let broken = runtime
            .validate("[service]\nname = \"edge\"\ndata = \"../data/one\n")
            .expect("calls");
        assert_eq!(broken.status, status::INVALID);
        assert_ne!(broken.report, "");
        assert!(broken.report.contains("line 3"), "{}", broken.report);

        let incomplete = runtime
            .validate("[service]\nname = \"edge\"\n")
            .expect("calls");
        assert_eq!(incomplete.status, status::INVALID);
        assert_ne!(incomplete.report, "");

        let copy = runtime.copy.clone();
        assert!(copy.is_file(), "loaded from a copy");
        drop(runtime);
        // Resident once loaded: on Windows the copy stays locked until this
        // process ends, and a later load sweeps it; elsewhere it goes now.
        assert_eq!(copy.is_file(), cfg!(windows), "the copy after the drop");
    }

    #[test]
    fn a_load_sweeps_the_copies_no_process_holds() {
        let Some(path) = built_runtime() else {
            return;
        };
        let left = copies().join(format!("{COPY_PREFIX}left-behind.dll"));
        std::fs::write(&left, b"an earlier load's copy").expect("written");
        let runtime = Runtime::load(&path).expect("loads");
        assert!(!left.is_file(), "swept as the next copy was made");
        assert!(runtime.copy.is_file(), "its own copy stays");
    }
}
