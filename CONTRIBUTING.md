# Contributing to ZK-VISUAL

Thank you for your interest in contributing to **ZK-VISUAL**! Whether you are fixing a bug, improving 3D shaders/motion choreography, adding `zk` syntax support, or polishing documentation, contributions are very welcome.

## Development Setup

### Prerequisites
- **Rust** (stable toolchain with `cargo`, `rustfmt`, `clippy`)
- **Node.js** `>= 20` and `npm`
- Optional: [`zk`](https://github.com/zk-org/zk) CLI for automatic `.zk/notebook.db` re-indexing

### Running Locally

```bash
# Install frontend workspace dependencies
npm install

# Terminal 1: Start Rust Axum backend (port 3721, loads template-notes/ by default)
cargo run -p zk-server

# Terminal 2: Start Vite frontend dev server (port 5173, proxies /api -> 3721)
npm run dev:web
```

To point at your own local `zk` vault:
```bash
cargo run -p zk-server -- --notebook /path/to/your/notes
```

## Workspace Architecture

| Path | Responsibility |
| --- | --- |
| `crates/zk-core` | Pure-Rust notebook scanner, Frontmatter & `[[wikilink]]` parser, multi-hop BFS relation subgraph, safe relation writer |
| `crates/zk-server` | Axum REST API server, CLI (`clap`), graceful shutdown, static SPA hosting |
| `apps/web` | Vue 3 + TypeScript + Three.js + 2D Canvas + Motion (`motion` / `motion-v`) frontend |
| `template-notes/` | Full-featured 4-hop showcase zk notebook & `.zk` templates |
| `examples/demo-notebook/` | Lightweight demo notebook |

## Quality Checks Before Opening a PR

Please make sure all checks pass locally (the same checks run in GitHub Actions CI):

```bash
# Rust formatting, lints, and tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Frontend typecheck and production bundle
npm run typecheck:web
npm run build:web
```

Or simply run:
```bash
make check
```

## Commit Style

We follow [Conventional Commits](https://www.conventionalcommits.org/):
- `feat(web): ...`
- `fix(zk-core): ...`
- `docs: ...`
- `ci: ...`
- `refactor(zk-server): ...`

## License

By contributing to ZK-VISUAL, you agree that your contributions will be licensed under the [MIT License](LICENSE).
