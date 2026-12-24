from __future__ import annotations

import hashlib
import math
import re
import time
from collections import Counter
from typing import Any

import httpx

EMBEDDING_DIM = 1024
EMBEDDING_BATCH_SIZE = 32

_CJK_RE = re.compile(r"[\u4e00-\u9fff]+")
_EN_RE = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_./:-]*")
_EN_SUBTOKEN_SPLIT_RE = re.compile(r"[._/:-]+")
_STOPWORDS = {
    "的", "了", "在", "是", "和", "与", "及", "或", "对", "为", "中", "上", "下",
    "有", "这", "那", "一个", "我们", "你们", "他们", "可以", "如何", "什么", "哪些",
    "吗", "呢", "啊", "吧", "请问", "帮我", "一下", "进行", "通过", "使用",
    "the", "a", "an", "is", "are", "was", "were", "be", "to", "of", "and",
    "in", "on", "for", "with", "as", "by", "at", "from", "that", "this",
    "it", "or", "if", "not", "can", "will", "how", "what", "which", "who",
}


def get_active_embedding_descriptor(settings: dict[str, Any]) -> tuple[str, str]:
    provider = str(settings.get("embedding_provider", "local_tfidf"))
    if provider == "openai":
        return ("openai", str(settings.get("openai_embedding_model", "text-embedding-3-small")))
    if provider == "ollama":
        return ("ollama", str(settings.get("ollama_embedding_model", "nomic-embed-text")))
    return ("local_tfidf", f"local-cjk-tfidf-{EMBEDDING_DIM}d")


def tokenize(text: str, include_stopwords: bool = False) -> list[str]:
    """CJK-aware tokenizer producing English words (plus compound subtokens) + Chinese n-grams."""
    if not text:
        return []
    tokens: list[str] = []

    for m in _EN_RE.finditer(text.lower()):
        tok = m.group(0).strip("._-/:")
        if not tok:
            continue
        if include_stopwords or tok not in _STOPWORDS:
            tokens.append(tok)
        # Also emit subtokens split on compound separators (e.g. resources.limits.memory -> memory)
        parts = [p for p in _EN_SUBTOKEN_SPLIT_RE.split(tok) if p]
        if len(parts) > 1:
            for part in parts:
                if include_stopwords or part not in _STOPWORDS:
                    tokens.append(part)

    for m in _CJK_RE.finditer(text):
        run = m.group(0)
        n = len(run)
        for i in range(n):
            ch = run[i]
            if include_stopwords or ch not in _STOPWORDS:
                tokens.append(ch)
            if i + 1 < n:
                bg = run[i : i + 2]
                if include_stopwords or bg not in _STOPWORDS:
                    tokens.append(bg)
            if i + 2 < n:
                tg = run[i : i + 3]
                tokens.append(tg)
    return tokens


def compute_term_freqs(text: str) -> dict[str, int]:
    tokens = tokenize(text, include_stopwords=False)
    if not tokens:
        tokens = tokenize(text, include_stopwords=True)
    return dict(Counter(tokens))


def local_tfidf_embed(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Deterministic local n-gram hashed TF-IDF style vector (L2-normalized)."""
    vec = [0.0] * dim
    tokens = tokenize(text, include_stopwords=False)
    if not tokens:
        tokens = tokenize(text, include_stopwords=True)

    features: Counter[str] = Counter()
    for tok in tokens:
        weight = 2 if len(tok) >= 2 else 1
        features[f"t:{tok}"] += weight
        if tok.isascii() and len(tok) >= 4:
            padded = f"<{tok}>"
            for i in range(len(padded) - 2):
                features[f"c:{padded[i:i+3]}"] += 1

    if not features:
        return vec

    for feat, count in features.items():
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        h = int.from_bytes(digest[:4], "little")
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        idx = h % dim
        tf = 1.0 + math.log(1.0 + count)
        vec[idx] += sign * tf

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 1e-12:
        vec = [round(v / norm, 6) for v in vec]
    return vec


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na <= 1e-12 or nb <= 1e-12:
        return 0.0
    sim = dot / (na * nb)
    return max(0.0, min(1.0, sim))


async def embed_texts(texts: list[str], settings: dict[str, Any]) -> list[list[float]]:
    if not texts:
        return []
    provider = settings.get("embedding_provider", "local_tfidf")

    if provider == "local_tfidf":
        return [local_tfidf_embed(t) for t in texts]

    if provider == "openai":
        base_url = str(settings.get("openai_base_url", "https://api.openai.com/v1")).rstrip("/")
        api_key = str(settings.get("openai_api_key", "")).strip()
        model = str(settings.get("openai_embedding_model", "text-embedding-3-small"))
        if not api_key:
            raise ValueError("OpenAI API Key 未配置，请先在系统设置中填写或在离线模式下使用 local_tfidf。")
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        all_vectors: list[list[float]] = []
        async with httpx.AsyncClient(timeout=30.0) as client:
            for start_idx in range(0, len(texts), EMBEDDING_BATCH_SIZE):
                batch = texts[start_idx : start_idx + EMBEDDING_BATCH_SIZE]
                resp = await client.post(
                    f"{base_url}/embeddings",
                    headers=headers,
                    json={"model": model, "input": batch},
                )
                resp.raise_for_status()
                data = resp.json()
                items = sorted(data.get("data", []), key=lambda x: x.get("index", 0))
                if len(items) != len(batch):
                    raise ValueError(
                        f"OpenAI Embedding 返回向量数量 ({len(items)}) 与输入分块数 ({len(batch)}) 不一致。"
                    )
                all_vectors.extend(item["embedding"] for item in items)
        return all_vectors

    if provider == "ollama":
        base_url = str(settings.get("ollama_base_url", "http://127.0.0.1:11434")).rstrip("/")
        model = str(settings.get("ollama_embedding_model", "nomic-embed-text"))
        all_vectors = []
        async with httpx.AsyncClient(timeout=30.0) as client:
            for start_idx in range(0, len(texts), EMBEDDING_BATCH_SIZE):
                batch = texts[start_idx : start_idx + EMBEDDING_BATCH_SIZE]
                resp = await client.post(
                    f"{base_url}/api/embed",
                    json={"model": model, "input": batch},
                )
                if resp.status_code == 200:
                    payload = resp.json()
                    embs = payload.get("embeddings")
                    if isinstance(embs, list) and len(embs) == len(batch):
                        all_vectors.extend(embs)
                        continue
                # Fallback to legacy /api/embeddings per text
                for text in batch:
                    r = await client.post(
                        f"{base_url}/api/embeddings",
                        json={"model": model, "prompt": text},
                    )
                    r.raise_for_status()
                    emb = r.json().get("embedding")
                    if not isinstance(emb, list):
                        raise ValueError("Ollama Embedding 响应格式无效，缺少 embedding 向量。")
                    all_vectors.append(emb)
        if len(all_vectors) != len(texts):
            raise ValueError(
                f"Ollama Embedding 返回向量数量 ({len(all_vectors)}) 与输入分块数 ({len(texts)}) 不一致。"
            )
        return all_vectors

    return [local_tfidf_embed(t) for t in texts]


async def embed_query(text: str, settings: dict[str, Any]) -> list[float]:
    vecs = await embed_texts([text], settings)
    return vecs[0] if vecs else local_tfidf_embed(text)


# ---------- Local Extractive + Structured Fallback LLM ----------

def _balance_inline_markdown(text: str) -> str:
    """Ensure extracted sentence snippets never contain unmatched ** or ` markers."""
    s = text.strip()
    if s.count("**") % 2 != 0:
        s = s.replace("**", "")
    if s.count("`") % 2 != 0:
        s = s.replace("`", "")
    return s


def _split_sentences(text: str) -> list[str]:
    """Split text into clean sentences or markdown bullet lines."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    units: list[str] = []
    for ln in lines:
        if ln.startswith("#"):
            continue
        cleaned = re.sub(r"^(?:[-•]\s+|\*\s+|\d+[.)]\s+|>\s+)", "", ln).strip()
        if not cleaned:
            continue
        parts = re.split(r"(?<=[。！？!?；;])\s*", cleaned)
        for p in parts:
            p = _balance_inline_markdown(p)
            if len(p) >= 8:
                units.append(p)
    return units


def _extract_relevant_sentences(
    query: str,
    context_chunks: list[dict[str, Any]],
    max_points: int = 5,
) -> list[tuple[int, str, str]]:
    """Return [(citation_index, sentence, filename), ...] sorted by relevance."""
    q_tokens = set(tokenize(query, include_stopwords=False))
    scored: list[tuple[float, int, str, str]] = []
    seen_norm: set[str] = set()

    for pos, ch in enumerate(context_chunks):
        c_idx = int(ch.get("index", pos + 1))
        filename = str(ch.get("filename", f"文档 {c_idx}"))
        base_score = float(ch.get("score", 0.5))
        content = str(ch.get("content", ""))
        sentences = _split_sentences(content)
        if not sentences and content.strip():
            sentences = [_balance_inline_markdown(content.strip()[:260])]

        for s_idx, sent in enumerate(sentences):
            norm = re.sub(r"\s+", "", sent[:80]).lower()
            if norm in seen_norm:
                continue
            seen_norm.add(norm)
            s_tokens = set(tokenize(sent, include_stopwords=False))
            overlap = len(q_tokens & s_tokens) / max(1, len(q_tokens)) if q_tokens else 0.0
            score = overlap * 0.65 + base_score * 0.30 + max(0.0, 0.05 - s_idx * 0.008)
            scored.append((score, c_idx, sent, filename))

    scored.sort(key=lambda x: x[0], reverse=True)
    selected: list[tuple[int, str, str]] = []
    per_citation_count: Counter[int] = Counter()
    for _, c_idx, sent, fname in scored:
        if per_citation_count[c_idx] >= 2:
            continue
        per_citation_count[c_idx] += 1
        selected.append((c_idx, sent, fname))
        if len(selected) >= max_points:
            break
    return selected


def synthesize_local_answer(
    user_prompt: str,
    system_prompt: str = "",
    context_chunks: list[dict[str, Any]] | None = None,
    *,
    is_rag_chat: bool = False,
    query_hint: str | None = None,
) -> str:
    """Zero-config local synthesizer producing structured Markdown with inline citations."""
    chunks = context_chunks or []
    clean_query = re.sub(r"\s+", " ", (query_hint or user_prompt).strip())[:80]

    # Case 1: Grounded RAG Chat or Workflow LLM with structured retrieved chunks
    if chunks:
        points = _extract_relevant_sentences(query_hint or user_prompt, chunks, max_points=5)
        if not points:
            top = chunks[0]
            snippet = _balance_inline_markdown(str(top.get("content", ""))[:320])
            return (
                f"根据知识库检索结果，与您的问题最相关的参考如下 [{top.get('index', 1)}]：\n\n"
                f"{snippet} [{top.get('index', 1)}]"
            )

        top_idx, top_sent, _ = points[0]
        cited_indices = sorted({p[0] for p in points})
        cite_str = "".join(f"[{i}]" for i in cited_indices[:3])

        lines: list[str] = [
            "### 核心结论\n",
            f"结合知识库检索到的 **{len(chunks)} 条相关片段**，针对「{clean_query}」，核心说明如下：{top_sent} [{top_idx}]\n",
            "### 关键要点与依据\n",
        ]
        for c_idx, sent, fname in points:
            lines.append(f"- {sent} [{c_idx}] *（来源：`{fname}`）*")

        unique_docs = []
        seen_docs: set[str] = set()
        for ch in chunks:
            key = f"[{ch.get('index', 1)}] {ch.get('filename', '')}"
            if key not in seen_docs:
                seen_docs.add(key)
                unique_docs.append(f"{key}（相关度 {float(ch.get('score', 0.0)):.0%}）")

        lines.append("\n### 参考来源汇总\n")
        lines.append("已引用片段 " + cite_str + "：" + "；".join(unique_docs[:4]) + "。")
        return "\n".join(lines)

    # Case 1b: RAG Chat with zero retrieved chunks -> honest grounded no-match response
    if is_rag_chat:
        return (
            "### 未检索到相关知识库依据\n\n"
            f"在当前选定的知识库范围内，未找到与「{clean_query}」直接匹配的文档片段。\n\n"
            "#### 建议排查方向\n"
            "- 检查顶部「知识库范围」是否已勾选目标知识库，或该知识库是否已完成文档导入。\n"
            "- 尝试使用更具体的业务关键词，或在左侧「知识库管理 → 混合检索召回测试」中调试 `Top-K` 与检索模式。\n"
            "- 如需脱离知识库进行通用对话，可在「模型与系统配置」中切换至本地 Ollama 或 OpenAI 兼容模型。"
        )

    # Case 2: Workflow LLM node without separate structured RAG chunks
    combined_hint = f"{system_prompt}\n{user_prompt}".lower()
    raw_lines = [ln.strip() for ln in user_prompt.splitlines() if ln.strip()]
    evidence_lines = [
        _balance_inline_markdown(re.sub(r"^(?:[-•]\s+|\*\s+|>\s+)", "", ln))
        for ln in raw_lines
        if re.search(r"\[\d+\]", ln) or ln.startswith(("-", "*", "•", ">"))
    ]
    body_sentences = _split_sentences(user_prompt)

    is_summary = any(k in combined_hint for k in ("摘要", "总结", "概括", "summary", "summarize", "简报"))
    is_audit = any(k in combined_hint for k in ("合规", "审计", "风险", "安全", "audit", "compliance"))

    if is_audit:
        key_items = evidence_lines[:4] or body_sentences[:4]
        bullet_block = (
            "\n".join(f"- {item[:220]}" for item in key_items)
            if key_items
            else "- 当前输入上下文中未提供外部知识库引用依据。"
        )
        return (
            "### 上下文合规分析结果\n\n"
            "#### 输入要点梳理\n"
            f"{bullet_block}\n\n"
            "#### 合规提示\n"
            "- 当前节点未直接挂载结构化知识库检索片段，建议在工作流上游连接「知识库检索」与「条件分支」节点后再输出最终合规结论。"
        )

    if is_summary:
        key_items = evidence_lines[:4] or body_sentences[:4]
        bullet_block = (
            "\n".join(f"- {item[:220]}" for item in key_items)
            if key_items
            else "- 暂无可提炼要点。"
        )
        return (
            "### 结构化文档摘要\n\n"
            "#### 核心要点\n"
            f"{bullet_block}\n\n"
            "#### 关键结论\n"
            "- 已从输入内容中自动提取关键流程、参数与注意事项，可直接用于下游通知或归档推送。"
        )

    key_items = evidence_lines[:5] or body_sentences[:5]
    if key_items:
        bullets = "\n".join(f"- {item[:240]}" for item in key_items)
        return (
            "### 智能分析结果\n\n"
            "基于当前上下文输入，已提炼以下关键信息：\n\n"
            f"{bullets}\n\n"
            "> 注：当前由 VaultFlow 内置离线引擎生成，可在「模型与系统配置」中切换为本地 Ollama 或 OpenAI 兼容模型获得更强推理能力。"
        )

    return f"已收到输入内容并完成本地处理：{clean_query}"


async def generate_chat_completion(
    messages: list[dict[str, str]],
    settings: dict[str, Any],
    context_chunks: list[dict[str, Any]] | None = None,
    temperature: float = 0.3,
    model_override: str | None = None,
    *,
    is_rag_chat: bool = False,
    query_hint: str | None = None,
) -> tuple[str, str]:
    """Return (content, provider_used_label)."""
    provider = settings.get("llm_provider", "local_fallback")

    if provider == "local_fallback":
        system_prompt = "\n".join(m["content"] for m in messages if m.get("role") == "system")
        user_msgs = [m["content"] for m in messages if m.get("role") == "user"]
        last_user = user_msgs[-1] if user_msgs else ""
        answer = synthesize_local_answer(
            user_prompt=last_user,
            system_prompt=system_prompt,
            context_chunks=context_chunks,
            is_rag_chat=is_rag_chat,
            query_hint=query_hint,
        )
        return answer, "local_fallback"

    if provider == "openai":
        base_url = str(settings.get("openai_base_url", "https://api.openai.com/v1")).rstrip("/")
        api_key = str(settings.get("openai_api_key", "")).strip()
        model = (model_override or "").strip() or str(settings.get("openai_model", "gpt-4o-mini"))
        if not api_key:
            raise ValueError("OpenAI API Key 未配置，请在「模型与系统配置」中填写或切换至离线模式。")
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                f"{base_url}/chat/completions",
                headers=headers,
                json={
                    "model": model,
                    "messages": messages,
                    "temperature": temperature,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            choices = data.get("choices") or []
            if not choices:
                raise ValueError("OpenAI 兼容接口返回空的 choices 列表。")
            msg = choices[0].get("message") or {}
            content = msg.get("content")
            return (str(content) if content is not None else ""), f"openai:{model}"

    if provider == "ollama":
        base_url = str(settings.get("ollama_base_url", "http://127.0.0.1:11434")).rstrip("/")
        model = (model_override or "").strip() or str(settings.get("ollama_model", "qwen2.5:7b"))
        async with httpx.AsyncClient(timeout=90.0) as client:
            resp = await client.post(
                f"{base_url}/api/chat",
                json={
                    "model": model,
                    "messages": messages,
                    "stream": False,
                    "options": {"temperature": temperature},
                },
            )
            resp.raise_for_status()
            data = resp.json()
            content = (data.get("message") or {}).get("content")
            return (str(content) if content is not None else ""), f"ollama:{model}"

    return synthesize_local_answer(
        user_prompt=messages[-1]["content"] if messages else "",
        context_chunks=context_chunks,
        is_rag_chat=is_rag_chat,
        query_hint=query_hint,
    ), "local_fallback"


def _ollama_model_installed(requested: str, installed_names: list[str]) -> bool:
    req = requested.strip()
    if not req:
        return False
    candidates = {req}
    if ":" not in req:
        candidates.add(f"{req}:latest")
    elif req.endswith(":latest"):
        candidates.add(req[: -len(":latest")])
    installed_set = {m.strip() for m in installed_names if m}
    return bool(candidates & installed_set)


async def test_provider_connection(
    target: str,
    settings: dict[str, Any],
) -> dict[str, Any]:
    start = time.perf_counter()

    if target == "llm":
        provider = str(settings.get("llm_provider", "local_fallback"))
        if provider == "local_fallback":
            ms = max(1, int((time.perf_counter() - start) * 1000))
            return {
                "ok": True,
                "provider": "local_fallback",
                "model": "vaultflow-local-extractive-v1",
                "latency_ms": ms,
                "message": "内置离线推理引擎就绪（零配置、支持中英文 RAG 回答与引用溯源）",
            }
        if provider == "openai":
            base_url = str(settings.get("openai_base_url", "https://api.openai.com/v1")).rstrip("/")
            api_key = str(settings.get("openai_api_key", "")).strip()
            model = str(settings.get("openai_model", "gpt-4o-mini"))
            if not api_key:
                ms = max(1, int((time.perf_counter() - start) * 1000))
                return {
                    "ok": False,
                    "provider": "openai",
                    "model": model,
                    "latency_ms": ms,
                    "message": "未填写 OpenAI API Key，请先填写并保存后重试。",
                }
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.post(
                        f"{base_url}/chat/completions",
                        headers={"Authorization": f"Bearer {api_key}"},
                        json={
                            "model": model,
                            "messages": [{"role": "user", "content": "ping"}],
                            "max_tokens": 5,
                        },
                    )
                    ms = max(1, int((time.perf_counter() - start) * 1000))
                    if resp.status_code < 400:
                        return {
                            "ok": True,
                            "provider": "openai",
                            "model": model,
                            "latency_ms": ms,
                            "message": f"OpenAI 兼容接口连接成功（HTTP {resp.status_code}）",
                        }
                    return {
                        "ok": False,
                        "provider": "openai",
                        "model": model,
                        "latency_ms": ms,
                        "message": f"接口返回错误 HTTP {resp.status_code}: {resp.text[:160]}",
                    }
            except Exception as exc:
                ms = max(1, int((time.perf_counter() - start) * 1000))
                return {
                    "ok": False,
                    "provider": "openai",
                    "model": model,
                    "latency_ms": ms,
                    "message": f"无法连接到 {base_url}: {exc}",
                }
        if provider == "ollama":
            base_url = str(settings.get("ollama_base_url", "http://127.0.0.1:11434")).rstrip("/")
            model = str(settings.get("ollama_model", "qwen2.5:7b"))
            try:
                async with httpx.AsyncClient(timeout=8.0) as client:
                    resp = await client.get(f"{base_url}/api/tags")
                    ms = max(1, int((time.perf_counter() - start) * 1000))
                    if resp.status_code == 200:
                        models = [m.get("name", "") for m in resp.json().get("models", [])]
                        if _ollama_model_installed(model, models):
                            return {
                                "ok": True,
                                "provider": "ollama",
                                "model": model,
                                "latency_ms": ms,
                                "message": f"Ollama 服务在线，已检测到模型 {model}",
                            }
                        return {
                            "ok": False,
                            "provider": "ollama",
                            "model": model,
                            "latency_ms": ms,
                            "message": f"Ollama 服务在线，但未安装模型 {model}（已安装: {', '.join(models[:5]) or '无'}；请运行 ollama pull {model}）",
                        }
                    return {
                        "ok": False,
                        "provider": "ollama",
                        "model": model,
                        "latency_ms": ms,
                        "message": f"Ollama 返回 HTTP {resp.status_code}",
                    }
            except Exception as exc:
                ms = max(1, int((time.perf_counter() - start) * 1000))
                return {
                    "ok": False,
                    "provider": "ollama",
                    "model": model,
                    "latency_ms": ms,
                    "message": f"无法连接本地 Ollama ({base_url}): {exc}",
                }

    # target == "embedding"
    provider = str(settings.get("embedding_provider", "local_tfidf"))
    if provider == "local_tfidf":
        _ = local_tfidf_embed("VaultFlow 向量化连通性测试")
        ms = max(1, int((time.perf_counter() - start) * 1000))
        return {
            "ok": True,
            "provider": "local_tfidf",
            "model": f"local-cjk-tfidf-{EMBEDDING_DIM}d",
            "latency_ms": ms,
            "message": f"内置离线中英文向量引擎就绪（{EMBEDDING_DIM} 维混合 N-gram TF-IDF）",
        }

    model = (
        str(settings.get("openai_embedding_model", "text-embedding-3-small"))
        if provider == "openai"
        else str(settings.get("ollama_embedding_model", "nomic-embed-text"))
    )
    try:
        vecs = await embed_texts(["VaultFlow embedding test"], settings)
        ms = max(1, int((time.perf_counter() - start) * 1000))
        dim = len(vecs[0]) if vecs else 0
        return {
            "ok": True,
            "provider": provider,
            "model": model,
            "latency_ms": ms,
            "message": f"Embedding 服务连接成功，输出向量维度: {dim}",
        }
    except Exception as exc:
        ms = max(1, int((time.perf_counter() - start) * 1000))
        return {
            "ok": False,
            "provider": provider,
            "model": model,
            "latency_ms": ms,
            "message": f"Embedding 连接失败: {exc}",
        }
