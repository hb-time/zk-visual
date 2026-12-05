# Changelog

All notable changes to **ZK-VISUAL** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- MIT `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, GitHub Issue/PR templates, and GitHub Actions CI workflow.
- Full CLI options (`--notebook`, `--host`, `--port`, `--static-dir`) powered by `clap` plus graceful `SIGINT`/`SIGTERM` shutdown in `zk-server`.
- Runtime custom notebook path switcher directly inside the web HUD so users can open any local `zk` directory without restarting.
- Multi-stage `Dockerfile`, `.dockerignore`, `.env.example`, and `Makefile` for standardized development and deployment.
- Vite vendor chunk splitting (`vendor-three`, `vendor-motion`, `vendor-vue`) for optimal frontend bundle loading.
- Expanded unit and integration test suites covering code-fenced wikilinks, Frontmatter links, relative Markdown links, path-traversal protection, 3-hop expansion, and HTTP error responses.

## [0.1.0] - 2026-12-05

### Added
- Initial Rust (`zk-core`, `zk-server`) + Vue 3 (`apps/web`) mono-repo architecture.
- Dual-mode 3D visualization: **Directory Node Mode** (primary galaxy tree) and **Relation Node Mode** (double-click focal constellation with multi-hop secondary expansion).
- GPU vertex-morphing shader (`Orb`, `Crystal`, `Star`, `Hypercube`) and **Motion** (`motion` + `motion-v`) spring choreography.
- Interactive 3D laser link creation writing standard `[[wikilink]]` entries directly to local Markdown notes.
- Bundled `template-notes/` showcase vault (23 notes, 15 nested directories, 50 links, 4-hop graph, `.zk` templates) and `examples/demo-notebook/`.
