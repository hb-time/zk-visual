# ZK-VISUAL // 3D Zettelkasten Star Map

基于 **Rust (Axum) + Vue 3 + Three.js + Canvas + Motion** 构建的 Mono-repo B/S 架构 **zk 笔记 3D 游戏化可视化管理系统**。

## 核心特性

1. **双模式 3D 节点视图**
   - **目录节点模式（主视角）**：将整个 zk 笔记库按目录星系结构 3D 节点化，支持目录折叠/展开与实时搜索定位。
   - **关联节点模式（双击笔记进入）**：以当前笔记为发光中心核呈现双向 `[[wikilink]]` 关联星图；支持点击节点上的 `+N 展开` 徽章或双击邻居节点**逐级展开次级 / 多跳关联节点**。
2. **动态创建节点间关联**
   - 支持 3D 画布「创建节点关联」激光连线模式，或在右侧详情抽屉中检索目标节点，直接写入标准 `[[wikilink]]` 到 Markdown 笔记并实时更新图谱。
3. **Motion 弹簧动效 & GPU 实时节点变形**
   - 使用现代 Motion 框架 (`motion` + `motion-v`) 驱动 3D 节点位姿跃迁、次级节点级联展开、相机平滑飞行以及 HUD 动效。
   - 自定义 GLSL 变形着色器，支持全局及单节点在 **能量球 (Orb) / 棱晶 (Crystal) / 星芒 (Star) / 超立方 (Hypercube)** 之间丝滑弹簧变形，并支持任意拖拽 3D 节点自由排布。
4. **双层画布渲染（Three.js + 2D Canvas）**
   - Three.js WebGL + UnrealBloom 后处理 + 动态光流粒子边 + 同步 2D Canvas 高清战术准星、中文标签与可交互次级展开徽章。

## Mono-repo 目录结构

```text
zk-visual/
├── Cargo.toml                  # Rust Workspace 配置
├── package.json                # npm Workspaces 配置
├── crates/
│   ├── zk-core/                # zk 笔记扫描、Markdown/Wikilink 解析、多跳关联子图、写入关联
│   └── zk-server/              # Axum REST API 与静态资源 B/S 服务
├── apps/
│   └── web/                    # Vue 3 + TypeScript + Three.js + Motion 前端应用
├── template-notes/             # 完整特性模板笔记库（多级目录 + 4 跳关联网络 + zk 模板 + 连线沙盒）
└── examples/
    └── demo-notebook/          # 轻量示例 zk 笔记库
```

## 快速启动

### 1. 运行后端 (Axum, 默认端口 `3721`)

```bash
# 默认加载内置示例库（并在顶部下拉栏自动检测本地 $ZK_NOTEBOOK_DIR / ~/文档/MyNotes）
cargo run -p zk-server

# 或直接指定你的 zk 笔记库作为默认启动库
ZK_NOTEBOOK_DIR=~/文档/MyNotes cargo run -p zk-server
```

### 2. 运行前端开发服务 (Vite, 默认端口 `5173`)

```bash
npm install
npm run dev:web
```

打开浏览器访问 `http://127.0.0.1:5173`。

### 3. 一体化生产构建 (单一 Axum B/S 服务)

```bash
npm run build:web
cargo run -p zk-server --release
```

打开 `http://127.0.0.1:3721` 即可直接访问完整前后端应用。

## 核心后端 API

| Method | Path | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 服务健康状态与图谱统计 |
| `GET` | `/api/notebooks` | 列出可用 zk 笔记库 |
| `POST` | `/api/notebooks/switch` | 运行时切换 zk 笔记库目录 |
| `GET` | `/api/graph` | 获取完整目录树与关联图谱 |
| `POST` | `/api/graph/refresh` | 重新扫描磁盘笔记 |
| `POST` | `/api/relations/subgraph` | 获取指定中心节点及次级展开节点的多跳关联子图 |
| `POST` | `/api/relations` | 在两篇笔记间创建 `[[wikilink]]` 关联并更新图谱 |
| `GET` | `/api/notes?id=...` | 获取单篇笔记源码、出链与反向引用 |
