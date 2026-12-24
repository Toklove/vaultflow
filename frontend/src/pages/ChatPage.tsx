import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  Database,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { ChatMessage, ChatSession, Citation, KnowledgeBase } from '../types/api';
import { CitationDrawer } from '../components/rag/CitationDrawer';
import { MarkdownView } from '../components/rag/MarkdownView';

type RetrievalMode = 'hybrid' | 'vector' | 'keyword';

const STARTER_QUESTIONS = [
  {
    title: '私有化部署架构有哪些核心组件？',
    hint: '查询部署拓扑、本地存储与安全隔离设计',
  },
  {
    title: 'RAG 混合检索如何调优？',
    hint: '了解向量 + BM25 权重、分块大小与 Top-K 最佳实践',
  },
  {
    title: 'VaultFlow 支持哪些模型接入方式？',
    hint: '对比离线内置引擎、本地 Ollama 与 OpenAI 兼容接口',
  },
];

const MODE_LABELS: Record<RetrievalMode, string> = {
  hybrid: '混合检索',
  vector: '向量语义',
  keyword: 'BM25 关键词',
};

function formatTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function formatSessionDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

function ProviderBadge({ provider }: { provider?: string }) {
  if (!provider) return null;
  const norm = provider.toLowerCase();
  if (norm === 'openai') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
        <Cpu className="h-3 w-3" />
        openai
      </span>
    );
  }
  if (norm === 'ollama') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
        <Cpu className="h-3 w-3" />
        ollama
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-2 py-0.5 font-mono text-[10px] text-indigo-300">
      <Cpu className="h-3 w-3" />
      {provider}
    </span>
  );
}

export function ChatPage() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>([]);
  const [mode, setMode] = useState<RetrievalMode>('hybrid');
  const [topK, setTopK] = useState<number>(5);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Citation drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerCitations, setDrawerCitations] = useState<Citation[]>([]);
  const [activeCitationIndex, setActiveCitationIndex] = useState<number | null>(null);

  // Collapsible citation bars per message id (expanded by default)
  const [collapsedCitations, setCollapsedCitations] = useState<Record<string, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const activeSessionIdRef = useRef<string | null>(null);
  const skipNextFetchSessionIdRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  // Initial load: sessions + KBs
  const loadInitial = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const [sessionList, kbList] = await Promise.all([
        api.listChatSessions(),
        api.listKbs(),
      ]);
      setSessions(sessionList);
      setKbs(kbList);

      const validKbIdSet = new Set(kbList.map((k) => k.id));

      if (sessionList.length > 0) {
        const first = sessionList[0];
        activeSessionIdRef.current = first.id;
        setActiveSessionId(first.id);
        const filteredKbIds = (first.kb_ids || []).filter((id) => validKbIdSet.has(id));
        setSelectedKbIds(
          filteredKbIds.length > 0
            ? filteredKbIds
            : first.kb_ids && first.kb_ids.length > 0
              ? []
              : kbList.map((k) => k.id),
        );
      } else {
        setSelectedKbIds(kbList.map((k) => k.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载对话与知识库失败');
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Load messages when activeSessionId changes
  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }

    if (skipNextFetchSessionIdRef.current === activeSessionId) {
      skipNextFetchSessionIdRef.current = null;
      return;
    }

    let cancelled = false;
    setLoadingMessages(true);
    setError(null);
    setDrawerOpen(false);

    void api
      .listChatMessages(activeSessionId)
      .then((list) => {
        if (!cancelled) {
          setMessages(list);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '加载对话历史失败');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeSessionId]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  const handleSelectSession = (session: ChatSession) => {
    activeSessionIdRef.current = session.id;
    setActiveSessionId(session.id);
    if (session.kb_ids && session.kb_ids.length > 0) {
      const validKbIdSet = new Set(kbs.map((k) => k.id));
      setSelectedKbIds(session.kb_ids.filter((id) => validKbIdSet.has(id)));
    }
  };

  const handleCreateSession = async () => {
    setError(null);
    try {
      const validKbIdSet = new Set(kbs.map((k) => k.id));
      const cleanSelected = selectedKbIds.filter((id) => validKbIdSet.has(id));
      const defaultKbIds =
        cleanSelected.length > 0 ? cleanSelected : kbs.map((k) => k.id);
      const created = await api.createChatSession({
        title: '新对话',
        kb_ids: defaultKbIds,
      });
      skipNextFetchSessionIdRef.current = created.id;
      activeSessionIdRef.current = created.id;
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setMessages([]);
      setDrawerOpen(false);
      textareaRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建对话失败');
    }
  };

  const handleDeleteSession = async (
    e: React.MouseEvent,
    sessionId: string,
  ) => {
    e.stopPropagation();
    setError(null);
    try {
      await api.deleteChatSession(sessionId);
      const remaining = sessions.filter((s) => s.id !== sessionId);
      setSessions(remaining);
      if (activeSessionId === sessionId) {
        const nextSession = remaining.length > 0 ? remaining[0] : null;
        activeSessionIdRef.current = nextSession ? nextSession.id : null;
        setActiveSessionId(nextSession ? nextSession.id : null);
        setDrawerOpen(false);
        if (nextSession && nextSession.kb_ids && nextSession.kb_ids.length > 0) {
          const validKbIdSet = new Set(kbs.map((k) => k.id));
          setSelectedKbIds(nextSession.kb_ids.filter((id) => validKbIdSet.has(id)));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除对话失败');
    }
  };

  const toggleKb = (kbId: string) => {
    setSelectedKbIds((prev) =>
      prev.includes(kbId) ? prev.filter((id) => id !== kbId) : [...prev, kbId],
    );
  };

  const openCitationDrawer = (citations: Citation[], index: number) => {
    if (!citations || citations.length === 0) return;
    setDrawerCitations(citations);
    setActiveCitationIndex(index);
    setDrawerOpen(true);
  };

  const handleCopyMessage = (msg: ChatMessage) => {
    void navigator.clipboard?.writeText(msg.content).then(() => {
      setCopiedMsgId(msg.id);
      setTimeout(() => setCopiedMsgId((prev) => (prev === msg.id ? null : prev)), 1600);
    });
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    setError(null);
    setSending(true);
    if (overrideText === undefined) {
      setInput('');
    }

    let targetSessionId = activeSessionId;
    const validKbIdSet = new Set(kbs.map((k) => k.id));
    const activeKbIds = selectedKbIds.filter((id) => validKbIdSet.has(id));

    // Auto-create a session if none is active
    if (!targetSessionId) {
      try {
        const created = await api.createChatSession({
          title: text.slice(0, 28),
          kb_ids: activeKbIds,
        });
        targetSessionId = created.id;
        skipNextFetchSessionIdRef.current = created.id;
        activeSessionIdRef.current = created.id;
        setSessions((prev) => [created, ...prev]);
        setActiveSessionId(created.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : '创建新对话失败');
        setSending(false);
        return;
      }
    }

    const tempId = `temp-user-${Date.now()}`;
    const optimisticUserMsg: ChatMessage = {
      id: tempId,
      session_id: targetSessionId,
      role: 'user',
      content: text,
      citations: [],
      created_at: new Date().toISOString(),
    };
    if (activeSessionIdRef.current === targetSessionId) {
      setMessages((prev) => [...prev, optimisticUserMsg]);
    }

    try {
      const res = await api.sendChatMessage(targetSessionId, {
        content: text,
        kb_ids: activeKbIds,
        top_k: topK,
        mode,
      });

      if (activeSessionIdRef.current === targetSessionId) {
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== tempId),
          res.user_message,
          res.assistant_message,
        ]);
      }

      // Refresh session list so title / message_count / updated_at stay synced
      void api.listChatSessions().then((updated) => setSessions(updated)).catch(() => {});
    } catch (err) {
      if (activeSessionIdRef.current === targetSessionId) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
      }
      setError(err instanceof Error ? err.message : '发送消息失败，请检查后端服务状态');
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  return (
    <div className="flex h-full min-h-0 bg-[#0B0F17] text-slate-100">
      {/* Left Sidebar: Chat Sessions */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-white/10 bg-[#0E1420] md:flex">
        <div className="border-b border-white/10 p-3.5">
          <button
            type="button"
            onClick={() => void handleCreateSession()}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white shadow-sm shadow-indigo-500/20 transition hover:bg-indigo-500"
          >
            <Plus className="h-4 w-4" />
            <span>新建对话</span>
          </button>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {loadingSessions ? (
            <div className="flex items-center justify-center py-10 text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              <span className="ml-2 text-xs">加载会话...</span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 px-3 py-8 text-center text-xs text-slate-500">
              暂无历史会话，点击上方按钮新建
            </div>
          ) : (
            sessions.map((session) => {
              const isActive = session.id === activeSessionId;
              return (
                <div
                  key={session.id}
                  onClick={() => handleSelectSession(session)}
                  className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 transition ${
                    isActive
                      ? 'border-indigo-400/45 bg-indigo-500/[0.14] text-white'
                      : 'border-transparent bg-transparent text-slate-300 hover:border-white/10 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <MessageSquare
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? 'text-cyan-400' : 'text-slate-500'
                        }`}
                      />
                      <span className="truncate text-xs font-medium">
                        {session.title || '未命名对话'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 pl-5 text-[10px] text-slate-500">
                      <span>{session.message_count ?? 0} 条消息</span>
                      <span>·</span>
                      <span>{formatSessionDate(session.updated_at)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    title="删除对话"
                    onClick={(e) => void handleDeleteSession(e, session.id)}
                    className="rounded p-1 text-slate-500 opacity-0 transition hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Center Chat Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top RAG Configuration Bar */}
        <header className="border-b border-white/10 bg-[#0E1420]/90 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Multi-select KB Scope Chips */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <Database className="h-3.5 w-3.5 text-cyan-400" />
                <span>挂载知识库：</span>
              </span>

              {kbs.length === 0 ? (
                <span className="text-xs text-slate-500">暂无可用知识库</span>
              ) : (
                kbs.map((kb) => {
                  const active = selectedKbIds.includes(kb.id);
                  return (
                    <button
                      key={kb.id}
                      type="button"
                      onClick={() => toggleKb(kb.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                        active
                          ? 'border-cyan-400/50 bg-cyan-500/15 font-medium text-cyan-200'
                          : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200'
                      }`}
                    >
                      {active && <Check className="h-3 w-3 text-cyan-300" />}
                      <span className="max-w-[160px] truncate">{kb.name}</span>
                      <span className="font-mono text-[10px] opacity-70">
                        ({kb.doc_count})
                      </span>
                    </button>
                  );
                })
              )}

              {selectedKbIds.length === 0 && kbs.length > 0 && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300">
                  未挂载知识库（纯模型对话）
                </span>
              )}
            </div>

            {/* Retrieval Mode & Top-K Controls */}
            <div className="flex shrink-0 items-center gap-2">
              <div className="flex items-center rounded-lg border border-white/10 bg-[#0B0F17] p-0.5 text-[11px]">
                {(['hybrid', 'vector', 'keyword'] as RetrievalMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`rounded-md px-2 py-1 font-medium transition ${
                      mode === m
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B0F17] px-2.5 py-1 text-[11px] text-slate-300">
                <span className="text-slate-400">Top-K</span>
                <select
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="bg-transparent font-mono text-cyan-300 outline-none"
                >
                  {[2, 3, 5, 8, 10].map((k) => (
                    <option key={k} value={k} className="bg-[#111827] text-white">
                      {k}
                    </option>
                  ))}
                </select>
              </label>

              {/* Mobile new session button */}
              <button
                type="button"
                onClick={() => void handleCreateSession()}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white md:hidden"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新对话</span>
              </button>
            </div>
          </div>
        </header>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {loadingMessages ? (
              <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
                <p className="mt-2.5 text-xs">正在加载对话记录...</p>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-400/30 bg-gradient-to-br from-indigo-500/20 to-cyan-500/20 text-cyan-300 shadow-lg shadow-indigo-950/40">
                  <Sparkles className="h-7 w-7" />
                </div>
                <h2 className="mt-4 text-lg font-bold text-white">
                  VaultFlow 私有知识库智能问答
                </h2>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-slate-400">
                  基于已挂载的本地知识库执行混合检索（向量语义 + BM25 关键词），每个结论均附带可点击溯源的原文引用角标。
                </p>

                <div className="mt-7 grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
                  {STARTER_QUESTIONS.map((q) => (
                    <button
                      key={q.title}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage(q.title)}
                      className="group flex flex-col justify-between rounded-xl border border-white/10 bg-[#111827] p-4 transition hover:border-cyan-400/45 hover:bg-[#161F30]"
                    >
                      <span className="text-xs font-semibold leading-snug text-slate-100 group-hover:text-cyan-200">
                        {q.title}
                      </span>
                      <span className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                        {q.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const citations = msg.citations || [];
                const isCollapsed = Boolean(collapsedCitations[msg.id]);

                if (isUser) {
                  return (
                    <div key={msg.id} className="flex items-start justify-end gap-3">
                      <div className="max-w-[82%] space-y-1">
                        <div className="rounded-2xl rounded-tr-sm border border-indigo-400/30 bg-indigo-600/25 px-4 py-3 text-sm leading-relaxed text-white shadow-sm">
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                        </div>
                        <div className="pr-1 text-right font-mono text-[10px] text-slate-500">
                          {formatTime(msg.created_at)}
                        </div>
                      </div>
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-400/30 bg-indigo-500/20 text-indigo-300">
                        <User className="h-4 w-4" />
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-start gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/15 text-cyan-300">
                      <Bot className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="rounded-2xl rounded-tl-sm border border-white/10 bg-[#111827] px-4 py-3.5 shadow-sm">
                        <MarkdownView
                          content={msg.content}
                          citations={citations}
                          onCitationClick={(idx) => openCitationDrawer(citations, idx)}
                        />

                        {/* Collapsible Citation Pills Bar */}
                        {citations.length > 0 && (
                          <div className="mt-3.5 border-t border-white/[0.08] pt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedCitations((prev) => ({
                                  ...prev,
                                  [msg.id]: !prev[msg.id],
                                }))
                              }
                              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 transition hover:text-cyan-300"
                            >
                              <BookOpen className="h-3.5 w-3.5 text-cyan-400" />
                              <span>引用溯源 ({citations.length})</span>
                              {isCollapsed ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronUp className="h-3.5 w-3.5" />
                              )}
                            </button>

                            {!isCollapsed && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {citations.map((cite) => {
                                  const scorePct = Math.min(
                                    100,
                                    Math.max(0, Math.round((cite.score || 0) * 100)),
                                  );
                                  const isSelectedInDrawer =
                                    drawerOpen &&
                                    drawerCitations === citations &&
                                    activeCitationIndex === cite.index;

                                  return (
                                    <button
                                      key={`${msg.id}-cite-${cite.index}-${cite.chunk_id}`}
                                      type="button"
                                      onClick={() =>
                                        openCitationDrawer(citations, cite.index)
                                      }
                                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition ${
                                        isSelectedInDrawer
                                          ? 'border-cyan-400 bg-cyan-500/20 text-white'
                                          : 'border-white/10 bg-[#161F30] text-slate-300 hover:border-cyan-400/50 hover:bg-cyan-500/10 hover:text-cyan-100'
                                      }`}
                                    >
                                      <span className="font-mono font-semibold text-cyan-300">
                                        [{cite.index}]
                                      </span>
                                      <span className="max-w-[160px] truncate">
                                        {cite.filename}
                                      </span>
                                      <span className="rounded bg-white/[0.06] px-1 py-0.5 font-mono text-[10px] text-slate-400">
                                        {scorePct}%
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Assistant Footer Meta */}
                      <div className="flex flex-wrap items-center gap-2.5 pl-1 text-[11px] text-slate-500">
                        <ProviderBadge provider={msg.provider_used} />
                        {typeof msg.latency_ms === 'number' && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400">
                            <Clock className="h-3 w-3" />
                            {Math.round(msg.latency_ms)} ms
                          </span>
                        )}
                        <span className="font-mono text-[10px]">
                          {formatTime(msg.created_at)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg)}
                          className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 transition hover:bg-white/10 hover:text-slate-200"
                        >
                          {copiedMsgId === msg.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-400">已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>复制回答</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {/* Loading assistant indicator */}
            {sending && (
              <div className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-500/15 text-cyan-300">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="flex items-center gap-2.5 rounded-2xl rounded-tl-sm border border-white/10 bg-[#111827] px-4 py-3 text-xs text-slate-300">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                  <span>
                    {selectedKbIds.length > 0
                      ? `正在检索 ${selectedKbIds.length} 个知识库并生成带引用回答...`
                      : '正在思考并生成回答...'}
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Bottom Composer */}
        <div className="border-t border-white/10 bg-[#0E1420]/95 px-4 py-3.5 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-2.5">
            {error && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="rounded p-0.5 hover:bg-rose-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="rounded-xl border border-white/10 bg-[#111827] p-2.5 transition focus-within:border-indigo-500/70 focus-within:ring-1 focus-within:ring-indigo-500/30">
              <textarea
                ref={textareaRef}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={sending}
                placeholder={
                  activeSession
                    ? '输入问题，按 Enter 发送，Shift + Enter 换行...'
                    : '输入你的问题开始新对话（Enter 发送，Shift + Enter 换行）...'
                }
                className="max-h-40 w-full resize-none bg-transparent px-1.5 py-1 text-sm leading-relaxed text-white placeholder-slate-500 outline-none"
              />

              <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <span>
                    检索范围：
                    <span className="text-slate-300">
                      {selectedKbIds.length > 0
                        ? `${selectedKbIds.length} 个知识库 (${MODE_LABELS[mode]} · Top-${topK})`
                        : '纯对话模式'}
                    </span>
                  </span>
                </div>

                <button
                  type="button"
                  disabled={sending || !input.trim()}
                  onClick={() => void sendMessage()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {sending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>发送</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right-hand Citation Evidence Drawer */}
      <CitationDrawer
        open={drawerOpen}
        citations={drawerCitations}
        activeIndex={activeCitationIndex}
        onSelectIndex={(idx) => setActiveCitationIndex(idx)}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}

export default ChatPage;
