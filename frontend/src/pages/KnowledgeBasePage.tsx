import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Edit3,
  Eye,
  FileCode2,
  FileJson,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { api } from '../api/client';
import type { ChunkItem, DocumentItem, KnowledgeBase } from '../types/api';
import { useToast } from '../components/Toast';
import { ChunkDrawer } from '../components/rag/ChunkDrawer';
import {
  KnowledgeBaseModal,
  type KnowledgeBaseFormData,
} from '../components/rag/KnowledgeBaseModal';
import { RecallTester } from '../components/rag/RecallTester';
import {
  TextIngestModal,
  type TextIngestFormData,
} from '../components/rag/TextIngestModal';

export interface KnowledgeBasePageProps {
  onNavigate?: (tab: string) => void;
  onDataChanged?: () => void;
}

type SubTab = 'documents' | 'recall';

const ACCEPTED_EXTENSIONS = '.md,.txt,.pdf,.json,.csv,.html';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getFileTypeIcon(fileType: string) {
  const ft = (fileType || '').toLowerCase().replace(/^\./, '');
  if (ft === 'json') return <FileJson className="h-4 w-4 text-amber-400" />;
  if (ft === 'csv') return <FileSpreadsheet className="h-4 w-4 text-emerald-400" />;
  if (ft === 'html') return <FileCode2 className="h-4 w-4 text-orange-400" />;
  if (ft === 'pdf') return <FileText className="h-4 w-4 text-rose-400" />;
  if (ft === 'md') return <FileText className="h-4 w-4 text-cyan-400" />;
  return <FileText className="h-4 w-4 text-indigo-400" />;
}

function StatusPill({ status }: { status: string }) {
  const norm = (status || 'indexed').toLowerCase();
  if (norm === 'indexed' || norm === 'ready' || norm === 'completed' || norm === 'success') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        已索引
      </span>
    );
  }
  if (norm === 'processing' || norm === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
        <Loader2 className="h-3 w-3 animate-spin" />
        索引中
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
      <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
      {status}
    </span>
  );
}

export function KnowledgeBasePage({ onNavigate, onDataChanged }: KnowledgeBasePageProps) {
  const toast = useToast();
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [loadingKbs, setLoadingKbs] = useState(true);
  const [selectedKbId, setSelectedKbId] = useState<string | null>(null);
  const [kbSearch, setKbSearch] = useState('');
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('documents');

  // Documents state
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modals & Drawers
  const [kbModalOpen, setKbModalOpen] = useState(false);
  const [editingKb, setEditingKb] = useState<KnowledgeBase | null>(null);
  const [textModalOpen, setTextModalOpen] = useState(false);

  // Chunk Inspector
  const [inspectDoc, setInspectDoc] = useState<DocumentItem | null>(null);
  const [inspectChunks, setInspectChunks] = useState<ChunkItem[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [chunksError, setChunksError] = useState<string | null>(null);

  // Deleting & feedback
  const [confirmDeleteKbId, setConfirmDeleteKbId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  const showNotice = useCallback(
    (type: 'success' | 'error', text: string) => {
      if (type === 'success') {
        toast.success(text);
      } else {
        toast.error(text);
      }
    },
    [toast],
  );

  const loadKbs = useCallback(async (preferredId?: string | null) => {
    setLoadingKbs(true);
    try {
      const list = await api.listKbs();
      setKbs(list);
      setSelectedKbId((prev) => {
        const target = preferredId !== undefined ? preferredId : prev;
        if (target && list.some((k) => k.id === target)) return target;
        return list.length > 0 ? list[0].id : null;
      });
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '加载知识库列表失败');
    } finally {
      setLoadingKbs(false);
    }
  }, [showNotice]);

  const loadDocuments = useCallback(
    async (kbId: string) => {
      setLoadingDocs(true);
      try {
        const docs = await api.listDocuments(kbId);
        setDocuments(docs);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : '加载文档列表失败');
      } finally {
        setLoadingDocs(false);
      }
    },
    [showNotice],
  );

  useEffect(() => {
    void loadKbs();
  }, [loadKbs]);

  useEffect(() => {
    if (selectedKbId) {
      void loadDocuments(selectedKbId);
    } else {
      setDocuments([]);
    }
  }, [selectedKbId, loadDocuments]);

  const selectedKb = useMemo(
    () => kbs.find((k) => k.id === selectedKbId) ?? null,
    [kbs, selectedKbId],
  );

  const filteredKbs = useMemo(() => {
    const q = kbSearch.trim().toLowerCase();
    if (!q) return kbs;
    return kbs.filter(
      (k) =>
        k.name.toLowerCase().includes(q) ||
        (k.description || '').toLowerCase().includes(q),
    );
  }, [kbs, kbSearch]);

  // KB Create / Update
  const handleSaveKb = async (data: KnowledgeBaseFormData) => {
    if (editingKb) {
      const updated = await api.updateKb(editingKb.id, data);
      await loadKbs(updated.id);
      onDataChanged?.();
      showNotice('success', `已更新知识库「${updated.name}」`);
    } else {
      const created = await api.createKb(data);
      await loadKbs(created.id);
      setActiveSubTab('documents');
      onDataChanged?.();
      showNotice('success', `已创建知识库「${created.name}」`);
    }
  };

  const handleDeleteKb = async (kb: KnowledgeBase) => {
    try {
      await api.deleteKb(kb.id);
      setConfirmDeleteKbId(null);
      const nextPreferred = selectedKbId === kb.id ? null : selectedKbId;
      await loadKbs(nextPreferred);
      onDataChanged?.();
      showNotice('success', `已删除知识库「${kb.name}」`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '删除知识库失败');
    }
  };

  // File Upload
  const handleUploadFiles = async (files: FileList | File[]) => {
    if (!selectedKb) return;
    const fileArr = Array.from(files);
    if (fileArr.length === 0) return;

    setUploading(true);
    let successCount = 0;
    const failures: string[] = [];

    try {
      for (const file of fileArr) {
        try {
          await api.uploadDocument(selectedKb.id, file);
          successCount += 1;
        } catch (err) {
          failures.push(
            `${file.name}: ${err instanceof Error ? err.message : '上传失败'}`,
          );
        }
      }

      await Promise.all([loadDocuments(selectedKb.id), loadKbs(selectedKb.id)]);
      if (successCount > 0) {
        onDataChanged?.();
      }

      if (failures.length > 0) {
        showNotice(
          'error',
          `成功 ${successCount} 个，失败 ${failures.length} 个（${failures[0]}）`,
        );
      } else {
        showNotice('success', `成功上传并索引 ${successCount} 个文档`);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleUploadFiles(e.dataTransfer.files);
    }
  };

  // Text Ingest
  const handleTextIngest = async (data: TextIngestFormData) => {
    if (!selectedKb) return;
    await api.createTextDocument(selectedKb.id, data);
    await Promise.all([loadDocuments(selectedKb.id), loadKbs(selectedKb.id)]);
    onDataChanged?.();
    showNotice('success', `已解析入库文本「${data.title}」`);
  };

  // Inspect Chunks
  const handleInspectChunks = async (doc: DocumentItem) => {
    if (!selectedKb) return;
    setInspectDoc(doc);
    setInspectChunks([]);
    setChunksError(null);
    setLoadingChunks(true);
    try {
      const list = await api.listChunks(selectedKb.id, doc.id);
      setInspectChunks(list);
    } catch (err) {
      setChunksError(err instanceof Error ? err.message : '获取分块列表失败');
    } finally {
      setLoadingChunks(false);
    }
  };

  // Delete Document
  const handleDeleteDocument = async (doc: DocumentItem) => {
    if (!selectedKb) return;
    setDeletingDocId(doc.id);
    try {
      await api.deleteDocument(selectedKb.id, doc.id);
      if (inspectDoc?.id === doc.id) {
        setInspectDoc(null);
      }
      await Promise.all([loadDocuments(selectedKb.id), loadKbs(selectedKb.id)]);
      onDataChanged?.();
      showNotice('success', `已删除文档「${doc.filename}」`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '删除文档失败');
    } finally {
      setDeletingDocId(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0B0F17] text-slate-100">
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left Column: Knowledge Base List */}
        <aside className="flex w-full shrink-0 flex-col border-b border-white/10 bg-[#0E1420] lg:w-80 lg:border-b-0 lg:border-r">
          <div className="border-b border-white/10 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-indigo-400" />
                <h2 className="text-sm font-semibold text-white">知识库列表</h2>
                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-slate-400">
                  {kbs.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingKb(null);
                  setKbModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-500/20 transition hover:bg-indigo-500"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新建知识库</span>
              </button>
            </div>

            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={kbSearch}
                onChange={(e) => setKbSearch(e.target.value)}
                placeholder="搜索知识库名称或描述..."
                className="w-full rounded-lg border border-white/10 bg-[#0B0F17] py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-500 outline-none transition focus:border-indigo-500/60"
              />
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {loadingKbs ? (
              <div className="flex flex-col items-center justify-center py-12 text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                <span className="mt-2 text-xs">加载知识库...</span>
              </div>
            ) : filteredKbs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 px-4 py-10 text-center">
                <Database className="mx-auto h-6 w-6 text-slate-600" />
                <p className="mt-2 text-xs text-slate-400">
                  {kbSearch.trim() ? '无匹配的知识库' : '还没有知识库'}
                </p>
                {!kbSearch.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingKb(null);
                      setKbModalOpen(true);
                    }}
                    className="mt-3 inline-flex items-center gap-1 rounded-lg border border-indigo-400/30 bg-indigo-500/15 px-3 py-1.5 text-xs text-indigo-300 transition hover:bg-indigo-500/25"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>创建第一个知识库</span>
                  </button>
                )}
              </div>
            ) : (
              filteredKbs.map((kb) => {
                const isSelected = kb.id === selectedKbId;
                const confirmingDelete = confirmDeleteKbId === kb.id;

                return (
                  <div
                    key={kb.id}
                    onClick={() => {
                      setSelectedKbId(kb.id);
                      setConfirmDeleteKbId(null);
                    }}
                    className={`group cursor-pointer rounded-xl border p-3 transition ${
                      isSelected
                        ? 'border-indigo-400/50 bg-indigo-500/[0.12] shadow-sm shadow-indigo-950/40'
                        : 'border-white/[0.07] bg-[#111827]/75 hover:border-white/15 hover:bg-[#161F30]/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-semibold text-white">
                          {kb.name}
                        </h3>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-400">
                          {kb.description || '暂无描述'}
                        </p>
                      </div>

                      <div
                        className="flex shrink-0 items-center gap-0.5 opacity-70 transition group-hover:opacity-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          title="编辑知识库"
                          onClick={() => {
                            setEditingKb(kb);
                            setKbModalOpen(true);
                          }}
                          className="rounded-md p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="删除知识库"
                          onClick={() =>
                            setConfirmDeleteKbId(confirmingDelete ? null : kb.id)
                          }
                          className="rounded-md p-1 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-slate-300">
                        <FileText className="h-3 w-3 text-cyan-400" />
                        {kb.doc_count} 文档
                      </span>
                      <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-slate-300">
                        <Layers className="h-3 w-3 text-indigo-400" />
                        {kb.chunk_count} 分块
                      </span>
                      <span className="ml-auto font-mono text-[10px] text-slate-500">
                        {kb.chunk_size}/{kb.chunk_overlap}
                      </span>
                    </div>

                    {confirmingDelete && (
                      <div
                        className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-rose-200">确认删除该知识库？</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKbId(null)}
                            className="rounded px-2 py-0.5 text-slate-300 hover:bg-white/10"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteKb(kb)}
                            className="rounded bg-rose-600 px-2 py-0.5 font-medium text-white hover:bg-rose-500"
                          >
                            确认删除
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Workspace */}
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {!selectedKb ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#111827] text-indigo-400">
                <Database className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">
                选择或创建一个知识库
              </h3>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-400">
                上传 Markdown、PDF、TXT、JSON、CSV 等本地文档，自动完成智能分块与向量/BM25 混合索引。
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingKb(null);
                  setKbModalOpen(true);
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-indigo-500"
              >
                <Plus className="h-4 w-4" />
                <span>新建知识库</span>
              </button>
            </div>
          ) : (
            <>
              {/* Top KB Header & Sub-tabs */}
              <div className="border-b border-white/10 bg-[#0E1420]/90 px-6 pt-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h1 className="truncate text-lg font-bold text-white">
                        {selectedKb.name}
                      </h1>
                      <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 font-mono text-[11px] text-indigo-300">
                        Chunk {selectedKb.chunk_size} · Overlap {selectedKb.chunk_overlap}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {selectedKb.description || '私有化混合检索知识库，支持文档管理、分块透视与召回质量评测。'}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingKb(selectedKb);
                        setKbModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>配置</span>
                    </button>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('chat')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" />
                        <span>去 RAG 问答</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Sub-tabs */}
                <div className="mt-4 flex items-center gap-6">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('documents')}
                    className={`relative flex items-center gap-2 pb-3 text-xs font-medium transition ${
                      activeSubTab === 'documents'
                        ? 'text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5 text-cyan-400" />
                    <span>文档管理与分块视图</span>
                    <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {documents.length}
                    </span>
                    {activeSubTab === 'documents' && (
                      <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSubTab('recall')}
                    className={`relative flex items-center gap-2 pb-3 text-xs font-medium transition ${
                      activeSubTab === 'recall'
                        ? 'text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                    <span>混合检索召回测试</span>
                    {activeSubTab === 'recall' && (
                      <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400" />
                    )}
                  </button>
                </div>
              </div>

              {/* Tab Content Body */}
              <div className="flex-1 overflow-y-auto p-6">
                {activeSubTab === 'documents' ? (
                  <div className="space-y-5">
                    {/* Upload Zone + Quick Text Ingest */}
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOver(true);
                        }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={handleDrop}
                        onClick={() => !uploading && fileInputRef.current?.click()}
                        className={`xl:col-span-8 flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-dashed px-5 py-4 transition ${
                          dragOver
                            ? 'border-cyan-400 bg-cyan-500/10'
                            : 'border-white/15 bg-[#111827] hover:border-indigo-400/50 hover:bg-[#161F30]/80'
                        }`}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          accept={ACCEPTED_EXTENSIONS}
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files) {
                              void handleUploadFiles(e.target.files);
                            }
                          }}
                        />
                        <div className="flex items-center gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                            {uploading ? (
                              <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                              <UploadCloud className="h-5 w-5" />
                            )}
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white">
                              {uploading
                                ? '正在解析文档并构建向量索引...'
                                : '拖拽文件至此，或点击选择本地文档上传'}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-400">
                              支持 <span className="font-mono text-slate-300">.md .txt .pdf .json .csv .html</span>，自动按 {selectedKb.chunk_size} 字符切分
                            </p>
                          </div>
                        </div>
                        <span className="hidden shrink-0 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-300 sm:inline-flex">
                          选择文件
                        </span>
                      </div>

                      <div className="xl:col-span-4 flex flex-col justify-between rounded-xl border border-white/10 bg-[#111827] p-4">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                            <FilePlus2 className="h-4 w-4" />
                          </div>
                          <div>
                            <h3 className="text-xs font-semibold text-white">
                              无需文件，直接粘贴文本入库
                            </h3>
                            <p className="text-[11px] text-slate-400">
                              适合临时笔记、SOP、FAQ 片段快速建索引
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTextModalOpen(true)}
                          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                        >
                          <FilePlus2 className="h-3.5 w-3.5" />
                          <span>粘贴文本入库</span>
                        </button>
                      </div>
                    </div>

                    {/* Documents Table */}
                    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111827]">
                      <div className="flex items-center justify-between border-b border-white/10 bg-[#161F30]/60 px-4 py-3">
                        <div className="flex items-center gap-2">
                          <h3 className="text-xs font-semibold text-white">已入库文档</h3>
                          <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-slate-400">
                            {documents.length} 份 · 共 {selectedKb.chunk_count} 分块
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void loadDocuments(selectedKb.id)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-400 transition hover:bg-white/10 hover:text-white"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${loadingDocs ? 'animate-spin' : ''}`}
                          />
                          <span>刷新</span>
                        </button>
                      </div>

                      {loadingDocs ? (
                        <div className="flex items-center justify-center py-14 text-slate-400">
                          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                          <span className="ml-2 text-xs">加载文档列表...</span>
                        </div>
                      ) : documents.length === 0 ? (
                        <div className="py-14 text-center">
                          <FileText className="mx-auto h-8 w-8 text-slate-600" />
                          <p className="mt-2.5 text-sm text-slate-300">该知识库暂无文档</p>
                          <p className="mt-1 text-xs text-slate-500">
                            拖拽文件到上方区域，或点击「粘贴文本入库」快速添加内容
                          </p>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-white/[0.08] bg-white/[0.02] text-[11px] uppercase tracking-wider text-slate-400">
                                <th className="px-4 py-3 font-medium">文档名称</th>
                                <th className="px-3 py-3 font-medium">类型</th>
                                <th className="px-3 py-3 font-medium">大小</th>
                                <th className="px-3 py-3 font-medium">分块数</th>
                                <th className="px-3 py-3 font-medium">状态</th>
                                <th className="px-3 py-3 font-medium">入库时间</th>
                                <th className="px-4 py-3 text-right font-medium">操作</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.06]">
                              {documents.map((doc) => (
                                <tr
                                  key={doc.id}
                                  className="transition hover:bg-white/[0.025]"
                                >
                                  <td className="max-w-[280px] px-4 py-3">
                                    <div className="flex items-start gap-2.5">
                                      <div className="mt-0.5 shrink-0">
                                        {getFileTypeIcon(doc.file_type)}
                                      </div>
                                      <div className="min-w-0">
                                        <div
                                          className="truncate font-medium text-white"
                                          title={doc.filename}
                                        >
                                          {doc.filename}
                                        </div>
                                        {doc.content_preview && (
                                          <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                            {doc.content_preview}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-3 py-3">
                                    <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] uppercase text-slate-300">
                                      {doc.file_type}
                                    </span>
                                  </td>
                                  <td className="px-3 py-3 font-mono text-slate-300">
                                    {formatBytes(doc.size_bytes)}
                                  </td>
                                  <td className="px-3 py-3">
                                    <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-indigo-300">
                                      <Layers className="h-3 w-3" />
                                      {doc.chunk_count}
                                    </span>
                                  </td>
                                  <td className="px-3 py-3">
                                    <StatusPill status={doc.status} />
                                  </td>
                                  <td className="px-3 py-3 font-mono text-slate-400">
                                    {formatDateTime(doc.created_at)}
                                  </td>
                                  <td className="px-4 py-3 text-right">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => void handleInspectChunks(doc)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-500/25 hover:text-white"
                                      >
                                        <Eye className="h-3 w-3" />
                                        <span>查看分块</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deletingDocId === doc.id}
                                        onClick={() => void handleDeleteDocument(doc)}
                                        title="删除文档"
                                        className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] p-1.5 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
                                      >
                                        {deletingDocId === doc.id ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Trash2 className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <RecallTester kb={selectedKb} />
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <KnowledgeBaseModal
        open={kbModalOpen}
        editingKb={editingKb}
        onClose={() => setKbModalOpen(false)}
        onSubmit={handleSaveKb}
      />

      <TextIngestModal
        open={textModalOpen}
        kbName={selectedKb?.name || ''}
        onClose={() => setTextModalOpen(false)}
        onSubmit={handleTextIngest}
      />

      <ChunkDrawer
        open={Boolean(inspectDoc)}
        document={inspectDoc}
        chunks={inspectChunks}
        loading={loadingChunks}
        error={chunksError}
        onClose={() => setInspectDoc(null)}
      />
    </div>
  );
}

export default KnowledgeBasePage;
