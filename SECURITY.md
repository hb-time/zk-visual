# Security Policy

## Local-First Security Model

**ZK-VISUAL** is designed as a **local-first** B/S knowledge graph tool:
- By default, `zk-server` binds exclusively to `127.0.0.1:3721` (loopback only) so your private Markdown notes are never exposed to external networks unless you explicitly override `--host`.
- Note reads and `[[wikilink]]` relation writes canonicalize and verify every path against the active notebook root to prevent directory traversal (`../`) outside the configured vault.
- All rendering, indexing, and parsing happen locally with zero telemetry or external cloud calls.

## Reporting a Vulnerability

If you discover a security issue (such as a path traversal bypass, XSS in note preview, or unsafe file write), please **do not** open a public GitHub issue with exploit details.

Instead, report it privately via GitHub Security Advisories or contact the maintainer directly. Please include:
1. A description of the vulnerability and potential impact.
2. Minimal reproduction steps.
3. Suggested fix or mitigation, if available.
