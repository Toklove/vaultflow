from __future__ import annotations

import json
import os
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .database import (
    get_conn,
    init_db,
    is_masked_or_empty_api_key,
    load_raw_settings,
    mask_settings_for_api,
    save_raw_settings,
    utc_now_iso,
)
from .models import (
    ChatMessageCreate,
    ChatMessageItem,
    ChatSessionCreate,
    ChatSessionItem,
    ChatTurnResponse,
    ChunkItem,
    Citation,
    DocumentItem,
    HealthCounts,
    HealthResponse,
    KnowledgeBaseCreate,
    KnowledgeBaseItem,
    KnowledgeBaseUpdate,
    ProviderTestRequest,
    ProviderTestResult,
    RetrievalRequest,
    RetrievalResponse,
    RetrievalResultItem,
    SettingsResponse,
    SettingsUpdateRequest,
    TextDocumentCreate,
    WorkflowCreate,
    WorkflowDetail,
    WorkflowRunRequest,
    WorkflowRunResponse,
    WorkflowSummary,
    WorkflowUpdate,
)
from .providers import generate_chat_completion, test_provider_connection
from .rag import MAX_UPLOAD_BYTES, ingest_document, retrieve_chunks
from .seed import seed_if_empty
from .workflow_engine import execute_workflow, validate_workflow_dag

APP_VERSION = "1.0.0"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if os.environ.get("VAULTFLOW_DISABLE_SEED", "").lower() not in ("1", "true", "yes"):
        await seed_if_empty()
    yield


app = FastAPI(
    title="VaultFlow API",
    description="Private RAG Knowledge Base + Visual Workflow Studio",
    version=APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- Helper Serialization ----------

def _kb_row_to_item(row: Any) -> KnowledgeBaseItem:
    return KnowledgeBaseItem(
        id=row["id"],
        name=row["name"],
        description=row["description"],
        chunk_size=int(row["chunk_size"]),
        chunk_overlap=int(row["chunk_overlap"]),
        doc_count=int(row["doc_count"]),
        chunk_count=int(row["chunk_count"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _fetch_kb(kb_id: str) -> KnowledgeBaseItem:
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT kb.*,
                   (SELECT COUNT(*) FROM documents d WHERE d.kb_id = kb.id) AS doc_count,
                   (SELECT COUNT(*) FROM chunks c WHERE c.kb_id = kb.id) AS chunk_count
            FROM knowledge_bases kb
            WHERE kb.id = ?
            """,
            (kb_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"知识库不存在: {kb_id}")
    return _kb_row_to_item(row)


def _workflow_row_to_detail(row: Any) -> WorkflowDetail:
    return WorkflowDetail(
        id=row["id"],
        name=row["name"],
        description=row["description"],
        nodes=json.loads(row["nodes_json"] or "[]"),
        edges=json.loads(row["edges_json"] or "[]"),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _run_row_to_response(row: Any) -> WorkflowRunResponse:
    return WorkflowRunResponse(
        id=row["id"],
        workflow_id=row["workflow_id"],
        workflow_name=row["workflow_name"] or None,
        status=row["status"],
        input=row["input_text"],
        output=row["output_text"],
        duration_ms=int(row["duration_ms"]),
        created_at=row["created_at"],
        steps=json.loads(row["steps_json"] or "[]"),
    )


# ---------- Health ----------

@app.get("/api/health", response_model=HealthResponse)
async def get_health() -> HealthResponse:
    with get_conn() as conn:
        counts = HealthCounts(
            knowledge_bases=conn.execute("SELECT COUNT(*) FROM knowledge_bases").fetchone()[0],
            documents=conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0],
            chunks=conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0],
            workflows=conn.execute("SELECT COUNT(*) FROM workflows").fetchone()[0],
            runs=conn.execute("SELECT COUNT(*) FROM workflow_runs").fetchone()[0],
        )
    return HealthResponse(status="ok", version=APP_VERSION, db="sqlite", counts=counts)


# ---------- Settings ----------

@app.get("/api/settings", response_model=SettingsResponse)
async def get_settings() -> SettingsResponse:
    raw = load_raw_settings()
    return SettingsResponse(**mask_settings_for_api(raw))


@app.put("/api/settings", response_model=SettingsResponse)
async def update_settings(payload: SettingsUpdateRequest) -> SettingsResponse:
    updates = payload.model_dump(exclude_none=True)
    try:
        saved = save_raw_settings(updates)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SettingsResponse(**mask_settings_for_api(saved))


@app.post("/api/settings/test", response_model=ProviderTestResult)
async def test_settings(payload: ProviderTestRequest) -> ProviderTestResult:
    effective = load_raw_settings()
    if payload.overrides is not None:
        override_dict = payload.overrides.model_dump(exclude_none=True)
        clear_key = bool(override_dict.pop("clear_openai_api_key", False))
        if clear_key:
            effective["openai_api_key"] = ""
        for k, v in override_dict.items():
            if k == "openai_api_key":
                if clear_key or is_masked_or_empty_api_key(v):
                    continue
                effective[k] = str(v).strip()
                continue
            effective[k] = v
    result = await test_provider_connection(payload.target, effective)
    return ProviderTestResult(**result)


# ---------- Knowledge Bases ----------

@app.get("/api/kbs", response_model=list[KnowledgeBaseItem])
async def list_kbs() -> list[KnowledgeBaseItem]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT kb.*,
                   (SELECT COUNT(*) FROM documents d WHERE d.kb_id = kb.id) AS doc_count,
                   (SELECT COUNT(*) FROM chunks c WHERE c.kb_id = kb.id) AS chunk_count
            FROM knowledge_bases kb
            ORDER BY kb.updated_at DESC, kb.created_at DESC
            """
        ).fetchall()
    return [_kb_row_to_item(r) for r in rows]


@app.post("/api/kbs", response_model=KnowledgeBaseItem, status_code=201)
async def create_kb(payload: KnowledgeBaseCreate) -> KnowledgeBaseItem:
    kb_id = f"kb_{uuid.uuid4().hex[:12]}"
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO knowledge_bases (id, name, description, chunk_size, chunk_overlap, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                kb_id,
                payload.name.strip(),
                payload.description.strip(),
                payload.chunk_size,
                payload.chunk_overlap,
                now,
                now,
            ),
        )
    return _fetch_kb(kb_id)


@app.get("/api/kbs/{kb_id}", response_model=KnowledgeBaseItem)
async def get_kb(kb_id: str) -> KnowledgeBaseItem:
    return _fetch_kb(kb_id)


@app.put("/api/kbs/{kb_id}", response_model=KnowledgeBaseItem)
async def update_kb(kb_id: str, payload: KnowledgeBaseUpdate) -> KnowledgeBaseItem:
    existing = _fetch_kb(kb_id)
    new_chunk_size = payload.chunk_size if payload.chunk_size is not None else existing.chunk_size
    new_chunk_overlap = (
        payload.chunk_overlap if payload.chunk_overlap is not None else existing.chunk_overlap
    )
    if new_chunk_overlap >= new_chunk_size:
        raise HTTPException(
            status_code=400,
            detail=f"分块重叠大小 ({new_chunk_overlap}) 必须小于分块大小 ({new_chunk_size})。",
        )
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE knowledge_bases
            SET name = ?, description = ?, chunk_size = ?, chunk_overlap = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                payload.name.strip() if payload.name is not None else existing.name,
                payload.description.strip() if payload.description is not None else existing.description,
                new_chunk_size,
                new_chunk_overlap,
                now,
                kb_id,
            ),
        )
    return _fetch_kb(kb_id)


@app.delete("/api/kbs/{kb_id}")
async def delete_kb(kb_id: str) -> dict[str, Any]:
    _fetch_kb(kb_id)
    with get_conn() as conn:
        doc_rows = conn.execute(
            "SELECT storage_path FROM documents WHERE kb_id = ?",
            (kb_id,),
        ).fetchall()
        conn.execute("DELETE FROM knowledge_bases WHERE id = ?", (kb_id,))
    for row in doc_rows:
        sp = row["storage_path"]
        if sp:
            try:
                Path(sp).unlink(missing_ok=True)
            except OSError:
                pass
    return {"deleted": True, "id": kb_id}


# ---------- Documents & Chunks ----------

@app.get("/api/kbs/{kb_id}/documents", response_model=list[DocumentItem])
async def list_documents(kb_id: str) -> list[DocumentItem]:
    _fetch_kb(kb_id)
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, kb_id, filename, file_type, size_bytes, chunk_count,
                   status, content_preview, created_at
            FROM documents
            WHERE kb_id = ?
            ORDER BY created_at DESC
            """,
            (kb_id,),
        ).fetchall()
    return [DocumentItem(**dict(r)) for r in rows]


@app.post("/api/kbs/{kb_id}/documents/upload", response_model=DocumentItem, status_code=201)
async def upload_document(kb_id: str, file: UploadFile = File(...)) -> DocumentItem:
    _fetch_kb(kb_id)
    # Stream-read with a hard cap to prevent unbounded memory buffering
    chunks_buf = bytearray()
    while True:
        piece = await file.read(1024 * 1024)
        if not piece:
            break
        chunks_buf.extend(piece)
        if len(chunks_buf) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"上传文件超过大小上限（最大支持 {MAX_UPLOAD_BYTES // (1024 * 1024)} MB）。",
            )
    raw_bytes = bytes(chunks_buf)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="上传文件为空。")
    filename = Path(file.filename or "untitled.txt").name
    settings = load_raw_settings()
    try:
        doc = await ingest_document(
            kb_id=kb_id,
            filename=filename,
            content_bytes=raw_bytes,
            settings=settings,
            save_file=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"文档解析或向量化失败: {exc}") from exc
    return DocumentItem(**doc)


@app.post("/api/kbs/{kb_id}/documents/text", response_model=DocumentItem, status_code=201)
async def create_text_document(kb_id: str, payload: TextDocumentCreate) -> DocumentItem:
    _fetch_kb(kb_id)
    ext = (payload.file_type or "md").lower().lstrip(".")
    title = Path(payload.title.strip()).name
    if not title:
        raise HTTPException(status_code=400, detail="文档标题不能为空。")
    filename = title if title.lower().endswith(f".{ext}") else f"{title}.{ext}"
    content_bytes = payload.content.encode("utf-8")
    if len(content_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"文本内容超过大小上限（最大支持 {MAX_UPLOAD_BYTES // (1024 * 1024)} MB）。",
        )
    settings = load_raw_settings()
    try:
        doc = await ingest_document(
            kb_id=kb_id,
            filename=filename,
            content_bytes=content_bytes,
            settings=settings,
            file_type=ext,
            save_file=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"文本入库失败: {exc}") from exc
    return DocumentItem(**doc)


@app.get("/api/kbs/{kb_id}/documents/{doc_id}/chunks", response_model=list[ChunkItem])
async def list_document_chunks(kb_id: str, doc_id: str) -> list[ChunkItem]:
    _fetch_kb(kb_id)
    with get_conn() as conn:
        doc = conn.execute(
            "SELECT id FROM documents WHERE id = ? AND kb_id = ?",
            (doc_id, kb_id),
        ).fetchone()
        if doc is None:
            raise HTTPException(status_code=404, detail=f"文档不存在: {doc_id}")
        rows = conn.execute(
            """
            SELECT id, doc_id, kb_id, chunk_index, content, token_count, metadata_json
            FROM chunks
            WHERE doc_id = ? AND kb_id = ?
            ORDER BY chunk_index ASC
            """,
            (doc_id, kb_id),
        ).fetchall()
    return [
        ChunkItem(
            id=r["id"],
            doc_id=r["doc_id"],
            kb_id=r["kb_id"],
            chunk_index=int(r["chunk_index"]),
            content=r["content"],
            token_count=int(r["token_count"]),
            metadata=json.loads(r["metadata_json"] or "{}"),
        )
        for r in rows
    ]


@app.delete("/api/kbs/{kb_id}/documents/{doc_id}")
async def delete_document(kb_id: str, doc_id: str) -> dict[str, Any]:
    _fetch_kb(kb_id)
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, storage_path FROM documents WHERE id = ? AND kb_id = ?",
            (doc_id, kb_id),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail=f"文档不存在: {doc_id}")
        conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
        conn.execute(
            "UPDATE knowledge_bases SET updated_at = ? WHERE id = ?",
            (utc_now_iso(), kb_id),
        )
    if row["storage_path"]:
        try:
            Path(row["storage_path"]).unlink(missing_ok=True)
        except OSError:
            pass
    return {"deleted": True, "id": doc_id}


# ---------- Retrieval ----------

@app.post("/api/kbs/{kb_id}/retrieve", response_model=RetrievalResponse)
async def retrieve_from_kb(kb_id: str, payload: RetrievalRequest) -> RetrievalResponse:
    _fetch_kb(kb_id)
    settings = load_raw_settings()
    ret = await retrieve_chunks(
        kb_ids=[kb_id],
        query=payload.query,
        settings=settings,
        top_k=payload.top_k,
        mode=payload.mode,
        alpha=payload.alpha,
    )
    return RetrievalResponse(
        query=ret["query"],
        mode=ret["mode"],
        latency_ms=ret["latency_ms"],
        results=[
            RetrievalResultItem(
                chunk_id=r["chunk_id"],
                doc_id=r["doc_id"],
                filename=r["filename"],
                chunk_index=r["chunk_index"],
                content=r["content"],
                score=r["score"],
                vector_score=r["vector_score"],
                keyword_score=r["keyword_score"],
                highlights=r["highlights"],
            )
            for r in ret["results"]
        ],
    )


# ---------- RAG Chat ----------

@app.get("/api/chat/sessions", response_model=list[ChatSessionItem])
async def list_chat_sessions() -> list[ChatSessionItem]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.title, s.kb_ids_json, s.created_at, s.updated_at,
                   (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id) AS message_count
            FROM chat_sessions s
            ORDER BY s.updated_at DESC, s.created_at DESC
            """
        ).fetchall()
    return [
        ChatSessionItem(
            id=r["id"],
            title=r["title"],
            kb_ids=json.loads(r["kb_ids_json"] or "[]"),
            created_at=r["created_at"],
            updated_at=r["updated_at"],
            message_count=int(r["message_count"]),
        )
        for r in rows
    ]


@app.post("/api/chat/sessions", response_model=ChatSessionItem, status_code=201)
async def create_chat_session(payload: ChatSessionCreate) -> ChatSessionItem:
    session_id = f"sess_{uuid.uuid4().hex[:12]}"
    now = utc_now_iso()
    kb_ids = payload.kb_ids
    if not kb_ids:
        with get_conn() as conn:
            kb_ids = [
                r["id"] for r in conn.execute("SELECT id FROM knowledge_bases ORDER BY created_at ASC").fetchall()
            ]
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO chat_sessions (id, title, kb_ids_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                session_id,
                payload.title.strip() or "新对话",
                json.dumps(kb_ids, ensure_ascii=False),
                now,
                now,
            ),
        )
    return ChatSessionItem(
        id=session_id,
        title=payload.title.strip() or "新对话",
        kb_ids=kb_ids,
        created_at=now,
        updated_at=now,
        message_count=0,
    )


@app.delete("/api/chat/sessions/{session_id}")
async def delete_chat_session(session_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail=f"会话不存在: {session_id}")
        conn.execute("DELETE FROM chat_sessions WHERE id = ?", (session_id,))
    return {"deleted": True, "id": session_id}


@app.get("/api/chat/sessions/{session_id}/messages", response_model=list[ChatMessageItem])
async def list_chat_messages(session_id: str) -> list[ChatMessageItem]:
    with get_conn() as conn:
        sess = conn.execute("SELECT id FROM chat_sessions WHERE id = ?", (session_id,)).fetchone()
        if sess is None:
            raise HTTPException(status_code=404, detail=f"会话不存在: {session_id}")
        rows = conn.execute(
            """
            SELECT id, session_id, role, content, citations_json, provider_used, latency_ms, created_at
            FROM chat_messages
            WHERE session_id = ?
            ORDER BY created_at ASC, rowid ASC
            """,
            (session_id,),
        ).fetchall()
    return [
        ChatMessageItem(
            id=r["id"],
            session_id=r["session_id"],
            role=r["role"],
            content=r["content"],
            citations=[Citation(**c) for c in json.loads(r["citations_json"] or "[]")],
            provider_used=r["provider_used"],
            latency_ms=r["latency_ms"],
            created_at=r["created_at"],
        )
        for r in rows
    ]


@app.post("/api/chat/sessions/{session_id}/messages", response_model=ChatTurnResponse)
async def send_chat_message(session_id: str, payload: ChatMessageCreate) -> ChatTurnResponse:
    with get_conn() as conn:
        sess = conn.execute(
            "SELECT * FROM chat_sessions WHERE id = ?",
            (session_id,),
        ).fetchone()
        if sess is None:
            raise HTTPException(status_code=404, detail=f"会话不存在: {session_id}")
        history_rows = conn.execute(
            """
            SELECT role, content
            FROM chat_messages
            WHERE session_id = ?
            ORDER BY created_at DESC, rowid DESC
            LIMIT 6
            """,
            (session_id,),
        ).fetchall()

    session_kb_ids = json.loads(sess["kb_ids_json"] or "[]")
    active_kb_ids = payload.kb_ids if payload.kb_ids is not None else session_kb_ids
    settings = load_raw_settings()
    t0 = time.perf_counter()

    # 1. Retrieve grounded chunks across selected KBs
    citations: list[dict[str, Any]] = []
    if active_kb_ids:
        ret = await retrieve_chunks(
            kb_ids=active_kb_ids,
            query=payload.content,
            settings=settings,
            top_k=payload.top_k,
            mode=payload.mode,
        )
        for idx, item in enumerate(ret["results"], start=1):
            citations.append(
                {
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
            )

    # 2. Build prompt messages for LLM (works for OpenAI, Ollama, and local_fallback)
    context_block = "\n\n".join(
        f"[{c['index']}] 来源：{c['kb_name']} / {c['filename']} (片段 #{c['chunk_index'] + 1})\n{c['content']}"
        for c in citations
    )
    system_prompt = (
        "你是 VaultFlow 私有知识库智能助手。请严格优先基于下方检索到的知识库参考片段回答用户问题，"
        "并在对应结论后用 [1]、[2] 标注引用来源。如果知识库未涵盖该信息，请明确说明。"
    )
    llm_messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for h in reversed(history_rows):
        llm_messages.append({"role": h["role"], "content": h["content"]})

    if citations:
        user_turn_for_llm = (
            f"知识库参考片段：\n{context_block}\n\n用户问题：{payload.content}"
            if settings.get("llm_provider") != "local_fallback"
            else payload.content
        )
    else:
        user_turn_for_llm = payload.content
    llm_messages.append({"role": "user", "content": user_turn_for_llm})

    try:
        answer_text, provider_used = await generate_chat_completion(
            messages=llm_messages,
            settings=settings,
            context_chunks=citations,
            temperature=payload.temperature,
            is_rag_chat=True,
            query_hint=payload.content,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"模型生成失败: {exc}") from exc

    latency_ms = max(1, int((time.perf_counter() - t0) * 1000))
    now_user = utc_now_iso()
    now_asst = utc_now_iso()
    user_msg_id = f"msg_{uuid.uuid4().hex[:12]}"
    asst_msg_id = f"msg_{uuid.uuid4().hex[:12]}"

    new_title = sess["title"]
    if len(history_rows) == 0 and sess["title"] in ("新对话", "新建 RAG 对话", "未命名会话", ""):
        clean_q = payload.content.strip().replace("\n", " ")
        new_title = clean_q[:28] + ("…" if len(clean_q) > 28 else "")

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO chat_messages (
                id, session_id, role, content, citations_json, provider_used, latency_ms, created_at
            ) VALUES (?, ?, 'user', ?, '[]', NULL, NULL, ?)
            """,
            (user_msg_id, session_id, payload.content, now_user),
        )
        conn.execute(
            """
            INSERT INTO chat_messages (
                id, session_id, role, content, citations_json, provider_used, latency_ms, created_at
            ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)
            """,
            (
                asst_msg_id,
                session_id,
                answer_text,
                json.dumps(citations, ensure_ascii=False),
                provider_used,
                latency_ms,
                now_asst,
            ),
        )
        conn.execute(
            """
            UPDATE chat_sessions
            SET title = ?, kb_ids_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_title, json.dumps(active_kb_ids, ensure_ascii=False), now_asst, session_id),
        )

    return ChatTurnResponse(
        user_message=ChatMessageItem(
            id=user_msg_id,
            session_id=session_id,
            role="user",
            content=payload.content,
            citations=[],
            provider_used=None,
            latency_ms=None,
            created_at=now_user,
        ),
        assistant_message=ChatMessageItem(
            id=asst_msg_id,
            session_id=session_id,
            role="assistant",
            content=answer_text,
            citations=[Citation(**c) for c in citations],
            provider_used=provider_used,
            latency_ms=latency_ms,
            created_at=now_asst,
        ),
    )


# ---------- Workflows & Runs ----------

@app.get("/api/workflows", response_model=list[WorkflowSummary])
async def list_workflows() -> list[WorkflowSummary]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT w.*,
                   (SELECT r.status FROM workflow_runs r WHERE r.workflow_id = w.id ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1) AS last_run_status,
                   (SELECT r.created_at FROM workflow_runs r WHERE r.workflow_id = w.id ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1) AS last_run_at
            FROM workflows w
            ORDER BY w.updated_at DESC, w.created_at DESC
            """
        ).fetchall()
    summaries: list[WorkflowSummary] = []
    for r in rows:
        nodes = json.loads(r["nodes_json"] or "[]")
        edges = json.loads(r["edges_json"] or "[]")
        summaries.append(
            WorkflowSummary(
                id=r["id"],
                name=r["name"],
                description=r["description"],
                node_count=len(nodes),
                edge_count=len(edges),
                last_run_status=r["last_run_status"],
                last_run_at=r["last_run_at"],
                created_at=r["created_at"],
                updated_at=r["updated_at"],
            )
        )
    return summaries


@app.post("/api/workflows", response_model=WorkflowDetail, status_code=201)
async def create_workflow(payload: WorkflowCreate) -> WorkflowDetail:
    wf_id = f"wf_{uuid.uuid4().hex[:12]}"
    now = utc_now_iso()
    nodes_dump = [n.model_dump() for n in payload.nodes]
    edges_dump = [e.model_dump() for e in payload.edges]

    # Provide a clean starter trigger node if empty
    if not nodes_dump:
        nodes_dump = [
            {
                "id": "trigger_1",
                "type": "trigger",
                "label": "触发输入",
                "position": {"x": 80, "y": 180},
                "config": {"sample_input": "请输入测试文本"},
            }
        ]

    try:
        validate_workflow_dag(nodes_dump, edges_dump)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO workflows (id, name, description, nodes_json, edges_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                wf_id,
                payload.name.strip(),
                payload.description.strip(),
                json.dumps(nodes_dump, ensure_ascii=False),
                json.dumps(edges_dump, ensure_ascii=False),
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM workflows WHERE id = ?", (wf_id,)).fetchone()
    return _workflow_row_to_detail(row)


@app.get("/api/workflows/{wf_id}", response_model=WorkflowDetail)
async def get_workflow(wf_id: str) -> WorkflowDetail:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM workflows WHERE id = ?", (wf_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"工作流不存在: {wf_id}")
    return _workflow_row_to_detail(row)


@app.put("/api/workflows/{wf_id}", response_model=WorkflowDetail)
async def update_workflow(wf_id: str, payload: WorkflowUpdate) -> WorkflowDetail:
    with get_conn() as conn:
        existing = conn.execute("SELECT * FROM workflows WHERE id = ?", (wf_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail=f"工作流不存在: {wf_id}")
        now = utc_now_iso()
        new_name = payload.name.strip() if payload.name is not None else existing["name"]
        new_desc = payload.description.strip() if payload.description is not None else existing["description"]
        new_nodes_list = (
            [n.model_dump() for n in payload.nodes]
            if payload.nodes is not None
            else json.loads(existing["nodes_json"] or "[]")
        )
        new_edges_list = (
            [e.model_dump() for e in payload.edges]
            if payload.edges is not None
            else json.loads(existing["edges_json"] or "[]")
        )
        try:
            validate_workflow_dag(new_nodes_list, new_edges_list)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        new_nodes = json.dumps(new_nodes_list, ensure_ascii=False)
        new_edges = json.dumps(new_edges_list, ensure_ascii=False)
        conn.execute(
            """
            UPDATE workflows
            SET name = ?, description = ?, nodes_json = ?, edges_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_name, new_desc, new_nodes, new_edges, now, wf_id),
        )
        row = conn.execute("SELECT * FROM workflows WHERE id = ?", (wf_id,)).fetchone()
    return _workflow_row_to_detail(row)


@app.delete("/api/workflows/{wf_id}")
async def delete_workflow(wf_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM workflows WHERE id = ?", (wf_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail=f"工作流不存在: {wf_id}")
        conn.execute("DELETE FROM workflows WHERE id = ?", (wf_id,))
    return {"deleted": True, "id": wf_id}


@app.post("/api/workflows/{wf_id}/run", response_model=WorkflowRunResponse)
async def run_workflow(wf_id: str, payload: WorkflowRunRequest) -> WorkflowRunResponse:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM workflows WHERE id = ?", (wf_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"工作流不存在: {wf_id}")
    workflow = {
        "id": row["id"],
        "name": row["name"],
        "nodes": json.loads(row["nodes_json"] or "[]"),
        "edges": json.loads(row["edges_json"] or "[]"),
    }
    settings = load_raw_settings()
    run_res = await execute_workflow(
        workflow=workflow,
        run_input=payload.input,
        variables=payload.variables,
        settings=settings,
    )
    return WorkflowRunResponse(**run_res)


@app.get("/api/workflows/{wf_id}/runs", response_model=list[WorkflowRunResponse])
async def list_workflow_runs(
    wf_id: str,
    limit: int = Query(default=20, ge=1, le=100),
) -> list[WorkflowRunResponse]:
    with get_conn() as conn:
        wf = conn.execute("SELECT id FROM workflows WHERE id = ?", (wf_id,)).fetchone()
        if wf is None:
            raise HTTPException(status_code=404, detail=f"工作流不存在: {wf_id}")
        rows = conn.execute(
            """
            SELECT * FROM workflow_runs
            WHERE workflow_id = ?
            ORDER BY created_at DESC, rowid DESC
            LIMIT ?
            """,
            (wf_id, limit),
        ).fetchall()
    return [_run_row_to_response(r) for r in rows]


@app.get("/api/runs", response_model=list[WorkflowRunResponse])
async def list_all_runs(limit: int = Query(default=20, ge=1, le=100)) -> list[WorkflowRunResponse]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT * FROM workflow_runs
            ORDER BY created_at DESC, rowid DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [_run_row_to_response(r) for r in rows]


@app.get("/api/runs/{run_id}", response_model=WorkflowRunResponse)
async def get_run(run_id: str) -> WorkflowRunResponse:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM workflow_runs WHERE id = ?", (run_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"执行记录不存在: {run_id}")
    return _run_row_to_response(row)
