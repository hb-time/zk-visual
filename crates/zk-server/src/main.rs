mod app;

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;

use clap::Parser;
use tracing_subscriber::EnvFilter;

use crate::app::{AppState, build_router};

/// Game-like 3D Zettelkasten (zk) visual knowledge graph server.
#[derive(Debug, Parser)]
#[command(name = "zk-server", version, about)]
struct Cli {
    /// Path to the zk notebook directory to open on startup.
    #[arg(short, long, env = "ZK_VISUAL_NOTEBOOK")]
    notebook: Option<PathBuf>,

    /// Bind host IP address (default: 127.0.0.1 for local-only privacy).
    #[arg(short = 'H', long, env = "ZK_VISUAL_HOST", default_value = "127.0.0.1")]
    host: IpAddr,

    /// HTTP server port.
    #[arg(short, long, env = "ZK_VISUAL_PORT", default_value_t = 3721)]
    port: u16,

    /// Optional path to the built frontend static directory (`apps/web/dist`).
    #[arg(long, env = "ZK_VISUAL_DIST")]
    static_dir: Option<PathBuf>,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let cli = Cli::parse();
    let cwd = std::env::current_dir()?;
    let template_dir = cwd.join("template-notes");
    let demo_dir = cwd.join("examples/demo-notebook");

    let mut presets: Vec<(String, PathBuf)> = Vec::new();
    if template_dir.is_dir() {
        presets.push((
            "Template Showcase (特性模板库)".to_string(),
            template_dir.clone(),
        ));
    }
    if demo_dir.is_dir() {
        presets.push(("Demo Galaxy (示例星图)".to_string(), demo_dir.clone()));
    }

    let env_zk_dir = std::env::var("ZK_NOTEBOOK_DIR")
        .ok()
        .map(|s| expand_tilde(&s))
        .filter(|p| p.is_dir());

    if let Some(ref zk_dir) = env_zk_dir {
        let label = zk_dir
            .file_name()
            .map(|s| format!("ZK Notebook ({})", s.to_string_lossy()))
            .unwrap_or_else(|| "ZK Notebook".to_string());
        presets.push((label, zk_dir.clone()));
    }

    let cli_notebook = cli.notebook.map(|p| expand_tilde(&p.display().to_string()));
    let initial_dir = cli_notebook
        .filter(|p| p.is_dir())
        .or(env_zk_dir)
        .or_else(|| template_dir.is_dir().then_some(template_dir))
        .or_else(|| demo_dir.is_dir().then_some(demo_dir))
        .unwrap_or_else(|| cwd.clone());

    let state = AppState::new(initial_dir.clone(), presets)?;

    let dist_dir = cli.static_dir.unwrap_or_else(|| cwd.join("apps/web/dist"));
    let static_dist = dist_dir.is_dir().then_some(dist_dir.as_path());
    let router = build_router(state, static_dist);

    let addr = SocketAddr::new(cli.host, cli.port);
    tracing::info!(
        "zk-server listening on http://{} (notebook: {})",
        addr,
        initial_dir.display()
    );

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    tracing::info!("zk-server shut down cleanly");
    Ok(())
}

fn expand_tilde(input: &str) -> PathBuf {
    if let Some(rest) = input.strip_prefix("~/")
        && let Ok(home) = std::env::var("HOME")
    {
        return PathBuf::from(home).join(rest);
    }
    PathBuf::from(input)
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {}
        _ = terminate => {}
    }
}
