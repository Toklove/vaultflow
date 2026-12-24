from __future__ import annotations

import io
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_vaultflow.db"
    upload_dir = tmp_path / "uploads"
    monkeypatch.setenv("VAULTFLOW_DB_PATH", str(db_file))
    monkeypatch.setenv("VAULTFLOW_UPLOAD_DIR", str(upload_dir))
    monkeypatch.delenv("VAULTFLOW_DISABLE_SEED", raising=False)
    with TestClient(app) as tc:
        yield tc


def test_health_and_auto_seed(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["db"] == "sqlite"
    counts = data["counts"]
    assert counts["knowledge_bases"] == 2
    assert counts["documents"] == 5
    assert counts["chunks"] >= 10
    assert counts["workflows"] == 2
    assert counts["runs"] >= 1


def test_settings_crud_and_provider_tests(client: TestClient):
    resp = client.get("/api/settings")
    assert resp.status_code == 200
    s = resp.json()
    assert s["llm_provider"] == "local_fallback"
    assert s["embedding_provider"] == "local_tfidf"
    assert s["openai_api_key_set"] is False

    # Update settings including API key and verify masking + persistence
    upd = client.put(
        "/api/settings",
        json={
            "chunk_size": 600,
            "hybrid_alpha": 0.7,
            "openai_api_key": "sk-test-secret-9876",
        },
    )
    assert upd.status_code == 200
    u = upd.json()
    assert u["chunk_size"] == 600
    assert u["hybrid_alpha"] == 0.7
    assert u["openai_api_key_set"] is True
    assert u["openai_api_key"] == "***9876"

    # Submitting empty key or whitespace should preserve stored key
    upd2 = client.put("/api/settings", json={"top_k": 6, "openai_api_key": "   "})
    assert upd2.status_code == 200
    assert upd2.json()["top_k"] == 6
    assert upd2.json()["openai_api_key_set"] is True

    # Explicit clear_openai_api_key clears the stored key
    upd3 = client.put("/api/settings", json={"clear_openai_api_key": True})
    assert upd3.status_code == 200
    assert upd3.json()["openai_api_key_set"] is False
    assert upd3.json()["openai_api_key"] == ""

    # chunk_overlap >= chunk_size is rejected (both directly and merged)
    bad_s = client.put("/api/settings", json={"chunk_size": 200, "chunk_overlap": 200})
    assert bad_s.status_code in (400, 422)
    bad_merged = client.put("/api/settings", json={"chunk_size": 100})
    # Default overlap is 80 (< 100), so set overlap to 90 then shrink chunk_size to 100? Wait: 90 < 100 ok, test overlap=250 then chunk_size=200
    assert client.put("/api/settings", json={"chunk_size": 500, "chunk_overlap": 250}).status_code == 200
    assert client.put("/api/settings", json={"chunk_size": 200}).status_code == 400
    assert client.put("/api/settings", json={"chunk_size": 500, "chunk_overlap": 80}).status_code == 200

    # Test offline LLM & Embedding connections
    t_llm = client.post("/api/settings/test", json={"target": "llm"})
    assert t_llm.status_code == 200
    assert t_llm.json()["ok"] is True
    assert t_llm.json()["provider"] == "local_fallback"

    t_emb = client.post("/api/settings/test", json={"target": "embedding"})
    assert t_emb.status_code == 200
    assert t_emb.json()["ok"] is True
    assert t_emb.json()["provider"] == "local_tfidf"


def test_kb_crud_documents_chunking_and_retrieval_modes(client: TestClient):
    # Create KB
    r = client.post(
        "/api/kbs",
        json={
            "name": "测试研发知识库",
            "description": "用于验证分块、多格式上传与混合检索",
            "chunk_size": 220,
            "chunk_overlap": 40,
        },
    )
    assert r.status_code == 201
    kb = r.json()
    kb_id = kb["id"]
    assert kb["doc_count"] == 0

    # Update KB
    r_upd = client.put(f"/api/kbs/{kb_id}", json={"description": "已更新的测试描述"})
    assert r_upd.status_code == 200
    assert r_upd.json()["description"] == "已更新的测试描述"

    # Create text document
    long_md = (
        "# Kubernetes 集群排障手册\n\n"
        "当 Pod 出现 CrashLoopBackOff 时，首先使用 kubectl describe pod 检查事件与退出码。"
        "如果退出码为 137，说明容器触发了 OOMKilled 内存超限，需要调大 resources.limits.memory。\n\n"
        "## 网络与 DNS 诊断\n\n"
        "如果服务间调用超时，可检查 CoreDNS Pod 状态以及 NetworkPolicy 放行规则，"
        "同时确认 kube-proxy 的 IPVS 转发规则是否同步正常。\n\n"
        "## 存储卷挂载异常\n\n"
        "PVC 长时间处于 Pending 状态通常是因为 StorageClass 未设置默认配置或节点磁盘容量不足。"
    )
    r_txt = client.post(
        f"/api/kbs/{kb_id}/documents/text",
        json={"title": "k8s-troubleshooting", "content": long_md, "file_type": "md"},
    )
    assert r_txt.status_code == 201
    doc1 = r_txt.json()
    assert doc1["filename"] == "k8s-troubleshooting.md"
    assert doc1["chunk_count"] >= 2

    # Upload multipart JSON file + HTML file + CSV file
    json_bytes = b'{"service": "vaultflow-gateway", "port": 8000, "tls": true, "note": "Zero outbound offline mode"}'
    r_up = client.post(
        f"/api/kbs/{kb_id}/documents/upload",
        files={"file": ("gateway_config.json", io.BytesIO(json_bytes), "application/json")},
    )
    assert r_up.status_code == 201
    doc2 = r_up.json()
    assert doc2["file_type"] == "json"
    assert doc2["chunk_count"] >= 1

    html_bytes = "<html><body><h1>告警升级策略</h1><p>P0级故障需在5分钟内通知值班SRE。</p></body></html>".encode("utf-8")
    r_html = client.post(
        f"/api/kbs/{kb_id}/documents/upload",
        files={"file": ("oncall.html", io.BytesIO(html_bytes), "text/html")},
    )
    assert r_html.status_code == 201
    assert r_html.json()["file_type"] == "html"

    csv_bytes = "service,port,owner\nvaultflow-api,8000,platform\nvaultflow-ui,5173,frontend\n".encode("utf-8")
    r_csv = client.post(
        f"/api/kbs/{kb_id}/documents/upload",
        files={"file": ("services.csv", io.BytesIO(csv_bytes), "text/csv")},
    )
    assert r_csv.status_code == 201
    assert r_csv.json()["file_type"] == "csv"

    # List docs & inspect chunks
    docs = client.get(f"/api/kbs/{kb_id}/documents").json()
    assert len(docs) == 4

    chunks = client.get(f"/api/kbs/{kb_id}/documents/{doc1['id']}/chunks").json()
    assert len(chunks) == doc1["chunk_count"]
    assert chunks[0]["chunk_index"] == 0
    assert chunks[0]["token_count"] > 0

    # Test hybrid, vector, and keyword retrieval modes
    for mode in ("hybrid", "vector", "keyword"):
        ret = client.post(
            f"/api/kbs/{kb_id}/retrieve",
            json={"query": "Pod 出现 CrashLoopBackOff 和 OOMKilled 怎么排查？", "top_k": 3, "mode": mode, "alpha": 0.6},
        )
        assert ret.status_code == 200
        payload = ret.json()
        assert payload["mode"] == mode
        assert len(payload["results"]) >= 1
        top = payload["results"][0]
        assert top["filename"] == "k8s-troubleshooting.md"
        assert top["score"] > 0
        assert len(top["highlights"]) >= 1

    # Delete a document and then the KB
    del_doc = client.delete(f"/api/kbs/{kb_id}/documents/{doc2['id']}")
    assert del_doc.status_code == 200
    assert len(client.get(f"/api/kbs/{kb_id}/documents").json()) == 3

    del_kb = client.delete(f"/api/kbs/{kb_id}")
    assert del_kb.status_code == 200
    assert client.get(f"/api/kbs/{kb_id}").status_code == 404


def test_rag_chat_session_and_citations(client: TestClient):
    # Verify seeded chat session exists with messages and balanced Markdown formatting
    sessions = client.get("/api/chat/sessions").json()
    assert len(sessions) >= 1
    seeded_msgs = client.get(f"/api/chat/sessions/{sessions[0]['id']}/messages").json()
    assert len(seeded_msgs) == 2
    assert seeded_msgs[1]["role"] == "assistant"
    assert len(seeded_msgs[1]["citations"]) >= 1
    for line in seeded_msgs[1]["content"].splitlines():
        assert line.count("**") % 2 == 0, f"Unbalanced ** in line: {line}"

    # Create a new chat session and ask a grounded question
    kbs = client.get("/api/kbs").json()
    kb_ids = [k["id"] for k in kbs]

    new_sess = client.post(
        "/api/chat/sessions",
        json={"title": "新对话", "kb_ids": kb_ids},
    )
    assert new_sess.status_code == 201
    sess_id = new_sess.json()["id"]

    turn = client.post(
        f"/api/chat/sessions/{sess_id}/messages",
        json={
            "content": "VaultFlow 支持哪些模型接入方式？Ollama 推荐什么模型？",
            "kb_ids": kb_ids,
            "top_k": 4,
            "mode": "hybrid",
        },
    )
    assert turn.status_code == 200
    data = turn.json()
    assert data["user_message"]["role"] == "user"
    asst = data["assistant_message"]
    assert asst["role"] == "assistant"
    assert asst["provider_used"] == "local_fallback"
    assert "[1]" in asst["content"]
    assert len(asst["citations"]) >= 1
    first_cit = asst["citations"][0]
    assert first_cit["index"] == 1
    assert first_cit["kb_name"]
    assert first_cit["filename"]
    assert first_cit["score"] > 0

    # Delete session
    del_resp = client.delete(f"/api/chat/sessions/{sess_id}")
    assert del_resp.status_code == 200


def test_workflow_crud_and_condition_true_false_branches(client: TestClient):
    # Check seeded workflows
    wfs = client.get("/api/workflows").json()
    assert len(wfs) == 2
    wf_compliance = next(w for w in wfs if "合规审计" in w["name"])
    wf_id = wf_compliance["id"]

    # Run TRUE branch (matching query hits KB -> llm_1 & tpl_pass succeed, tpl_fallback skipped)
    run_true = client.post(
        f"/api/workflows/{wf_id}/run",
        json={"input": "私有化部署架构有哪些核心组件？"},
    )
    assert run_true.status_code == 200
    rt = run_true.json()
    assert rt["status"] == "success"
    step_map_true = {s["node_id"]: s for s in rt["steps"]}
    assert step_map_true["cond_1"]["output"] == "true"
    assert step_map_true["llm_1"]["status"] == "success"
    assert step_map_true["tpl_pass"]["status"] == "success"
    assert step_map_true["tpl_fallback"]["status"] == "skipped"
    assert "合规问答报告" in rt["output"]

    # Run FALSE branch (completely unrelated query misses KB -> tpl_fallback succeeds, llm_1 & tpl_pass skipped)
    run_false = client.post(
        f"/api/workflows/{wf_id}/run",
        json={"input": "zxqvbnm 火星土豆炖蘑菇外星菜谱 998877"},
    )
    assert run_false.status_code == 200
    rf = run_false.json()
    assert rf["status"] == "success"
    step_map_false = {s["node_id"]: s for s in rf["steps"]}
    assert step_map_false["rag_1"]["output"] == ""
    assert step_map_false["cond_1"]["output"] == "false"
    assert step_map_false["llm_1"]["status"] == "skipped"
    assert step_map_false["tpl_pass"]["status"] == "skipped"
    assert step_map_false["tpl_fallback"]["status"] == "success"
    assert "合规拦截兜底提示" in rf["output"]

    # Create custom workflow testing contains/gt_length condition and variable interpolation
    custom_wf = client.post(
        "/api/workflows",
        json={
            "name": "自定义条件路由流",
            "description": "测试 contains 条件与 variables 模板插值",
            "nodes": [
                {"id": "t1", "type": "trigger", "label": "输入", "position": {"x": 50, "y": 100}, "config": {}},
                {
                    "id": "c1",
                    "type": "condition",
                    "label": "包含紧急关键词",
                    "position": {"x": 280, "y": 100},
                    "config": {"expression": "{{input}}", "operator": "contains", "value": "URGENT"},
                },
                {
                    "id": "p_true",
                    "type": "template",
                    "label": "高优输出",
                    "position": {"x": 520, "y": 40},
                    "config": {"template": "[P0-{{variables.owner}}] {{input}}"},
                },
                {
                    "id": "p_false",
                    "type": "template",
                    "label": "常规输出",
                    "position": {"x": 520, "y": 180},
                    "config": {"template": "[NORMAL] {{input}}"},
                },
            ],
            "edges": [
                {"id": "e1", "source": "t1", "target": "c1", "source_handle": "default"},
                {"id": "e2", "source": "c1", "target": "p_true", "source_handle": "true"},
                {"id": "e3", "source": "c1", "target": "p_false", "source_handle": "false"},
            ],
        },
    )
    assert custom_wf.status_code == 201
    cwf_id = custom_wf.json()["id"]

    # Update workflow name
    upd = client.put(f"/api/workflows/{cwf_id}", json={"name": "自定义条件路由流-v2"})
    assert upd.status_code == 200
    assert upd.json()["name"] == "自定义条件路由流-v2"

    # Run custom workflow (true)
    r_yes = client.post(
        f"/api/workflows/{cwf_id}/run",
        json={"input": "URGENT database disk full", "variables": {"owner": "SRE"}},
    )
    assert r_yes.status_code == 200
    assert r_yes.json()["output"] == "[P0-SRE] URGENT database disk full"

    # Run custom workflow (false)
    r_no = client.post(
        f"/api/workflows/{cwf_id}/run",
        json={"input": "routine weekly report"},
    )
    assert r_no.status_code == 200
    assert r_no.json()["output"] == "[NORMAL] routine weekly report"

    # Verify run history endpoints (/api/workflows/{wf_id}/runs, /api/runs, /api/runs/{run_id})
    wf_runs = client.get(f"/api/workflows/{cwf_id}/runs").json()
    assert len(wf_runs) == 2

    all_runs = client.get("/api/runs").json()
    assert len(all_runs) >= 5

    single_run = client.get(f"/api/runs/{r_yes.json()['id']}")
    assert single_run.status_code == 200
    assert single_run.json()["id"] == r_yes.json()["id"]

    # Delete custom workflow
    assert client.delete(f"/api/workflows/{cwf_id}").status_code == 200
    assert client.get(f"/api/workflows/{cwf_id}").status_code == 404


def test_workflow_http_request_safe_error_capture(client: TestClient):
    wf = client.post(
        "/api/workflows",
        json={
            "name": "Webhook 异常捕获流",
            "description": "验证不可达 HTTP 端点不会导致服务崩溃",
            "nodes": [
                {"id": "t1", "type": "trigger", "label": "输入", "position": {"x": 40, "y": 100}, "config": {}},
                {
                    "id": "h1",
                    "type": "http_request",
                    "label": "推送 Webhook",
                    "position": {"x": 300, "y": 100},
                    "config": {
                        "method": "POST",
                        "url": "http://127.0.0.1:1/unreachable-webhook",
                        "headers_json": "{\"Content-Type\": \"application/json\"}",
                        "body_template": "{\"msg\": \"{{input}}\"}",
                        "timeout_sec": 1,
                    },
                },
            ],
            "edges": [
                {"id": "e1", "source": "t1", "target": "h1", "source_handle": "default"},
            ],
        },
    )
    assert wf.status_code == 201
    wf_id = wf.json()["id"]

    run_res = client.post(f"/api/workflows/{wf_id}/run", json={"input": "hello webhook"})
    assert run_res.status_code == 200
    data = run_res.json()
    assert data["status"] == "error"
    step_h1 = next(s for s in data["steps"] if s["node_id"] == "h1")
    assert step_h1["status"] == "error"
    assert "SSRF" in (step_h1["error"] or "")


def test_ssrf_blocking_headers_validation_and_json_body_escaping(client: TestClient):
    from app.workflow_engine import _render_json_ast, _validate_http_url

    # SSRF checks
    for blocked_url in (
        "http://127.0.0.1:8000/api/health",
        "http://169.254.169.254/latest/meta-data/",
        "http://localhost:8000/api/settings",
        "file:///etc/passwd",
    ):
        with pytest.raises(ValueError):
            _validate_http_url(blocked_url)

    # Multi-line + quoted Markdown payload stays 100% valid JSON after AST interpolation
    tpl = {"msg_type": "text", "content": {"text": "{{tpl_1.output}}"}}
    rendered = _render_json_ast(
        tpl,
        {"nodes": {"tpl_1": {"output": 'Line 1 "quoted"\nLine 2 \\ backslash'}}},
    )
    assert rendered["content"]["text"] == 'Line 1 "quoted"\nLine 2 \\ backslash'

    # Invalid headers_json fails the step loudly instead of silently dropping headers
    wf = client.post(
        "/api/workflows",
        json={
            "name": "无效请求头测试",
            "nodes": [
                {"id": "t1", "type": "trigger", "label": "输入", "position": {"x": 40, "y": 80}, "config": {}},
                {
                    "id": "h1",
                    "type": "http_request",
                    "label": "HTTP",
                    "position": {"x": 280, "y": 80},
                    "config": {
                        "method": "POST",
                        "url": "https://93.184.216.34/webhook",
                        "headers_json": "{not valid json",
                        "timeout_sec": "",
                    },
                },
            ],
            "edges": [{"id": "e1", "source": "t1", "target": "h1", "source_handle": "default"}],
        },
    ).json()
    res = client.post(f"/api/workflows/{wf['id']}/run", json={"input": "test"}).json()
    assert res["status"] == "error"
    assert "headers_json" in (res["steps"][1]["error"] or "")


def test_upload_validation_corrupt_pdf_long_cjk_name_and_overlap_zero(
    client: TestClient, tmp_path: Path
):
    from app.rag import chunk_text

    # Whitespace-only KB name rejected
    assert client.post("/api/kbs", json={"name": "   "}).status_code == 422

    # chunk_overlap >= chunk_size rejected on KB create & update
    assert (
        client.post("/api/kbs", json={"name": "BadKB", "chunk_size": 200, "chunk_overlap": 200}).status_code
        == 422
    )

    kb = client.post(
        "/api/kbs",
        json={"name": "边界测试库", "chunk_size": 150, "chunk_overlap": 0},
    ).json()
    kb_id = kb["id"]
    assert kb["chunk_overlap"] == 0
    assert client.put(f"/api/kbs/{kb_id}", json={"chunk_overlap": 150}).status_code == 400

    # Unsupported extension rejected with 400
    r_bin = client.post(
        f"/api/kbs/{kb_id}/documents/upload",
        files={"file": ("malware.png", io.BytesIO(b"\x89PNG\r\n\x1a\n"), "image/png")},
    )
    assert r_bin.status_code == 400

    # Text endpoint rejects file_type="pdf"
    r_bad_txt = client.post(
        f"/api/kbs/{kb_id}/documents/text",
        json={"title": "fake", "content": "hello", "file_type": "pdf"},
    )
    assert r_bad_txt.status_code == 422

    # Corrupt PDF returns 400 (not 500) and leaks zero files in uploads dir
    upload_dir = tmp_path / "uploads"
    before_files = set(upload_dir.iterdir())
    r_pdf = client.post(
        f"/api/kbs/{kb_id}/documents/upload",
        files={"file": ("broken.pdf", io.BytesIO(b"%PDF-1.4 corrupted garbage"), "application/pdf")},
    )
    assert r_pdf.status_code == 400
    assert set(upload_dir.iterdir()) == before_files

    # Long >90-char Chinese filename succeeds without ENAMETOOLONG
    long_cjk_name = ("企业内部架构规范与安全合规手册" * 8) + ".md"
    r_long = client.post(
        f"/api/kbs/{kb_id}/documents/upload",
        files={"file": (long_cjk_name, io.BytesIO("exit code 137 resources.limits.memory".encode("utf-8")), "text/markdown")},
    )
    assert r_long.status_code == 201

    # Single-term exact number ("137") and dotted identifier subtoken ("memory") both hit in hybrid mode
    for q in ("137", "memory"):
        ret = client.post(
            f"/api/kbs/{kb_id}/retrieve",
            json={"query": q, "top_k": 3, "mode": "hybrid"},
        )
        assert ret.status_code == 200
        assert len(ret.json()["results"]) >= 1, f"Expected hybrid hit for query={q}"

    # chunk_overlap=0 is honored (chunks do not repeat tail characters)
    r_no_overlap = client.post(
        f"/api/kbs/{kb_id}/documents/text",
        json={"title": "no-overlap", "content": ("第一段内容测试。" * 25) + "\n\n" + ("第二段独立内容。" * 25), "file_type": "md"},
    )
    assert r_no_overlap.status_code == 201
    chks = client.get(f"/api/kbs/{kb_id}/documents/{r_no_overlap.json()['id']}/chunks").json()
    assert len(chks) >= 2
    assert "第一段内容测试" not in chks[-1]["content"]

    # Hard-sliced long text with overlap > 0 preserves overlap on intermediate chunks
    sliced = chunk_text("A" * 300 + "B" * 300 + "C" * 300, chunk_size=300, chunk_overlap=50)
    assert len(sliced) >= 3
    assert "A" in sliced[1]["content"] and "B" in sliced[1]["content"]


def test_empty_kb_chat_honest_reply_and_auto_title(client: TestClient):
    # Create an empty KB
    empty_kb = client.post("/api/kbs", json={"name": "空白知识库"}).json()

    # Create session with frontend's default title "新建 RAG 对话" and verify auto-titling
    sess = client.post(
        "/api/chat/sessions",
        json={"title": "新建 RAG 对话", "kb_ids": [empty_kb["id"]]},
    ).json()
    turn = client.post(
        f"/api/chat/sessions/{sess['id']}/messages",
        json={"content": "安全合规审计风险如何处理？", "kb_ids": [empty_kb["id"]]},
    )
    assert turn.status_code == 200
    asst = turn.json()["assistant_message"]
    assert asst["citations"] == []
    assert "未检索到相关知识库依据" in asst["content"]
    assert "合规状态" not in asst["content"]

    # Confirm session title was auto-updated from "新建 RAG 对话"
    sessions = client.get("/api/chat/sessions").json()
    updated = next(s for s in sessions if s["id"] == sess["id"])
    assert updated["title"].startswith("安全合规审计风险")


def test_workflow_dag_cycle_rejection_missing_kb_and_clean_seeded_output(client: TestClient):
    from app.providers import _ollama_model_installed

    # Ollama exact model tag matching
    assert _ollama_model_installed("qwen2.5:7b", ["qwen2.5:7b", "nomic-embed-text:latest"]) is True
    assert _ollama_model_installed("qwen2.5:7b", ["qwen2.5:14b"]) is False
    assert _ollama_model_installed("nomic-embed-text", ["nomic-embed-text:latest"]) is True

    # Seeded compliance workflow run output should not have raw markdown headings inside 「...」
    runs = client.get("/api/runs").json()
    assert len(runs) >= 1
    assert "# 企业级" not in runs[0]["output"].split("\n")[0]
    assert "针对「私有化部署架构" in runs[0]["output"]

    # Cyclic workflow rejected on POST with 400
    r_cycle = client.post(
        "/api/workflows",
        json={
            "name": "环路工作流",
            "nodes": [
                {"id": "a", "type": "template", "label": "A", "position": {"x": 0, "y": 0}, "config": {}},
                {"id": "b", "type": "template", "label": "B", "position": {"x": 200, "y": 0}, "config": {}},
            ],
            "edges": [
                {"id": "e1", "source": "a", "target": "b", "source_handle": "default"},
                {"id": "e2", "source": "b", "target": "a", "source_handle": "default"},
            ],
        },
    )
    assert r_cycle.status_code == 400
    assert "循环依赖" in r_cycle.json()["detail"]

    # Self-loop rejected on POST with 400
    r_self = client.post(
        "/api/workflows",
        json={
            "name": "自环工作流",
            "nodes": [
                {"id": "a", "type": "template", "label": "A", "position": {"x": 0, "y": 0}, "config": {}},
            ],
            "edges": [
                {"id": "e1", "source": "a", "target": "a", "source_handle": "default"},
            ],
        },
    )
    assert r_self.status_code == 400

    # Missing KB in rag_retrieve produces step error & upstream-failure skip label downstream
    wf_missing = client.post(
        "/api/workflows",
        json={
            "name": "缺失知识库测试",
            "nodes": [
                {"id": "t1", "type": "trigger", "label": "输入", "position": {"x": 0, "y": 0}, "config": {}},
                {
                    "id": "r1",
                    "type": "rag_retrieve",
                    "label": "检索",
                    "position": {"x": 200, "y": 0},
                    "config": {"kb_id": "kb_deleted_nonexistent", "alpha": "", "top_k": ""},
                },
                {
                    "id": "tpl1",
                    "type": "template",
                    "label": "输出",
                    "position": {"x": 400, "y": 0},
                    "config": {"template": "{{r1.output}}"},
                },
            ],
            "edges": [
                {"id": "e1", "source": "t1", "target": "r1", "source_handle": "default"},
                {"id": "e2", "source": "r1", "target": "tpl1", "source_handle": "default"},
            ],
        },
    ).json()
    run_m = client.post(f"/api/workflows/{wf_missing['id']}/run", json={"input": "hello"}).json()
    assert run_m["status"] == "error"
    step_map = {s["node_id"]: s for s in run_m["steps"]}
    assert step_map["r1"]["status"] == "error"
    assert "不存在或已被删除" in (step_map["r1"]["error"] or "")
    assert step_map["tpl1"]["status"] == "skipped"
    assert "上游节点执行失败" in step_map["tpl1"]["input_preview"]


