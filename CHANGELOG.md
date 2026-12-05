# Changelog

All notable changes to **ZK-VISUAL** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-05

### Added
- **Rust + Vue 3 Mono-repo B/S Architecture**: `crates/zk-core`, `crates/zk-server` (Axum), and `apps/web` (Vue 3 + TypeScript + Three.js + 2D Canvas + Motion).
- **Dual-Mode 3D Star Map**:
  - **Directory Node Mode (Primary View)**: 3D orbital galaxy tree with smooth folder collapse/expand and real-time search.
  - **Relation Node Mode (Double-Click Focus)**: Glowing focal Star Core with bidirectional `[[wikilink]]` constellation and cascading multi-hop secondary node expansion (`+N 展开` badges).
- **GPU Real-Time Node Morphing & Motion Springs**: Custom GLSL 4-shape vertex morph shader (`Orb`, `Crystal`, `Star`, `Hypercube`) choreographed with `motion` + `motion-v` spring physics and interactive 3D node dragging.
- **Interactive 3D Laser Link Creation**: Connect any two notes in 3D space (or via searchable picker) to safely persist standard `[[wikilink]]` entries into local Markdown files.
- **Full `zk` Compatibility**: Parses YAML Frontmatter (including `source: "[[...]]"`), body wikilinks, aliased links, relative Markdown links, inline `#hashtags`, and ignores fenced code blocks.
- **Template Showcase Vault (`template-notes/`)**: 23 notes across 15 nested directories with 50 links, 4-hop chains, `.zk` templates, and orphan sandbox notes.
- **Production CLI & DevOps**: `clap` CLI (`--notebook`, `--host`, `--port`, `--static-dir`), graceful `SIGINT`/`SIGTERM` shutdown, custom local directory switcher in HUD, multi-stage `Dockerfile`, `Makefile`, MIT `LICENSE`, and GitHub Actions CI/Release workflows.
