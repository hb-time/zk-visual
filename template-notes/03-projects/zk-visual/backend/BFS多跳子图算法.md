---
title: BFS多跳子图算法
tags: [algorithm, graph, rust]
---

# BFS多跳子图算法

在关联节点模式下，后端根据 `centerId` 和 `expandedIds` 执行广度优先遍历：
1. 仅沿已展开节点向外扩散邻居，精确计算每个节点的跳数 `hop`
2. 统计每个边界节点尚未出现在视图中的直接邻居数 `expandableCount`
3. 前端据此在 3D 节点旁绘制可点击的橙色 `+N 展开` 徽章

## 关联
- 服务端实现：[[03-projects/zk-visual/backend/Rust Axum 图谱服务]]
- 复杂网络理论：[[01-evergreen/systems/涌现式知识网络]]
