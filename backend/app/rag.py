from __future__ import annotations

import csv
import io
import json
import math
import re
import time
import uuid
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from .database import get_conn, get_upload_dir, utc_now_iso
from .providers import (
    compute_term_freqs,
    cosine_similarity,
    embed_query,
    embed_texts,
    get_active_embedding_descriptor,
    local_tfidf_embed,
    tokenize,
)

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB
ALLOWED_UPLOAD_EXTENSIONS = {"md", "txt", "pdf", "json", "csv", "html", "htm"}
MAX_SAFE_FILENAME_BYTES = 180


class _HTMLTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in ("script", "style", "noscript"):
            self._skip_depth += 1
        elif tag.lower() in ("p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr"):
            self._parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in ("script", "style", "noscript") and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._parts.append(data)

    def get_text(self) -> str:
        return "".join(self._parts)


def _decode_bytes(data: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "gb18030", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace")


def _truncate_utf8(text: str, max_bytes: int) -> str:
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text
    return encoded[:max_bytes].decode("utf-8", errors="ignore")


def _sanitize_storage_filename(filename: str) -> str:
    base = Path(filename or "untitled.txt").name
    stem = Path(base).stem or "document"
    suffix = Path(base).suffix.lower()
    safe_stem = re.sub(r"[^a-zA-Z0-9._\-\u4e00-\u9fff]", "_", stem).strip("._") or "document"
    safe_suffix = re.sub(r"[^a-zA-Z0-9.]", "", suffix)[:16]
    max_stem_bytes = max(16, MAX_SAFE_FILENAME_BYTES - len(safe_suffix.encode("utf-8")))
    safe_stem = _truncate_utf8(safe_stem, max_stem_bytes).rstrip("._") or "document"
    return f"{safe_stem}{safe_suffix}"


def parse_document_bytes(
    data: bytes,
    filename: str,
    file_type: str | None = None,
) -> tuple[str, str]:
    """Parse uploaded document bytes into (normalized_text, file_type)."""
    clean_name = Path(filename or "untitled.txt").name
    raw_ext = (file_type or Path(clean_name).suffix.lstrip(".") or "").lower().lstrip(".")
    if not raw_ext:
        raw_ext = "txt"
    if raw_ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise ValueError(
            f"不支持的文件格式 '.{raw_ext}'，仅支持: .md, .txt, .pdf, .json, .csv, .html"
        )
    ext = "html" if raw_ext == "htm" else raw_ext

    if ext == "pdf":
        try:
            reader = PdfReader(io.BytesIO(data))
            if getattr(reader, "is_encrypted", False):
                raise ValueError("PDF 文件已加密，无法解析，请先解密后再上传。")
            pages: list[str] = []
            for idx, page in enumerate(reader.pages, start=1):
                page_text = (page.extract_text() or "").strip()
                if page_text:
                    pages.append(
                        f"[第 {idx} 页]\n{page_text}" if len(reader.pages) > 1 else page_text
                    )
            text = "\n\n".join(pages)
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError(f"PDF 文件解析失败（文件可能损坏或格式不受支持）: {exc}") from exc
    elif ext == "html":
        raw_html = _decode_bytes(data)
        parser = _HTMLTextExtractor()
        parser.feed(raw_html)
        text = parser.get_text()
    elif ext == "json":
        raw_json = _decode_bytes(data)
        try:
            obj = json.loads(raw_json)
            text = _flatten_json(obj)
        except json.JSONDecodeError:
            text = raw_json
    elif ext == "csv":
        raw_csv = _decode_bytes(data)
        rows = list(csv.reader(io.StringIO(raw_csv)))
        if rows:
            headers = [h.strip() for h in rows[0]]
            lines: list[str] = []
            for r in rows[1:]:
                if not any(cell.strip() for cell in r):
                    continue
                pairs = [
                    f"{headers[i] if i < len(headers) and headers[i] else f'col_{i+1}'}: {cell.strip()}"
                    for i, cell in enumerate(r)
                    if cell.strip()
                ]
                if pairs:
                    lines.append(" | ".join(pairs))
            text = "\n".join(lines) if lines else raw_csv
        else:
            text = raw_csv
    else:
        text = _decode_bytes(data)

    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text, ext


def _flatten_json(obj: Any, prefix: str = "") -> str:
    lines: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            key = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, (dict, list)):
                lines.append(_flatten_json(v, key))
            else:
                lines.append(f"{key}: {v}")
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            if isinstance(item, (dict, list)):
                lines.append(_flatten_json(item, f"{prefix}[{i}]"))
            else:
                lines.append(f"{prefix}[{i}]: {item}")
    else:
        lines.append(f"{prefix}: {obj}" if prefix else str(obj))
    return "\n".join(ln for ln in lines if ln.strip())


def estimate_tokens(text: str) -> int:
    cjk_count = len(re.findall(r"[\u4e00-\u9fff]", text))
    non_cjk = re.sub(r"[\u4e00-\u9fff]", " ", text)
    words = len(re.findall(r"\S+", non_cjk))
    return max(1, int(cjk_count + words * 1.3))


def _split_long_block(block: str, max_size: int) -> list[str]:
    """Split a long paragraph along Chinese/English sentence boundaries."""
    if len(block) <= max_size:
        return [block]
    sentences = re.split(r"(?<=[。！？!?；;\n])|(?<=\.\s)", block)
    pieces: list[str] = []
    buf = ""
    for sent in sentences:
        if not sent:
            continue
        if len(buf) + len(sent) <= max_size:
            buf += sent
        else:
            if buf.strip():
                pieces.append(buf.strip())
            if len(sent) <= max_size:
                buf = sent
            else:
                for i in range(0, len(sent), max_size):
                    part = sent[i : i + max_size].strip()
                    if part:
                        pieces.append(part)
                buf = ""
    if buf.strip():
        pieces.append(buf.strip())
    return pieces


def chunk_text(
    text: str,
    chunk_size: int = 500,
    chunk_overlap: int = 80,
    filename: str = "",
) -> list[dict[str, Any]]:
    """Sliding-window chunker respecting paragraph and sentence boundaries."""
    cleaned = text.strip()
    if not cleaned:
        return []

    chunk_size = max(100, int(chunk_size))
    chunk_overlap = max(0, min(int(chunk_overlap), chunk_size // 2))

    raw_paragraphs = [p.strip() for p in re.split(r"\n\s*\n", cleaned) if p.strip()]
    units: list[str] = []
    pending_heading = ""
    for para in raw_paragraphs:
        if para.startswith("#") and len(para) <= 120:
            pending_heading = f"{pending_heading}\n{para}".strip() if pending_heading else para
            continue
        block = f"{pending_heading}\n{para}".strip() if pending_heading else para
        pending_heading = ""
        units.extend(_split_long_block(block, chunk_size))
    if pending_heading:
        units.append(pending_heading)

    chunks_raw: list[str] = []
    current = ""
    for unit in units:
        if not current:
            current = unit
        elif len(current) + 2 + len(unit) <= chunk_size:
            current = f"{current}\n\n{unit}"
        else:
            chunks_raw.append(current)
            if chunk_overlap > 0:
                overlap_tail = current[-chunk_overlap:].lstrip()
                space_idx = overlap_tail.find(" ")
                if 0 < space_idx < 15 and overlap_tail[:space_idx].isascii():
                    overlap_tail = overlap_tail[space_idx + 1 :]
                candidate = f"{overlap_tail}\n{unit}".strip()
                # Account for the '\n' separator so hard-sliced chunks retain overlap
                current = candidate if len(candidate) <= chunk_size + chunk_overlap + 1 else unit
            else:
                current = unit
    if current.strip():
        chunks_raw.append(current.strip())

    results: list[dict[str, Any]] = []
    current_heading = ""
    for idx, content in enumerate(chunks_raw):
        heading_match = re.search(r"^#{1,4}\s+(.+)$", content, flags=re.MULTILINE)
        if heading_match:
            current_heading = heading_match.group(1).strip()
        results.append(
            {
                "chunk_index": idx,
                "content": content,
                "token_count": estimate_tokens(content),
                "metadata": {
                    "filename": filename,
                    "heading": current_heading,
                    "char_length": len(content),
                },
            }
        )
    return results


async def ingest_document(
    kb_id: str,
    filename: str,
    content_bytes: bytes,
    settings: dict[str, Any],
    file_type: str | None = None,
    save_file: bool = True,
) -> dict[str, Any]:
    if not content_bytes:
        raise ValueError("文档内容为空，无法建立索引。")
    if len(content_bytes) > MAX_UPLOAD_BYTES:
        raise ValueError(f"文件大小超过上限（最大支持 {MAX_UPLOAD_BYTES // (1024 * 1024)} MB）。")

    with get_conn() as conn:
        kb = conn.execute(
            "SELECT * FROM knowledge_bases WHERE id = ?",
            (kb_id,),
        ).fetchone()
    if kb is None:
        raise KeyError(f"Knowledge base not found: {kb_id}")

    clean_filename = Path(filename or "untitled.txt").name
    text, resolved_ext = parse_document_bytes(content_bytes, clean_filename, file_type=file_type)
    if not text.strip():
        raise ValueError("解析后的文档内容为空，无法建立索引。")

    doc_id = f"doc_{uuid.uuid4().hex[:12]}"
    chunk_size = (
        int(kb["chunk_size"])
        if kb["chunk_size"] is not None
        else int(settings.get("chunk_size", 500))
    )
    chunk_overlap = (
        int(kb["chunk_overlap"])
        if kb["chunk_overlap"] is not None
        else int(settings.get("chunk_overlap", 80))
    )
    chunks = chunk_text(
        text,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        filename=clean_filename,
    )
    if not chunks:
        raise ValueError("文档分块结果为空，无法建立索引。")

    emb_provider, emb_model = get_active_embedding_descriptor(settings)
    embeddings = await embed_texts([c["content"] for c in chunks], settings)

    # Persist uploaded file only AFTER parsing and embedding succeed, and clean up if DB fails
    storage_path: str | None = None
    dest: Path | None = None
    if save_file:
        safe_name = _sanitize_storage_filename(clean_filename)
        dest = get_upload_dir() / f"{doc_id}_{safe_name}"
        dest.write_bytes(content_bytes)
        storage_path = str(dest)

    now = utc_now_iso()
    preview = text[:240].replace("\n", " ").strip()
    size_bytes = len(content_bytes)

    try:
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO documents (
                    id, kb_id, filename, file_type, size_bytes, storage_path,
                    chunk_count, status, content_preview, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'indexed', ?, ?)
                """,
                (
                    doc_id,
                    kb_id,
                    clean_filename,
                    resolved_ext,
                    size_bytes,
                    storage_path,
                    len(chunks),
                    preview,
                    now,
                ),
            )
            for chunk, emb in zip(chunks, embeddings):
                chunk_id = f"chk_{uuid.uuid4().hex[:12]}"
                tfs = compute_term_freqs(chunk["content"])
                meta = {
                    **chunk["metadata"],
                    "embedding_provider": emb_provider,
                    "embedding_model": emb_model,
                }
                conn.execute(
                    """
                    INSERT INTO chunks (
                        id, doc_id, kb_id, chunk_index, content, token_count,
                        metadata_json, term_freqs_json, embedding_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        chunk_id,
                        doc_id,
                        kb_id,
                        chunk["chunk_index"],
                        chunk["content"],
                        chunk["token_count"],
                        json.dumps(meta, ensure_ascii=False),
                        json.dumps(tfs, ensure_ascii=False),
                        json.dumps(emb),
                        now,
                    ),
                )
            conn.execute(
                "UPDATE knowledge_bases SET updated_at = ? WHERE id = ?",
                (now, kb_id),
            )
    except Exception:
        if dest is not None:
            try:
                dest.unlink(missing_ok=True)
            except OSError:
                pass
        raise

    return {
        "id": doc_id,
        "kb_id": kb_id,
        "filename": clean_filename,
        "file_type": resolved_ext,
        "size_bytes": size_bytes,
        "chunk_count": len(chunks),
        "status": "indexed",
        "content_preview": preview,
        "created_at": now,
    }


def _extract_highlights(content: str, query: str, limit: int = 8) -> list[str]:
    q_tokens = tokenize(query, include_stopwords=False)
    candidates = sorted(
        {t for t in q_tokens if len(t) >= 2 or not t.isascii()},
        key=len,
        reverse=True,
    )
    content_lower = content.lower()
    matched: list[str] = []
    for tok in candidates:
        if tok.lower() in content_lower:
            if len(tok) == 1 and any(tok in m for m in matched):
                continue
            matched.append(tok)
            if len(matched) >= limit:
                break
    return matched


async def retrieve_chunks(
    kb_ids: list[str],
    query: str,
    settings: dict[str, Any],
    top_k: int | None = None,
    mode: str = "hybrid",
    alpha: float | None = None,
) -> dict[str, Any]:
    """Hybrid (vector cosine + BM25) retrieval across one or more KBs."""
    start = time.perf_counter()
    resolved_top_k = int(top_k or settings.get("top_k", 5))
    resolved_alpha = float(
        settings.get("hybrid_alpha", 0.6) if alpha is None else alpha
    )
    resolved_alpha = max(0.0, min(1.0, resolved_alpha))

    if not kb_ids or not query.strip():
        return {
            "query": query,
            "mode": mode,
            "latency_ms": max(1, int((time.perf_counter() - start) * 1000)),
            "results": [],
        }

    placeholders = ",".join("?" for _ in kb_ids)
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT c.id, c.doc_id, c.kb_id, c.chunk_index, c.content,
                   c.metadata_json, c.term_freqs_json, c.embedding_json,
                   d.filename, kb.name AS kb_name
            FROM chunks c
            JOIN documents d ON d.id = c.doc_id
            JOIN knowledge_bases kb ON kb.id = c.kb_id
            WHERE c.kb_id IN ({placeholders})
            """,
            kb_ids,
        ).fetchall()

    if not rows:
        return {
            "query": query,
            "mode": mode,
            "latency_ms": max(1, int((time.perf_counter() - start) * 1000)),
            "results": [],
        }

    active_emb_provider, active_emb_model = get_active_embedding_descriptor(settings)
    query_vec: list[float] = []
    local_q_vec: list[float] | None = None
    query_used_fallback = False
    if mode in ("hybrid", "vector"):
        try:
            query_vec = await embed_query(query, settings)
        except Exception:
            query_vec = local_tfidf_embed(query)
            query_used_fallback = True

    q_tokens = tokenize(query, include_stopwords=False)
    if not q_tokens:
        q_tokens = tokenize(query, include_stopwords=True)
    q_unique = list(dict.fromkeys(q_tokens))

    parsed_tfs: list[dict[str, int]] = []
    doc_lens: list[int] = []
    df: dict[str, int] = {}
    for row in rows:
        try:
            tf_map = json.loads(row["term_freqs_json"] or "{}")
        except json.JSONDecodeError:
            tf_map = compute_term_freqs(row["content"])
        parsed_tfs.append(tf_map)
        doc_lens.append(max(1, sum(tf_map.values())))
        for term in q_unique:
            if tf_map.get(term, 0) > 0:
                df[term] = df.get(term, 0) + 1

    total_docs = len(rows)
    avgdl = sum(doc_lens) / max(1, total_docs)
    k1 = 1.5
    b = 0.75

    scored_items: list[dict[str, Any]] = []
    for row, tf_map, dl in zip(rows, parsed_tfs, doc_lens):
        # 1. Vector score (guard against both dimension AND provider/model space mismatch)
        vec_score = 0.0
        if mode in ("hybrid", "vector"):
            try:
                chunk_vec = json.loads(row["embedding_json"] or "[]")
            except json.JSONDecodeError:
                chunk_vec = []
            try:
                meta = json.loads(row["metadata_json"] or "{}")
            except json.JSONDecodeError:
                meta = {}
            chunk_provider = meta.get("embedding_provider")
            chunk_model = meta.get("embedding_model")
            space_matches = (
                not query_used_fallback
                and bool(chunk_vec)
                and len(chunk_vec) == len(query_vec)
                and (
                    chunk_provider is None
                    or (chunk_provider == active_emb_provider and chunk_model == active_emb_model)
                )
            )
            if space_matches:
                vec_score = cosine_similarity(query_vec, chunk_vec)
            else:
                if local_q_vec is None:
                    local_q_vec = local_tfidf_embed(query)
                vec_score = cosine_similarity(local_q_vec, local_tfidf_embed(row["content"]))

        # 2. BM25 keyword score
        raw_bm25 = 0.0
        has_strong_term_hit = False
        if mode in ("hybrid", "keyword") and q_unique:
            for term in q_unique:
                tf = tf_map.get(term, 0)
                if tf <= 0:
                    continue
                if len(term) >= 2:
                    has_strong_term_hit = True
                n_q = df.get(term, 0)
                idf = math.log(1.0 + (total_docs - n_q + 0.5) / (n_q + 0.5))
                weight = 2.0 if len(term) >= 2 else 0.35
                denom = tf + k1 * (1.0 - b + b * (dl / max(1.0, avgdl)))
                raw_bm25 += weight * idf * ((tf * (k1 + 1.0)) / denom)
        kw_score = raw_bm25 / (raw_bm25 + 2.5) if raw_bm25 > 0 else 0.0

        # 3. Combine according to mode
        is_local_emb = active_emb_provider == "local_tfidf" or query_used_fallback
        if mode == "vector":
            final_score = vec_score
            min_vec = 0.14 if is_local_emb else 0.12
            if final_score < min_vec:
                continue
        elif mode == "keyword":
            final_score = kw_score
            if final_score <= 0.0:
                continue
        else:
            final_score = resolved_alpha * vec_score + (1.0 - resolved_alpha) * kw_score
            if is_local_emb:
                # Preserve exact multi-char keyword hits (e.g. "137", "memory") while filtering stray 1-char CJK noise
                if final_score < 0.16 and not (has_strong_term_hit and kw_score >= 0.15):
                    continue
            elif final_score < 0.14 and kw_score <= 0.0:
                continue

        highlights = _extract_highlights(row["content"], query)
        scored_items.append(
            {
                "chunk_id": row["id"],
                "doc_id": row["doc_id"],
                "kb_id": row["kb_id"],
                "kb_name": row["kb_name"],
                "filename": row["filename"],
                "chunk_index": int(row["chunk_index"]),
                "content": row["content"],
                "score": round(final_score, 4),
                "vector_score": round(vec_score, 4),
                "keyword_score": round(kw_score, 4),
                "highlights": highlights,
            }
        )

    scored_items.sort(key=lambda x: x["score"], reverse=True)
    top_results = scored_items[:resolved_top_k]
    latency_ms = max(1, int((time.perf_counter() - start) * 1000))
    return {
        "query": query,
        "mode": mode,
        "latency_ms": latency_ms,
        "results": top_results,
    }
