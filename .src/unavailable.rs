//! Why the runtime's library could not be asked: the words the editor shows
//! in the server's one diagnostic or in a request's error, and beneath
//! them the cause the loader or the parser gave.

use std::error::Error;
use std::fmt::{self, Display, Formatter};
use std::io;
use std::path::PathBuf;

use abi::operate::XMIP_VALIDATE_ENTRYPOINT;
use abi::operate::rule::ROLE_WORDS_ENTRYPOINT;

use crate::server::NOT_NAMED;

/// Why the runtime's library could not be asked.
#[derive(Debug)]
pub(crate) enum Unavailable {
    /// The server was told no library.
    NotNamed,
    /// No file is where the library was named.
    NoLibrary(PathBuf),
    /// The copy the library is loaded from could not be written.
    NotCopied { library: PathBuf, cause: io::Error },
    /// The loader refused the copy.
    NotLoaded {
        library: PathBuf,
        cause: libloading::Error,
    },
    /// The library lacks an export this server calls; `then` says what to
    /// do about it, where there is something to say.
    NotExported {
        library: PathBuf,
        entrypoint: &'static str,
        then: &'static str,
        cause: libloading::Error,
    },
    /// The library is unloaded, which only a drop in progress causes.
    Unloaded,
    /// The validation export, found at load, is not found again.
    Gone(libloading::Error),
    /// The role words' export answered this status, not `XMIP_OK`.
    Answered(i32),
    /// A designer export answered text that is no JSON.
    NoJson(serde_json::Error),
    /// The catalogue answered text that is no JSON.
    CatalogueNotJson(serde_json::Error),
    /// The library refused a design format this server carries.
    NotCarried(String),
}

impl Display for Unavailable {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotNamed => f.write_str(NOT_NAMED),
            Self::NoLibrary(library) => write!(f, "no runtime library at {}", library.display()),
            Self::NotCopied { library, cause } => {
                write!(
                    f,
                    "could not copy {} for loading: {cause}",
                    library.display()
                )
            }
            Self::NotLoaded { library, cause } => {
                write!(f, "{} could not be loaded: {cause}", library.display())
            }
            Self::NotExported {
                library,
                entrypoint,
                then,
                ..
            } => write!(
                f,
                "{} does not export {entrypoint}{then}",
                library.display()
            ),
            Self::Unloaded => f.write_str("the runtime library is unloaded"),
            Self::Gone(cause) => write!(f, "{XMIP_VALIDATE_ENTRYPOINT} is gone: {cause}"),
            Self::Answered(status) => write!(f, "{ROLE_WORDS_ENTRYPOINT} answered {status}"),
            Self::NoJson(cause) => write!(f, "the runtime answered no JSON: {cause}"),
            Self::CatalogueNotJson(cause) => write!(f, "the catalogue is not JSON: {cause}"),
            Self::NotCarried(refusal) => {
                write!(f, "the runtime refused a design format: {refusal}")
            }
        }
    }
}

impl Error for Unavailable {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::NotCopied { cause, .. } => Some(cause),
            Self::NotLoaded { cause, .. } | Self::NotExported { cause, .. } | Self::Gone(cause) => {
                Some(cause)
            }
            Self::NoJson(cause) | Self::CatalogueNotJson(cause) => Some(cause),
            Self::NotNamed
            | Self::NoLibrary(_)
            | Self::Unloaded
            | Self::Answered(_)
            | Self::NotCarried(_) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_reason_says_what_it_said_before_it_was_a_type() {
        let library = PathBuf::from("lib/xmip_core_operate.dll");
        assert_eq!(
            Unavailable::NoLibrary(library).to_string(),
            "no runtime library at lib/xmip_core_operate.dll"
        );
        assert_eq!(Unavailable::NotNamed.to_string(), NOT_NAMED);
        assert_eq!(
            Unavailable::Unloaded.to_string(),
            "the runtime library is unloaded"
        );
        let unread = serde_json::from_str::<serde_json::Value>("{").expect_err("no JSON");
        let said = Unavailable::CatalogueNotJson(unread).to_string();
        assert!(said.starts_with("the catalogue is not JSON: "), "{said}");
        assert_eq!(
            Unavailable::Answered(-1).to_string(),
            format!("{ROLE_WORDS_ENTRYPOINT} answered -1")
        );
    }
}
