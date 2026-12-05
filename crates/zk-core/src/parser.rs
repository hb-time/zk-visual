use std::collections::BTreeSet;
use std::sync::OnceLock;

use regex::Regex;

use crate::model::RelationKind;

#[derive(Debug, Clone)]
pub struct ParsedLink {
    pub raw_target: String,
    pub label: Option<String>,
    pub kind: RelationKind,
}

#[derive(Debug, Clone)]
pub struct ParsedNote {
    pub title: String,
    pub tags: Vec<String>,
    pub excerpt: String,
    pub word_count: usize,
    pub links: Vec<ParsedLink>,
}

fn wikilink_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[\[([^\[\]\n]+)\]\]").expect("valid wikilink regex"))
}

fn md_link_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\[([^\[\]\n]+)\]\(([^()\s]+)(?:\s+\x22[^\x22]*\x22)?\)")
            .expect("valid markdown link regex")
    })
}

fn hashtag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?:^|[\s(])#([\p{L}\p{N}_/-]{1,48})").expect("valid hashtag regex")
    })
}

pub fn parse_markdown_note(content: &str, fallback_title: &str) -> ParsedNote {
    let (frontmatter, body) = split_frontmatter(content);
    let mut title: Option<String> = None;
    let mut tags = BTreeSet::new();

    if let Some(fm) = frontmatter {
        let mut in_tags_list = false;
        for line in fm.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            if in_tags_list {
                if let Some(item) = trimmed.strip_prefix('-') {
                    let t = clean_yaml_scalar(item.trim());
                    if !t.is_empty() {
                        tags.insert(t);
                    }
                    continue;
                } else {
                    in_tags_list = false;
                }
            }

            if let Some(rest) = trimmed.strip_prefix("title:") {
                let val = clean_yaml_scalar(rest.trim());
                if !val.is_empty() {
                    title = Some(val);
                }
            } else if let Some(rest) = trimmed.strip_prefix("tags:") {
                let rest = rest.trim();
                if rest.is_empty() {
                    in_tags_list = true;
                } else if rest.starts_with('[') && rest.ends_with(']') {
                    let inner = &rest[1..rest.len() - 1];
                    for part in inner.split(',') {
                        let t = clean_yaml_scalar(part.trim());
                        if !t.is_empty() {
                            tags.insert(t);
                        }
                    }
                } else {
                    for part in rest.split([',', ' ']) {
                        let t = clean_yaml_scalar(part.trim());
                        if !t.is_empty() {
                            tags.insert(t);
                        }
                    }
                }
            }
        }
    }

    let mut heading_title: Option<String> = None;
    let mut excerpt_lines: Vec<String> = Vec::new();
    let mut links: Vec<ParsedLink> = Vec::new();
    let mut in_code_block = false;
    let mut word_count = 0usize;

    // Also extract [[wikilinks]] embedded in YAML frontmatter (e.g. `source: "[[Show Your Work]]"`)
    if let Some(fm) = frontmatter {
        extract_wikilinks(fm, &mut links);
    }

    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_code_block = !in_code_block;
            continue;
        }
        if in_code_block {
            continue;
        }

        if heading_title.is_none()
            && let Some(h1) = trimmed.strip_prefix("# ")
        {
            let h = h1.trim();
            if !h.is_empty() {
                heading_title = Some(h.to_string());
                continue;
            }
        }

        // Extract wikilinks
        extract_wikilinks(line, &mut links);

        // Extract relative markdown links
        for cap in md_link_re().captures_iter(line) {
            let label = cap[1].trim();
            let href = cap[2].trim();
            if href.starts_with("http://")
                || href.starts_with("https://")
                || href.starts_with("mailto:")
                || href.starts_with('#')
            {
                continue;
            }
            let href_no_anchor = href.split_once('#').map(|(t, _)| t).unwrap_or(href);
            if href_no_anchor.ends_with(".md") || !href_no_anchor.contains('.') {
                links.push(ParsedLink {
                    raw_target: href_no_anchor.to_string(),
                    label: Some(label.to_string()).filter(|s| !s.is_empty()),
                    kind: RelationKind::MarkdownLink,
                });
            }
        }

        // Extract inline hashtags (skip markdown headings)
        if !trimmed.starts_with('#') {
            for cap in hashtag_re().captures_iter(line) {
                tags.insert(cap[1].to_string());
            }
        }

        word_count += count_words_cjk_aware(trimmed);

        if excerpt_lines.len() < 3
            && !trimmed.is_empty()
            && !trimmed.starts_with('#')
            && !trimmed.starts_with("---")
            && !trimmed.starts_with('|')
        {
            let clean = trimmed
                .trim_start_matches(['-', '*', '>'])
                .trim()
                .to_string();
            if !clean.is_empty() {
                excerpt_lines.push(clean);
            }
        }
    }

    let final_title = title
        .or(heading_title)
        .unwrap_or_else(|| fallback_title.to_string());

    let mut excerpt = excerpt_lines.join(" ");
    if excerpt.chars().count() > 160 {
        excerpt = excerpt.chars().take(160).collect::<String>() + "…";
    }

    ParsedNote {
        title: final_title,
        tags: tags.into_iter().collect(),
        excerpt,
        word_count,
        links,
    }
}

fn extract_wikilinks(text: &str, links: &mut Vec<ParsedLink>) {
    for cap in wikilink_re().captures_iter(text) {
        let inner = cap[1].trim();
        if inner.is_empty() {
            continue;
        }
        let (target_part, alias) = match inner.split_once('|') {
            Some((t, a)) => (
                t.trim(),
                Some(a.trim().to_string()).filter(|s| !s.is_empty()),
            ),
            None => (inner, None),
        };
        let target_no_anchor = target_part
            .split_once('#')
            .map(|(t, _)| t.trim())
            .unwrap_or(target_part);
        if !target_no_anchor.is_empty() {
            links.push(ParsedLink {
                raw_target: target_no_anchor.to_string(),
                label: alias,
                kind: RelationKind::Wikilink,
            });
        }
    }
}

fn split_frontmatter(content: &str) -> (Option<&str>, &str) {
    let trimmed = content.strip_prefix('\u{feff}').unwrap_or(content);
    let Some(rest) = trimmed
        .strip_prefix("---\n")
        .or_else(|| trimmed.strip_prefix("---\r\n"))
    else {
        return (None, trimmed);
    };

    if let Some(end_idx) = rest.find("\n---") {
        let fm = &rest[..end_idx];
        let after = &rest[end_idx + 4..];
        let body = after
            .strip_prefix('\r')
            .unwrap_or(after)
            .strip_prefix('\n')
            .unwrap_or(after);
        return (Some(fm), body);
    }
    (None, trimmed)
}

fn clean_yaml_scalar(s: &str) -> String {
    let s = s.trim();
    if s.len() >= 2
        && ((s.starts_with('"') && s.ends_with('"')) || (s.starts_with('\'') && s.ends_with('\'')))
    {
        s[1..s.len() - 1].trim().to_string()
    } else {
        s.trim_start_matches('#').to_string()
    }
}

fn count_words_cjk_aware(text: &str) -> usize {
    let mut count = 0usize;
    let mut in_ascii_word = false;
    for ch in text.chars() {
        if is_cjk(ch) {
            if in_ascii_word {
                in_ascii_word = false;
            }
            count += 1;
        } else if ch.is_alphanumeric() {
            if !in_ascii_word {
                in_ascii_word = true;
                count += 1;
            }
        } else {
            in_ascii_word = false;
        }
    }
    count
}

fn is_cjk(ch: char) -> bool {
    matches!(
        ch as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0xF900..=0xFAFF | 0x3040..=0x30FF | 0xAC00..=0xD7AF
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_frontmatter_wikilinks_multiline_tags_and_ignores_code_fences() {
        let md = r#"---
title: "文献笔记"
source: "[[books/Show Your Work]]"
tags:
  - literature
  - pkm
---

# Ignored H1 because frontmatter title wins

正文引用 [[concepts/core|核心原理]] 以及相对链接 [设计](../arch/design.md)。
还包含一个行内标签 #zettelkasten 和一个外链 [Rust](https://rust-lang.org)。

```markdown
代码块内的 [[fake/ignored]] 与 [fake](ignored.md) 不应被解析
```
"#;
        let parsed = parse_markdown_note(md, "fallback");
        assert_eq!(parsed.title, "文献笔记");
        assert!(parsed.tags.contains(&"literature".to_string()));
        assert!(parsed.tags.contains(&"pkm".to_string()));
        assert!(parsed.tags.contains(&"zettelkasten".to_string()));
        assert_eq!(parsed.links.len(), 3);
        assert_eq!(parsed.links[0].raw_target, "books/Show Your Work");
        assert_eq!(parsed.links[1].raw_target, "concepts/core");
        assert_eq!(parsed.links[1].label.as_deref(), Some("核心原理"));
        assert_eq!(parsed.links[2].raw_target, "../arch/design.md");
        assert_eq!(parsed.links[2].kind, RelationKind::MarkdownLink);
    }
}
