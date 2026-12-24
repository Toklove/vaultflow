export type LLMProvider = 'local_fallback' | 'openai' | 'ollama';
export type EmbeddingProvider = 'local_tfidf' | 'openai' | 'ollama';
export type RetrievalMode = 'hybrid' | 'vector' | 'keyword';

export interface HealthResponse {
  status: string;
  version: string;
  db: string;
  counts: {
    knowledge_bases: number;
    documents: number;
    chunks: number;
    workflows: number;
    runs: number;
  };
}

export interface Settings {
  llm_provider: LLMProvider;
  openai_base_url: string;
  openai_api_key: string;
  openai_api_key_set?: boolean;
  openai_model: string;
  openai_embedding_model: string;
  ollama_base_url: string;
  ollama_model: string;
  ollama_embedding_model: string;
  embedding_provider: EmbeddingProvider;
  chunk_size: number;
  chunk_overlap: number;
  top_k: number;
  hybrid_alpha: number;
}

export type SettingsUpdatePayload = Partial<Settings> & {
  clear_openai_api_key?: boolean;
};

export interface ProviderTestResult {
  ok: boolean;
  provider: string;
  model: string;
  latency_ms: number;
  message: string;
}

export interface KnowledgeBase {
  id: string;
  name: string;
  description: string;
  chunk_size: number;
  chunk_overlap: number;
  doc_count: number;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface DocumentItem {
  id: string;
  kb_id: string;
  filename: string;
  file_type: string;
  size_bytes: number;
  chunk_count: number;
  status: string;
  content_preview: string;
  created_at: string;
}

export interface ChunkItem {
  id: string;
  doc_id: string;
  kb_id: string;
  chunk_index: number;
  content: string;
  token_count: number;
  metadata: Record<string, any>;
}

export interface RetrievalResultItem {
  chunk_id: string;
  doc_id: string;
  filename: string;
  chunk_index: number;
  content: string;
  score: number;
  vector_score: number;
  keyword_score: number;
  highlights: string[];
}

export interface RetrievalResponse {
  query: string;
  mode: string;
  latency_ms: number;
  results: RetrievalResultItem[];
}

export interface Citation {
  index: number;
  chunk_id: string;
  doc_id: string;
  kb_id: string;
  kb_name: string;
  filename: string;
  chunk_index: number;
  content: string;
  score: number;
}

export interface ChatSession {
  id: string;
  title: string;
  kb_ids: string[];
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  provider_used?: string;
  latency_ms?: number;
  created_at: string;
}

export interface SendChatMessageResponse {
  user_message: ChatMessage;
  assistant_message: ChatMessage;
}

export type WorkflowNodeType =
  | 'trigger'
  | 'rag_retrieve'
  | 'llm'
  | 'condition'
  | 'http_request'
  | 'template';

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label: string;
  position: { x: number; y: number };
  config: Record<string, any>;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  source_handle?: 'default' | 'true' | 'false';
  label?: string;
}

export interface WorkflowSummary {
  id: string;
  name: string;
  description: string;
  node_count: number;
  edge_count: number;
  last_run_status?: string;
  last_run_at?: string;
  created_at: string;
  updated_at: string;
}

export interface WorkflowDetail {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  created_at: string;
  updated_at: string;
}

export interface WorkflowStepResult {
  node_id: string;
  node_type: WorkflowNodeType | string;
  node_label: string;
  status: 'success' | 'skipped' | 'error';
  input_preview: string;
  output: string;
  duration_ms: number;
  error?: string;
}

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  workflow_name?: string;
  status: 'success' | 'error';
  input: string;
  output: string;
  duration_ms: number;
  created_at: string;
  steps: WorkflowStepResult[];
}
