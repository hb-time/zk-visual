use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    Root,
    Directory,
    Note,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RelationKind {
    Hierarchy,
    Wikilink,
    MarkdownLink,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub kind: NodeKind,
    pub title: String,
    pub path: String,
    pub parent_id: Option<String>,
    pub depth: usize,
    pub tags: Vec<String>,
    pub word_count: usize,
    pub excerpt: String,
    pub in_degree: usize,
    pub out_degree: usize,
    pub child_count: usize,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub id: String,
    pub source: String,
    pub target: String,
    pub kind: RelationKind,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphStats {
    pub total_notes: usize,
    pub total_directories: usize,
    pub total_links: usize,
    pub total_tags: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookGraph {
    pub notebook_dir: String,
    pub notebook_name: String,
    pub generated_at: String,
    pub stats: GraphStats,
    pub directory_nodes: Vec<GraphNode>,
    pub directory_edges: Vec<GraphEdge>,
    pub note_nodes: Vec<GraphNode>,
    pub relation_edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationNodeView {
    pub node: GraphNode,
    pub hop: usize,
    pub expanded: bool,
    pub expandable_count: usize,
    pub total_neighbors: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationSubgraph {
    pub center_id: String,
    pub expanded_ids: Vec<String>,
    pub nodes: Vec<RelationNodeView>,
    pub edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDetail {
    pub node: GraphNode,
    pub raw_content: String,
    pub outgoing: Vec<GraphNode>,
    pub incoming: Vec<GraphNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRelationRequest {
    pub source_id: String,
    pub target_id: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRelationResponse {
    pub created: bool,
    pub already_exists: bool,
    pub edge: GraphEdge,
    pub graph: NotebookGraph,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookOption {
    pub name: String,
    pub path: String,
    pub active: bool,
}
