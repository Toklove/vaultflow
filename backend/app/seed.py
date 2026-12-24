from __future__ import annotations

import json
import time
import uuid

from .database import get_conn, load_raw_settings, utc_now_iso
from .providers import generate_chat_completion
from .rag import ingest_document, retrieve_chunks
from .workflow_engine import execute_workflow

KB1_DOCS: list[tuple[str, str]] = [
    (
        "01-私有化部署架构规范.md",
        """# 企业级私有化部署架构规范

## 1. 核心架构组件
VaultFlow 私有化部署采用轻量级、零外部强依赖的分层架构，可在单机内网或企业私有云环境中快速落地，核心组件包括：
- **接入与反向代理层（Nginx / Traefik）**：负责 HTTPS/TLS 证书终止、内网单点登录（SSO）鉴权透传以及前端静态资源分发，对外仅暴露 443 端口。
- **应用编排与 API 服务层（FastAPI + Uvicorn）**：承载知识库管理、文档解析、混合检索引擎、RAG 智能问答以及 DAG 可视化工作流执行引擎，支持异步高并发调用。
- **本地持久化与索引存储层（SQLite WAL + 本地文件卷）**：通过 SQLite WAL（Write-Ahead Logging）模式存储元数据、分块文本、BM25 词频倒排信息及向量表示，上传的原始文档统一加密落盘至 `/data/uploads`，无需额外维护独立数据库集群。
- **多模推理网关层（Provider Gateway）**：统一抽象内置离线引擎（`local_fallback` / `local_tfidf`）、本地私有模型服务（Ollama / vLLM）与企业 OpenAI 兼容网关，支持按需热切换。

## 2. 数据隔离与内网运行保障
在涉密或金融、政企内网场景下，系统默认启用完全离线模式：文档解析、文本分块、向量生成及答案合成均在本地宿主机完成，**零数据出网**。如需接入更强推理能力，推荐在内网 GPU 服务器部署 Ollama（如 `qwen2.5:7b`、`deepseek-r1:14b` 与 `nomic-embed-text`），并通过内网回环或私网 VLAN 访问。

## 3. 备份与高可用建议
- 每日定时通过 `sqlite3 .backup` 对 `vaultflow.db` 执行热备份，并同步归档 `uploads/` 目录。
- 生产环境建议配置 2 核 4GB 以上内存（使用本地 Ollama 7B 模型时建议配置 16GB 内存或 8GB 显存 GPU）。
- 通过 `GET /api/health` 接口接入 Prometheus 或企业健康探针，实时监控知识库、分块与工作流执行状态。
""",
    ),
    (
        "02-RAG混合检索与分块调优指南.md",
        """# RAG 混合检索与分块调优指南

## 1. 滑动窗口分块策略（Chunking）
合理的文档切分是提升 RAG 召回准确率的第一步。VaultFlow 内置中英文语义边界感知的滑动窗口分块器：
- **默认推荐参数**：`chunk_size = 500`（字符数），`chunk_overlap = 80`（重叠窗口）。
- **结构保留机制**：优先按 Markdown 标题与自然段落边界切分，自动将章节标题与后续正文绑定，避免上下文孤立；超长段落按中英文句号、问号、分号安全断开。
- **场景调优建议**：
  - 技术 API 手册、FAQ 问答表建议调小 `chunk_size` 至 `300~400`，提高精确命中率。
  - 长篇制度文档、架构设计说明书建议调大 `chunk_size` 至 `600~900` 且 `chunk_overlap = 100~120`，保证跨段语义完整。

## 2. 混合检索（Hybrid Retrieval）与 Alpha 调优
单一检索方式各有短板：纯向量检索擅长语义泛化但对专有名词、错误码、版本号不敏感；纯关键词 BM25 擅长精确匹配但难以处理同义词表达。VaultFlow 将两者融合：
- **向量语义分支（Vector）**：基于余弦相似度计算语义接近度，支持 `local_tfidf`（1024 维中英文混合 N-gram 哈希向量）、Ollama Embedding 及 OpenAI Embedding。
- **BM25 关键词分支（Keyword）**：内置 CJK 中文单字/双字/三字切词与英文词元解析，对专有名词、产品型号、配置项命中极佳。
- **融合公式**：`final_score = alpha * vector_score + (1 - alpha) * keyword_score`。
- **Alpha 调优经验**：默认 `alpha = 0.6` 兼顾语义与关键词；制度法规/故障排查手册可将 `alpha` 降至 `0.4` 增强关键词权重；开放式概念问答可提高至 `0.7~0.8`。

## 3. 引用溯源与防幻觉机制
在 RAG 对话与工作流中，系统将 Top-K 检索片段按 `[1]`、`[2]` 编号注入上下文，并强制要求回复附带内联引用编号。用户点击任意引用徽章即可在右侧溯源抽屉中查看原始文档、分块序号与相关度评分，确保每一条结论都有据可查。
""",
    ),
    (
        "03-安全合规与审计日志规范.md",
        """# 安全合规与审计日志规范

## 1. 敏感凭据与密钥保护
- 所有外部模型 API Key 均在服务端本地数据库存储，对外 API 响应自动进行脱敏掩码处理（仅返回尾号并标记 `openai_api_key_set`），防止前端日志或浏览器网络面板泄露明文密钥。
- 内网环境默认关闭任何外部网络请求，HTTP 请求工作流节点内置超时控制与异常隔离机制，防止慢响应拖垮主服务。

## 2. 知识库问答合规防幻觉红线
企业内部问答与客服场景必须遵守“无依据不编造”原则：
- 推荐通过可视化工作流的 **条件分支节点（Condition）** 对知识库检索结果执行 `not_empty` 或 `gt_length` 校验。
- 当检索命中权威文档时，走 `true` 分支交由大模型生成带引用依据的标准答复；当未检索到相关依据时，自动走 `false` 分支触发合规兜底提示，拒绝胡乱作答。

## 3. 全链路审计与可追溯性
- 每次工作流执行都会自动记录完整的 `workflow_runs` 审计快照，包含触发输入、每个节点的执行状态（`success` / `skipped` / `error`）、耗时毫秒数、输入预览与输出结果。
- 管理员可随时在工作流历史记录与概览工作台中回溯任意一次运行链路，满足内部安全审计与质量复盘要求。
""",
    ),
]

KB2_DOCS: list[tuple[str, str]] = [
    (
        "01-VaultFlow模型接入与常见问题.md",
        """# VaultFlow 模型接入与常见问题 FAQ

## Q1: VaultFlow 支持哪些模型接入方式？
VaultFlow 提供三种灵活的模型接入模式，可在左侧「模型与系统配置」页面一键切换并实时测试连通性：
1. **内置离线零配置模式（`local_fallback` + `local_tfidf`）**：开箱即用，无需 API Key，也无需安装 GPU 驱动或下载大模型，即可完整体验文档入库、混合检索、带引用溯源的 RAG 问答与工作流编排。
2. **本地 Ollama 私有模型模式（`ollama`）**：连接本机或内网 Ollama 服务（默认 `http://127.0.0.1:11434`），推荐组合为对话模型 `qwen2.5:7b` + 向量模型 `nomic-embed-text`，兼顾隐私安全与强推理能力。
3. **OpenAI 兼容 API 模式（`openai`）**：支持 OpenAI 官方接口以及所有兼容 OpenAI 协议的模型服务（如 DeepSeek、通义千问 DashScope、智谱 GLM、One-API、vLLM），只需填写 Base URL、API Key 与模型名称即可接入。

## Q2: 支持哪些文档格式导入知识库？
目前支持拖拽上传 `.md`、`.txt`、`.pdf`、`.json`、`.csv`、`.html` 六种常见格式，同时也支持直接「粘贴文本入库」，方便随时沉淀会议纪要、排障笔记与产品 FAQ。

## Q3: 切换 Embedding 向量模型后需要注意什么？
不同向量模型输出的维度不同（例如 `local_tfidf` 为 1024 维，`nomic-embed-text` 为 768 维，`text-embedding-3-small` 为 1536 维）。VaultFlow 检索层已内置维度兼容保护，不会因维度变化而报错；但为了获得最佳语义检索效果，建议在切换向量模型后重新导入关键文档。
""",
    ),
    (
        "02-工作流编排与Webhook集成手册.md",
        """# 工作流编排与 Webhook 集成手册

## 1. 六大核心编排节点
VaultFlow 可视化工作流引擎支持基于有向无环图（DAG）的拓扑执行，内置 6 种专业节点：
- **触发输入（`trigger`）**：定义工作流入口和调试示例文本，可通过 `{{input}}` 在下游任意节点引用。
- **知识库检索（`rag_retrieve`）**：绑定指定知识库执行混合/向量/关键词召回，输出可通过 `{{node_id.output}}`、`{{node_id.context}}` 和 `{{node_id.count}}` 引用。
- **大模型处理（`llm`）**：支持自定义系统提示词、用户提示词模板、温度参数和模型覆盖，用于智能总结、信息抽取或合规问答。
- **条件分支（`condition`）**：支持 `not_empty`（非空）、`contains`（包含）、`equals`（等于）、`gt_length`（长度大于）四种判断，具备 `true` 和 `false` 两个独立输出端口，未命中的分支节点自动标记为 `skipped`。
- **HTTP 请求（`http_request`）**：支持 GET/POST/PUT 请求与自定义请求头和 JSON Body 模板，可无缝对接企业飞书、钉钉、企业微信或 Slack Webhook。
- **模板输出（`template`）**：使用 `{{input}}`、`{{node_id.output}}`、`{{variables.key}}` 自由拼装最终 Markdown 报告或 JSON 载荷。

## 2. Webhook 推送配置示例
如需将文档摘要自动推送至群机器人，可在摘要工作流末尾添加「HTTP 请求」节点：
- Method 选择 `POST`，URL 填写企业机器人 Webhook 地址。
- Headers 填写 `{"Content-Type": "application/json"}`。
- Body 模板可配置为 `{"msg_type": "text", "content": {"text": "{{tpl_1.output}}"}}`。
""",
    ),
]


async def seed_if_empty() -> bool:
    """Seed realistic Chinese KBs, workflows, sample run, and chat session on first boot."""
    with get_conn() as conn:
        kb_count = conn.execute("SELECT COUNT(*) FROM knowledge_bases").fetchone()[0]
        wf_count = conn.execute("SELECT COUNT(*) FROM workflows").fetchone()[0]
    if kb_count > 0 or wf_count > 0:
        return False

    settings = load_raw_settings()
    now = utc_now_iso()

    kb1_id = "kb_arch_deploy"
    kb2_id = "kb_product_faq"

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO knowledge_bases (id, name, description, chunk_size, chunk_overlap, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                kb1_id,
                "企业研发架构与部署手册",
                "涵盖 VaultFlow 私有化部署架构、RAG 混合检索与分块调优指南、企业安全合规与审计规范。",
                500,
                80,
                now,
                now,
            ),
        )
        conn.execute(
            """
            INSERT INTO knowledge_bases (id, name, description, chunk_size, chunk_overlap, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                kb2_id,
                "产品 FAQ 与客服知识库",
                "收录模型接入方式（离线/Ollama/OpenAI兼容）、支持文档格式、工作流节点与 Webhook 集成常见问答。",
                450,
                70,
                now,
                now,
            ),
        )

    for fname, body in KB1_DOCS:
        await ingest_document(
            kb_id=kb1_id,
            filename=fname,
            content_bytes=body.encode("utf-8"),
            settings=settings,
            file_type="md",
            save_file=True,
        )

    for fname, body in KB2_DOCS:
        await ingest_document(
            kb_id=kb2_id,
            filename=fname,
            content_bytes=body.encode("utf-8"),
            settings=settings,
            file_type="md",
            save_file=True,
        )

    # Seed 2 runnable Visual Workflows with clean left-to-right coordinates
    wf1_id = "wf_rag_compliance"
    wf1_nodes = [
        {
            "id": "trigger_1",
            "type": "trigger",
            "label": "触发输入",
            "position": {"x": 60, "y": 210},
            "config": {
                "sample_input": "私有化部署架构有哪些核心组件？如何保障数据不出内网？",
            },
        },
        {
            "id": "rag_1",
            "type": "rag_retrieve",
            "label": "架构知识库检索",
            "position": {"x": 340, "y": 210},
            "config": {
                "kb_id": kb1_id,
                "query_template": "{{input}}",
                "top_k": 4,
                "mode": "hybrid",
            },
        },
        {
            "id": "cond_1",
            "type": "condition",
            "label": "命中依据判断",
            "position": {"x": 630, "y": 210},
            "config": {
                "expression": "{{rag_1.output}}",
                "operator": "not_empty",
                "value": "",
            },
        },
        {
            "id": "llm_1",
            "type": "llm",
            "label": "合规审计与作答",
            "position": {"x": 930, "y": 90},
            "config": {
                "system_prompt": "你是企业研发合规审计助手，请严格依据知识库检索到的权威内容进行结构化回答与合规核验。",
                "user_prompt": "用户问题：{{input}}\n\n知识库依据：\n{{rag_1.context}}\n\n请输出带引用依据的合规解答。",
                "temperature": 0.2,
                "model_override": "",
            },
        },
        {
            "id": "tpl_pass",
            "type": "template",
            "label": "标准合规报告",
            "position": {"x": 1230, "y": 90},
            "config": {
                "template": "## 企业知识库合规问答报告\n\n**提问内容**：{{input}}\n\n**召回依据数**：{{rag_1.count}} 条\n\n---\n\n{{llm_1.output}}",
            },
        },
        {
            "id": "tpl_fallback",
            "type": "template",
            "label": "未命中兜底提示",
            "position": {"x": 930, "y": 350},
            "config": {
                "template": "## 合规拦截兜底提示\n\n未在企业私有知识库中检索到与「{{input}}」直接相关的权威文档依据。\n\n为遵守防幻觉与安全合规红线，本次问答已自动拦截。请先在「知识库管理」中补充相关资料后重试。",
            },
        },
    ]
    wf1_edges = [
        {"id": "e_1", "source": "trigger_1", "target": "rag_1", "source_handle": "default"},
        {"id": "e_2", "source": "rag_1", "target": "cond_1", "source_handle": "default"},
        {"id": "e_3", "source": "cond_1", "target": "llm_1", "source_handle": "true", "label": "True"},
        {"id": "e_4", "source": "llm_1", "target": "tpl_pass", "source_handle": "default"},
        {"id": "e_5", "source": "cond_1", "target": "tpl_fallback", "source_handle": "false", "label": "False"},
    ]

    wf2_id = "wf_doc_summary_push"
    wf2_nodes = [
        {
            "id": "trigger_1",
            "type": "trigger",
            "label": "主题触发输入",
            "position": {"x": 60, "y": 190},
            "config": {
                "sample_input": "RAG 混合检索如何调优？chunk_size 和 alpha 参数有什么建议？",
            },
        },
        {
            "id": "rag_1",
            "type": "rag_retrieve",
            "label": "文档片段召回",
            "position": {"x": 360, "y": 190},
            "config": {
                "kb_id": kb1_id,
                "query_template": "{{input}}",
                "top_k": 4,
                "mode": "hybrid",
            },
        },
        {
            "id": "llm_1",
            "type": "llm",
            "label": "提炼结构化摘要",
            "position": {"x": 670, "y": 190},
            "config": {
                "system_prompt": "你是技术文档摘要助手，请将检索到的文档片段提炼为清晰简洁的 Markdown 摘要，便于团队推送阅读。",
                "user_prompt": "主题：{{input}}\n\n参考片段：\n{{rag_1.context}}\n\n请提炼结构化核心摘要与调优建议。",
                "temperature": 0.3,
                "model_override": "",
            },
        },
        {
            "id": "tpl_1",
            "type": "template",
            "label": "Webhook 推送卡片",
            "position": {"x": 980, "y": 190},
            "config": {
                "template": "# VaultFlow 技术简报推送\n\n> 检索主题：{{input}}（命中片段：{{rag_1.count}} 条）\n\n{{llm_1.output}}\n\n---\n*提示：可在画布右侧连接「HTTP 请求」节点将本消息自动推送至飞书 / 钉钉 / Slack Webhook。*",
            },
        },
    ]
    wf2_edges = [
        {"id": "e_s1", "source": "trigger_1", "target": "rag_1", "source_handle": "default"},
        {"id": "e_s2", "source": "rag_1", "target": "llm_1", "source_handle": "default"},
        {"id": "e_s3", "source": "llm_1", "target": "tpl_1", "source_handle": "default"},
    ]

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO workflows (id, name, description, nodes_json, edges_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                wf1_id,
                "智能知识库问答与合规审计流",
                "先检索企业架构知识库，再通过条件分支判断是否有权威依据；命中则生成带引用合规报告，未命中则输出兜底拦截提示。",
                json.dumps(wf1_nodes, ensure_ascii=False),
                json.dumps(wf1_edges, ensure_ascii=False),
                now,
                now,
            ),
        )
        conn.execute(
            """
            INSERT INTO workflows (id, name, description, nodes_json, edges_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                wf2_id,
                "文档摘要与 Webhook 推送流",
                "根据输入主题从知识库召回关键片段，经大模型提炼结构化技术摘要并渲染为标准 Webhook 推送卡片。",
                json.dumps(wf2_nodes, ensure_ascii=False),
                json.dumps(wf2_edges, ensure_ascii=False),
                now,
                now,
            ),
        )

    # Execute 1 sample run of workflow 1 so Dashboard and Run History are populated immediately
    await execute_workflow(
        workflow={
            "id": wf1_id,
            "name": "智能知识库问答与合规审计流",
            "nodes": wf1_nodes,
            "edges": wf1_edges,
        },
        run_input="私有化部署架构有哪些核心组件？如何保障数据不出内网？",
        variables={},
        settings=settings,
    )

    # Seed 1 sample Chat Session with 1 user question + 1 real cited assistant answer
    session_id = "sess_welcome_rag"
    sample_question = "私有化部署架构有哪些核心组件？RAG 混合检索如何调优？"
    ret = await retrieve_chunks(
        kb_ids=[kb1_id, kb2_id],
        query=sample_question,
        settings=settings,
        top_k=4,
        mode="hybrid",
    )
    citations: list[dict] = []
    context_chunks: list[dict] = []
    for idx, item in enumerate(ret["results"], start=1):
        cit = {
            "index": idx,
            "chunk_id": item["chunk_id"],
            "doc_id": item["doc_id"],
            "kb_id": item["kb_id"],
            "kb_name": item["kb_name"],
            "filename": item["filename"],
            "chunk_index": item["chunk_index"],
            "content": item["content"],
            "score": item["score"],
        }
        citations.append(cit)
        context_chunks.append(cit)

    t0 = time.perf_counter()
    answer, provider_used = await generate_chat_completion(
        messages=[
            {"role": "system", "content": "你是 VaultFlow 私有知识库助手，请基于知识库引用回答问题。"},
            {"role": "user", "content": sample_question},
        ],
        settings=settings,
        context_chunks=context_chunks,
        is_rag_chat=True,
        query_hint=sample_question,
    )
    latency_ms = max(1, int((time.perf_counter() - t0) * 1000) + ret["latency_ms"])

    msg_now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO chat_sessions (id, title, kb_ids_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                session_id,
                "私有化部署架构与 RAG 调优咨询",
                json.dumps([kb1_id, kb2_id]),
                msg_now,
                msg_now,
            ),
        )
        conn.execute(
            """
            INSERT INTO chat_messages (
                id, session_id, role, content, citations_json, provider_used, latency_ms, created_at
            ) VALUES (?, ?, 'user', ?, '[]', NULL, NULL, ?)
            """,
            (f"msg_{uuid.uuid4().hex[:12]}", session_id, sample_question, msg_now),
        )
        conn.execute(
            """
            INSERT INTO chat_messages (
                id, session_id, role, content, citations_json, provider_used, latency_ms, created_at
            ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)
            """,
            (
                f"msg_{uuid.uuid4().hex[:12]}",
                session_id,
                answer,
                json.dumps(citations, ensure_ascii=False),
                provider_used,
                latency_ms,
                msg_now,
            ),
        )

    return True
