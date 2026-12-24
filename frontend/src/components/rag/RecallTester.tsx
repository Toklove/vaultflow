import React, { useEffect, useState } from 'react';
import {
  Clock,
  FileText,
  Hash,
  Loader2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import { api } from '../../api/client';
import type { KnowledgeBase, RetrievalResponse, RetrievalResultItem } from '../../types/api';

type RetrievalMode = 'hybrid' | 'vector' | 'keyword';

interface RecallTesterProps {
  kb: KnowledgeBase;
}

const MODE_OPTIONS: { value: RetrievalMode; label: string; desc: string }[] = [
  { value: 'hybrid', label: '混合检索', desc: '向量语义 + BM25 关键词融合' },
  { value: 'vector', label: '向量语义', desc: '基于嵌入向量的余弦相似度' },
  { value: 'keyword', label: 'BM25 关键词', desc: '精确词项与中英文 N-gram 匹配' },
];

const QUICK_QUERIES = [
  '私有化部署架构核心组件',
  'RAG 混合检索与分块调优',
  '模型接入与 Ollama 配置',
];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(
  text: string,
  highlights: string[],
  query: string,
): React.ReactNode {
  const rawTerms = [
    ...(highlights || []),
    ...query
      .split(/[\s,，。？?！!、:：;；]+/)
      .filter((t) => t.trim().length >= 2),
  ];

  // Deduplicate and sort longest first to prefer longer phrases
  const uniqueTerms = Array.from(
    new Set(rawTerms.map((t) => t.trim()).filter((t) => t.length >= 2)),
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 16);

  if (uniqueTerms.length === 0) return text;

  const pattern = new RegExp(`(${uniqueTerms.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);

  return parts.map((part, idx) => {
    const isMatch = uniqueTerms.some((t) => t.toLowerCase() === part.toLowerCase());
    if (isMatch) {
      return (
        <mark
          key={idx}
          className="rounded bg-cyan-500/25 px-0.5 text-cyan-200 ring-1 ring-cyan-400/30"
        >
          {part}
        </mark>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function normalizeScorePercent(score: number): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  // Scores are usually 0..1; clamp safely
  return Math.min(100, Math.max(0, Math.round(score * 100)));
}

function ScoreBar({
  label,
  score,
  barClass,
  textClass,
}: {
  label: string;
  score: number;
  barClass: string;
  textClass: string;
}) {
  const pct = normalizeScorePercent(score);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className={`font-mono font-semibold ${textClass}`}>
          {score.toFixed(3)} ({pct}%)
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barClass}`}
          style={{ width: `${Math.max(pct, score > 0 ? 3 : 0)}%` }}
        />
      </div>
    </div>
  );
}

export const RecallTester: React.FC<RecallTesterProps> = ({ kb }) => {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<RetrievalMode>('hybrid');
  const [topK, setTopK] = useState(5);
  const [alpha, setAlpha] = useState(0.6);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<RetrievalResponse | null>(null);

  // Reset results when switching knowledge base
  useEffect(() => {
    setResponse(null);
    setError(null);
  }, [kb.id]);

  const executeRetrieve = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) {
      setError('请输入测试查询语句');
      return;
    }
    if (overrideQuery !== undefined) {
      setQuery(overrideQuery);
    }

    setError(null);
    setLoading(true);
    try {
      const res = await api.retrieveKb(kb.id, {
        query: q,
        top_k: topK,
        mode,
        alpha: mode === 'hybrid' ? alpha : undefined,
      });
      setResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '检索请求失败');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeRetrieve();
  };

  return (
    <div className="space-y-5">
      {/* Control Panel */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-white/10 bg-[#111827] p-4 shadow-sm"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`在「${kb.name}」中输入自然语言问题或关键词进行召回测试...`}
              className="w-full rounded-lg border border-white/10 bg-[#0B0F17] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-cyan-500/70 focus:ring-1 focus:ring-cyan-500/40"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm shadow-indigo-500/20 transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Zap className="h-4 w-4" />
            )}
            <span>执行召回测试</span>
          </button>
        </div>

        {/* Quick query pills */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500">示例查询：</span>
          {QUICK_QUERIES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => void executeRetrieve(sample)}
              className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-cyan-500/40 hover:bg-cyan-500/10 hover:text-cyan-200"
            >
              {sample}
            </button>
          ))}
        </div>

        {/* Parameters row */}
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-white/[0.08] pt-4 lg:grid-cols-12">
          {/* Retrieval mode */}
          <div className="lg:col-span-6">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-400" />
              <span>检索模式</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-white/10 bg-[#0B0F17] p-1">
              {MODE_OPTIONS.map((opt) => {
                const active = mode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMode(opt.value)}
                    title={opt.desc}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Top-K slider */}
          <div className={mode === 'hybrid' ? 'lg:col-span-3' : 'lg:col-span-6'}>
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-300">
              <span>Top-K 召回数</span>
              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300">
                Top {topK}
              </span>
            </div>
            <div className="flex h-[38px] items-center gap-3 rounded-lg border border-white/10 bg-[#0B0F17] px-3">
              <span className="font-mono text-[11px] text-slate-500">1</span>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer accent-indigo-500"
              />
              <span className="font-mono text-[11px] text-slate-500">10</span>
            </div>
          </div>

          {/* Alpha slider (only in hybrid mode) */}
          {mode === 'hybrid' && (
            <div className="lg:col-span-3">
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-300">
                <span>Alpha 向量权重</span>
                <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300">
                  {alpha.toFixed(2)}
                </span>
              </div>
              <div className="flex h-[38px] items-center gap-2 rounded-lg border border-white/10 bg-[#0B0F17] px-3">
                <span className="text-[10px] text-amber-400">词</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={alpha}
                  onChange={(e) => setAlpha(Number(e.target.value))}
                  className="h-1.5 flex-1 cursor-pointer accent-cyan-400"
                />
                <span className="text-[10px] text-cyan-400">向</span>
              </div>
            </div>
          )}
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Results Area */}
      {response ? (
        <div className="space-y-3.5">
          {/* Summary header */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#161F30]/60 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-4 w-4 text-cyan-400" />
              <span className="font-medium text-white">
                共召回 <span className="font-mono text-cyan-300">{response.results.length}</span> 条相关分块
              </span>
              <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] text-indigo-300">
                {response.mode}
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-300">
              <Clock className="h-3 w-3" />
              <span>{Math.round(response.latency_ms)} ms</span>
            </div>
          </div>

          {response.results.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#111827]/50 py-14 text-center">
              <Search className="mx-auto h-7 w-7 text-slate-600" />
              <p className="mt-2 text-sm text-slate-400">未召回匹配的分块</p>
              <p className="mt-1 text-xs text-slate-500">
                请尝试更换关键词、切换混合检索模式或确认知识库已入库文档
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {response.results.map((item: RetrievalResultItem, idx: number) => (
                <div
                  key={`${item.chunk_id}-${idx}`}
                  className="overflow-hidden rounded-xl border border-white/10 bg-[#111827] transition hover:border-indigo-400/35"
                >
                  {/* Card Top Meta */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#161F30]/75 px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-indigo-600/25 px-1.5 font-mono text-xs font-bold text-indigo-300 ring-1 ring-indigo-400/30">
                        #{idx + 1}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#0B0F17] px-2.5 py-1 text-xs font-medium text-slate-200">
                        <FileText className="h-3.5 w-3.5 text-cyan-400" />
                        <span className="max-w-[260px] truncate">{item.filename}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-slate-400">
                        <Hash className="h-3 w-3" />
                        Chunk {item.chunk_index}
                      </span>
                    </div>

                    <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-cyan-300">
                      <span>综合分 {item.score.toFixed(3)}</span>
                    </div>
                  </div>

                  {/* Score Bars */}
                  <div className="grid grid-cols-1 gap-3 border-b border-white/[0.06] bg-[#0B0F17]/50 px-4 py-3 sm:grid-cols-3">
                    <ScoreBar
                      label="综合相关性 (Hybrid)"
                      score={item.score}
                      barClass="bg-gradient-to-r from-indigo-500 to-cyan-400"
                      textClass="text-white"
                    />
                    <ScoreBar
                      label="向量语义分 (Vector)"
                      score={item.vector_score}
                      barClass="bg-cyan-400"
                      textClass="text-cyan-300"
                    />
                    <ScoreBar
                      label="关键词分 (BM25)"
                      score={item.keyword_score}
                      barClass="bg-amber-400"
                      textClass="text-amber-300"
                    />
                  </div>

                  {/* Content with keyword highlight */}
                  <div className="p-4">
                    <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-200">
                      {renderHighlightedText(item.content, item.highlights || [], response.query)}
                    </p>

                    {item.highlights && item.highlights.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
                        <span className="text-[11px] text-slate-500">命中词项：</span>
                        {item.highlights.slice(0, 8).map((hl, hIdx) => (
                          <span
                            key={`${hl}-${hIdx}`}
                            className="rounded bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300 ring-1 ring-cyan-500/20"
                          >
                            {hl}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-white/10 bg-[#111827]/40 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-400">
            <Search className="h-5 w-5" />
          </div>
          <h4 className="mt-3 text-sm font-medium text-slate-200">
            混合检索召回调试台
          </h4>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
            输入查询词测试当前知识库的向量相似度与 BM25 关键词融合排序效果，实时调整 Top-K 与 Alpha 权重以优化 RAG 回答准确率。
          </p>
        </div>
      )}
    </div>
  );
};

export default RecallTester;
