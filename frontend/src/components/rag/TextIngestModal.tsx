import React, { useEffect, useState } from 'react';
import { FilePlus2, Loader2, X } from 'lucide-react';

export interface TextIngestFormData {
  title: string;
  content: string;
  file_type: string;
}

interface TextIngestModalProps {
  open: boolean;
  kbName: string;
  onClose: () => void;
  onSubmit: (data: TextIngestFormData) => Promise<void>;
}

const FILE_TYPES = [
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'txt', label: '纯文本 (.txt)' },
  { value: 'json', label: 'JSON (.json)' },
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'html', label: 'HTML (.html)' },
];

export const TextIngestModal: React.FC<TextIngestModalProps> = ({
  open,
  kbName,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState('');
  const [fileType, setFileType] = useState('md');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTitle('');
      setFileType('md');
      setContent('');
      setError(null);
    }
  }, [open]);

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
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle) {
      setError('请输入文档标题');
      return;
    }
    if (!trimmedContent) {
      setError('请输入需要入库的文本内容');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        title: trimmedTitle,
        content: trimmedContent,
        file_type: fileType,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '文本入库失败');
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
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-white/10 bg-[#111827] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
              <FilePlus2 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">粘贴文本入库</h3>
              <p className="text-xs text-slate-400">
                目标知识库：<span className="text-cyan-300">{kbName}</span> · 自动分块并建立混合检索索引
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                文档标题 <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：生产环境应急回滚 SOP"
                className="w-full rounded-lg border border-white/10 bg-[#0B0F17] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none transition focus:border-cyan-500/70 focus:ring-1 focus:ring-cyan-500/40"
                autoFocus
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                文本格式
              </label>
              <select
                value={fileType}
                onChange={(e) => setFileType(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#0B0F17] px-3 py-2 text-sm text-white outline-none transition focus:border-cyan-500/70"
              >
                {FILE_TYPES.map((ft) => (
                  <option key={ft.value} value={ft.value} className="bg-[#111827]">
                    {ft.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300">
                文档正文 <span className="text-rose-400">*</span>
              </label>
              <span className="font-mono text-[11px] text-slate-500">
                {content.length} 字符
              </span>
            </div>
            <textarea
              rows={10}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="在此直接粘贴 Markdown 笔记、会议纪要、架构文档或 FAQ 内容..."
              className="w-full resize-y rounded-lg border border-white/10 bg-[#0B0F17] p-3 font-mono text-xs leading-relaxed text-slate-200 placeholder-slate-500 outline-none transition focus:border-cyan-500/70 focus:ring-1 focus:ring-cyan-500/40"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-medium text-white shadow-sm shadow-cyan-500/20 transition hover:bg-cyan-500 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>解析并入库</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default TextIngestModal;
