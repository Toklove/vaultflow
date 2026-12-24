import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Info,
  Layers,
  Link2,
  Sliders,
  Trash2,
  Variable,
} from 'lucide-react';
import type {
  KnowledgeBase,
  WorkflowDetail,
  WorkflowEdge,
  WorkflowNode,
} from '../../types/api';
import { NODE_META, getAvailableVariables } from './nodeMeta';
import { renderNodeIcon } from './WorkflowCanvas';

interface NodeInspectorProps {
  workflow: WorkflowDetail | null;
  selectedNode: WorkflowNode | null;
  selectedEdge: WorkflowEdge | null;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  kbs: KnowledgeBase[];
  onUpdateNode: (nodeId: string, updater: (node: WorkflowNode) => WorkflowNode) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onUpdateWorkflowMeta: (patch: { name?: string; description?: string }) => void;
}

const inputBaseClass =
  'w-full rounded-lg bg-[#0B0F17] border border-white/10 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-400/70 focus:ring-1 focus:ring-indigo-400/40 transition-colors';

const labelBaseClass = 'block text-[11px] font-medium text-slate-300 mb-1';

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  workflow,
  selectedNode,
  selectedEdge,
  nodes,
  edges,
  kbs,
  onUpdateNode,
  onDeleteNode,
  onDeleteEdge,
  onUpdateWorkflowMeta,
}) => {
  const [copiedId, setCopiedId] = useState(false);

  const availableVars = useMemo(() => {
    if (!selectedNode) return [];
    return getAvailableVariables(selectedNode.id, nodes, edges);
  }, [selectedNode, nodes, edges]);

  const updateConfig = (key: string, value: any) => {
    if (!selectedNode) return;
    onUpdateNode(selectedNode.id, (n) => ({
      ...n,
      config: {
        ...(n.config || {}),
        [key]: value,
      },
    }));
  };

  const appendVariableToField = (fieldKey: string, token: string) => {
    if (!selectedNode) return;
    const current = String(selectedNode.config?.[fieldKey] ?? '');
    const next = current ? `${current}${current.endsWith(' ') || current.endsWith('\n') ? '' : ' '}${token}` : token;
    updateConfig(fieldKey, next);
  };

  const handleCopyId = (id: string) => {
    navigator.clipboard?.writeText(id).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1200);
  };

  // Edge selected inspector
  if (!selectedNode && selectedEdge) {
    const src = nodes.find((n) => n.id === selectedEdge.source);
    const tgt = nodes.find((n) => n.id === selectedEdge.target);
    return (
      <aside className="w-[320px] shrink-0 h-full bg-[#111827] border-l border-white/10 flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-sky-400" />
            <h3 className="text-xs font-semibold text-slate-100">连线属性</h3>
          </div>
          <button
            type="button"
            onClick={() => onDeleteEdge(selectedEdge.id)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            删除连线
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs text-slate-300 overflow-y-auto">
          <div className="p-3 rounded-xl bg-[#0B0F17] border border-white/10 space-y-2.5">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                上游源节点
              </div>
              <div className="font-medium text-slate-100">
                {src?.label || selectedEdge.source}{' '}
                <span className="font-mono text-[10px] text-slate-400">({selectedEdge.source})</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                分支句柄
              </div>
              <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-800 border border-white/10 text-slate-200">
                {selectedEdge.source_handle || 'default'}
              </span>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                下游目标节点
              </div>
              <div className="font-medium text-slate-100">
                {tgt?.label || selectedEdge.target}{' '}
                <span className="font-mono text-[10px] text-slate-400">({selectedEdge.target})</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            提示：选中连线后可按 <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-white/10 text-[10px]">Delete</kbd> 键或点击画布上的 × 图标快速删除。
          </p>
        </div>
      </aside>
    );
  }

  // No node selected -> Workflow overview & usage guide
  if (!selectedNode) {
    return (
      <aside className="w-[320px] shrink-0 h-full bg-[#111827] border-l border-white/10 flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <h3 className="text-xs font-semibold text-slate-100">工作流概览</h3>
        </div>

        <div className="p-4 space-y-5 overflow-y-auto flex-1">
          {workflow ? (
            <>
              <div className="space-y-3">
                <div>
                  <label className={labelBaseClass}>工作流名称</label>
                  <input
                    type="text"
                    value={workflow.name}
                    onChange={(e) => onUpdateWorkflowMeta({ name: e.target.value })}
                    className={inputBaseClass}
                    placeholder="输入工作流名称..."
                  />
                </div>
                <div>
                  <label className={labelBaseClass}>工作流描述</label>
                  <textarea
                    rows={3}
                    value={workflow.description || ''}
                    onChange={(e) => onUpdateWorkflowMeta({ description: e.target.value })}
                    className={`${inputBaseClass} resize-none`}
                    placeholder="描述该自动化编排的用途与适用场景..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-xl bg-[#0B0F17] border border-white/10">
                  <div className="text-[10px] text-slate-400">画布节点</div>
                  <div className="text-lg font-semibold text-slate-100 mt-0.5 font-mono">
                    {nodes.length}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#0B0F17] border border-white/10">
                  <div className="text-[10px] text-slate-400">拓扑连线</div>
                  <div className="text-lg font-semibold text-slate-100 mt-0.5 font-mono">
                    {edges.length}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400">请选择或新建一个工作流开始编排。</div>
          )}

          {/* Quick Usage Guide */}
          <div className="p-3.5 rounded-xl bg-indigo-500/[0.07] border border-indigo-400/20 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-200">
              <Info className="w-3.5 h-3.5 text-indigo-400" />
              快速上手指南
            </div>
            <ul className="space-y-2 text-[11px] text-slate-300/90 leading-relaxed">
              <li className="flex gap-2">
                <span className="text-indigo-400 font-mono">1.</span>
                <span>从左侧组件库点击或拖拽节点到画布，点击任意节点在右侧配置参数。</span>
              </li>
              <li className="flex gap-2">
                <span className="text-indigo-400 font-mono">2.</span>
                <span>
                  从节点右侧输出端口拖线（或点击再点击）连接到下游节点左侧输入端口。条件分支支持{' '}
                  <span className="text-emerald-300 font-mono">True</span> 与{' '}
                  <span className="text-amber-300 font-mono">False</span> 双路分发。
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-indigo-400 font-mono">3.</span>
                <span>
                  在提示词或模板中使用{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-900 text-cyan-300">{'{{input}}'}</code>{' '}
                  或{' '}
                  <code className="px-1 py-0.5 rounded bg-slate-900 text-cyan-300">
                    {'{{node_id.output}}'}
                  </code>{' '}
                  引用上游结果。
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-indigo-400 font-mono">4.</span>
                <span>点击顶部「运行工作流」，实时查看节点耗时、命中分支与分步执行追踪。</span>
              </li>
            </ul>
          </div>
        </div>
      </aside>
    );
  }

  // Node Selected Inspector
  const meta = NODE_META[selectedNode.type] ?? NODE_META.template;
  const cfg = selectedNode.config || {};

  const renderVariableChips = (fieldKey: string) => {
    if (availableVars.length === 0) return null;
    return (
      <div className="mt-1.5">
        <div className="flex items-center gap-1 text-[10px] text-slate-400 mb-1">
          <Variable className="w-3 h-3 text-indigo-400" />
          <span>点击插入可用变量：</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {availableVars.map((v) => (
            <button
              key={v.token}
              type="button"
              title={`插入 ${v.label}`}
              onClick={() => appendVariableToField(fieldKey, v.token)}
              className="px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-indigo-500/25 border border-white/10 hover:border-indigo-400/50 text-[10px] font-mono text-cyan-300 transition-colors"
            >
              {v.token}
            </button>
          ))}
        </div>
      </div>
    );
  };

  // Normalize headers display for http_request (supports both headers_json string and headers object)
  const headersJsonValue =
    typeof cfg.headers_json === 'string'
      ? cfg.headers_json
      : cfg.headers && typeof cfg.headers === 'object'
      ? JSON.stringify(cfg.headers, null, 2)
      : '{\n  "Content-Type": "application/json"\n}';

  let headersJsonError: string | null = null;
  if (selectedNode.type === 'http_request' && headersJsonValue.trim()) {
    try {
      const parsed = JSON.parse(headersJsonValue);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        headersJsonError = '请求头必须为 JSON 对象（例如 {"Content-Type": "application/json"}）';
      }
    } catch (err) {
      headersJsonError =
        err instanceof Error ? `JSON 语法错误：${err.message}` : '请求头 JSON 格式无效';
    }
  }

  return (
    <aside className="w-[320px] shrink-0 h-full bg-[#111827] border-l border-white/10 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-6 h-6 rounded-md flex items-center justify-center border shrink-0 ${meta.badgeBg}`}
          >
            {renderNodeIcon(selectedNode.type, 'w-3.5 h-3.5')}
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100 truncate">节点配置</div>
            <div className="text-[10px] text-slate-400">{meta.title}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onDeleteNode(selectedNode.id)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors shrink-0"
        >
          <Trash2 className="w-3 h-3" />
          删除
        </button>
      </div>

      {/* Config Form Body */}
      <div className="p-4 space-y-4 overflow-y-auto flex-1">
        {/* Common Metadata */}
        <div className="space-y-3 pb-3.5 border-b border-white/10">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-slate-300">节点 ID</label>
              <button
                type="button"
                onClick={() => handleCopyId(`{{${selectedNode.id}.output}}`)}
                className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-cyan-300 transition-colors"
                title="复制变量引用"
              >
                {copiedId ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-300">已复制变量</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>复制引用</span>
                  </>
                )}
              </button>
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-[#0B0F17]/70 border border-white/5 text-xs font-mono text-slate-400">
              {selectedNode.id}
            </div>
          </div>

          <div>
            <label className={labelBaseClass}>节点名称</label>
            <input
              type="text"
              value={selectedNode.label}
              onChange={(e) =>
                onUpdateNode(selectedNode.id, (n) => ({ ...n, label: e.target.value }))
              }
              className={inputBaseClass}
              placeholder={meta.defaultLabel}
            />
          </div>
        </div>

        {/* Type-specific Configuration */}
        <div className="space-y-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
            <Sliders className="w-3.5 h-3.5 text-indigo-400" />
            <span>参数配置</span>
          </div>

          {selectedNode.type === 'trigger' && (
            <div>
              <label className={labelBaseClass}>默认示例输入 (sample_input)</label>
              <textarea
                rows={4}
                value={cfg.sample_input ?? ''}
                onChange={(e) => updateConfig('sample_input', e.target.value)}
                className={`${inputBaseClass} resize-y`}
                placeholder="调试运行时将自动填充到此处的示例输入..."
              />
              <p className="mt-1.5 text-[10px] text-slate-400 leading-relaxed">
                下游任意节点均可通过{' '}
                <code className="text-emerald-300 font-mono">{'{{input}}'}</code> 获取本次触发的用户输入。
              </p>
            </div>
          )}

          {selectedNode.type === 'rag_retrieve' && (
            <>
              <div>
                <label className={labelBaseClass}>目标知识库</label>
                <select
                  value={
                    cfg.kb_id ??
                    (Array.isArray(cfg.kb_ids) && cfg.kb_ids.length > 0 ? cfg.kb_ids[0] : '')
                  }
                    onChange={(e) => {
                      const nextKbId = e.target.value;
                      onUpdateNode(selectedNode.id, (n) => {
                        const nextConfig: Record<string, any> = {
                          ...(n.config || {}),
                          kb_id: nextKbId,
                        };
                        delete nextConfig.kb_ids;
                        return { ...n, config: nextConfig };
                      });
                    }}
                  className={inputBaseClass}
                >
                  <option value="">自动选择 / 默认全部知识库</option>
                  {kbs.map((kb) => (
                    <option key={kb.id} value={kb.id}>
                      {kb.name} ({kb.doc_count} 文档 · {kb.chunk_count} 分块)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelBaseClass}>检索查询模板 (query_template)</label>
                <input
                  type="text"
                  value={cfg.query_template ?? cfg.query ?? '{{input}}'}
                  onChange={(e) => updateConfig('query_template', e.target.value)}
                  className={`${inputBaseClass} font-mono`}
                  placeholder="{{input}}"
                />
                {renderVariableChips('query_template')}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={labelBaseClass}>召回模式 (mode)</label>
                  <select
                    value={cfg.mode ?? 'hybrid'}
                    onChange={(e) => updateConfig('mode', e.target.value)}
                    className={inputBaseClass}
                  >
                    <option value="hybrid">混合检索 (Hybrid)</option>
                    <option value="vector">语义向量 (Vector)</option>
                    <option value="keyword">BM25 关键词 (Keyword)</option>
                  </select>
                </div>
                <div>
                  <label className={labelBaseClass}>Top K ({cfg.top_k ?? 4})</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={cfg.top_k ?? 4}
                    onChange={(e) =>
                      updateConfig('top_k', Math.max(1, Math.min(20, Number(e.target.value) || 4)))
                    }
                    className={inputBaseClass}
                  />
                </div>
              </div>
            </>
          )}

          {selectedNode.type === 'llm' && (
            <>
              <div>
                <label className={labelBaseClass}>系统提示词 (system_prompt)</label>
                <textarea
                  rows={3}
                  value={cfg.system_prompt ?? ''}
                  onChange={(e) => updateConfig('system_prompt', e.target.value)}
                  className={`${inputBaseClass} resize-y`}
                  placeholder="设定角色、输出风格与合规约束..."
                />
              </div>

              <div>
                <label className={labelBaseClass}>用户提示词 (user_prompt)</label>
                <textarea
                  rows={5}
                  value={cfg.user_prompt ?? ''}
                  onChange={(e) => updateConfig('user_prompt', e.target.value)}
                  className={`${inputBaseClass} font-mono resize-y`}
                  placeholder="问题：{{input}}\n参考：{{rag_1.output}}"
                />
                {renderVariableChips('user_prompt')}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-300">
                    采样温度 (temperature)
                  </label>
                  <span className="text-[11px] font-mono text-indigo-300">
                    {Number(cfg.temperature ?? 0.3).toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={Number(cfg.temperature ?? 0.3)}
                  onChange={(e) => updateConfig('temperature', parseFloat(e.target.value))}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                  <span>严谨确定 (0.0)</span>
                  <span>创意发散 (1.0)</span>
                </div>
              </div>

              <div>
                <label className={labelBaseClass}>覆盖模型名称 (可选 model_override)</label>
                <input
                  type="text"
                  value={cfg.model_override ?? ''}
                  onChange={(e) => updateConfig('model_override', e.target.value)}
                  className={`${inputBaseClass} font-mono`}
                  placeholder="留空则使用系统默认 LLM 配置"
                />
              </div>
            </>
          )}

          {selectedNode.type === 'condition' && (
            <>
              <div>
                <label className={labelBaseClass}>判断表达式 (expression)</label>
                <input
                  type="text"
                  value={cfg.expression ?? '{{input}}'}
                  onChange={(e) => updateConfig('expression', e.target.value)}
                  className={`${inputBaseClass} font-mono`}
                  placeholder="{{rag_1.output}}"
                />
                {renderVariableChips('expression')}
              </div>

              <div>
                <label className={labelBaseClass}>运算符 (operator)</label>
                <select
                  value={cfg.operator ?? 'not_empty'}
                  onChange={(e) => updateConfig('operator', e.target.value)}
                  className={inputBaseClass}
                >
                  <option value="not_empty">非空 (not_empty)</option>
                  <option value="contains">包含子串 (contains)</option>
                  <option value="equals">完全等于 (equals)</option>
                  <option value="gt_length">字符长度大于 (gt_length)</option>
                </select>
              </div>

              {cfg.operator !== 'not_empty' && (
                <div>
                  <label className={labelBaseClass}>
                    {cfg.operator === 'gt_length' ? '最小字符数 (value)' : '比较目标值 (value)'}
                  </label>
                  <input
                    type={cfg.operator === 'gt_length' ? 'number' : 'text'}
                    value={cfg.value ?? ''}
                    onChange={(e) => updateConfig('value', e.target.value)}
                    className={inputBaseClass}
                    placeholder={cfg.operator === 'gt_length' ? '例如: 20' : '输入关键字或目标字符串'}
                  />
                </div>
              )}

              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200/90 leading-relaxed">
                满足条件时执行 <span className="text-emerald-300 font-semibold">True</span> 端口连线，不满足则走{' '}
                <span className="text-amber-300 font-semibold">False</span> 端口，未命中的分支节点将自动标记为「已跳过」。
              </div>
            </>
          )}

          {selectedNode.type === 'http_request' && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className={labelBaseClass}>方法</label>
                  <select
                    value={(cfg.method ?? 'POST').toUpperCase()}
                    onChange={(e) => updateConfig('method', e.target.value)}
                    className={inputBaseClass}
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className={labelBaseClass}>超时 (秒)</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={cfg.timeout_sec ?? 10}
                    onChange={(e) =>
                      updateConfig('timeout_sec', Math.max(1, Number(e.target.value) || 10))
                    }
                    className={inputBaseClass}
                  />
                </div>
              </div>

              <div>
                <label className={labelBaseClass}>请求地址 (url)</label>
                <input
                  type="text"
                  value={cfg.url ?? ''}
                  onChange={(e) => updateConfig('url', e.target.value)}
                  className={`${inputBaseClass} font-mono`}
                  placeholder="https://api.example.com/webhook"
                />
              </div>

              <div>
                <label className={labelBaseClass}>请求头 JSON (headers_json)</label>
                <textarea
                  rows={3}
                  value={headersJsonValue}
                  onChange={(e) => updateConfig('headers_json', e.target.value)}
                  className={`${inputBaseClass} font-mono resize-y ${
                    headersJsonError ? 'border-amber-500/70 focus:border-amber-400' : ''
                  }`}
                  placeholder='{"Content-Type": "application/json"}'
                />
                {headersJsonError && (
                  <div className="mt-1.5 flex items-start gap-1.5 text-[10px] text-amber-300 leading-snug">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                    <span>{headersJsonError}</span>
                  </div>
                )}
              </div>

              <div>
                <label className={labelBaseClass}>请求体模板 (body_template)</label>
                <textarea
                  rows={4}
                  value={cfg.body_template ?? ''}
                  onChange={(e) => updateConfig('body_template', e.target.value)}
                  className={`${inputBaseClass} font-mono resize-y`}
                  placeholder='{"text": "{{llm_1.output}}"}'
                />
                {renderVariableChips('body_template')}
              </div>
            </>
          )}

          {selectedNode.type === 'template' && (
            <>
              <div>
                <label className={labelBaseClass}>输出模板 (template)</label>
                <textarea
                  rows={7}
                  value={cfg.template ?? ''}
                  onChange={(e) => updateConfig('template', e.target.value)}
                  className={`${inputBaseClass} font-mono resize-y`}
                  placeholder={'### 最终报告\n\n{{llm_1.output}}'}
                />
                {renderVariableChips('template')}
              </div>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                支持 Markdown 与双大括号插值语法（如{' '}
                <code className="text-rose-300 font-mono">{'{{input}}'}</code>、
                <code className="text-rose-300 font-mono">{'{{node_id.output}}'}</code>），最后一个成功执行的节点输出将作为工作流最终返回值。
              </p>
            </>
          )}
        </div>
      </div>
    </aside>
  );
};
