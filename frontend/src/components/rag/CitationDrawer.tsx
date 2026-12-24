import React, { useEffect, useState } from 'react';
import { BookOpen, Check, Copy, Database, FileText, Hash, Sparkles, X } from 'lucide-react';
import type { Citation } from '../../types/api';

interface CitationDrawerProps {
  open: boolean;
  citations: Citation[];
  activeIndex: number | null;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

export const CitationDrawer: React.FC<CitationDrawerProps> = ({
  open,
  citations,
  activeIndex,
  onSelectIndex,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || citations.length === 0) return null;

  const activeCitation =
    citations.find((c) => c.index === activeIndex) ?? citations[0];

  const scorePct = Math.min(100, Math.max(0, Math.round((activeCitation.score || 0) * 100)));

  const handleCopy = () => {
    void navigator.clipboard?.writeText(activeCitation.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <aside className="flex h-full w-full max-w-md shrink-0 flex-col border-l border-white/10 bg-[#0E1420] lg:w-[390px]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 bg-[#111827] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">引用溯源面板</h3>
            <p className="text-[11px] text-slate-400">
              共引用 {citations.length} 条知识库原文片段
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
          aria-label="关闭引用溯源面板"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick citation selector tabs */}
      {citations.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] bg-[#111827]/60 px-4 py-2.5">
          {citations.map((c) => {
            const isActive = c.index === activeCitation.index;
            return (
              <button
                key={`${c.chunk_id}-${c.index}`}
                type="button"
                onClick={() => onSelectIndex(c.index)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-xs transition ${
                  isActive
                    ? 'border-cyan-400/50 bg-cyan-500/20 font-semibold text-cyan-200'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200'
                }`}
              >
                <span>[{c.index}]</span>
                <span className="max-w-[96px] truncate font-sans text-[11px]">
                  {c.filename}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Citation detail body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Source Metadata Card */}
        <div className="space-y-3 rounded-xl border border-white/10 bg-[#161F30]/80 p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-cyan-500/20 px-1.5 font-mono text-xs font-bold text-cyan-300 ring-1 ring-cyan-400/35">
                [{activeCitation.index}]
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-200">
                <Database className="h-3 w-3" />
                {activeCitation.kb_name || '知识库'}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-slate-300">
              <Hash className="h-3 w-3 text-slate-400" />
              Chunk {activeCitation.chunk_index}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-white">
            <FileText className="h-4 w-4 shrink-0 text-cyan-400" />
            <span className="break-all font-medium">{activeCitation.filename}</span>
          </div>

          {/* Similarity Score Bar */}
          <div className="space-y-1.5 border-t border-white/[0.08] pt-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 text-slate-400">
                <Sparkles className="h-3 w-3 text-cyan-400" />
                召回相似度
              </span>
              <span className="font-mono font-semibold text-cyan-300">
                {(activeCitation.score ?? 0).toFixed(3)} ({scorePct}%)
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                style={{ width: `${Math.max(scorePct, 4)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Full Chunk Content */}
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#111827]">
          <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.02] px-3.5 py-2">
            <span className="text-xs font-medium text-slate-300">命中原文片段</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-400">已复制</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>复制原文</span>
                </>
              )}
            </button>
          </div>
          <div className="p-3.5">
            <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-200">
              {activeCitation.content}
            </p>
          </div>
        </div>

        {/* Technical Trace Info */}
        <div className="rounded-lg border border-white/[0.06] bg-[#0B0F17]/60 px-3 py-2.5 font-mono text-[11px] text-slate-500">
          <div className="flex justify-between gap-2">
            <span>chunk_id</span>
            <span className="truncate text-slate-400">{activeCitation.chunk_id}</span>
          </div>
          <div className="mt-1 flex justify-between gap-2">
            <span>doc_id</span>
            <span className="truncate text-slate-400">{activeCitation.doc_id}</span>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default CitationDrawer;
