---
title: GLSL Fresnel与顶点变形
tags: [glsl, shader, morph, 3d]
---

# GLSL Fresnel与顶点变形

所有节点共享同一套细分二十面体拓扑，通过四个顶点属性缓冲分别预计算 **Orb / Crystal / Star / Hypercube** 的坐标与法线，并在着色器中按 `uWeights` 实时插值混合，实现 60fps 零卡顿几何体变形。

## 关联
- 渲染主干：[[03-projects/zk-visual/frontend/Three.js与Canvas双层管线]]
- 视觉语义设计：[[01-evergreen/cognition/超立方体与棱晶视觉隐喻]]
