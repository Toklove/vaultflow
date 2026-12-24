from __future__ import annotations

from typing import Annotated, Any, Literal
from pydantic import BaseModel, Field, StringConstraints, model_validator

NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
KBNameStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
DocTitleStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
WorkflowNameStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=140)]


# ---------- Health ----------

class HealthCounts(BaseModel):
    knowledge_bases: int
    documents: int
    chunks: int
    workflows: int
    runs: int


class HealthResponse(BaseModel):
    status: str = "ok"
    version: str = "1.0.0"
    db: str = "sqlite"
    counts: HealthCounts


# ---------- Settings ----------

LLMProviderType = Literal["local_fallback", "openai", "ollama"]
EmbeddingProviderType = Literal["local_tfidf", "openai", "ollama"]
RetrievalModeType = Literal["hybrid", "vector", "keyword"]
TextFileType = Literal["md", "txt", "json", "csv", "html"]


class SettingsResponse(BaseModel):
    llm_provider: LLMProviderType = "local_fallback"
    openai_base_url: str = "https://api.openai.com/v1"
    openai_api_key: str = ""
    openai_api_key_set: bool = False
    openai_model: str = "gpt-4o-mini"
    openai_embedding_model: str = "text-embedding-3-small"
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen2.5:7b"
    ollama_embedding_model: str = "nomic-embed-text"
    embedding_provider: EmbeddingProviderType = "local_tfidf"
    chunk_size: int = Field(default=500, ge=100, le=4000)
    chunk_overlap: int = Field(default=80, ge=0, le=1000)
    top_k: int = Field(default=5, ge=1, le=20)
    hybrid_alpha: float = Field(default=0.6, ge=0.0, le=1.0)


class SettingsUpdateRequest(BaseModel):
    llm_provider: LLMProviderType | None = None
    openai_base_url: str | None = None
    openai_api_key: str | None = None
    clear_openai_api_key: bool = False
    openai_model: str | None = None
    openai_embedding_model: str | None = None
    ollama_base_url: str | None = None
    ollama_model: str | None = None
    ollama_embedding_model: str | None = None
    embedding_provider: EmbeddingProviderType | None = None
    chunk_size: int | None = Field(default=None, ge=100, le=4000)
    chunk_overlap: int | None = Field(default=None, ge=0, le=1000)
    top_k: int | None = Field(default=None, ge=1, le=20)
    hybrid_alpha: float | None = Field(default=None, ge=0.0, le=1.0)

    @model_validator(mode="after")
    def validate_chunk_bounds(self) -> "SettingsUpdateRequest":
        if (
            self.chunk_size is not None
            and self.chunk_overlap is not None
            and self.chunk_overlap >= self.chunk_size
        ):
            raise ValueError("chunk_overlap 必须小于 chunk_size")
        return self


class ProviderTestRequest(BaseModel):
    target: Literal["llm", "embedding"]
    overrides: SettingsUpdateRequest | None = None


class ProviderTestResult(BaseModel):
    ok: bool
    provider: str
    model: str
    latency_ms: int
    message: str


# ---------- Knowledge Base & Documents ----------

class KnowledgeBaseCreate(BaseModel):
    name: KBNameStr
    description: str = ""
    chunk_size: int = Field(default=500, ge=100, le=4000)
    chunk_overlap: int = Field(default=80, ge=0, le=1000)

    @model_validator(mode="after")
    def validate_chunk_bounds(self) -> "KnowledgeBaseCreate":
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap 必须小于 chunk_size")
        return self


class KnowledgeBaseUpdate(BaseModel):
    name: KBNameStr | None = None
    description: str | None = None
    chunk_size: int | None = Field(default=None, ge=100, le=4000)
    chunk_overlap: int | None = Field(default=None, ge=0, le=1000)

    @model_validator(mode="after")
    def validate_chunk_bounds(self) -> "KnowledgeBaseUpdate":
        if (
            self.chunk_size is not None
            and self.chunk_overlap is not None
            and self.chunk_overlap >= self.chunk_size
        ):
            raise ValueError("chunk_overlap 必须小于 chunk_size")
        return self


class KnowledgeBaseItem(BaseModel):
    id: str
    name: str
    description: str
    chunk_size: int
    chunk_overlap: int
    doc_count: int = 0
    chunk_count: int = 0
    created_at: str
    updated_at: str


class TextDocumentCreate(BaseModel):
    title: DocTitleStr
    content: NonEmptyStr = Field(..., max_length=20_000_000)
    file_type: TextFileType = "md"


class DocumentItem(BaseModel):
    id: str
    kb_id: str
    filename: str
    file_type: str
    size_bytes: int
    chunk_count: int
    status: str
    content_preview: str
    created_at: str


class ChunkItem(BaseModel):
    id: str
    doc_id: str
    kb_id: str
    chunk_index: int
    content: str
    token_count: int
    metadata: dict[str, Any] = Field(default_factory=dict)


class RetrievalRequest(BaseModel):
    query: NonEmptyStr
    top_k: int | None = Field(default=None, ge=1, le=20)
    mode: RetrievalModeType = "hybrid"
    alpha: float | None = Field(default=None, ge=0.0, le=1.0)


class RetrievalResultItem(BaseModel):
    chunk_id: str
    doc_id: str
    filename: str
    chunk_index: int
    content: str
    score: float
    vector_score: float
    keyword_score: float
    highlights: list[str] = Field(default_factory=list)


class RetrievalResponse(BaseModel):
    query: str
    mode: str
    latency_ms: int
    results: list[RetrievalResultItem]


# ---------- Chat ----------

class Citation(BaseModel):
    index: int
    chunk_id: str
    doc_id: str
    kb_id: str
    kb_name: str
    filename: str
    chunk_index: int
    content: str
    score: float


class ChatSessionCreate(BaseModel):
    title: str = "新对话"
    kb_ids: list[str] = Field(default_factory=list)


class ChatSessionItem(BaseModel):
    id: str
    title: str
    kb_ids: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
    message_count: int = 0


class ChatMessageCreate(BaseModel):
    content: NonEmptyStr
    kb_ids: list[str] | None = None
    top_k: int | None = Field(default=None, ge=1, le=20)
    mode: RetrievalModeType = "hybrid"
    temperature: float = Field(default=0.3, ge=0.0, le=2.0)


class ChatMessageItem(BaseModel):
    id: str
    session_id: str
    role: Literal["user", "assistant"]
    content: str
    citations: list[Citation] = Field(default_factory=list)
    provider_used: str | None = None
    latency_ms: int | None = None
    created_at: str


class ChatTurnResponse(BaseModel):
    user_message: ChatMessageItem
    assistant_message: ChatMessageItem


# ---------- Workflows ----------

WorkflowNodeType = Literal[
    "trigger",
    "rag_retrieve",
    "llm",
    "condition",
    "http_request",
    "template",
]


class NodePosition(BaseModel):
    x: float
    y: float


class WorkflowNode(BaseModel):
    id: NonEmptyStr
    type: WorkflowNodeType
    label: NonEmptyStr
    position: NodePosition
    config: dict[str, Any] = Field(default_factory=dict)


class WorkflowEdge(BaseModel):
    id: NonEmptyStr
    source: NonEmptyStr
    target: NonEmptyStr
    source_handle: Literal["default", "true", "false"] = "default"
    label: str | None = None


class WorkflowCreate(BaseModel):
    name: WorkflowNameStr
    description: str = ""
    nodes: list[WorkflowNode] = Field(default_factory=list)
    edges: list[WorkflowEdge] = Field(default_factory=list)


class WorkflowUpdate(BaseModel):
    name: WorkflowNameStr | None = None
    description: str | None = None
    nodes: list[WorkflowNode] | None = None
    edges: list[WorkflowEdge] | None = None


class WorkflowSummary(BaseModel):
    id: str
    name: str
    description: str
    node_count: int
    edge_count: int
    last_run_status: str | None = None
    last_run_at: str | None = None
    created_at: str
    updated_at: str


class WorkflowDetail(BaseModel):
    id: str
    name: str
    description: str
    nodes: list[WorkflowNode]
    edges: list[WorkflowEdge]
    created_at: str
    updated_at: str


class WorkflowRunRequest(BaseModel):
    input: str = ""
    variables: dict[str, Any] = Field(default_factory=dict)


class WorkflowStepResult(BaseModel):
    node_id: str
    node_type: str
    node_label: str
    status: Literal["success", "skipped", "error"]
    input_preview: str
    output: str
    duration_ms: int
    error: str | None = None


class WorkflowRunResponse(BaseModel):
    id: str
    workflow_id: str
    workflow_name: str | None = None
    status: Literal["success", "error"]
    input: str
    output: str
    duration_ms: int
    created_at: str
    steps: list[WorkflowStepResult]
