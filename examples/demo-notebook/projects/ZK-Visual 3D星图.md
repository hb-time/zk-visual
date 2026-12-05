---
title: ZK-Visual 3D星图
tags: [project, rust, vue, threejs]
---

# ZK-Visual 3D星图

游戏化 3D Zettelkasten 笔记可视化管理系统，支持双视角丝滑跃迁：

1. **目录节点模式（主视角）**：按文件夹星系层级呈现全部 zk 笔记。
2. **关联节点模式（双击进入）**：聚焦单个节点并展示双向关联，支持逐级展开次级关联节点与动态创建节点间关联。

## 技术栈关联
- 后端服务：[[architecture/Rust Axum 图谱引擎]]
- 3D 渲染：[[architecture/Three.js 3D渲染管线]]
- 动效系统：[[architecture/Motion 弹簧动效编排]]
- 工程组织：[[architecture/Mono-repo 工程架构]]
- 理论基石：[[concepts/zettelkasten-core]]
- 最近进展：[[daily/2026-W49 复盘]]
