---
title: Three.js与Canvas双层管线
tags: [threejs, canvas, webgl, frontend]
---

# Three.js与Canvas双层管线

- **底层 Three.js WebGL**：负责 3D 星空背景、全息星盘地面、自定义变形着色器节点、曲线光流粒子边与 `UnrealBloomPass` 后处理。
- **上层 2D Canvas**：与主循环帧同步投影 3D 坐标，绘制零模糊的高清中文标题、旋转锁定准星、激光连线以及可点击的 `+N 展开` 徽章。

## 深度技术笔记（Hop 3）
- 顶点变形与光效：[[03-projects/zk-visual/frontend/GLSL Fresnel与顶点变形]]
- 动效驱动引擎：[[03-projects/zk-visual/frontend/Motion 弹簧动效编排]]
