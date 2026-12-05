---
title: Mono-repo 工程架构
tags: [monorepo, cargo, engineering]
---

# Mono-repo 工程架构

通过 Cargo Workspace (`crates/zk-core`, `crates/zk-server`) 与 npm Workspaces (`apps/web`) 统一管理前后端代码、类型契约与示例数据。

## 关联
- 后端引擎：[[architecture/Rust Axum 图谱引擎]]
- 总体路线图：[[projects/ZK-Visual 3D星图]]
