import React from 'react';
import {
  Cpu,
  Database,
  LayoutDashboard,
  MessageSquareText,
  RefreshCw,
  Settings as SettingsIcon,
  Sparkles,
  Workflow,
} from 'lucide-react';
import type { HealthResponse, Settings } from '../types/api';

export type NavTab = 'dashboard' | 'knowledge' | 'chat' | 'workflows' | 'settings';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  health: HealthResponse | null;
  healthStatus: 'loading' | 'online' | 'offline';
  settings: Settings | null;
  onRetryHealth?: () => void;
}

const LLM_LABELS: Record<string, string> = {
  local_fallback: '离线内置引擎',
  ollama: 'Ollama 本地',
  openai: 'OpenAI 兼容',
};

const EMBEDDING_LABELS: Record<string, string> = {
  local_tfidf: '本地 TF-IDF',
  ollama: 'Ollama 向量',
  openai: 'OpenAI 向量',
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  health,
  healthStatus,
  settings,
  onRetryHealth,
}) => {
  const navItems: Array<{
    id: NavTab;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    {
      id: 'dashboard',
      label: '概览工作台',
      subtitle: 'Dashboard',
      icon: LayoutDashboard,
    },
    {
      id: 'knowledge',
      label: '知识库管理',
      subtitle: 'RAG Index',
      icon: Database,
      badge: health?.counts?.knowledge_bases,
    },
    {
      id: 'chat',
      label: 'RAG 智能问答',
      subtitle: 'Grounded Chat',
      icon: MessageSquareText,
    },
    {
      id: 'workflows',
      label: '自动化工作流',
      subtitle: 'Visual DAG',
      icon: Workflow,
      badge: health?.counts?.workflows,
    },
    {
      id: 'settings',
      label: '模型与系统配置',
      subtitle: 'Providers',
      icon: SettingsIcon,
    },
  ];

  const llmProvider = settings?.llm_provider ?? 'local_fallback';
  const embProvider = settings?.embedding_provider ?? 'local_tfidf';

  return (
    <aside className="flex h-screen w-64 shrink-0 flex-col border-r border-white/[0.08] bg-[#0D1320] select-none">
      {/* Brand Header */}
      <div className="flex items-center gap-3 border-b border-white/[0.08] px-5 py-4">
        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-cyan-500 shadow-lg shadow-indigo-500/25">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            className="h-5 w-5 text-white"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3L4 7.5v9L12 21l8-4.5v-9L12 3z" />
            <path d="M12 12l8-4.5" />
            <path d="M12 12v9" />
            <path d="M12 12L4 7.5" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight text-white">VaultFlow</span>
            <span className="rounded-md border border-indigo-400/25 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
              {health?.version ? `v${health.version}` : 'v1.0'}
            </span>
          </div>
          <p className="truncate text-[11px] text-slate-400">私有化知识库与工作流</p>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="主导航">
        <div className="mb-2 px-2.5 text-[11px] font-medium tracking-wider text-slate-500 uppercase">
          工作区模块
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all ${
                isActive
                  ? 'border border-indigo-500/30 bg-indigo-500/15 text-white shadow-sm shadow-indigo-950/50'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
              }`}
            >
              {isActive && (
                <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-r-full bg-gradient-to-b from-indigo-400 to-cyan-400" />
              )}
              <Icon
                className={`h-4 w-4 shrink-0 transition-colors ${
                  isActive ? 'text-indigo-300' : 'text-slate-500 group-hover:text-slate-300'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{item.label}</div>
                <div
                  className={`truncate text-[10px] ${
                    isActive ? 'text-indigo-300/75' : 'text-slate-500'
                  }`}
                >
                  {item.subtitle}
                </div>
              </div>
              {typeof item.badge === 'number' && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                    isActive
                      ? 'bg-indigo-500/25 text-indigo-200'
                      : 'bg-white/[0.05] text-slate-400'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Status Panel */}
      <div className="space-y-2.5 border-t border-white/[0.08] p-3.5">
        {/* Backend connection pill */}
        <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#111827] px-3 py-2">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                healthStatus === 'online'
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                  : healthStatus === 'loading'
                    ? 'animate-pulse bg-amber-400'
                    : 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]'
              }`}
            />
            <span className="text-xs font-medium text-slate-200">
              {healthStatus === 'online'
                ? '后端服务在线'
                : healthStatus === 'loading'
                  ? '正在连接后端...'
                  : '后端连接失败'}
            </span>
          </div>
          {healthStatus === 'offline' && onRetryHealth ? (
            <button
              type="button"
              onClick={onRetryHealth}
              className="rounded-md p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
              title="重新检测后端连接"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="font-mono text-[10px] text-slate-500">
              {health?.db === 'sqlite' ? 'SQLite' : 'API'}
            </span>
          )}
        </div>

        {/* Active LLM & Embedding Provider Badge */}
        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          className="w-full rounded-xl border border-white/[0.07] bg-[#111827] p-2.5 text-left transition hover:border-indigo-500/35 hover:bg-[#161F30]"
          title="点击切换模型与向量引擎"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Sparkles className="h-3 w-3 text-indigo-400" />
              LLM 引擎
            </span>
            <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-medium text-indigo-300">
              {LLM_LABELS[llmProvider] ?? llmProvider}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Cpu className="h-3 w-3 text-cyan-400" />
              Embedding
            </span>
            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-medium text-cyan-300">
              {EMBEDDING_LABELS[embProvider] ?? embProvider}
            </span>
          </div>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
