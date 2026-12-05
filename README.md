<div align="center">

# ZK · VISUAL

**Game-like 3D Zettelkasten (`zk`) Knowledge Star Map**

*让每一张卡片，在三维星图中自由生长*

[![License: MIT](https://img.shields.io/badge/License-MIT-38e8ff.svg)](LICENSE)
[![Rust](https://img.shields.io/badge/Rust-Axum%200.8-f97316.svg)](crates/zk-server)
[![Vue 3](https://img.shields.io/badge/Vue-3.5-42b883.svg)](apps/web)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL%20%2B%20GLSL-a855f7.svg)](apps/web/src/engine)
[![Motion](https://img.shields.io/badge/Motion-Spring%20Physics-fbbf24.svg)](apps/web/src/engine/ZkSceneEngine.ts)
[![CI](https://github.com/hb-time/zk-visual/actions/workflows/ci.yml/badge.svg)](https://github.com/hb-time/zk-visual/actions/workflows/ci.yml)

[特性亮点](#-核心特性) · [画面预览](#-画面预览) · [快速开始](#-快速开始) · [架构设计](#-系统架构) · [CLI 与配置](#-cli-与环境变量) · [REST API](#-rest-api-参考) · [参与贡献](CONTRIBUTING.md)

</div>

---

## 🌌 项目简介

**ZK-VISUAL** 是一个基于 **Rust (Axum) + Vue 3 + Three.js + 2D Canvas + Motion** 构建的 **Mono-repo B/S 架构**本地优先（Local-First）`zk` 笔记 3D 可视化管理系统。

它把传统的 Markdown 卡片盒笔记全面节点化，以游戏星图般的交互质感融合了两种互补的知识导航视角：
- **目录节点模式（主视角）**：按多级目录星团在三维空间鸟瞰整座知识库；
- **关联节点模式（双击进入）**：聚焦任意笔记为核心星体，呈现双向 `[[wikilink]]` 脉络，支持逐级展开次级 / 多跳关联节点，并可在 3D 画布中直接连线写入新的 Markdown 关联。

---

## 📸 画面预览

### 目录节点模式（主视角 · 3D 知识星系）
![Directory Node Mode](docs/assets/directory-mode.jpg)

### 关联节点模式（双击聚焦 · 多跳次级展开与光流连线）
![Relation Node Mode](docs/assets/relation-mode.jpg)

---

## ✨ 核心特性

| 特性模块 | 能力说明 |
| --- | --- |
| **双模式 3D 星图视角** | 主视角以多级目录星团呈现全部 zk 笔记（支持目录弹簧折叠/展开）；双击任意笔记丝滑跃迁进入**关联节点模式**，聚焦双向链接星图。 |
| **次级 / 多跳关联展开** | 后端基于 BFS 实时计算每个邻居的跳数（`hop`）与未展开邻居数（`expandableCount`），前端直接在 3D 节点旁绘制可点击的 **`+N 展开`** 徽章，支持逐级破壳绽放。 |
| **GPU 实时节点变形（Morph Forge）** | 自定义 GLSL 顶点着色器在统一拓扑上对 **能量球（Orb）/ 棱晶（Crystal）/ 星芒（Star）/ 超立方（Hypercube）** 进行 60fps 权重插值，支持全局与单节点变形。 |
| **现代 Motion 弹簧动效编排** | 深度集成 **`motion` + `motion-v`**：3D 节点位姿跃迁、次级节点错峰入场、形态权重变形、镜头飞行与全部 HUD 面板均由弹簧物理驱动。 |
| **3D 激光连线创建关联** | 开启「创建节点关联」即可在 3D 画布用瞄准激光连接两篇笔记（或通过检索弹窗选择），安全写入标准 `[[wikilink]]` 到本地 `.md` 文件并自动触发 `zk index`。 |
| **双层画布渲染（Three.js + 2D Canvas）** | 底层 Three.js WebGL + `UnrealBloomPass` + 光流粒子边；上层帧同步 2D Canvas 渲染高清中文标签（防重叠裁剪）、旋转战术准星与交互徽章。 |
| **原生兼容 `zk` 生态** | 完整解析 YAML Frontmatter（含 `source: "[[...]]"` 内嵌链接、多行/行内标签）、正文 `[[wikilink]]`、`[[target\|别名]]`、相对 Markdown 链接与 `#hashtag`，自动跳过代码块。 |
| **本地优先 & 多库无缝切换** | 默认仅监听 `127.0.0.1`，内置防路径穿越校验；顶部 HUD 支持下拉切换内置模板库 / 环境变量笔记库，或直接输入任意本地目录即时打开。 |

---

## 🏗 系统架构

```mermaid
flowchart LR
    subgraph Vault["Local zk Notebook (Markdown + .zk)"]
        MD["*.md Notes<br/>Frontmatter + [[wikilinks]]"]
    end

    subgraph Backend["Rust Workspace (Mono-repo)"]
        CORE["crates/zk-core<br/>Scanner · Parser · BFS Subgraph · Safe Writer"]
        SRV["crates/zk-server<br/>Axum REST API · Clap CLI · Static SPA"]
    end

    subgraph Frontend["apps/web (Vue 3 + TypeScript)"]
        HUD["motion-v Game HUD<br/>TopBar · Inspector · BottomDock · LinkModal"]
        ENGINE["ZkSceneEngine<br/>Three.js WebGL + GLSL Morph + 2D Canvas Overlay"]
        MOTION["Motion Spring Engine<br/>Position · Morph Weights · Camera Fly-To"]
    end

    MD <--> CORE
    CORE <--> SRV
    SRV <-->|"HTTP + JSON (/api/*)"| HUD
    HUD <--> ENGINE
    MOTION --> ENGINE
```

### Mono-repo 目录结构

```text
zk-visual/
├── Cargo.toml                  # Rust Cargo Workspace 配置
├── package.json                # npm Workspaces 配置
├── Makefile                    # 一键构建、测试、检查、Docker 快捷命令
├── Dockerfile                  # 多阶段生产镜像（Node + Rust -> Debian Slim）
├── .github/workflows/ci.yml    # GitHub Actions CI（fmt / clippy / test / web build）
├── crates/
│   ├── zk-core/                # 核心领域模型、Markdown/Frontmatter 解析、多跳子图与写入
│   └── zk-server/              # Axum HTTP API、Clap CLI、优雅关闭与静态资源托管
├── apps/
│   └── web/                    # Vue 3 + TypeScript + Three.js + Canvas + Motion 前端
├── template-notes/             # 完整特性模板库（23 篇笔记 · 15 目录 · 50 关联 · 4 跳网络 + .zk 模板）
├── examples/
│   └── demo-notebook/          # 轻量演示笔记库
└── docs/assets/                # README 展示截图
```

---

## 🚀 快速开始

### 环境依赖
- **Rust**（stable 工具链，建议 `>= 1.85`）
- **Node.js** `>= 20` & `npm`
- 可选：[`zk`](https://github.com/zk-org/zk) CLI（写入新关联后可自动同步 `.zk/notebook.db`）

### 方式一：前后端热重载开发模式

```bash
# 1. 克隆仓库并安装前端依赖
git clone https://github.com/hb-time/zk-visual.git
cd zk-visual
npm install

# 2. 终端 1：启动 Rust Axum 后端（默认端口 3721，加载内置 template-notes/）
cargo run -p zk-server

# 3. 终端 2：启动 Vue Vite 前端（端口 5173，自动代理 /api -> 3721）
npm run dev:web
```

浏览器打开 `http://127.0.0.1:5173` 即可体验。

### 方式二：单一 Rust 进程生产运行

```bash
npm install
make run
# 等价于：npm run build:web && cargo run -p zk-server --release
```

直接访问 `http://127.0.0.1:3721` 即可打开完整的 B/S 应用。

### 方式三：加载你自己的本地 `zk` 笔记库

```bash
# 通过 CLI 参数指定
cargo run -p zk-server -- --notebook /path/to/your/zk-notes

# 或复用标准 zk 环境变量
ZK_NOTEBOOK_DIR=/path/to/your/zk-notes cargo run -p zk-server
```

启动后也可以直接在页面左上角点击 **📁 打开本地目录** 按钮，输入任意本机路径即时切换。

### 方式四：Docker 一键运行

```bash
docker build -t zk-visual:latest .

# 挂载本地 zk 笔记目录启动（默认暴露 3721 端口）
docker run --rm -p 3721:3721 \
  -v "$HOME/notes:/notebook" \
  zk-visual:latest --notebook /notebook
```

---

## 🎮 交互操作指南

| 操作 | 目录节点模式（主视角） | 关联节点模式 |
| --- | --- | --- |
| **左键拖拽空白处** | 3D 阻尼轨道旋转 | 3D 阻尼轨道旋转 |
| **滚轮** | 平滑缩放镜头 | 平滑缩放镜头 |
| **左键拖拽节点** | 自由调整节点 3D 位置（连线实时跟随） | 自由重排星图布局（连线实时跟随） |
| **单击节点** | 选中锁定准星，展开右侧详情抽屉 | 选中锁定准星，展示跳数与操作菜单 |
| **双击笔记节点** | **弹簧跃迁进入关联节点模式** | 若存在次级关联则展开，否则切换为中心核 |
| **双击目录节点** | 弹簧折叠 / 展开该目录全部子节点 | — |
| **点击 `+N 展开` 徽章** | — | 立即从该节点破壳绽放次级关联节点 |
| **底部「创建节点关联」** | 开启 3D 激光连线模式，依次点击源/目标笔记 | 开启 3D 激光连线模式，即时写入 `[[wikilink]]` |
| **底部 MORPH 工坊** | 全局弹簧切换 能量球 / 棱晶 / 星芒 / 超立方 | 全局或单节点实时变形 |
| **`R` / `Esc`** | 重置镜头 / 取消选中与连线 | 重置镜头 / 一键返回目录主视角 |

---

## ⚙ CLI 与环境变量

查看全部命令行选项：`cargo run -p zk-server -- --help`

| CLI 参数 | 环境变量 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `-n, --notebook <PATH>` | `ZK_VISUAL_NOTEBOOK` / `ZK_NOTEBOOK_DIR` | `./template-notes` | 启动时加载的 zk 笔记库目录 |
| `-H, --host <IP>` | `ZK_VISUAL_HOST` | `127.0.0.1` | 服务绑定地址（默认仅本机回环） |
| `-p, --port <PORT>` | `ZK_VISUAL_PORT` | `3721` | HTTP 服务监听端口 |
| `--static-dir <PATH>` | `ZK_VISUAL_DIST` | `./apps/web/dist` | 生产模式前端静态资源目录 |
| — | `RUST_LOG` | `info` | 日志输出级别（参考 [.env.example](.env.example)） |

---

## 🔌 REST API 参考

| Method | Path | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 返回服务状态、当前笔记库路径与节点/目录/关联统计 |
| `GET` | `/api/notebooks` | 列出预设与当前激活的 zk 笔记库 |
| `POST` | `/api/notebooks/switch` | 请求体 `{ "path": "..." }`，运行时切换并重新扫描笔记库 |
| `GET` | `/api/graph` | 获取完整目录树节点、层级边、笔记节点与双向关联边 |
| `POST` | `/api/graph/refresh` | 强制重新扫描磁盘 Markdown 文件并刷新缓存图谱 |
| `POST` | `/api/relations/subgraph` | 请求体 `{ "centerId": "...", "expandedIds": [...] }`，返回带跳数与 `expandableCount` 的多跳子图 |
| `POST` | `/api/relations` | 请求体 `{ "sourceId": "...", "targetId": "...", "label": "..." }`，写入 `[[wikilink]]` 并返回最新图谱 |
| `GET` | `/api/notes?id=note:...` | 获取单篇笔记原文、出链列表与反向引用列表 |

---

## 🧪 质量检查与测试

```bash
# 运行全部格式化、Clippy 严格检查、Rust 单元/集成测试、TS 类型检查与前端构建
make check
```

---

## 🗺 Roadmap

- [x] Rust Axum + Vue 3 Mono-repo 架构与双模式 3D 星图
- [x] 多跳关联子图（BFS）与次级节点级联展开
- [x] GLSL 四态 GPU 节点实时变形 + Motion 弹簧动效
- [x] 3D 激光连线创建关联 & Frontmatter / 正文全语法解析
- [x] CLI 参数配置、优雅关闭、Docker 多阶段构建与 GitHub Actions CI
- [ ] 文件监听（`notify`）+ WebSocket 实时增量推送（外部编辑器保存即时刷新星图）
- [ ] 关联边删除（`DELETE /api/relations`）与在线 Markdown 轻量编辑
- [ ] 按标签 / 时间轴过滤与星图生长动画回放

---

## 🤝 参与贡献 & 安全策略

- 欢迎提交 Issue 与 Pull Request！请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 隐私与安全模型请查阅 [SECURITY.md](SECURITY.md)。
- 版本变更记录请查阅 [CHANGELOG.md](CHANGELOG.md)。

## 📄 开源协议

本项目基于 **[MIT License](LICENSE)** 开源。
