//! What xmip-lsp says it is, linked into it on Windows in one resource
//! file: the Xmip icon with the language server's badge, which the estate's
//! `Sync-XmipEstate -Brand` makes and copies to `.src/icon`, and its version
//! resource, its description `xmip-core-node`'s `executable` (ADR-0053,
//! amendment 2026-12-06).

// A resource that cannot be linked fails the build in its words.
fn main() -> Result<(), String> {
    node::executable::linked(
        env!("CARGO_PKG_NAME"),
        env!("CARGO_PKG_VERSION"),
        file::linked::icons(".src/icon"),
        file::linked::link,
    )
}
