use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use chrono::{DateTime, Utc};
use walkdir::WalkDir;

use crate::error::{Result, ZkError};
use crate::model::{
    CreateRelationResponse, GraphEdge, GraphNode, GraphStats, NodeKind, NoteDetail, NotebookGraph,
    RelationKind, RelationNodeView, RelationSubgraph,
};
use crate::parser::{ParsedLink, parse_markdown_note};

const ROOT_ID: &str = "root";

pub fn note_id_from_rel_path(rel_path: &str) -> String {
    format!("note:{rel_path}")
}

pub fn dir_id_from_rel_path(rel_path: &str) -> String {
    if rel_path.is_empty() {
        ROOT_ID.to_string()
    } else {
        format!("dir:{rel_path}")
    }
}

pub fn rel_path_from_note_id(note_id: &str) -> Option<&str> {
    note_id.strip_prefix("note:")
}

pub fn scan_notebook(notebook_dir: &Path) -> Result<NotebookGraph> {
    if !notebook_dir.exists() || !notebook_dir.is_dir() {
        return Err(ZkError::NotebookNotFound(
            notebook_dir.display().to_string(),
        ));
    }

    let canonical_root = fs::canonicalize(notebook_dir)?;
    let notebook_name = canonical_root
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "zk-notebook".to_string());

    let mut raw_notes: Vec<(String, PathBuf, String, Option<String>)> = Vec::new();
    let mut dir_paths: BTreeSet<String> = BTreeSet::new();

    for entry in WalkDir::new(&canonical_root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| !should_skip_entry(e.path(), &canonical_root))
    {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let path = entry.path();
        if path == canonical_root {
            continue;
        }
        let Ok(rel) = path.strip_prefix(&canonical_root) else {
            continue;
        };
        let rel_str = normalize_rel_path(rel);
        if rel_str.is_empty() {
            continue;
        }

        if entry.file_type().is_dir() {
            dir_paths.insert(rel_str);
        } else if entry.file_type().is_file()
            && path
                .extension()
                .and_then(|s| s.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
        {
            if let Some(parent) = rel.parent() {
                let mut accum = PathBuf::new();
                for comp in parent.components() {
                    accum.push(comp);
                    let d = normalize_rel_path(&accum);
                    if !d.is_empty() {
                        dir_paths.insert(d);
                    }
                }
            }
            let modified_at = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .map(|st| DateTime::<Utc>::from(st).to_rfc3339());
            let content = fs::read_to_string(path).unwrap_or_default();
            raw_notes.push((rel_str, path.to_path_buf(), content, modified_at));
        }
    }

    raw_notes.sort_by(|a, b| a.0.cmp(&b.0));

    // Build lookup indexes for resolving wikilinks & markdown links
    let mut by_rel_path: HashMap<String, String> = HashMap::new();
    let mut by_rel_stem: HashMap<String, String> = HashMap::new();
    let mut by_file_stem: HashMap<String, Vec<String>> = HashMap::new();
    let mut by_title_lower: HashMap<String, Vec<String>> = HashMap::new();

    struct TempNote {
        id: String,
        rel_path: String,
        parent_id: String,
        depth: usize,
        title: String,
        tags: Vec<String>,
        excerpt: String,
        word_count: usize,
        modified_at: Option<String>,
        links: Vec<ParsedLink>,
    }

    let mut temp_notes: Vec<TempNote> = Vec::with_capacity(raw_notes.len());
    let mut all_tags: HashSet<String> = HashSet::new();

    for (rel_path, path_buf, content, modified_at) in raw_notes {
        let stem = path_buf
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| rel_path.clone());
        let parsed = parse_markdown_note(&content, &stem);
        let id = note_id_from_rel_path(&rel_path);

        let parent_rel = Path::new(&rel_path)
            .parent()
            .map(normalize_rel_path)
            .unwrap_or_default();
        let parent_id = dir_id_from_rel_path(&parent_rel);
        let depth = if parent_rel.is_empty() {
            1
        } else {
            parent_rel.split('/').count() + 1
        };

        let rel_no_ext = rel_path
            .strip_suffix(".md")
            .or_else(|| rel_path.strip_suffix(".MD"))
            .unwrap_or(&rel_path)
            .to_string();

        by_rel_path.insert(rel_path.to_lowercase(), id.clone());
        by_rel_stem.insert(rel_no_ext.to_lowercase(), id.clone());
        by_file_stem
            .entry(stem.to_lowercase())
            .or_default()
            .push(id.clone());
        by_title_lower
            .entry(parsed.title.to_lowercase())
            .or_default()
            .push(id.clone());

        for tag in &parsed.tags {
            all_tags.insert(tag.clone());
        }

        temp_notes.push(TempNote {
            id,
            rel_path,
            parent_id,
            depth,
            title: parsed.title,
            tags: parsed.tags,
            excerpt: parsed.excerpt,
            word_count: parsed.word_count,
            modified_at,
            links: parsed.links,
        });
    }

    // Resolve relation edges
    let mut relation_edges: Vec<GraphEdge> = Vec::new();
    let mut seen_rel_pairs: HashSet<(String, String)> = HashSet::new();
    let mut in_degrees: HashMap<String, usize> = HashMap::new();
    let mut out_degrees: HashMap<String, usize> = HashMap::new();

    for note in &temp_notes {
        let note_dir = Path::new(&note.rel_path)
            .parent()
            .map(normalize_rel_path)
            .unwrap_or_default();

        for link in &note.links {
            if let Some(target_id) = resolve_link_target(
                &link.raw_target,
                &note_dir,
                &by_rel_path,
                &by_rel_stem,
                &by_file_stem,
                &by_title_lower,
            ) && target_id != note.id
                && seen_rel_pairs.insert((note.id.clone(), target_id.clone()))
            {
                *out_degrees.entry(note.id.clone()).or_insert(0) += 1;
                *in_degrees.entry(target_id.clone()).or_insert(0) += 1;
                relation_edges.push(GraphEdge {
                    id: format!("rel:{}->{}", note.id, target_id),
                    source: note.id.clone(),
                    target: target_id,
                    kind: link.kind,
                    label: link.label.clone(),
                });
            }
        }
    }

    // Count direct children per directory & root
    let mut child_counts: HashMap<String, usize> = HashMap::new();
    for dir in &dir_paths {
        let parent_rel = Path::new(dir)
            .parent()
            .map(normalize_rel_path)
            .unwrap_or_default();
        let parent_id = dir_id_from_rel_path(&parent_rel);
        *child_counts.entry(parent_id).or_insert(0) += 1;
    }
    for note in &temp_notes {
        *child_counts.entry(note.parent_id.clone()).or_insert(0) += 1;
    }

    // Assemble directory nodes & edges
    let mut directory_nodes: Vec<GraphNode> = Vec::new();
    let mut directory_edges: Vec<GraphEdge> = Vec::new();

    directory_nodes.push(GraphNode {
        id: ROOT_ID.to_string(),
        kind: NodeKind::Root,
        title: notebook_name.clone(),
        path: String::new(),
        parent_id: None,
        depth: 0,
        tags: Vec::new(),
        word_count: temp_notes.iter().map(|n| n.word_count).sum(),
        excerpt: format!(
            "{} notes across {} folders",
            temp_notes.len(),
            dir_paths.len()
        ),
        in_degree: 0,
        out_degree: 0,
        child_count: *child_counts.get(ROOT_ID).unwrap_or(&0),
        modified_at: None,
    });

    for dir in &dir_paths {
        let id = dir_id_from_rel_path(dir);
        let parent_rel = Path::new(dir)
            .parent()
            .map(normalize_rel_path)
            .unwrap_or_default();
        let parent_id = dir_id_from_rel_path(&parent_rel);
        let depth = dir.split('/').count();
        let title = Path::new(dir)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| dir.clone());

        directory_edges.push(GraphEdge {
            id: format!("hier:{parent_id}->{id}"),
            source: parent_id.clone(),
            target: id.clone(),
            kind: RelationKind::Hierarchy,
            label: None,
        });

        directory_nodes.push(GraphNode {
            id: id.clone(),
            kind: NodeKind::Directory,
            title,
            path: dir.clone(),
            parent_id: Some(parent_id),
            depth,
            tags: Vec::new(),
            word_count: 0,
            excerpt: format!("Directory /{}", dir),
            in_degree: 0,
            out_degree: 0,
            child_count: *child_counts.get(&id).unwrap_or(&0),
            modified_at: None,
        });
    }

    let mut note_nodes: Vec<GraphNode> = Vec::with_capacity(temp_notes.len());
    for note in temp_notes {
        let gnode = GraphNode {
            id: note.id.clone(),
            kind: NodeKind::Note,
            title: note.title,
            path: note.rel_path,
            parent_id: Some(note.parent_id.clone()),
            depth: note.depth,
            tags: note.tags,
            word_count: note.word_count,
            excerpt: note.excerpt,
            in_degree: *in_degrees.get(&note.id).unwrap_or(&0),
            out_degree: *out_degrees.get(&note.id).unwrap_or(&0),
            child_count: 0,
            modified_at: note.modified_at,
        };
        directory_edges.push(GraphEdge {
            id: format!("hier:{}->{}", note.parent_id, note.id),
            source: note.parent_id,
            target: note.id,
            kind: RelationKind::Hierarchy,
            label: None,
        });
        directory_nodes.push(gnode.clone());
        note_nodes.push(gnode);
    }

    let stats = GraphStats {
        total_notes: note_nodes.len(),
        total_directories: dir_paths.len(),
        total_links: relation_edges.len(),
        total_tags: all_tags.len(),
    };

    Ok(NotebookGraph {
        notebook_dir: canonical_root.display().to_string(),
        notebook_name,
        generated_at: Utc::now().to_rfc3339(),
        stats,
        directory_nodes,
        directory_edges,
        note_nodes,
        relation_edges,
    })
}

pub fn build_relation_subgraph(
    graph: &NotebookGraph,
    center_id: &str,
    expanded_ids: &[String],
) -> Result<RelationSubgraph> {
    let note_map: HashMap<&str, &GraphNode> = graph
        .note_nodes
        .iter()
        .map(|n| (n.id.as_str(), n))
        .collect();

    if !note_map.contains_key(center_id) {
        return Err(ZkError::NoteNotFound(center_id.to_string()));
    }

    // Undirected adjacency list for exploring both outgoing & incoming note associations
    let mut adj: HashMap<&str, BTreeSet<&str>> = HashMap::new();
    for edge in &graph.relation_edges {
        adj.entry(edge.source.as_str())
            .or_default()
            .insert(edge.target.as_str());
        adj.entry(edge.target.as_str())
            .or_default()
            .insert(edge.source.as_str());
    }

    let mut active_expanded: BTreeSet<String> = BTreeSet::new();
    active_expanded.insert(center_id.to_string());
    for id in expanded_ids {
        if note_map.contains_key(id.as_str()) {
            active_expanded.insert(id.clone());
        }
    }

    // BFS from center_id; only nodes in active_expanded reveal their neighbors
    let mut hops: BTreeMap<String, usize> = BTreeMap::new();
    let mut queue: VecDeque<String> = VecDeque::new();
    hops.insert(center_id.to_string(), 0);
    queue.push_back(center_id.to_string());

    while let Some(curr) = queue.pop_front() {
        let curr_hop = hops[&curr];
        if !active_expanded.contains(&curr) {
            continue;
        }
        if let Some(neighbors) = adj.get(curr.as_str()) {
            for &nb in neighbors {
                if !hops.contains_key(nb) {
                    hops.insert(nb.to_string(), curr_hop + 1);
                    queue.push_back(nb.to_string());
                }
            }
        }
    }

    // Ensure explicitly requested expanded nodes that are reachable stay tracked cleanly
    let visible_set: HashSet<&str> = hops.keys().map(|s| s.as_str()).collect();

    let mut nodes: Vec<RelationNodeView> = Vec::with_capacity(hops.len());
    for (id, hop) in &hops {
        let node = (*note_map[id.as_str()]).clone();
        let neighbors = adj.get(id.as_str());
        let total_neighbors = neighbors.map(|s| s.len()).unwrap_or(0);
        let expandable_count = neighbors
            .map(|s| s.iter().filter(|nb| !visible_set.contains(**nb)).count())
            .unwrap_or(0);
        let expanded = active_expanded.contains(id);

        nodes.push(RelationNodeView {
            node,
            hop: *hop,
            expanded,
            expandable_count,
            total_neighbors,
        });
    }

    nodes.sort_by(|a, b| a.hop.cmp(&b.hop).then_with(|| a.node.id.cmp(&b.node.id)));

    let edges: Vec<GraphEdge> = graph
        .relation_edges
        .iter()
        .filter(|e| {
            visible_set.contains(e.source.as_str()) && visible_set.contains(e.target.as_str())
        })
        .cloned()
        .collect();

    let effective_expanded: Vec<String> = active_expanded
        .into_iter()
        .filter(|id| visible_set.contains(id.as_str()))
        .collect();

    Ok(RelationSubgraph {
        center_id: center_id.to_string(),
        expanded_ids: effective_expanded,
        nodes,
        edges,
    })
}

pub fn load_note_detail(
    notebook_dir: &Path,
    graph: &NotebookGraph,
    note_id: &str,
) -> Result<NoteDetail> {
    let Some(node) = graph.note_nodes.iter().find(|n| n.id == note_id).cloned() else {
        return Err(ZkError::NoteNotFound(note_id.to_string()));
    };

    let full_path = resolve_safe_note_path(notebook_dir, &node.path)?;
    let raw_content = fs::read_to_string(&full_path)?;

    let note_map: HashMap<&str, &GraphNode> = graph
        .note_nodes
        .iter()
        .map(|n| (n.id.as_str(), n))
        .collect();

    let mut outgoing = Vec::new();
    let mut incoming = Vec::new();

    for edge in &graph.relation_edges {
        if edge.source == note_id
            && let Some(target) = note_map.get(edge.target.as_str())
        {
            outgoing.push((*target).clone());
        }
        if edge.target == note_id
            && let Some(source) = note_map.get(edge.source.as_str())
        {
            incoming.push((*source).clone());
        }
    }

    Ok(NoteDetail {
        node,
        raw_content,
        outgoing,
        incoming,
    })
}

pub fn create_note_relation(
    notebook_dir: &Path,
    source_id: &str,
    target_id: &str,
    label: Option<String>,
) -> Result<CreateRelationResponse> {
    if source_id == target_id {
        return Err(ZkError::SelfLink(source_id.to_string()));
    }

    let current_graph = scan_notebook(notebook_dir)?;
    let source_node = current_graph
        .note_nodes
        .iter()
        .find(|n| n.id == source_id)
        .ok_or_else(|| ZkError::NoteNotFound(source_id.to_string()))?
        .clone();
    let target_node = current_graph
        .note_nodes
        .iter()
        .find(|n| n.id == target_id)
        .ok_or_else(|| ZkError::NoteNotFound(target_id.to_string()))?
        .clone();

    if let Some(existing) = current_graph
        .relation_edges
        .iter()
        .find(|e| e.source == source_id && e.target == target_id)
        .cloned()
    {
        return Ok(CreateRelationResponse {
            created: false,
            already_exists: true,
            edge: existing,
            graph: current_graph,
        });
    }

    let source_file = resolve_safe_note_path(notebook_dir, &source_node.path)?;
    let mut content = fs::read_to_string(&source_file)?;

    let target_stem = target_node
        .path
        .strip_suffix(".md")
        .or_else(|| target_node.path.strip_suffix(".MD"))
        .unwrap_or(&target_node.path);

    let clean_label = label
        .map(|s| s.trim().replace(['[', ']', '|', '\n', '\r'], ""))
        .filter(|s| !s.is_empty());

    let wikilink = match &clean_label {
        Some(alias) => format!("[[{target_stem}|{alias}]]"),
        None => format!("[[{target_stem}]]"),
    };

    if !content.ends_with('\n') && !content.is_empty() {
        content.push('\n');
    }

    if content.contains("## 关联节点") || content.contains("## Related") {
        content.push_str(&format!("- {wikilink}\n"));
    } else {
        if !content.is_empty() {
            content.push('\n');
        }
        content.push_str("## 关联节点\n\n");
        content.push_str(&format!("- {wikilink}\n"));
    }

    fs::write(&source_file, content)?;

    // Best-effort re-index if `.zk` exists and `zk` CLI is available
    if notebook_dir.join(".zk").is_dir() {
        let _ = Command::new("zk")
            .arg("index")
            .arg("--notebook-dir")
            .arg(notebook_dir)
            .output();
    }

    let updated_graph = scan_notebook(notebook_dir)?;
    let edge = updated_graph
        .relation_edges
        .iter()
        .find(|e| e.source == source_id && e.target == target_id)
        .cloned()
        .unwrap_or_else(|| GraphEdge {
            id: format!("rel:{source_id}->{target_id}"),
            source: source_id.to_string(),
            target: target_id.to_string(),
            kind: RelationKind::Wikilink,
            label: clean_label,
        });

    Ok(CreateRelationResponse {
        created: true,
        already_exists: false,
        edge,
        graph: updated_graph,
    })
}

fn resolve_safe_note_path(notebook_dir: &Path, rel_path: &str) -> Result<PathBuf> {
    let root = fs::canonicalize(notebook_dir)?;
    let candidate = root.join(rel_path);
    let canonical = fs::canonicalize(&candidate)?;
    if !canonical.starts_with(&root) {
        return Err(ZkError::InvalidPath(rel_path.to_string()));
    }
    Ok(canonical)
}

fn resolve_link_target(
    raw_target: &str,
    source_dir: &str,
    by_rel_path: &HashMap<String, String>,
    by_rel_stem: &HashMap<String, String>,
    by_file_stem: &HashMap<String, Vec<String>>,
    by_title_lower: &HashMap<String, Vec<String>>,
) -> Option<String> {
    let cleaned = raw_target
        .trim()
        .replace('\\', "/")
        .trim_start_matches("./")
        .trim_start_matches('/')
        .to_string();

    if cleaned.is_empty() {
        return None;
    }

    let lower = cleaned.to_lowercase();
    let lower_no_ext = lower.strip_suffix(".md").unwrap_or(&lower);

    // 1. Exact relative path from notebook root
    if let Some(id) = by_rel_path.get(&lower) {
        return Some(id.clone());
    }
    if let Some(id) = by_rel_stem.get(lower_no_ext) {
        return Some(id.clone());
    }

    // 2. Relative path resolved against source note's directory
    if !source_dir.is_empty() {
        let joined = normalize_lexical_path(&format!("{source_dir}/{cleaned}"));
        let joined_lower = joined.to_lowercase();
        let joined_no_ext = joined_lower.strip_suffix(".md").unwrap_or(&joined_lower);
        if let Some(id) = by_rel_path.get(&joined_lower) {
            return Some(id.clone());
        }
        if let Some(id) = by_rel_stem.get(joined_no_ext) {
            return Some(id.clone());
        }
    }

    // 3. Match by filename stem (zk supports [[Note Name]] anywhere in notebook)
    let base_stem = Path::new(lower_no_ext)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| lower_no_ext.to_string());

    if let Some(matches) = by_file_stem.get(&base_stem)
        && let Some(first) = matches.first()
    {
        return Some(first.clone());
    }

    // 4. Fallback: match by note title
    if let Some(matches) = by_title_lower.get(&base_stem)
        && let Some(first) = matches.first()
    {
        return Some(first.clone());
    }

    None
}

fn should_skip_entry(path: &Path, root: &Path) -> bool {
    if path == root {
        return false;
    }
    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    name.starts_with('.') || name == "node_modules" || name == "target"
}

fn normalize_rel_path(path: &Path) -> String {
    path.components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().to_string()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn normalize_lexical_path(raw: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for seg in raw.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    parts.join("/")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn scans_directories_resolves_links_and_expands_secondary_nodes() {
        let tmp = tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("concepts")).unwrap();
        fs::create_dir_all(root.join("projects")).unwrap();

        fs::write(
            root.join("concepts/alpha.md"),
            "---\ntitle: Alpha\ntags: [core, graph]\n---\n# Alpha\nConnects to [[concepts/beta|Beta Link]].\n",
        )
        .unwrap();
        fs::write(
            root.join("concepts/beta.md"),
            "# Beta\nConnects further to [[projects/gamma]].\n",
        )
        .unwrap();
        fs::write(
            root.join("projects/gamma.md"),
            "# Gamma\nLeaf project note #rust.\n",
        )
        .unwrap();

        let graph = scan_notebook(root).unwrap();
        assert_eq!(graph.stats.total_notes, 3);
        assert_eq!(graph.stats.total_directories, 2);
        assert_eq!(graph.stats.total_links, 2);

        // Hop 1 from Alpha: only Alpha and Beta visible; Beta has 1 expandable neighbor (Gamma)
        let sub1 = build_relation_subgraph(&graph, "note:concepts/alpha.md", &[]).unwrap();
        assert_eq!(sub1.nodes.len(), 2);
        let beta_view = sub1
            .nodes
            .iter()
            .find(|n| n.node.id == "note:concepts/beta.md")
            .unwrap();
        assert_eq!(beta_view.hop, 1);
        assert!(!beta_view.expanded);
        assert_eq!(beta_view.expandable_count, 1);

        // Expand Beta -> Gamma appears at hop 2!
        let sub2 = build_relation_subgraph(
            &graph,
            "note:concepts/alpha.md",
            &["note:concepts/beta.md".to_string()],
        )
        .unwrap();
        assert_eq!(sub2.nodes.len(), 3);
        let gamma_view = sub2
            .nodes
            .iter()
            .find(|n| n.node.id == "note:projects/gamma.md")
            .unwrap();
        assert_eq!(gamma_view.hop, 2);
        assert_eq!(gamma_view.expandable_count, 0);
    }

    #[test]
    fn creates_relation_and_persists_wikilink() {
        let tmp = tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("notes")).unwrap();
        fs::write(root.join("notes/a.md"), "# Note A\nHello world.\n").unwrap();
        fs::write(root.join("notes/b.md"), "# Note B\nTarget note.\n").unwrap();

        let res = create_note_relation(
            root,
            "note:notes/a.md",
            "note:notes/b.md",
            Some("Related B".to_string()),
        )
        .unwrap();
        assert!(res.created);
        assert!(!res.already_exists);
        assert_eq!(res.graph.stats.total_links, 1);

        let updated_content = fs::read_to_string(root.join("notes/a.md")).unwrap();
        assert!(updated_content.contains("[[notes/b|Related B]]"));

        // Creating the same relation again is idempotent
        let res2 = create_note_relation(root, "note:notes/a.md", "note:notes/b.md", None).unwrap();
        assert!(!res2.created);
        assert!(res2.already_exists);

        // Self-links and missing notes are rejected cleanly
        assert!(matches!(
            create_note_relation(root, "note:notes/a.md", "note:notes/a.md", None),
            Err(ZkError::SelfLink(_))
        ));
        assert!(matches!(
            create_note_relation(root, "note:notes/a.md", "note:notes/missing.md", None),
            Err(ZkError::NoteNotFound(_))
        ));
    }

    #[test]
    fn rejects_path_traversal_outside_notebook() {
        let tmp = tempdir().unwrap();
        let vault = tmp.path().join("vault");
        let secret = tmp.path().join("secret.md");
        fs::create_dir_all(&vault).unwrap();
        fs::write(&secret, "top secret").unwrap();

        let res = resolve_safe_note_path(&vault, "../secret.md");
        assert!(matches!(res, Err(ZkError::InvalidPath(_))));
    }
}
