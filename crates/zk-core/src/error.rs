use thiserror::Error;

#[derive(Debug, Error)]
pub enum ZkError {
    #[error("notebook directory does not exist: {0}")]
    NotebookNotFound(String),

    #[error("note not found: {0}")]
    NoteNotFound(String),

    #[error("invalid path outside notebook: {0}")]
    InvalidPath(String),

    #[error("cannot link a note to itself: {0}")]
    SelfLink(String),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type Result<T> = std::result::Result<T, ZkError>;
