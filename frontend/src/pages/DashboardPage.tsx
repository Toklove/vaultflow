import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  FileText,
  Layers,
  MessageSquareText,
  PlayCircle,
  RefreshCw,
  Settings as SettingsIcon,
  Sparkles,
  Workflow,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import type { HealthResponse, KnowledgeBase, Settings, WorkflowRun } from '../types/api';
import type { NavTab } from '../components/Sidebar';

interface DashboardPageProps {
  onNavigate: (tab: NavTab) => void;
  health: HealthResponse | null;
  settings: Settings | null;
  onRefreshSystem?: () => void;
}

const LLM_BADGE_MAP: Record<string, string> = {
  local_fallback: '离线内置 RAG 推理引擎',
  ollama: '本地 Ollama 私有大模型',
  openai: 'OpenAI 兼容云端/自建模型',
};

const EMB_BADGE_MAP: Record<string, string> = {
  local_tfidf: '本地 TF-IDF + N-gram 混合向量',
  ollama: 'Ollama 本地向量嵌入',
  openai: 'OpenAI 兼容向量嵌入',
};

function formatTime(iso?: string | null): string {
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

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  health,
  settings,
  onRefreshSystem,
}) => {
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [kbList, runList] = await Promise.all([api.listKbs(), api.listAllRuns()]);
      setKbs(kbList);
      setRuns(runList);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载工作台数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRefresh = () => {
    void loadData();
    onRefreshSystem?.();
  };

  const counts = health?.counts ?? {
    knowledge_bases: kbs.length,
    documents: kbs.reduce((acc, k) => acc + k.doc_count, 0),
    chunks: kbs.reduce((acc, k) => acc + k.chunk_count, 0),
    workflows: 0,
    runs: runs.length,
  };

  const metrics = [
    {
      label: '知识库数',
      value: counts.knowledge_bases,
      sub: '私有化隔离索引空间',
      icon: Database,
      accent: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/25',
      glow: 'from-indigo-500/10 to-transparent',
    },
    {
      label: '文档数',
      value: counts.documents,
      sub: '支持 MD / PDF / TXT / JSON',
      icon: FileText,
      accent: 'text-cyan-400 bg-cyan-500/15 border-cyan-500/25',
      glow: 'from-cyan-500/10 to-transparent',
    },
    {
      label: '向量分块数',
      value: counts.chunks,
      sub: '语义向量 + BM25 混合索引',
      icon: Layers,
      accent: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/25',
      glow: 'from-emerald-500/10 to-transparent',
    },
    {
      label: '工作流执行数',
      value: counts.runs,
      sub: `共 ${counts.workflows} 条可视化编排流`,
      icon: PlayCircle,
      accent: 'text-violet-400 bg-violet-500/15 border-violet-500/25',
      glow: 'from-violet-500/10 to-transparent',
    },
  ];

  const quickActions: Array<{
    title: string;
    description: string;
    tab: NavTab;
    icon: React.ComponentType<{ className?: string }>;
    badge: string;
    color: string;
  }> = [
    {
      title: '知识库管理与召回测试',
      description: '上传文档、查看智能分块，实时调试混合检索（向量 + BM25）召回得分与高亮片段。',
      tab: 'knowledge',
      icon: Database,
      badge: 'KB & Recall',
      color: 'from-indigo-500/20 to-indigo-500/5 border-indigo-500/25 hover:border-indigo-400/50',
    },
    {
      title: 'RAG 溯源智能问答',
      description: '跨多知识库精准问答，每条回复附带可点击 [1] 引用角标与原文溯源抽屉。',
      tab: 'chat',
      icon: MessageSquareText,
      badge: 'Grounded Chat',
      color: 'from-cyan-500/20 to-cyan-500/5 border-cyan-500/25 hover:border-cyan-400/50',
    },
    {
      title: '可视化工作流编排',
      description: '拖拽节点编排检索、条件分支、大模型与 HTTP 请求，一键运行查看每步耗时与输出。',
      tab: 'workflows',
      icon: Workflow,
      badge: 'DAG Studio',
      color: 'from-violet-500/20 to-violet-500/5 border-violet-500/25 hover:border-violet-400/50',
    },
  ];

  return (
    <div className="h-full overflow-y-auto bg-[#0B0F17] p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Hero Summary Banner */}
        <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#131C2E] via-[#111827] to-[#0E1524] p-6 shadow-xl shadow-black/30 lg:p-7">
          <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-indigo-500/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-60 w-60 rounded-full bg-cyan-500/10 blur-3xl" />

          <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>私有化部署 · 零外部依赖 · SQLite 本地持久化</span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-white lg:text-3xl">
                VaultFlow 概览工作台
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
                一站式私有知识库索引、可溯源 RAG 问答与可视化 DAG 工作流编排平台。当前运行于{' '}
                <span className="font-medium text-slate-200">
                  {LLM_BADGE_MAP[settings?.llm_provider ?? 'local_fallback']}
                </span>{' '}
                与{' '}
                <span className="font-medium text-cyan-300">
                  {EMB_BADGE_MAP[settings?.embedding_provider ?? 'local_tfidf']}
                </span>
                。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-400"
              >
                <MessageSquareText className="h-4 w-4" />
                开始 RAG 问答
              </button>
              <button
                type="button"
                onClick={() => onNavigate('workflows')}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#161F30] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-indigo-400/40 hover:bg-[#1B263B]"
              >
                <Workflow className="h-4 w-4 text-cyan-400" />
                进入工作流画布
              </button>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-sm text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-50"
                title="刷新概览数据"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                刷新
              </button>
            </div>
          </div>
        </section>

        {error && (
          <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            <span>无法加载工作台数据：{error}</span>
            <button
              type="button"
              onClick={handleRefresh}
              className="rounded-lg border border-rose-400/30 bg-rose-500/20 px-3 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/30"
            >
              重试
            </button>
          </div>
        )}

        {/* 4 Metric Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {metrics.map((metric) => {
            const Icon = metric.icon;
            return (
              <div
                key={metric.label}
                className={`relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111827] p-5 transition hover:border-white/15`}
              >
                <div
                  className={`pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b ${metric.glow}`}
                />
                <div className="relative flex items-start justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-400">{metric.label}</p>
                    <p className="mt-2 text-3xl font-semibold tracking-tight text-white tabular-nums">
                      {loading && !health ? '—' : metric.value.toLocaleString()}
                    </p>
                  </div>
                  <div className={`rounded-xl border p-2.5 ${metric.accent}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                </div>
                <p className="relative mt-3 text-xs text-slate-500">{metric.sub}</p>
              </div>
            );
          })}
        </section>

        {/* Quick-Action Launch Cards */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.tab}
                type="button"
                onClick={() => onNavigate(action.tab)}
                className={`group flex flex-col justify-between rounded-2xl border bg-gradient-to-br p-5 text-left transition-all ${action.color}`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#0B0F17]/70 text-slate-100">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-0.5 font-mono text-[10px] text-slate-300">
                      {action.badge}
                    </span>
                  </div>
                  <h2 className="mt-4 text-base font-semibold text-white">{action.title}</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {action.description}
                  </p>
                </div>
                <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-indigo-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-200">
                  <span>立即进入</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </button>
            );
          })}
        </section>

        {/* Knowledge Base Overview & Recent Workflow Runs */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Knowledge Bases Table */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111827] lg:col-span-7">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Database className="h-4 w-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-white">知识库概览</h3>
                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-slate-400 tabular-nums">
                  {kbs.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('knowledge')}
                className="flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                管理全部
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {loading ? (
              <div className="space-y-3 p-5">
                {[1, 2].map((n) => (
                  <div key={n} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
                ))}
              </div>
            ) : kbs.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <Database className="h-8 w-8 text-slate-600" />
                <p className="mt-3 text-sm text-slate-400">暂无知识库</p>
                <button
                  type="button"
                  onClick={() => onNavigate('knowledge')}
                  className="mt-3 rounded-lg bg-indigo-500/20 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-500/30"
                >
                  前往创建知识库
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] bg-white/[0.02] text-xs text-slate-400">
                      <th className="px-5 py-3 font-medium">知识库名称</th>
                      <th className="px-4 py-3 text-right font-medium">文档</th>
                      <th className="px-4 py-3 text-right font-medium">分块</th>
                      <th className="px-4 py-3 font-medium">分块策略</th>
                      <th className="px-5 py-3 text-right font-medium">更新时间</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {kbs.map((kb) => (
                      <tr
                        key={kb.id}
                        onClick={() => onNavigate('knowledge')}
                        className="cursor-pointer transition hover:bg-white/[0.03]"
                      >
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-100">{kb.name}</div>
                          <div className="mt-0.5 line-clamp-1 max-w-xs text-xs text-slate-500">
                            {kb.description || '无描述'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-300 tabular-nums">
                          {kb.doc_count}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-cyan-300 tabular-nums">
                          {kb.chunk_count}
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="rounded-md border border-white/[0.08] bg-[#161F30] px-2 py-0.5 font-mono text-[11px] text-slate-300">
                            {kb.chunk_size}/{kb.chunk_overlap}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs text-slate-500 tabular-nums">
                          {formatTime(kb.updated_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recent Workflow Runs */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111827] lg:col-span-5">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Activity className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-white">近期工作流执行记录</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('workflows')}
                className="flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
              >
                去运行
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {loading ? (
              <div className="space-y-3 p-5">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
                ))}
              </div>
            ) : runs.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
                <Workflow className="h-8 w-8 text-slate-600" />
                <p className="mt-3 text-sm text-slate-400">暂无工作流执行记录</p>
                <p className="mt-1 text-xs text-slate-500">
                  前往「自动化工作流」选择预设编排流并点击运行
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('workflows')}
                  className="mt-3 rounded-lg bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25"
                >
                  打开工作流画布
                </button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {runs.slice(0, 6).map((run) => {
                  const isSuccess = run.status === 'success';
                  return (
                    <div
                      key={run.id}
                      onClick={() => onNavigate('workflows')}
                      className="cursor-pointer px-5 py-3.5 transition hover:bg-white/[0.03]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {isSuccess ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                          )}
                          <span className="truncate text-sm font-medium text-slate-200">
                            {run.workflow_name || `工作流 ${run.workflow_id.slice(0, 8)}`}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            isSuccess
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {isSuccess ? '成功' : '失败'}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-xs text-slate-400">
                        输入：{run.input || '(空输入)'}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="flex items-center gap-1 font-mono">
                          <Clock className="h-3 w-3" />
                          {run.duration_ms}ms · {run.steps?.length ?? 0} 节点
                        </span>
                        <span className="tabular-nums">{formatTime(run.created_at)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick settings footer strip */}
            <div className="mt-auto flex items-center justify-between border-t border-white/[0.06] bg-white/[0.02] px-5 py-3 text-xs text-slate-400">
              <span>需要接入 Ollama 或 OpenAI 兼容模型？</span>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center gap-1 font-medium text-indigo-300 hover:text-indigo-200"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
                模型配置
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default DashboardPage;
