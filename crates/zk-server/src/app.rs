use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::trace::TraceLayer;
use zk_core::{
    CreateRelationRequest, CreateRelationResponse, GraphStats, NoteDetail, NotebookGraph,
    NotebookOption, RelationSubgraph, ZkError, build_relation_subgraph, create_note_relation,
    load_note_detail, scan_notebook,
};

#[derive(Clone)]
pub struct AppState {
    inner: Arc<RwLock<NotebookState>>,
    preset_notebooks: Arc<Vec<(String, PathBuf)>>,
}

struct NotebookState {
    notebook_dir: PathBuf,
    graph: NotebookGraph,
}

impl AppState {
    pub fn new(
        initial_dir: PathBuf,
        preset_notebooks: Vec<(String, PathBuf)>,
    ) -> zk_core::Result<Self> {
        let graph = scan_notebook(&initial_dir)?;
        Ok(Self {
            inner: Arc::new(RwLock::new(NotebookState {
                notebook_dir: initial_dir,
                graph,
            })),
            preset_notebooks: Arc::new(preset_notebooks),
        })
    }
}

pub struct ApiError(ZkError);

impl From<ZkError> for ApiError {
    fn from(value: ZkError) -> Self {
        Self(value)
    }
}

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = match &self.0 {
            ZkError::NotebookNotFound(_) | ZkError::NoteNotFound(_) => StatusCode::NOT_FOUND,
            ZkError::InvalidPath(_) | ZkError::SelfLink(_) => StatusCode::BAD_REQUEST,
            ZkError::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (
            status,
            Json(ErrorBody {
                error: self.0.to_string(),
            }),
        )
            .into_response()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    status: &'static str,
    notebook_dir: String,
    notebook_name: String,
    stats: GraphStats,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubgraphRequest {
    center_id: String,
    #[serde(default)]
    expanded_ids: Vec<String>,
}

#[derive(Deserialize)]
struct NoteQuery {
    id: String,
}

#[derive(Deserialize)]
struct SwitchNotebookRequest {
    path: String,
}

pub fn build_router(state: AppState, static_dist: Option<&Path>) -> Router {
    let api = Router::new()
        .route("/health", get(get_health))
        .route("/notebooks", get(list_notebooks))
        .route("/notebooks/switch", post(switch_notebook))
        .route("/graph", get(get_graph))
        .route("/graph/refresh", post(refresh_graph))
        .route("/relations/subgraph", post(post_relation_subgraph))
        .route("/relations", post(post_create_relation))
        .route("/notes", get(get_note_detail));

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let mut router = Router::new()
        .nest("/api", api)
        .with_state(state)
        .layer(cors)
        .layer(TraceLayer::new_for_http());

    if let Some(dist_dir) = static_dist
        && dist_dir.is_dir()
    {
        let index_file = dist_dir.join("index.html");
        let service = ServeDir::new(dist_dir).not_found_service(ServeFile::new(index_file));
        router = router.fallback_service(service);
    }

    router
}

async fn get_health(State(state): State<AppState>) -> Json<HealthResponse> {
    let guard = state.inner.read().unwrap_or_else(|e| e.into_inner());
    Json(HealthResponse {
        status: "ok",
        notebook_dir: guard.graph.notebook_dir.clone(),
        notebook_name: guard.graph.notebook_name.clone(),
        stats: guard.graph.stats.clone(),
    })
}

async fn list_notebooks(State(state): State<AppState>) -> Json<Vec<NotebookOption>> {
    let guard = state.inner.read().unwrap_or_else(|e| e.into_inner());
    let active_dir = guard.graph.notebook_dir.clone();

    let mut options: Vec<NotebookOption> = Vec::new();
    let mut seen_active = false;

    for (name, path) in state.preset_notebooks.iter() {
        if let Ok(canon) = std::fs::canonicalize(path) {
            let p_str = canon.display().to_string();
            let is_active = p_str == active_dir;
            if is_active {
                seen_active = true;
            }
            options.push(NotebookOption {
                name: name.clone(),
                path: p_str,
                active: is_active,
            });
        }
    }

    if !seen_active {
        options.push(NotebookOption {
            name: guard.graph.notebook_name.clone(),
            path: active_dir,
            active: true,
        });
    }

    Json(options)
}

async fn switch_notebook(
    State(state): State<AppState>,
    Json(payload): Json<SwitchNotebookRequest>,
) -> Result<Json<NotebookGraph>, ApiError> {
    let target = expand_tilde(&payload.path);
    let graph = scan_notebook(&target)?;
    let mut guard = state.inner.write().unwrap_or_else(|e| e.into_inner());
    guard.notebook_dir = PathBuf::from(&graph.notebook_dir);
    guard.graph = graph.clone();
    Ok(Json(graph))
}

async fn get_graph(State(state): State<AppState>) -> Json<NotebookGraph> {
    let guard = state.inner.read().unwrap_or_else(|e| e.into_inner());
    Json(guard.graph.clone())
}

async fn refresh_graph(State(state): State<AppState>) -> Result<Json<NotebookGraph>, ApiError> {
    let dir = {
        let guard = state.inner.read().unwrap_or_else(|e| e.into_inner());
        guard.notebook_dir.clone()
    };
    let graph = scan_notebook(&dir)?;
    let mut guard = state.inner.write().unwrap_or_else(|e| e.into_inner());
    guard.graph = graph.clone();
    Ok(Json(graph))
}

async fn post_relation_subgraph(
    State(state): State<AppState>,
    Json(payload): Json<SubgraphRequest>,
) -> Result<Json<RelationSubgraph>, ApiError> {
    let guard = state.inner.read().unwrap_or_else(|e| e.into_inner());
    let subgraph =
        build_relation_subgraph(&guard.graph, &payload.center_id, &payload.expanded_ids)?;
    Ok(Json(subgraph))
}

async fn post_create_relation(
    State(state): State<AppState>,
    Json(payload): Json<CreateRelationRequest>,
) -> Result<Json<CreateRelationResponse>, ApiError> {
    let dir = {
        let guard = state.inner.read().unwrap_or_else(|e| e.into_inner());
        guard.notebook_dir.clone()
    };
    let res = create_note_relation(&dir, &payload.source_id, &payload.target_id, payload.label)?;
    let mut guard = state.inner.write().unwrap_or_else(|e| e.into_inner());
    guard.graph = res.graph.clone();
    Ok(Json(res))
}

async fn get_note_detail(
    State(state): State<AppState>,
    Query(query): Query<NoteQuery>,
) -> Result<Json<NoteDetail>, ApiError> {
    let guard = state.inner.read().unwrap_or_else(|e| e.into_inner());
    let detail = load_note_detail(&guard.notebook_dir, &guard.graph, &query.id)?;
    Ok(Json(detail))
}

fn expand_tilde(input: &str) -> PathBuf {
    if let Some(rest) = input.strip_prefix("~/")
        && let Ok(home) = std::env::var("HOME")
    {
        return PathBuf::from(home).join(rest);
    }
    PathBuf::from(input)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tempfile::tempdir;
    use tower::ServiceExt;

    #[tokio::test]
    async fn api_serves_graph_expands_relations_and_creates_links() {
        let tmp = tempdir().unwrap();
        let root = tmp.path();
        std::fs::create_dir_all(root.join("core")).unwrap();
        std::fs::write(root.join("core/one.md"), "# One\nLinks to [[core/two]].\n").unwrap();
        std::fs::write(
            root.join("core/two.md"),
            "# Two\nLinks to [[core/three]].\n",
        )
        .unwrap();
        std::fs::write(root.join("core/three.md"), "# Three\nEnd node.\n").unwrap();

        let state = AppState::new(root.to_path_buf(), vec![]).unwrap();
        let app = build_router(state, None);

        // 1. GET /api/graph
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/graph")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body = resp.into_body().collect().await.unwrap().to_bytes();
        let graph: NotebookGraph = serde_json::from_slice(&body).unwrap();
        assert_eq!(graph.stats.total_notes, 3);
        assert_eq!(graph.stats.total_links, 2);

        // 2. POST /api/relations/subgraph (center = one, expanded = [two])
        let req_body = serde_json::json!({
            "centerId": "note:core/one.md",
            "expandedIds": ["note:core/two.md"]
        });
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/relations/subgraph")
                    .header("content-type", "application/json")
                    .body(Body::from(req_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body = resp.into_body().collect().await.unwrap().to_bytes();
        let sub: RelationSubgraph = serde_json::from_slice(&body).unwrap();
        assert_eq!(sub.nodes.len(), 3);

        // 3. POST /api/relations (create link one -> three)
        let create_body = serde_json::json!({
            "sourceId": "note:core/one.md",
            "targetId": "note:core/three.md",
            "label": "Shortcut"
        });
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/relations")
                    .header("content-type", "application/json")
                    .body(Body::from(create_body.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body = resp.into_body().collect().await.unwrap().to_bytes();
        let created: CreateRelationResponse = serde_json::from_slice(&body).unwrap();
        assert!(created.created);
        assert_eq!(created.graph.stats.total_links, 3);

        // 4. POST /api/relations rejects self-link with 400 Bad Request
        let self_link = serde_json::json!({
            "sourceId": "note:core/one.md",
            "targetId": "note:core/one.md"
        });
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/relations")
                    .header("content-type", "application/json")
                    .body(Body::from(self_link.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

        // 5. GET /api/notes returns outgoing & incoming detail, 404 for unknown note
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/notes?id=note:core/two.md")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let body = resp.into_body().collect().await.unwrap().to_bytes();
        let detail: NoteDetail = serde_json::from_slice(&body).unwrap();
        assert_eq!(detail.incoming.len(), 1);
        assert_eq!(detail.outgoing.len(), 1);

        let resp_missing = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/notes?id=note:core/missing.md")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp_missing.status(), StatusCode::NOT_FOUND);

        // 6. GET /api/health and POST /api/notebooks/switch (404 on missing dir)
        let resp_health = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp_health.status(), StatusCode::OK);

        let bad_switch = serde_json::json!({ "path": "/nonexistent-zk-notebook-dir-xyz" });
        let resp_switch = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/notebooks/switch")
                    .header("content-type", "application/json")
                    .body(Body::from(bad_switch.to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp_switch.status(), StatusCode::NOT_FOUND);
    }
}
