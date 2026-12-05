mod app;

use std::net::SocketAddr;
use std::path::PathBuf;

use tracing_subscriber::EnvFilter;

use crate::app::{AppState, build_router};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let port: u16 = std::env::var("ZK_VISUAL_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(3721);

    let cwd = std::env::current_dir()?;
    let template_dir = cwd.join("template-notes");
    let demo_dir = cwd.join("examples/demo-notebook");

    let mut presets: Vec<(String, PathBuf)> = Vec::new();
    if template_dir.is_dir() {
        presets.push(("Template Showcase (特性模板库)".to_string(), template_dir.clone()));
    }
    if demo_dir.is_dir() {
        presets.push(("Demo Galaxy (示例星图)".to_string(), demo_dir.clone()));
    }

    if let Ok(env_dir) = std::env::var("ZK_NOTEBOOK_DIR") {
        let p = PathBuf::from(env_dir);
        if p.is_dir() {
            let label = p
                .file_name()
                .map(|s| format!("My Notebook ({})", s.to_string_lossy()))
                .unwrap_or_else(|| "My Notebook".to_string());
            presets.push((label, p));
        }
    } else if let Ok(home) = std::env::var("HOME") {
        let candidate = PathBuf::from(home).join("文档/MyNotes");
        if candidate.is_dir() {
            presets.push(("MyNotes (本地笔记库)".to_string(), candidate));
        }
    }

    let initial_dir = std::env::var("ZK_VISUAL_NOTEBOOK")
        .ok()
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| {
            std::env::var("ZK_NOTEBOOK_DIR")
                .ok()
                .map(PathBuf::from)
                .filter(|p| p.is_dir())
        })
        .or_else(|| template_dir.is_dir().then_some(template_dir))
        .or_else(|| demo_dir.is_dir().then_some(demo_dir))
        .unwrap_or_else(|| cwd.clone());

    let state = AppState::new(initial_dir.clone(), presets)?;

    let dist_dir = cwd.join("apps/web/dist");
    let static_dist = dist_dir.is_dir().then_some(dist_dir.as_path());
    let router = build_router(state, static_dist);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    tracing::info!(
        "zk-server listening on http://{} (notebook: {})",
        addr,
        initial_dir.display()
    );

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, router).await?;
    Ok(())
}
