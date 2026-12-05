---
title: Rust Axum 图谱服务
tags: [rust, axum, backend]
---

# Rust Axum 图谱服务

基于 `zk-core` 与 `zk-server` 两个 Crate：
- 零依赖原生扫描 Markdown 文件、Frontmatter 与正文 `[[wikilink]]`
- 提供 `/api/graph`、`/api/relations/subgraph`、`/api/relations` 等 REST 接口
- 生产模式下直接静态托管 `apps/web/dist`

## 深度技术笔记（Hop 3）
- 子图展开算法：[[03-projects/zk-visual/backend/BFS多跳子图算法]]
- 回到架构蓝图：[[03-projects/zk-visual/3D星图架构蓝图]]
