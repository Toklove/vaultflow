import type {
  ChatMessage,
  ChatSession,
  ChunkItem,
  DocumentItem,
  HealthResponse,
  KnowledgeBase,
  ProviderTestResult,
  RetrievalMode,
  RetrievalResponse,
  SendChatMessageResponse,
  Settings,
  SettingsUpdatePayload,
  WorkflowDetail,
  WorkflowEdge,
  WorkflowNode,
  WorkflowRun,
  WorkflowSummary,
} from '../types/api';

const API_BASE = '/api';

export class ApiError extends Error {
  status: number;
  detail?: unknown;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const headers: Record<string, string> = {};
  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }
  if (init?.headers) {
    Object.assign(headers, init.headers);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    let detail: unknown;
    try {
      const data = await res.json();
      detail = data;
      if (typeof data?.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        const parts = data.detail
          .map((item: unknown) => {
            if (typeof item === 'string') return item;
            if (item && typeof item === 'object') {
              const rec = item as { loc?: unknown; msg?: unknown };
              const locParts = Array.isArray(rec.loc)
                ? rec.loc.filter((seg) => !['body', 'query', 'path'].includes(String(seg)))
                : [];
              const loc = locParts.join('.');
              const msg = typeof rec.msg === 'string' ? rec.msg : '';
              if (loc && msg) return `${loc}: ${msg}`;
              if (msg) return msg;
            }
            return '';
          })
          .filter(Boolean);
        if (parts.length > 0) {
          message = parts.join('；');
        }
      } else if (typeof data?.message === 'string') {
        message = data.message;
      }
    } catch {
      const text = await res.text().catch(() => '');
      if (text) message = text;
    }
    throw new ApiError(message, res.status, detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

export const api = {
  // System & Health
  getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/health');
  },

  // Settings
  getSettings(): Promise<Settings> {
    return request<Settings>('/settings');
  },

  updateSettings(payload: SettingsUpdatePayload): Promise<Settings> {
    return request<Settings>('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  testProvider(target: 'llm' | 'embedding'): Promise<ProviderTestResult> {
    return request<ProviderTestResult>('/settings/test', {
      method: 'POST',
      body: JSON.stringify({ target }),
    });
  },

  // Knowledge Bases
  listKbs(): Promise<KnowledgeBase[]> {
    return request<KnowledgeBase[]>('/kbs');
  },

  getKb(kbId: string): Promise<KnowledgeBase> {
    return request<KnowledgeBase>(`/kbs/${encodeURIComponent(kbId)}`);
  },

  createKb(payload: {
    name: string;
    description?: string;
    chunk_size?: number;
    chunk_overlap?: number;
  }): Promise<KnowledgeBase> {
    return request<KnowledgeBase>('/kbs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateKb(
    kbId: string,
    payload: {
      name?: string;
      description?: string;
      chunk_size?: number;
      chunk_overlap?: number;
    },
  ): Promise<KnowledgeBase> {
    return request<KnowledgeBase>(`/kbs/${encodeURIComponent(kbId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteKb(kbId: string): Promise<{ ok?: boolean; deleted?: boolean }> {
    return request<{ ok?: boolean; deleted?: boolean }>(`/kbs/${encodeURIComponent(kbId)}`, {
      method: 'DELETE',
    });
  },

  // Documents & Chunks
  listDocuments(kbId: string): Promise<DocumentItem[]> {
    return request<DocumentItem[]>(`/kbs/${encodeURIComponent(kbId)}/documents`);
  },

  uploadDocument(kbId: string, file: File): Promise<DocumentItem> {
    const formData = new FormData();
    formData.append('file', file);
    return request<DocumentItem>(`/kbs/${encodeURIComponent(kbId)}/documents/upload`, {
      method: 'POST',
      body: formData,
    });
  },

  createTextDocument(
    kbId: string,
    payload: { title: string; content: string; file_type?: string },
  ): Promise<DocumentItem> {
    return request<DocumentItem>(`/kbs/${encodeURIComponent(kbId)}/documents/text`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  listChunks(kbId: string, docId: string): Promise<ChunkItem[]> {
    return request<ChunkItem[]>(
      `/kbs/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(docId)}/chunks`,
    );
  },

  deleteDocument(kbId: string, docId: string): Promise<{ ok?: boolean; deleted?: boolean }> {
    return request<{ ok?: boolean; deleted?: boolean }>(
      `/kbs/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(docId)}`,
      { method: 'DELETE' },
    );
  },

  retrieveKb(
    kbId: string,
    payload: {
      query: string;
      top_k?: number;
      mode?: RetrievalMode | string;
      alpha?: number;
    },
  ): Promise<RetrievalResponse> {
    return request<RetrievalResponse>(`/kbs/${encodeURIComponent(kbId)}/retrieve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // RAG Chat
  listChatSessions(): Promise<ChatSession[]> {
    return request<ChatSession[]>('/chat/sessions');
  },

  createChatSession(payload: { title?: string; kb_ids?: string[] } = {}): Promise<ChatSession> {
    return request<ChatSession>('/chat/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteChatSession(sessionId: string): Promise<{ ok?: boolean; deleted?: boolean }> {
    return request<{ ok?: boolean; deleted?: boolean }>(
      `/chat/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    );
  },

  listChatMessages(sessionId: string): Promise<ChatMessage[]> {
    return request<ChatMessage[]>(`/chat/sessions/${encodeURIComponent(sessionId)}/messages`);
  },

  sendChatMessage(
    sessionId: string,
    payload: {
      content: string;
      kb_ids?: string[];
      top_k?: number;
      mode?: RetrievalMode | string;
      temperature?: number;
    },
  ): Promise<SendChatMessageResponse> {
    return request<SendChatMessageResponse>(
      `/chat/sessions/${encodeURIComponent(sessionId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  // Workflows & Runs
  listWorkflows(): Promise<WorkflowSummary[]> {
    return request<WorkflowSummary[]>('/workflows');
  },

  createWorkflow(payload: {
    name: string;
    description?: string;
    nodes?: WorkflowNode[];
    edges?: WorkflowEdge[];
  }): Promise<WorkflowDetail> {
    return request<WorkflowDetail>('/workflows', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getWorkflow(wfId: string): Promise<WorkflowDetail> {
    return request<WorkflowDetail>(`/workflows/${encodeURIComponent(wfId)}`);
  },

  updateWorkflow(
    wfId: string,
    payload: {
      name?: string;
      description?: string;
      nodes?: WorkflowNode[];
      edges?: WorkflowEdge[];
    },
  ): Promise<WorkflowDetail> {
    return request<WorkflowDetail>(`/workflows/${encodeURIComponent(wfId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteWorkflow(wfId: string): Promise<{ ok?: boolean; deleted?: boolean }> {
    return request<{ ok?: boolean; deleted?: boolean }>(
      `/workflows/${encodeURIComponent(wfId)}`,
      { method: 'DELETE' },
    );
  },

  runWorkflow(
    wfId: string,
    payload: { input: string; variables?: Record<string, any> },
  ): Promise<WorkflowRun> {
    return request<WorkflowRun>(`/workflows/${encodeURIComponent(wfId)}/run`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  listWorkflowRuns(wfId: string): Promise<WorkflowRun[]> {
    return request<WorkflowRun[]>(`/workflows/${encodeURIComponent(wfId)}/runs`);
  },

  listAllRuns(): Promise<WorkflowRun[]> {
    return request<WorkflowRun[]>('/runs');
  },

  getRun(runId: string): Promise<WorkflowRun> {
    return request<WorkflowRun>(`/runs/${encodeURIComponent(runId)}`);
  },
};
