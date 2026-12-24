from __future__ import annotations

import ipaddress
import json
import os
import re
import socket
import sqlite3
import time
import uuid
from collections import deque
from typing import Any
from urllib.parse import urlparse

import httpx

from .database import get_conn, utc_now_iso
from .providers import generate_chat_completion
from .rag import retrieve_chunks

_VAR_PATTERN = re.compile(r"\{\{\s*([a-zA-Z0-9_.\-]+)\s*\}\}")
_NODE_REF_PATTERN = re.compile(r"\{\{\s*([a-zA-Z0-9_\-]+)(?:\.[a-zA-Z0-9_\-]+)?\s*\}\}")

ALLOWED_HTTP_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"}
MIN_HTTP_TIMEOUT_SEC = 1.0
MAX_HTTP_TIMEOUT_SEC = 30.0
MAX_HTTP_RESPONSE_BYTES = 1024 * 1024  # 1 MB hard cap


def _to_int(val: Any, default: int) -> int:
    if val is None or val == "":
        return default
    try:
        return int(float(val))
    except (TypeError, ValueError):
        return default


def _to_float(val: Any, default: float) -> float:
    if val is None or val == "":
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def render_template(template: str, context: dict[str, Any]) -> str:
    """Interpolate {{input}}, {{node_id.output}}, {{node_id.context}}, {{variables.key}}."""
    if not template:
        return ""

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key == "input":
            return str(context.get("input", ""))
        if key == "last_output":
            return str(context.get("last_output", ""))
        if key.startswith("variables."):
            var_name = key[len("variables.") :]
            variables = context.get("variables", {})
            return str(variables.get(var_name, ""))
        if "." in key:
            node_id, attr = key.split(".", 1)
            node_data = context.get("nodes", {}).get(node_id)
            if isinstance(node_data, dict):
                return str(node_data.get(attr, ""))
            return ""
        node_data = context.get("nodes", {}).get(key)
        if isinstance(node_data, dict):
            return str(node_data.get("output", ""))
        if key in context.get("variables", {}):
            return str(context["variables"][key])
        return ""

    return _VAR_PATTERN.sub(_replace, template)


def _render_json_ast(obj: Any, context: dict[str, Any]) -> Any:
    """Recursively interpolate string leaves inside a parsed JSON template safely."""
    if isinstance(obj, str):
        return render_template(obj, context)
    if isinstance(obj, list):
        return [_render_json_ast(item, context) for item in obj]
    if isinstance(obj, dict):
        return {
            render_template(str(k), context): _render_json_ast(v, context)
            for k, v in obj.items()
        }
    return obj


def _is_disallowed_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _validate_http_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"HTTP 请求仅允许 http/https 协议，当前协议不支持: '{parsed.scheme or '空'}'")
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("HTTP 请求 URL 缺少合法主机名。")

    allow_private = os.environ.get("VAULTFLOW_ALLOW_PRIVATE_URLS", "").lower() in (
        "1",
        "true",
        "yes",
    )
    allowed_hosts = {
        h.strip().lower()
        for h in os.environ.get("VAULTFLOW_ALLOWED_HOSTS", "").split(",")
        if h.strip()
    }
    if allow_private or host in allowed_hosts:
        return

    # Reject literal private/loopback/link-local/metadata IPs immediately
    try:
        if _is_disallowed_ip(host):
            raise ValueError(
                f"出于安全策略（SSRF 防护），默认禁止访问内网或本机地址 '{host}'。"
                "如需调用可信内网 Webhook，请配置环境变量 VAULTFLOW_ALLOWED_HOSTS 或 VAULTFLOW_ALLOW_PRIVATE_URLS=1。"
            )
        return
    except ValueError as exc:
        if "SSRF" in str(exc):
            raise

    # Block localhost aliases even before DNS
    if host in ("localhost", "localhost.localdomain") or host.endswith(".localhost"):
        raise ValueError(
            f"出于安全策略（SSRF 防护），默认禁止访问本机地址 '{host}'。"
        )

    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        addr_infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"无法解析目标主机 '{host}': {exc}") from exc

    for _fam, _type, _proto, _canon, sockaddr in addr_infos:
        ip_addr = sockaddr[0]
        if _is_disallowed_ip(ip_addr):
            raise ValueError(
                f"目标主机 '{host}' 解析到受限内网地址 ({ip_addr})，已被 SSRF 安全策略拦截。"
            )


def validate_workflow_dag(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> None:
    """Validate DAG integrity: unique IDs, valid endpoints, no self-loops, no cycles."""
    node_ids: set[str] = set()
    for n in nodes:
        nid = str(n.get("id", "")).strip()
        if not nid:
            raise ValueError("存在缺少 ID 的工作流节点。")
        if nid in node_ids:
            raise ValueError(f"存在重复的节点 ID: '{nid}'")
        node_ids.add(nid)

    edge_ids: set[str] = set()
    in_degree: dict[str, int] = {nid: 0 for nid in node_ids}
    outgoing: dict[str, list[str]] = {nid: [] for nid in node_ids}

    for e in edges:
        eid = str(e.get("id", "")).strip()
        src = str(e.get("source", "")).strip()
        tgt = str(e.get("target", "")).strip()
        if eid in edge_ids:
            raise ValueError(f"存在重复的连线 ID: '{eid}'")
        if eid:
            edge_ids.add(eid)
        if src == tgt:
            raise ValueError(f"工作流不允许节点自环连接: '{src}' -> '{tgt}'")
        if src not in node_ids or tgt not in node_ids:
            raise ValueError(f"连线 '{eid}' 引用了不存在的节点: '{src}' -> '{tgt}'")
        outgoing[src].append(tgt)
        in_degree[tgt] += 1

    queue = deque([nid for nid, deg in in_degree.items() if deg == 0])
    visited = 0
    while queue:
        curr = queue.popleft()
        visited += 1
        for nxt in outgoing[curr]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    if visited < len(node_ids):
        cyclic = [nid for nid, deg in in_degree.items() if deg > 0]
        raise ValueError(f"工作流存在循环依赖（环路节点: {', '.join(cyclic)}），请移除回环连线后再保存或执行。")


def _topological_sort(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    node_map = {n["id"]: n for n in nodes}
    in_degree: dict[str, int] = {n["id"]: 0 for n in nodes}
    outgoing: dict[str, list[str]] = {n["id"]: [] for n in nodes}

    for edge in edges:
        src = edge.get("source")
        tgt = edge.get("target")
        if src in node_map and tgt in node_map and src != tgt:
            outgoing[src].append(tgt)
            in_degree[tgt] += 1

    def _sort_key(nid: str) -> tuple[int, float, float]:
        n = node_map[nid]
        pos = n.get("position") or {}
        is_trigger = 0 if n.get("type") == "trigger" else 1
        return (is_trigger, float(pos.get("x", 0)), float(pos.get("y", 0)))

    ready = sorted([nid for nid, deg in in_degree.items() if deg == 0], key=_sort_key)
    queue: deque[str] = deque(ready)
    ordered_ids: list[str] = []

    while queue:
        curr = queue.popleft()
        ordered_ids.append(curr)
        newly_ready: list[str] = []
        for nxt in outgoing[curr]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                newly_ready.append(nxt)
        if newly_ready:
            newly_ready.sort(key=_sort_key)
            queue.extend(newly_ready)

    return [node_map[nid] for nid in ordered_ids]


def _evaluate_condition(expr_val: str, operator: str, target_val: str) -> bool:
    op = (operator or "not_empty").strip().lower()
    val = expr_val or ""
    tgt = str(target_val or "")

    if op == "not_empty":
        return bool(val.strip())
    if op == "contains":
        return tgt.lower() in val.lower()
    if op == "equals":
        return val.strip().lower() == tgt.strip().lower()
    if op == "gt_length":
        threshold = _to_int(tgt.strip(), 0)
        return len(val.strip()) > threshold
    return bool(val.strip())


def _truncate_preview(text: str, max_len: int = 220) -> str:
    compact = re.sub(r"\s+", " ", (text or "").strip())
    return compact if len(compact) <= max_len else compact[: max_len - 1] + "…"


def _persist_run_safely(
    run_id: str,
    workflow: dict[str, Any],
    status: str,
    run_input: str,
    output: str,
    duration_ms: int,
    steps: list[dict[str, Any]],
    created_at: str,
) -> None:
    try:
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO workflow_runs (
                    id, workflow_id, workflow_name, status, input_text, output_text,
                    duration_ms, steps_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    workflow["id"],
                    workflow["name"],
                    status,
                    run_input,
                    output,
                    duration_ms,
                    json.dumps(steps, ensure_ascii=False),
                    created_at,
                ),
            )
    except sqlite3.IntegrityError:
        # Workflow may have been deleted concurrently while executing; still return run payload cleanly
        pass


async def execute_workflow(
    workflow: dict[str, Any],
    run_input: str,
    variables: dict[str, Any],
    settings: dict[str, Any],
) -> dict[str, Any]:
    """Execute a workflow DAG topologically, persist run, and return WorkflowRun."""
    run_start = time.perf_counter()
    nodes: list[dict[str, Any]] = workflow.get("nodes", [])
    edges: list[dict[str, Any]] = workflow.get("edges", [])

    # Reject cyclic or malformed DAGs explicitly with status='error'
    try:
        validate_workflow_dag(nodes, edges)
    except ValueError as dag_exc:
        run_id = f"run_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        err_step = {
            "node_id": "dag_validation",
            "node_type": "system",
            "node_label": "DAG 拓扑校验",
            "status": "error",
            "input_preview": _truncate_preview(run_input or "(空输入)"),
            "output": "",
            "duration_ms": max(1, int((time.perf_counter() - run_start) * 1000)),
            "error": str(dag_exc),
        }
        total_ms = err_step["duration_ms"]
        _persist_run_safely(
            run_id, workflow, "error", run_input, "", total_ms, [err_step], now
        )
        return {
            "id": run_id,
            "workflow_id": workflow["id"],
            "workflow_name": workflow["name"],
            "status": "error",
            "input": run_input,
            "output": "",
            "duration_ms": total_ms,
            "created_at": now,
            "steps": [err_step],
        }

    ordered_nodes = _topological_sort(nodes, edges)
    incoming_edges: dict[str, list[dict[str, Any]]] = {n["id"]: [] for n in nodes}
    outgoing_edges: dict[str, list[dict[str, Any]]] = {n["id"]: [] for n in nodes}
    for edge in edges:
        src = edge.get("source")
        tgt = edge.get("target")
        if src in outgoing_edges and tgt in incoming_edges and src != tgt:
            outgoing_edges[src].append(edge)
            incoming_edges[tgt].append(edge)

    active_edge_ids: set[str] = set()
    node_statuses: dict[str, str] = {}
    ctx: dict[str, Any] = {
        "input": run_input,
        "variables": dict(variables or {}),
        "nodes": {},
        "last_output": run_input,
    }
    rag_chunks_by_node: dict[str, list[dict[str, Any]]] = {}

    steps: list[dict[str, Any]] = []
    any_error = False
    final_output = ""

    for node in ordered_nodes:
        nid = node["id"]
        ntype = node.get("type", "template")
        nlabel = node.get("label", nid)
        config = node.get("config") or {}

        inc = incoming_edges.get(nid, [])
        if inc and not any(e["id"] in active_edge_ids for e in inc):
            upstream_failed = any(
                node_statuses.get(e["source"]) == "error" for e in inc
            )
            skip_reason = (
                "上游节点执行失败，已跳过"
                if upstream_failed
                else "条件分支未命中，已跳过"
            )
            node_statuses[nid] = "skipped"
            steps.append(
                {
                    "node_id": nid,
                    "node_type": ntype,
                    "node_label": nlabel,
                    "status": "skipped",
                    "input_preview": skip_reason,
                    "output": "",
                    "duration_ms": 0,
                    "error": None,
                }
            )
            ctx["nodes"][nid] = {"output": "", "context": "", "count": 0}
            continue

        step_start = time.perf_counter()
        step_status = "success"
        step_error: str | None = None
        input_preview = ""
        output_text = ""
        node_context_str = ""
        node_count = 0

        try:
            if ntype == "trigger":
                effective_input = run_input
                ctx["input"] = effective_input
                input_preview = _truncate_preview(effective_input or "(空输入)")
                output_text = effective_input
                node_context_str = effective_input
                for e in outgoing_edges.get(nid, []):
                    active_edge_ids.add(e["id"])

            elif ntype == "rag_retrieve":
                query_tpl = str(config.get("query_template") or "{{input}}")
                query = render_template(query_tpl, ctx).strip()
                input_preview = _truncate_preview(f"Query: {query or '(空查询)'}")

                explicit_kb_ids: list[str] = []
                if isinstance(config.get("kb_ids"), list) and config["kb_ids"]:
                    explicit_kb_ids = [str(x).strip() for x in config["kb_ids"] if str(x).strip()]
                elif config.get("kb_id") and str(config.get("kb_id")).strip():
                    explicit_kb_ids = [str(config["kb_id"]).strip()]

                if explicit_kb_ids:
                    placeholders = ",".join("?" for _ in explicit_kb_ids)
                    with get_conn() as conn:
                        existing_kbs = {
                            r["id"]
                            for r in conn.execute(
                                f"SELECT id FROM knowledge_bases WHERE id IN ({placeholders})",
                                explicit_kb_ids,
                            ).fetchall()
                        }
                    missing = [kid for kid in explicit_kb_ids if kid not in existing_kbs]
                    if missing and not existing_kbs:
                        raise ValueError(f"绑定的知识库不存在或已被删除: {', '.join(missing)}")
                    kb_ids = [kid for kid in explicit_kb_ids if kid in existing_kbs]
                else:
                    with get_conn() as conn:
                        kb_ids = [
                            r["id"]
                            for r in conn.execute("SELECT id FROM knowledge_bases").fetchall()
                        ]

                top_k = max(1, min(20, _to_int(config.get("top_k"), int(settings.get("top_k", 5)))))
                mode = str(config.get("mode") or "hybrid")
                if mode not in ("hybrid", "vector", "keyword"):
                    mode = "hybrid"
                raw_alpha = config.get("alpha")
                alpha = (
                    max(0.0, min(1.0, _to_float(raw_alpha, float(settings.get("hybrid_alpha", 0.6)))))
                    if raw_alpha is not None and raw_alpha != ""
                    else None
                )
                ret = await retrieve_chunks(
                    kb_ids=kb_ids,
                    query=query,
                    settings=settings,
                    top_k=top_k,
                    mode=mode,
                    alpha=alpha,
                )
                results = ret.get("results", [])
                node_count = len(results)
                if results:
                    formatted_chunks: list[str] = []
                    indexed_chunks: list[dict[str, Any]] = []
                    for idx, item in enumerate(results, start=1):
                        formatted_chunks.append(
                            f"[{idx}] 《{item['filename']}》(相关度 {item['score']:.0%})\n{item['content']}"
                        )
                        indexed_chunks.append({**item, "index": idx})
                    node_context_str = "\n\n".join(formatted_chunks)
                    output_text = node_context_str
                    rag_chunks_by_node[nid] = indexed_chunks
                else:
                    node_context_str = ""
                    output_text = ""
                    rag_chunks_by_node[nid] = []

                for e in outgoing_edges.get(nid, []):
                    active_edge_ids.add(e["id"])

            elif ntype == "condition":
                expr_tpl = str(config.get("expression") or "{{last_output}}")
                operator = str(config.get("operator") or "not_empty")
                target_val = str(config.get("value") or "")
                evaluated_val = render_template(expr_tpl, ctx)
                passed = _evaluate_condition(evaluated_val, operator, target_val)

                input_preview = _truncate_preview(
                    f"表达式={expr_tpl} | 操作={operator} | 目标={target_val or '(空)'} | 长度={len(evaluated_val.strip())}"
                )
                output_text = "true" if passed else "false"
                node_context_str = output_text

                chosen_handle = "true" if passed else "false"
                for e in outgoing_edges.get(nid, []):
                    handle = (e.get("source_handle") or "default").lower()
                    if handle == chosen_handle or (handle == "default" and passed):
                        active_edge_ids.add(e["id"])

            elif ntype == "llm":
                sys_tpl = str(
                    config.get("system_prompt")
                    or "你是 VaultFlow 私有知识库智能助手，请基于给定上下文准确作答。"
                )
                usr_tpl = str(config.get("user_prompt") or "{{input}}")
                sys_prompt = render_template(sys_tpl, ctx)
                usr_prompt = render_template(usr_tpl, ctx)
                temperature = max(0.0, min(2.0, _to_float(config.get("temperature"), 0.3)))
                model_override = str(config.get("model_override") or "").strip() or None
                input_preview = _truncate_preview(usr_prompt)

                # Exact {{node_id...}} reference matching instead of naive substring match
                referenced_ids = set(_NODE_REF_PATTERN.findall(usr_tpl))
                referenced_chunks: list[dict[str, Any]] | None = None
                for rag_nid, chunks_list in rag_chunks_by_node.items():
                    if rag_nid in referenced_ids and chunks_list:
                        referenced_chunks = chunks_list
                        break

                messages = [
                    {"role": "system", "content": sys_prompt},
                    {"role": "user", "content": usr_prompt},
                ]
                answer, _provider_used = await generate_chat_completion(
                    messages=messages,
                    settings=settings,
                    context_chunks=referenced_chunks,
                    temperature=temperature,
                    model_override=model_override,
                    query_hint=ctx["input"] if referenced_chunks else None,
                )
                output_text = answer
                node_context_str = answer
                for e in outgoing_edges.get(nid, []):
                    active_edge_ids.add(e["id"])

            elif ntype == "http_request":
                method = str(config.get("method") or "GET").strip().upper()
                if method not in ALLOWED_HTTP_METHODS:
                    raise ValueError(
                        f"不支持的 HTTP 方法 '{method}'，仅支持: {', '.join(sorted(ALLOWED_HTTP_METHODS))}"
                    )

                url = render_template(str(config.get("url") or ""), ctx).strip()
                if not url:
                    raise ValueError("HTTP 请求节点缺少目标 URL。")
                _validate_http_url(url)

                timeout_sec = max(
                    MIN_HTTP_TIMEOUT_SEC,
                    min(MAX_HTTP_TIMEOUT_SEC, _to_float(config.get("timeout_sec"), 10.0)),
                )

                # Parse headers strictly via JSON AST interpolation (fail loudly on malformed JSON)
                raw_headers = config.get("headers_json")
                headers: dict[str, str] = {}
                if isinstance(raw_headers, dict):
                    headers = {
                        render_template(str(k), ctx): render_template(str(v), ctx)
                        for k, v in raw_headers.items()
                    }
                elif isinstance(raw_headers, str) and raw_headers.strip():
                    try:
                        parsed_h = json.loads(raw_headers)
                    except json.JSONDecodeError as exc:
                        raise ValueError(f"HTTP 请求头 headers_json 格式无效: {exc}") from exc
                    if not isinstance(parsed_h, dict):
                        raise ValueError("HTTP 请求头 headers_json 必须是 JSON 对象（例如 {\"Authorization\": \"Bearer ...\"}）。")
                    rendered_h = _render_json_ast(parsed_h, ctx)
                    headers = {str(k): str(v) for k, v in rendered_h.items()}

                # Interpolate JSON body via AST so multi-line/quoted values stay 100% valid JSON
                body_tpl = str(config.get("body_template") or "")
                req_kwargs: dict[str, Any] = {"headers": headers}
                if method in ("POST", "PUT", "PATCH") and body_tpl.strip():
                    stripped_tpl = body_tpl.strip()
                    if stripped_tpl.startswith("{") or stripped_tpl.startswith("["):
                        try:
                            parsed_tpl = json.loads(stripped_tpl)
                            req_kwargs["json"] = _render_json_ast(parsed_tpl, ctx)
                        except json.JSONDecodeError:
                            rendered_body = render_template(body_tpl, ctx)
                            try:
                                req_kwargs["json"] = json.loads(rendered_body)
                            except json.JSONDecodeError:
                                req_kwargs["content"] = rendered_body.encode("utf-8")
                    else:
                        rendered_body = render_template(body_tpl, ctx)
                        req_kwargs["content"] = rendered_body.encode("utf-8")

                input_preview = _truncate_preview(f"{method} {url}")

                async with httpx.AsyncClient(
                    timeout=timeout_sec,
                    follow_redirects=False,
                ) as client:
                    async with client.stream(method, url, **req_kwargs) as resp:
                        chunks_buf = bytearray()
                        truncated = False
                        async for piece in resp.aiter_bytes():
                            remaining = MAX_HTTP_RESPONSE_BYTES - len(chunks_buf)
                            if remaining <= 0:
                                truncated = True
                                break
                            if len(piece) > remaining:
                                chunks_buf.extend(piece[:remaining])
                                truncated = True
                                break
                            chunks_buf.extend(piece)

                        decoded = bytes(chunks_buf).decode("utf-8", errors="replace")
                        body_snippet = decoded[:1500]
                        if truncated:
                            body_snippet += "\n... [响应体已超过 1MB 上限并安全截断]"
                        output_text = f"HTTP {resp.status_code}\n{body_snippet}"
                        node_context_str = body_snippet
                        if resp.status_code >= 400:
                            step_status = "error"
                            step_error = f"HTTP 请求返回错误状态码 {resp.status_code}"
                            any_error = True
                        else:
                            for e in outgoing_edges.get(nid, []):
                                active_edge_ids.add(e["id"])

            elif ntype == "template":
                tpl = str(config.get("template") or "{{last_output}}")
                rendered = render_template(tpl, ctx)
                input_preview = _truncate_preview(tpl)
                output_text = rendered
                node_context_str = rendered
                for e in outgoing_edges.get(nid, []):
                    active_edge_ids.add(e["id"])

            else:
                raise ValueError(f"不支持的节点类型: {ntype}")

        except Exception as exc:
            step_status = "error"
            step_error = str(exc)
            any_error = True
            output_text = ""

        step_ms = max(1, int((time.perf_counter() - step_start) * 1000))
        node_statuses[nid] = step_status
        ctx["nodes"][nid] = {
            "output": output_text,
            "context": node_context_str,
            "count": node_count,
        }
        if step_status == "success":
            if ntype != "condition":
                ctx["last_output"] = output_text
                final_output = output_text

        steps.append(
            {
                "node_id": nid,
                "node_type": ntype,
                "node_label": nlabel,
                "status": step_status,
                "input_preview": input_preview,
                "output": output_text,
                "duration_ms": step_ms,
                "error": step_error,
            }
        )

    total_ms = max(1, int((time.perf_counter() - run_start) * 1000))
    run_id = f"run_{uuid.uuid4().hex[:12]}"
    run_status = "error" if any_error else "success"
    now = utc_now_iso()

    _persist_run_safely(
        run_id, workflow, run_status, ctx["input"], final_output, total_ms, steps, now
    )

    return {
        "id": run_id,
        "workflow_id": workflow["id"],
        "workflow_name": workflow["name"],
        "status": run_status,
        "input": ctx["input"],
        "output": final_output,
        "duration_ms": total_ms,
        "created_at": now,
        "steps": steps,
    }
