import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  Eye,
  History,
  Loader2,
  MinusCircle,
  Play,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import type { WorkflowRun, WorkflowStepResult } from '../../types/api';
import { MarkdownView } from '../rag/MarkdownView';
import { NODE_META } from './nodeMeta';

interface RunPanelProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  activeTab: 'debug' | 'history';
  onTabChange: (tab: 'debug' | 'history') => void;
  runInput: string;
  onRunInputChange: (val: string) => void;
  isRunning: boolean;
  isDirty: boolean;
  activeRun: WorkflowRun | null;
  runHistory: WorkflowRun[];
  isLoadingHistory: boolean;
  onExecute: () => void;
  onRefreshHistory: () => void;
  onSelectHistoryRun: (run: WorkflowRun) => void;
  onFocusNode: (nodeId: string) => void;
}

function formatTime(iso?: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const RunPanel: React.FC<RunPanelProps> = ({
  isOpen,
  onToggleOpen,
  activeTab,
  onTabChange,
  runInput,
  onRunInputChange,
  isRunning,
  isDirty,
  activeRun,
  runHistory,
  isLoadingHistory,
  onExecute,
  onRefreshHistory,
  onSelectHistoryRun,
  onFocusNode,
}) => {
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [outputViewMode, setOutputViewMode] = useState<'preview' | 'raw'>('preview');

  const toggleStep = (nodeId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const copyFinalOutput = () => {
    if (!activeRun?.output) return;
    navigator.clipboard?.writeText(activeRun.output).catch(() => {});
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 1400);
  };

  const renderStepBadge = (step: WorkflowStepResult) => {
    if (step.status === 'success') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <CheckCircle2 className="w-3 h-3" />
          成功
        </span>
      );
    }
    if (step.status === 'skipped') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-slate-700/40 text-slate-400 border border-slate-600/40">
          <MinusCircle className="w-3 h-3" />
          跳过
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30">
        <AlertCircle className="w-3 h-3" />
        失败
      </span>
    );
  };

  const renderStepTimeline = (run: WorkflowRun) => (
    <div className="space-y-1.5">
      {run.steps.map((step, idx) => {
        const isExpanded = Boolean(expandedSteps[step.node_id]);
        const meta = NODE_META[step.node_type as keyof typeof NODE_META];
        return (
          <div
            key={`${run.id}-${step.node_id}-${idx}`}
            className={`rounded-lg border transition-colors ${
              step.status === 'error'
                ? 'bg-rose-950/20 border-rose-500/30'
                : step.status === 'skipped'
                ? 'bg-[#0B0F17]/60 border-white/5 opacity-75'
                : 'bg-[#0B0F17]/90 border-white/10 hover:border-indigo-400/40'
            }`}
          >
            <div
              onClick={() => {
                toggleStep(step.node_id);
                onFocusNode(step.node_id);
              }}
              className="px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-slate-400">
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </span>
                <span className="text-[10px] font-mono text-slate-500 w-4">{idx + 1}.</span>
                <span className="text-xs font-medium text-slate-100 truncate">
                  {step.node_label || step.node_id}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded border hidden sm:inline-block ${
                    meta?.badgeBg || 'bg-slate-800 text-slate-300 border-white/10'
                  }`}
                >
                  {meta?.title || step.node_type}
                </span>
                <span className="text-[10px] font-mono text-slate-500 truncate hidden md:inline">
                  {step.node_id}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10px] font-mono text-slate-400">{step.duration_ms}ms</span>
                {renderStepBadge(step)}
              </div>
            </div>

            {isExpanded && (
              <div className="px-3 pb-2.5 pt-1 border-t border-white/5 space-y-2 text-[11px]">
                {step.input_preview && (
                  <div>
                    <div className="text-[10px] text-slate-400 mb-0.5">输入预览 (input_preview)</div>
                    <pre className="p-2 rounded bg-slate-950/80 border border-white/5 text-slate-300 font-mono whitespace-pre-wrap break-all max-h-24 overflow-y-auto">
                      {step.input_preview}
                    </pre>
                  </div>
                )}
                {step.error && (
                  <div>
                    <div className="text-[10px] text-rose-400 mb-0.5">错误信息</div>
                    <pre className="p-2 rounded bg-rose-950/40 border border-rose-500/30 text-rose-200 font-mono whitespace-pre-wrap break-all">
                      {step.error}
                    </pre>
                  </div>
                )}
                <div>
                  <div className="text-[10px] text-slate-400 mb-0.5">节点输出 (output)</div>
                  <pre className="p-2 rounded bg-slate-950/80 border border-white/5 text-slate-200 font-mono whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                    {step.output || (step.status === 'skipped' ? '（条件未命中，已跳过执行）' : '（空）')}
                  </pre>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      className={`border-t border-white/10 bg-[#111827] flex flex-col shrink-0 transition-[height] duration-200 ${
        isOpen ? 'h-[300px]' : 'h-[40px]'
      }`}
    >
      {/* Header Bar */}
      <div className="h-[40px] px-4 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onTabChange('debug');
              if (!isOpen) onToggleOpen();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab === 'debug' && isOpen
                ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            调试运行
          </button>
          <button
            type="button"
            onClick={() => {
              onTabChange('history');
              if (!isOpen) onToggleOpen();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab === 'history' && isOpen
                ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            运行历史
            {runHistory.length > 0 && (
              <span className="px-1.5 py-0 rounded-full text-[10px] bg-slate-800 text-slate-300 font-mono">
                {runHistory.length}
              </span>
            )}
          </button>

          {activeRun && (
            <div className="ml-3 hidden md:flex items-center gap-2 text-[11px] text-slate-400">
              <span
                className={`w-2 h-2 rounded-full ${
                  activeRun.status === 'success' ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              <span>
                最近查看：{activeRun.status === 'success' ? '成功' : '失败'} ·{' '}
                <span className="font-mono text-slate-300">{activeRun.duration_ms}ms</span>
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleOpen}
          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 px-2 py-1 rounded hover:bg-white/5"
        >
          {isOpen ? (
            <>
              <span>收起面板</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              <span>展开调试与历史</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>

      {/* Body */}
      {isOpen && (
        <div className="flex-1 min-h-0 overflow-hidden">
          {activeTab === 'debug' ? (
            <div className="h-full grid grid-cols-12 divide-x divide-white/10">
              {/* Left: Input & Execute */}
              <div className="col-span-4 p-3 flex flex-col gap-2.5 min-h-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">
                    触发输入参数 (input)
                  </span>
                  {isDirty && (
                    <span className="text-[10px] text-amber-300">执行前将自动保存改动</span>
                  )}
                </div>
                <textarea
                  value={runInput}
                  onChange={(e) => onRunInputChange(e.target.value)}
                  placeholder="输入要测试的提问或文本数据..."
                  className="flex-1 min-h-0 w-full rounded-lg bg-[#0B0F17] border border-white/10 p-2.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-400/70 resize-none"
                />
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={onExecute}
                  className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-medium flex items-center justify-center gap-1.5 shadow-sm transition-colors"
                >
                  {isRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>正在执行工作流...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>立即执行</span>
                    </>
                  )}
                </button>
              </div>

              {/* Middle: Final Output */}
              <div className="col-span-4 p-3 flex flex-col gap-2 min-h-0">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-300">最终输出结果</span>
                    {activeRun && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          activeRun.status === 'success'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        {activeRun.status === 'success' ? '完成' : '异常'} · {activeRun.duration_ms}ms
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {activeRun?.output && (
                      <div className="inline-flex items-center rounded-md bg-[#0B0F17] border border-white/10 p-0.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setOutputViewMode('preview')}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
                            outputViewMode === 'preview'
                              ? 'bg-indigo-500/25 text-indigo-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Eye className="w-2.5 h-2.5" />
                          <span>预览</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setOutputViewMode('raw')}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
                            outputViewMode === 'raw'
                              ? 'bg-indigo-500/25 text-indigo-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Code2 className="w-2.5 h-2.5" />
                          <span>原文</span>
                        </button>
                      </div>
                    )}
                    {activeRun?.output && (
                      <button
                        type="button"
                        onClick={copyFinalOutput}
                        className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-200"
                      >
                        {copiedOutput ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-300">已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>复制</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 min-h-0 rounded-lg bg-[#0B0F17] border border-white/10 p-3 overflow-y-auto">
                  {isRunning ? (
                    <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                      <span>等待节点执行返回...</span>
                    </div>
                  ) : activeRun ? (
                    activeRun.output ? (
                      outputViewMode === 'preview' ? (
                        <MarkdownView
                          content={activeRun.output}
                          className="text-xs [&_p]:text-xs [&_li]:text-xs [&_h1]:text-sm [&_h2]:text-xs [&_h3]:text-xs"
                        />
                      ) : (
                        <pre className="text-xs text-slate-200 whitespace-pre-wrap break-words leading-relaxed font-mono">
                          {activeRun.output}
                        </pre>
                      )
                    ) : (
                      <div className="text-xs text-slate-400">（无最终文本输出）</div>
                    )
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-slate-500">
                      点击「立即执行」运行当前工作流并查看输出
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Step-by-step Trace */}
              <div className="col-span-4 p-3 flex flex-col gap-2 min-h-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">
                    分步执行追踪 (点击定位画布节点)
                  </span>
                  {activeRun && (
                    <span className="text-[10px] text-slate-400 font-mono">
                      {activeRun.steps.length} 步
                    </span>
                  )}
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
                  {activeRun ? (
                    renderStepTimeline(activeRun)
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-slate-500">
                      执行后将展示各节点耗时、分支命中与输入输出详情
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Tab 2: Run History */
            <div className="h-full grid grid-cols-12 divide-x divide-white/10">
              {/* History List */}
              <div className="col-span-5 p-3 flex flex-col gap-2 min-h-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">历史执行记录</span>
                  <button
                    type="button"
                    onClick={onRefreshHistory}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 px-1.5 py-0.5 rounded hover:bg-white/5"
                  >
                    <RefreshCw className={`w-3 h-3 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                    刷新
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
                  {runHistory.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-slate-500">
                      暂无历史运行记录
                    </div>
                  ) : (
                    runHistory.map((run) => {
                      const isSelected = activeRun?.id === run.id;
                      return (
                        <button
                          key={run.id}
                          type="button"
                          onClick={() => onSelectHistoryRun(run)}
                          className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                            isSelected
                              ? 'bg-indigo-500/15 border-indigo-400/50'
                              : 'bg-[#0B0F17]/80 border-white/10 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full border ${
                                run.status === 'success'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              }`}
                            >
                              {run.status === 'success' ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <AlertCircle className="w-3 h-3" />
                              )}
                              {run.status === 'success' ? '成功' : '失败'}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 font-mono">
                              <Clock className="w-3 h-3" />
                              {run.duration_ms}ms · {formatTime(run.created_at)}
                            </span>
                          </div>
                          <div className="text-xs text-slate-200 truncate">
                            {run.input || '（空输入）'}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Selected Historical Run Detail */}
              <div className="col-span-7 p-3 flex flex-col gap-2 min-h-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">
                    执行链路详情 {activeRun ? `(${formatTime(activeRun.created_at)})` : ''}
                  </span>
                  {activeRun && (
                    <span className="text-[10px] text-slate-400">
                      画布已同步高亮本次运行状态
                    </span>
                  )}
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
                  {activeRun ? (
                    <div className="space-y-3">
                      <div className="p-2.5 rounded-lg bg-[#0B0F17] border border-white/10">
                        <div className="text-[10px] text-slate-400 mb-1">最终输出</div>
                        <div className="max-h-28 overflow-y-auto">
                          {activeRun.output ? (
                            <MarkdownView
                              content={activeRun.output}
                              className="text-xs [&_p]:text-xs [&_li]:text-xs [&_h1]:text-sm [&_h2]:text-xs [&_h3]:text-xs"
                            />
                          ) : (
                            <div className="text-xs text-slate-400">（无输出）</div>
                          )}
                        </div>
                      </div>
                      {renderStepTimeline(activeRun)}
                    </div>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-slate-500">
                      点击左侧记录查看完整执行步骤与输出
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
