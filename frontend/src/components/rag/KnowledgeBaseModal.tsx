import React, { useEffect, useState } from 'react';
import { Database, Loader2, X } from 'lucide-react';
import type { KnowledgeBase } from '../../types/api';

export interface KnowledgeBaseFormData {
  name: string;
  description: string;
  chunk_size: number;
  chunk_overlap: number;
}

interface KnowledgeBaseModalProps {
  open: boolean;
  editingKb?: KnowledgeBase | null;
  onClose: () => void;
  onSubmit: (data: KnowledgeBaseFormData) => Promise<void>;
}

export const KnowledgeBaseModal: React.FC<KnowledgeBaseModalProps> = ({
  open,
  editingKb,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [chunkSize, setChunkSize] = useState(500);
  const [chunkOverlap, setChunkOverlap] = useState(80);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      if (editingKb) {
        setName(editingKb.name);
        setDescription(editingKb.description || '');
        setChunkSize(editingKb.chunk_size || 500);
        setChunkOverlap(editingKb.chunk_overlap ?? 80);
      } else {
        setName('');
        setDescription('');
        setChunkSize(500);
        setChunkOverlap(80);
      }
      setError(null);
    }
  }, [open, editingKb]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请输入知识库名称');
      return;
    }
    if (chunkSize < 100 || chunkSize > 4000) {
      setError('分块大小需在 100 到 4000 字符之间');
      return;
    }
    if (chunkOverlap < 0 || chunkOverlap >= chunkSize) {
      setError('分块重叠需大于等于 0 且小于分块大小');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        name: trimmedName,
        description: description.trim(),
        chunk_size: chunkSize,
        chunk_overlap: chunkOverlap,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存知识库失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-white/10 bg-[#111827] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                {editingKb ? '编辑知识库配置' : '新建知识库'}
              </h3>
              <p className="text-xs text-slate-400">
                配置文档切分参数与元数据，用于混合向量检索
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              知识库名称 <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：企业研发规范与架构文档"
              className="w-full rounded-lg border border-white/10 bg-[#0B0F17] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none transition focus:border-indigo-500/70 focus:ring-1 focus:ring-indigo-500/40"
              autoFocus
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              描述说明
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="描述该知识库收录的资料范围、适用业务场景..."
              className="w-full resize-none rounded-lg border border-white/10 bg-[#0B0F17] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none transition focus:border-indigo-500/70 focus:ring-1 focus:ring-indigo-500/40"
            />
          </div>

          <div className="grid grid-cols-2 gap-4 rounded-lg border border-white/[0.08] bg-[#161F30]/60 p-3.5">
            <div>
              <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-300">
                <span>分块大小 (chunk_size)</span>
                <span className="font-mono text-[11px] text-cyan-400">{chunkSize} 字符</span>
              </label>
              <input
                type="number"
                min={100}
                max={4000}
                step={50}
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value))}
                className="w-full rounded-lg border border-white/10 bg-[#0B0F17] px-3 py-1.5 font-mono text-sm text-white outline-none transition focus:border-cyan-500/70"
              />
              <p className="mt-1 text-[11px] text-slate-500">建议 300–800，兼顾语义完整与召回精度</p>
            </div>

            <div>
              <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-300">
                <span>分块重叠 (chunk_overlap)</span>
                <span className="font-mono text-[11px] text-indigo-400">{chunkOverlap} 字符</span>
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                step={10}
                value={chunkOverlap}
                onChange={(e) => setChunkOverlap(Number(e.target.value))}
                className="w-full rounded-lg border border-white/10 bg-[#0B0F17] px-3 py-1.5 font-mono text-sm text-white outline-none transition focus:border-indigo-500/70"
              />
              <p className="mt-1 text-[11px] text-slate-500">建议为分块大小的 10%–20%，防止截断上下文</p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{editingKb ? '保存更改' : '立即创建'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default KnowledgeBaseModal;
