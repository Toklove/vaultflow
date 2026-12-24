import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileText, Hash, Layers, Loader2, Search, X } from 'lucide-react';
import type { ChunkItem, DocumentItem } from '../../types/api';

interface ChunkDrawerProps {
  open: boolean;
  document: DocumentItem | null;
  chunks: ChunkItem[];
  loading: boolean;
  error?: string | null;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ChunkDrawer: React.FC<ChunkDrawerProps> = ({
  open,
  document,
  chunks,
  loading,
  error,
  onClose,
}) => {
  const [filter, setFilter] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFilter('');
    }
  }, [open, document?.id]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const filteredChunks = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return chunks;
    return chunks.filter(
      (c) =>
        c.content.toLowerCase().includes(q) ||
        String(c.chunk_index).includes(q),
    );
  }, [chunks, filter]);

  const totalTokens = useMemo(
    () => chunks.reduce((acc, c) => acc + (c.token_count || 0), 0),
    [chunks],
  );

  if (!open || !document) return null;

  const handleCopy = (chunk: ChunkItem) => {
    void navigator.clipboard?.writeText(chunk.content).then(() => {
      setCopiedId(chunk.id);
      setTimeout(() => setCopiedId((prev) => (prev === chunk.id ? null : prev)), 1500);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col border-l border-white/10 bg-[#0E1420] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-[#111827] px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-cyan-400" />
              <h3 className="truncate text-sm font-semibold text-white" title={document.filename}>
                {document.filename}
              </h3>
              <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                {document.file_type}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3.5 w-3.5 text-indigo-400" />
                {chunks.length} 个分块
              </span>
              <span>大小 {formatBytes(document.size_bytes)}</span>
              {totalTokens > 0 && (
                <span className="font-mono text-slate-400">约 {totalTokens} tokens</span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            aria-label="关闭分块检查器"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filter bar */}
        <div className="border-b border-white/10 bg-[#111827]/70 px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="在当前文档的分块内容中过滤关键词..."
              className="w-full rounded-lg border border-white/10 bg-[#0B0F17] py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-500 outline-none transition focus:border-cyan-500/60"
            />
          </div>
        </div>

        {/* Chunk List */}
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
              <p className="mt-2.5 text-xs">正在加载文档分块...</p>
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
              {error}
            </div>
          ) : filteredChunks.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 py-14 text-center text-slate-500">
              <Layers className="h-7 w-7 opacity-40" />
              <p className="mt-2 text-xs">
                {filter.trim() ? '未找到匹配的分块内容' : '当前文档暂无分块记录'}
              </p>
            </div>
          ) : (
            filteredChunks.map((chunk) => (
              <div
                key={chunk.id}
                className="rounded-xl border border-white/10 bg-[#161F30]/75 transition hover:border-indigo-400/35"
              >
                <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
                      <Hash className="h-3 w-3" />
                      Chunk {chunk.chunk_index}
                    </span>
                    <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-slate-400">
                      {chunk.token_count} tokens
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {chunk.content.length} 字符
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(chunk)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-400 transition hover:bg-white/10 hover:text-white"
                  >
                    {copiedId === chunk.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span className="text-emerald-400">已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>复制</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="p-3.5">
                  <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-200">
                    {chunk.content}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default ChunkDrawer;
