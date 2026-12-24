<div align="center">

# VaultFlow

**私有化 RAG 知识库与可视化 DAG 工作流编排平台**

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](backend/pyproject.toml)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)](backend/app/main.py)
[![React](https://img.shields.io/badge/React-18%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)](frontend/package.json)
[![SQLite](https://img.shields.io/badge/Storage-SQLite%20WAL-003B57?logo=sqlite&logoColor=white)](backend/app/database.py)

零外部数据库依赖 · 离线开箱即用 · 混合检索引用溯源 · 可视化 DAG 编排 · 支持本地 Ollama 与 OpenAI 兼容模型

</div>

---

## 项目简介

**VaultFlow** 是一款面向私有化部署场景的轻量级 **RAG 知识库 + 可视化工作流 Studio**。整个系统仅需本地 SQLite（WAL 模式）与标准文件存储即可运行，无需安装 PostgreSQL、Redis 或独立向量数据库；内置零配置离线中英文向量与推理引擎，也支持一键切换至本地 **Ollama** 或任意 **OpenAI 兼容接口**（OpenAI / DeepSeek / 通义千问 / 智谱 / vLLM / One-API）。

首次启动会自动预置 2 个企业中文知识库（5 篇架构与产品文档）、2 条可运行可视化工作流及 1 组带引用溯源的示例对话，开箱即可体验完整全链路。

---

## 界面预览

### 概览工作台（Dashboard）
全局展示知识库、文档、向量分块、工作流执行统计，以及快捷入口与近期运行记录。

![概览工作台](docs/screenshots/01-dashboard.png)

### 知识库管理与分块透视（Knowledge Base & Chunk Inspector）
支持拖拽上传 `.md` / `.txt` / `.pdf` / `.json` / `.csv` / `.html` 及在线粘贴文本入库，点击任意文档即可在右侧抽屉查看分块正文、Token 估算与元数据。

![知识库分块视图](docs/screenshots/02-kb-chunks.png)

### 混合检索召回测试（Hybrid Recall Tester）
实时对比 `hybrid`（混合检索）、`vector`（向量语义）、`keyword`（CJK-aware BM25 关键词）三种召回模式，可视化呈现综合分、向量分、关键词分及命中词高亮。

![混合检索召回测试](docs/screenshots/03-kb-recall.png)

### 可溯源 RAG 智能问答（RAG Chat & Citation Drawer）
支持多知识库自由勾选、自动会话命名、Markdown 富文本渲染与内联 `[1]`/`[2]` 引用徽章，点击任意角标即在右侧溯源抽屉定位原文片段与相关度。

![RAG 智能问答与引用溯源](docs/screenshots/04-rag-chat.png)

### 可视化工作流编排（Visual DAG Workflow Studio）
零第三方画布依赖的自研暗色点阵画布，支持拖拽定位、缩放平移、端口连线（实时环路拦截）、DAG 自动布局、节点属性配置与底部调试运行/历史回放面板。

![可视化工作流编排](docs/screenshots/05-workflow-studio.png)

### 模型与系统配置（Model & RAG Settings）
可视化切换离线内置引擎、本地 Ollama 或 OpenAI 兼容模型，支持 API 密钥服务端脱敏保存/清除、分块与检索默认参数调优及一键连通性测试。

![模型与系统配置](docs/screenshots/06-settings.png)

---

## 系统架构

```mermaid
flowchart LR
    UI["React + TypeScript + Tailwind v4<br/>(Vite :5173)"]
    API["FastAPI + Uvicorn<br/>(REST API :8000)"]
    RAG["RAG Engine<br/>Parsers · Sliding Chunker<br/>Hybrid Vector + BM25"]
    WF["DAG Workflow Engine<br/>Topological Scheduler<br/>Condition · Template · SSRF-Guarded HTTP"]
    GW["Provider Gateway<br/>local_fallback / local_tfidf<br/>Ollama / OpenAI-Compatible"]
    DB[("SQLite WAL<br/>vaultflow.db + uploads/")]

    UI -->|"/api/* proxy"| API
    API --> RAG
    API --> WF
    RAG --> GW
    WF --> RAG
    WF --> GW
    RAG --> DB
    WF --> DB
    API --> DB
```

---

## 核心特性

- **多格式文档解析与安全入库**：
  - 支持 `.md`、`.txt`、`.pdf`（`pypdf`）、`.json`、`.csv`、`.html`，并提供「粘贴文本入库」。
  - 内置 20 MB 流式大小限制、扩展名白名单校验、损坏/加密 PDF 友好报错、超长中文文件名安全截断与失败自动清理机制。
- **语义边界感知分块与混合检索**：
  - 按 Markdown 标题、段落与中英文句末标点切分的滑动窗口分块器（`chunk_size` / `chunk_overlap` 可按知识库定制，支持 `overlap = 0`）。
  - 融合 **余弦向量相似度** 与 **CJK-aware BM25**（中文单/双/三字切词 + 英文复合标识符拆词），支持 `hybrid` / `vector` / `keyword` 与 `alpha` 权重调优。
- **可溯源 RAG 对话**：
  - 多知识库范围组合、会话自动命名、无依据时诚实提示防幻觉、内联可点击 `[1]` 引用角标与右侧溯源抽屉。
- **6 节点可视化 DAG 工作流引擎**：
  - 支持 `trigger`（触发输入）、`rag_retrieve`（知识库检索）、`llm`（大模型处理）、`condition`（条件分支：`not_empty` / `contains` / `equals` / `gt_length`）、`http_request`（SSRF 防护 + 1 MB 流式截断 + AST 级 JSON 模板插值）、`template`（模板输出）。
  - 支持 `{{input}}`、`{{node_id.output}}`、`{{node_id.context}}`、`{{node_id.count}}`、`{{variables.key}}` 插值，前后端双重 DAG 环路检测，以及完整的 `workflow_runs` 步进耗时与分支 `skipped` 审计记录。

---

## 快速开始

### 方式一：一键启动（推荐）

依赖要求：Python `3.11+`、[`uv`](https://docs.astral.sh/uv/)、Node.js `20+` 与 `pnpm` / `bun` / `npm`。

```bash
git clone https://github.com/Toklove/vaultflow.git
cd vaultflow
chmod +x start.sh
./start.sh
```

若默认端口 `8000` 或 `5173` 被占用，可通过环境变量自定义端口（会自动联动前端代理 `VITE_API_TARGET`）：

```bash
BACKEND_PORT=18000 FRONTEND_PORT=5174 ./start.sh
```

启动前可执行预检脚本查看端口占用与包管理器识别状态：

```bash
./start.sh --check
```

启动成功后访问：
- 前端工作台：`http://127.0.0.1:5173`（或自定义 `FRONTEND_PORT`）
- 后端 Swagger API 文档：`http://127.0.0.1:8000/docs`（或自定义 `BACKEND_PORT`）

### 方式二：手动分别启动

**1. 启动后端（FastAPI + SQLite）**

```bash
cd backend
uv sync --no-install-project
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**2. 启动前端（React + Vite + Tailwind v4）**

```bash
cd frontend
pnpm install
pnpm run dev
# 如后端运行在自定义端口，可设置：
# VITE_API_TARGET=http://127.0.0.1:18000 FRONTEND_PORT=5174 pnpm run dev
```

**3. 运行自动化测试与前端构建校验**

```bash
# 后端全接口 & 回归测试（pytest）
cd backend
uv sync --no-install-project
.venv/bin/pytest -v

# 前端 TypeScript 类型检查与生产构建
cd ../frontend
pnpm exec tsc --noEmit && pnpm run build
```

---

## 三种模型接入模式

进入左侧 **「模型与系统配置」** 页面即可在线切换，并点击 **「测试连接」** 实时验证延迟与可用性：

| 模式 | LLM Provider | Embedding Provider | 适用场景 |
| --- | --- | --- | --- |
| **内置离线零配置（默认）** | `local_fallback` | `local_tfidf`（1024 维中英文 N-gram） | 无 GPU / 无 API Key / 严格断网环境，开箱即用 |
| **本地 Ollama 私有模型** | `ollama`（如 `qwen2.5:7b`） | `ollama`（如 `nomic-embed-text`） | 企业内网 GPU/大内存宿主机，兼顾隐私与强推理 |
| **OpenAI 兼容 API** | `openai`（如 `gpt-4o-mini`、`deepseek-chat`） | `openai`（如 `text-embedding-3-small`）或 `local_tfidf` | 接入 OpenAI、DeepSeek、DashScope、vLLM、One-API |

### Ollama 快速准备示例

```bash
ollama pull qwen2.5:7b
ollama pull nomic-embed-text
```

然后在「模型与系统配置」中将 LLM 与 Embedding Provider 均切换为 `ollama`（默认地址 `http://127.0.0.1:11434`），保存并点击「测试连接」即可。

---

## REST API 概览

| 模块 | 接口 | 说明 |
| --- | --- | --- |
| 系统与配置 | `GET /api/health` | 服务健康状态及知识库/文档/分块/工作流/运行计数 |
| 系统与配置 | `GET/PUT /api/settings`, `POST /api/settings/test` | 读取（API Key 脱敏）、更新/清除配置及实时测试连接 |
| 知识库管理 | `GET/POST /api/kbs`, `GET/PUT/DELETE /api/kbs/{kb_id}` | 知识库 CRUD 与分块策略管理 |
| 文档与分块 | `GET/POST .../documents/upload`, `.../documents/text`, `.../chunks`, `DELETE .../{doc_id}` | 多格式上传、粘贴文本入库、分块查看与删除 |
| 混合检索 | `POST /api/kbs/{kb_id}/retrieve` | 支持 `hybrid` / `vector` / `keyword` 召回与关键词高亮 |
| RAG 智能问答 | `GET/POST /api/chat/sessions`, `DELETE .../sessions/{id}`, `GET/POST .../messages` | 多知识库 RAG 对话与结构化引用溯源 |
| 工作流与审计 | `GET/POST/PUT/DELETE /api/workflows`, `POST .../{id}/run`, `GET /api/runs` | 可视化 DAG 保存、拓扑执行与历史运行记录查询 |

---

## 安全与环境变量

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BACKEND_PORT` | `8000` | `start.sh` 启动的 FastAPI 监听端口 |
| `FRONTEND_PORT` | `5173` | `start.sh` 与 Vite 启动的前端端口 |
| `VITE_API_TARGET` | `http://127.0.0.1:8000` | Vite 开发代理指向的后端地址 |
| `VAULTFLOW_DB_PATH` | `backend/data/vaultflow.db` | 自定义 SQLite 数据库文件路径 |
| `VAULTFLOW_UPLOAD_DIR` | `backend/data/uploads` | 自定义上传文档落盘目录 |
| `VAULTFLOW_DISABLE_SEED` | `0` | 设为 `1` 可关闭首次启动自动预置示例数据 |
| `VAULTFLOW_ALLOWED_HOSTS` | *(空)* | 逗号分隔的可信内网 Webhook 主机白名单（如 `webhook.corp.local,10.0.1.20`） |
| `VAULTFLOW_ALLOW_PRIVATE_URLS` | `0` | 设为 `1` 允许 `http_request` 节点访问私网/本机地址（仅限可信隔离内网） |

> **SSRF 与凭据保护**：`http_request` 节点默认仅允许 `http/https` 公网目标，禁止访问回环地址（`127.0.0.1`/`localhost`）、私网网段及云元数据地址（`169.254.169.254`），强制关闭自动重定向并限制响应体为 `1 MB`、超时 `1~30 秒`。所有 API Key 在服务端本地存储并在接口响应中自动脱敏。

---

## 目录结构

```text
vaultflow/
├── start.sh                       # 一键启动脚本（端口预检 + 自动识别包管理器）
├── README.md                      # 项目说明文档
├── LICENSE                        # MIT 开源协议
├── docs/screenshots/              # 界面实机截图
├── backend/
│   ├── pyproject.toml             # uv / Python 依赖与 pytest 开发组配置
│   ├── app/
│   │   ├── main.py                # FastAPI 应用入口与全部 REST API 路由
│   │   ├── database.py            # SQLite WAL 初始化与原子配置持久化
│   │   ├── models.py              # Pydantic v2 请求/响应模型与校验规则
│   │   ├── providers.py           # local_fallback / Ollama / OpenAI 抽象层
│   │   ├── rag.py                 # 多格式解析、滑动窗口分块与混合检索
│   │   ├── workflow_engine.py     # DAG 校验、拓扑调度、条件分支与安全 HTTP 节点
│   │   └── seed.py                # 首次启动自动预置知识库、工作流与示例会话
│   └── tests/
│       └── test_api.py            # 全接口与安全/边界回归测试套件
└── frontend/
    ├── package.json               # React 18 + TypeScript + Vite + Tailwind v4
    ├── vite.config.ts             # 支持 FRONTEND_PORT 与 VITE_API_TARGET 代理
    └── src/
        ├── types/api.ts           # 强类型前后端 API 契约定义
        ├── api/client.ts          # Fetch 封装与 FastAPI 422 校验错误解析
        ├── components/            # Sidebar、Toast、RAG 抽屉与自研 Workflow 画布组件
        └── pages/                 # Dashboard、KnowledgeBase、Chat、Workflow、Settings
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源发布。
