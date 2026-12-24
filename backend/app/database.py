from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = BACKEND_DIR / "data"
DEFAULT_DB_PATH = DEFAULT_DATA_DIR / "vaultflow.db"
DEFAULT_UPLOAD_DIR = DEFAULT_DATA_DIR / "uploads"

DEFAULT_SETTINGS: dict[str, Any] = {
    "llm_provider": "local_fallback",
    "openai_base_url": "https://api.openai.com/v1",
    "openai_api_key": "",
    "openai_model": "gpt-4o-mini",
    "openai_embedding_model": "text-embedding-3-small",
    "ollama_base_url": "http://127.0.0.1:11434",
    "ollama_model": "qwen2.5:7b",
    "ollama_embedding_model": "nomic-embed-text",
    "embedding_provider": "local_tfidf",
    "chunk_size": 500,
    "chunk_overlap": 80,
    "top_k": 5,
    "hybrid_alpha": 0.6,
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_db_path() -> Path:
    env_path = os.environ.get("VAULTFLOW_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def get_upload_dir() -> Path:
    env_dir = os.environ.get("VAULTFLOW_UPLOAD_DIR")
    path = Path(env_dir) if env_dir else DEFAULT_UPLOAD_DIR
    path.mkdir(parents=True, exist_ok=True)
    return path


def is_masked_or_empty_api_key(val: Any) -> bool:
    if not isinstance(val, str):
        return True
    stripped = val.strip()
    return stripped == "" or stripped.startswith("***") or stripped.startswith("sk-***")


def _connect() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_bases (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    chunk_size INTEGER NOT NULL DEFAULT 500,
    chunk_overlap INTEGER NOT NULL DEFAULT 80,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    kb_id TEXT NOT NULL,
    filename TEXT NOT NULL,
    file_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    storage_path TEXT,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'indexed',
    content_preview TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (kb_id) REFERENCES knowledge_bases(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_documents_kb_id ON documents(kb_id);

CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL,
    kb_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    content TEXT NOT NULL,
    token_count INTEGER NOT NULL DEFAULT 0,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    term_freqs_json TEXT NOT NULL DEFAULT '{}',
    embedding_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    FOREIGN KEY (doc_id) REFERENCES documents(id) ON DELETE CASCADE,
    FOREIGN KEY (kb_id) REFERENCES knowledge_bases(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chunks_kb_id ON chunks(kb_id);
CREATE INDEX IF NOT EXISTS idx_chunks_doc_id ON chunks(doc_id, chunk_index);

CREATE TABLE IF NOT EXISTS chat_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    kb_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    citations_json TEXT NOT NULL DEFAULT '[]',
    provider_used TEXT,
    latency_ms INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at);

CREATE TABLE IF NOT EXISTS workflows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    nodes_json TEXT NOT NULL DEFAULT '[]',
    edges_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_runs (
    id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL,
    workflow_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    input_text TEXT NOT NULL DEFAULT '',
    output_text TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    steps_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workflow_runs_wf ON workflow_runs(workflow_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_created ON workflow_runs(created_at DESC);
"""


def init_db() -> None:
    get_upload_dir()
    with get_conn() as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.executescript(SCHEMA_SQL)
        row = conn.execute(
            "SELECT value FROM settings WHERE key = 'app_settings'"
        ).fetchone()
        if row is None:
            conn.execute(
                "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
                ("app_settings", json.dumps(DEFAULT_SETTINGS, ensure_ascii=False), utc_now_iso()),
            )


def _merge_settings_row(row: sqlite3.Row | None) -> dict[str, Any]:
    merged = dict(DEFAULT_SETTINGS)
    if row is not None:
        try:
            stored = json.loads(row["value"])
            if isinstance(stored, dict):
                merged.update(stored)
        except json.JSONDecodeError:
            pass
    return merged


def load_raw_settings() -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT value FROM settings WHERE key = 'app_settings'"
        ).fetchone()
    return _merge_settings_row(row)


def save_raw_settings(updates: dict[str, Any]) -> dict[str, Any]:
    clear_key = bool(updates.get("clear_openai_api_key", False))
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT value FROM settings WHERE key = 'app_settings'"
        ).fetchone()
        current = _merge_settings_row(row)

        if clear_key:
            current["openai_api_key"] = ""

        for key, val in updates.items():
            if key not in DEFAULT_SETTINGS or val is None:
                continue
            if key == "openai_api_key":
                if clear_key or is_masked_or_empty_api_key(val):
                    continue
                current[key] = str(val).strip()
                continue
            current[key] = val

        # Validate merged chunk_size / chunk_overlap before committing
        c_size = int(current.get("chunk_size", 500))
        c_overlap = int(current.get("chunk_overlap", 80))
        if c_overlap >= c_size:
            raise ValueError(f"分块重叠大小 ({c_overlap}) 必须小于分块大小 ({c_size})。")

        conn.execute(
            """
            INSERT INTO settings (key, value, updated_at)
            VALUES ('app_settings', ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (json.dumps(current, ensure_ascii=False), utc_now_iso()),
        )
    return current


def mask_settings_for_api(raw: dict[str, Any]) -> dict[str, Any]:
    api_key = str(raw.get("openai_api_key") or "").strip()
    has_key = bool(api_key)
    masked = ""
    if has_key:
        suffix = api_key[-4:] if len(api_key) >= 4 else "****"
        masked = f"***{suffix}"
    out = dict(raw)
    out["openai_api_key"] = masked
    out["openai_api_key_set"] = has_key
    return out
