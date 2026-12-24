import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  LayoutGrid,
  Loader2,
  Maximize2,
  Play,
  Plus,
  Save,
  Trash2,
  Workflow as WorkflowIcon,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  KnowledgeBase,
  WorkflowDetail,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowRun,
  WorkflowStepResult,
  WorkflowSummary,
} from '../types/api';
import {
  NODE_META,
  NODE_TYPE_ORDER,
  NODE_WIDTH,
  autoLayoutNodes,
  createStarterWorkflowGraph,
  generateEdgeId,
  generateNodeId,
} from '../components/workflow/nodeMeta';
import {
  WorkflowCanvas,
  renderNodeIcon,
  type CanvasViewport,
} from '../components/workflow/WorkflowCanvas';
import { NodeInspector } from '../components/workflow/NodeInspector';
import { RunPanel } from '../components/workflow/RunPanel';
import { useToast } from '../components/Toast';

export interface WorkflowPageProps {
  onDirtyChange?: (dirty: boolean) => void;
  onDataChanged?: () => void;
}

function wouldCreateCycle(
  edges: WorkflowEdge[],
  sourceId: string,
  targetId: string
): boolean {
  if (sourceId === targetId) return true;
  // Adding sourceId -> targetId creates a cycle iff sourceId is already reachable from targetId
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.source) ?? [];
    list.push(e.target);
    adj.set(e.source, list);
  }
  const visited = new Set<string>([targetId]);
  const queue: string[] = [targetId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adj.get(curr) ?? []) {
      if (next === sourceId) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

export const WorkflowPage: React.FC<WorkflowPageProps> = ({
  onDirtyChange,
  onDataChanged,
}) => {
  const toast = useToast();
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [currentWorkflow, setCurrentWorkflow] = useState<WorkflowDetail | null>(null);
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(null);

  const [viewport, setViewport] = useState<CanvasViewport>({ x: 40, y: 40, zoom: 0.95 });

  // Run panel state
  const [runPanelOpen, setRunPanelOpen] = useState(false);
  const [runPanelTab, setRunPanelTab] = useState<'debug' | 'history'>('debug');
  const [runInput, setRunInput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [activeRun, setActiveRun] = useState<WorkflowRun | null>(null);
  const [runHistory, setRunHistory] = useState<WorkflowRun[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Modals & menus
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newWfName, setNewWfName] = useState('');
  const [newWfDesc, setNewWfDesc] = useState('');
  const [newWfTemplate, setNewWfTemplate] = useState<'starter' | 'blank'>('starter');
  const [isCreating, setIsCreating] = useState(false);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingSwitchWfId, setPendingSwitchWfId] = useState<string | null>(null);

  const switcherRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const lastFittedWfIdRef = useRef<string | null>(null);
  const onDirtyChangeRef = useRef(onDirtyChange);
  const onDataChangedRef = useRef(onDataChanged);

  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);

  useEffect(() => {
    onDataChangedRef.current = onDataChanged;
  }, [onDataChanged]);

  useEffect(() => {
    onDirtyChangeRef.current?.(isDirty);
  }, [isDirty]);

  useEffect(() => {
    return () => {
      onDirtyChangeRef.current?.(false);
    };
  }, []);

  const showNotice = useCallback(
    (type: 'success' | 'error' | 'info' | 'warning', text: string) => {
      if (type === 'success') toast.success(text);
      else if (type === 'error') toast.error(text);
      else if (type === 'warning') toast.warning(text);
      else toast.info(text);
    },
    [toast]
  );

  // Close workflow dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fitViewForNodes = useCallback((nodes: WorkflowNode[]) => {
    if (!nodes || nodes.length === 0) {
      setViewport({ x: 60, y: 60, zoom: 0.95 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + NODE_WIDTH);
      maxY = Math.max(maxY, n.position.y + 150);
    }
    const graphW = Math.max(320, maxX - minX);
    const graphH = Math.max(200, maxY - minY);

    const rect = canvasWrapRef.current?.getBoundingClientRect();
    // Accurate fallback accounts for 256px app sidebar + 216px palette + 320px inspector
    const availW = rect && rect.width > 120 ? rect.width : Math.max(480, window.innerWidth - 256 - 216 - 320);
    const availH = rect && rect.height > 120 ? rect.height : Math.max(360, window.innerHeight - 120);

    const padX = 56;
    const padY = 64;
    const rawZoom = Math.min((availW - padX) / graphW, (availH - padY) / graphH);
    const zoom = Number(Math.min(1.05, Math.max(0.35, rawZoom)).toFixed(2));
    const offsetX = Math.round((availW - graphW * zoom) / 2 - minX * zoom);
    const offsetY = Math.round((availH - graphH * zoom) / 2 - minY * zoom);
    setViewport({ x: offsetX, y: offsetY, zoom });
  }, []);

  // Re-fit using exact measured canvas bounds once initial loading completes or workflow switches
  useEffect(() => {
    if (isLoading || !currentWorkflow) return;
    if (lastFittedWfIdRef.current === currentWorkflow.id) return;
    lastFittedWfIdRef.current = currentWorkflow.id;
    const rafId = window.requestAnimationFrame(() => {
      fitViewForNodes(currentWorkflow.nodes);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isLoading, currentWorkflow, fitViewForNodes]);

  const loadRunHistory = useCallback(async (wfId: string) => {
    setIsLoadingHistory(true);
    try {
      const runs = await api.listWorkflowRuns(wfId);
      setRunHistory(runs);
    } catch {
      setRunHistory([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  const selectWorkflowById = useCallback(
    async (wfId: string) => {
      try {
        const detail = await api.getWorkflow(wfId);
        setCurrentWorkflow(detail);
        setIsDirty(false);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setHighlightedNodeId(null);
        setActiveRun(null);

        const triggerNode = detail.nodes.find((n) => n.type === 'trigger');
        setRunInput(String(triggerNode?.config?.sample_input ?? ''));
        fitViewForNodes(detail.nodes);
        void loadRunHistory(detail.id);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : '加载工作流失败');
      }
    },
    [fitViewForNodes, loadRunHistory, showNotice]
  );

  // Initial load: workflows + knowledge bases
  useEffect(() => {
    let active = true;
    const init = async () => {
      setIsLoading(true);
      try {
        const [wfList, kbList] = await Promise.all([
          api.listWorkflows(),
          api.listKbs().catch(() => [] as KnowledgeBase[]),
        ]);
        if (!active) return;
        setWorkflows(wfList);
        setKbs(kbList);
        if (wfList.length > 0) {
          await selectWorkflowById(wfList[0].id);
        }
      } catch (err) {
        if (active) {
          showNotice('error', err instanceof Error ? err.message : '无法加载工作流列表');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [selectWorkflowById, showNotice]);

  // Save workflow handler
  const handleSave = useCallback(
    async (silent = false): Promise<WorkflowDetail | null> => {
      if (!currentWorkflow) return null;
      setIsSaving(true);
      try {
        const updated = await api.updateWorkflow(currentWorkflow.id, {
          name: currentWorkflow.name.trim() || '未命名工作流',
          description: currentWorkflow.description || '',
          nodes: currentWorkflow.nodes,
          edges: currentWorkflow.edges,
        });
        setCurrentWorkflow(updated);
        setIsDirty(false);
        setWorkflows((prev) =>
          prev.map((w) =>
            w.id === updated.id
              ? {
                  ...w,
                  name: updated.name,
                  description: updated.description,
                  node_count: updated.nodes.length,
                  edge_count: updated.edges.length,
                  updated_at: updated.updated_at,
                }
              : w
          )
        );
        if (!silent) showNotice('success', '工作流已保存');
        onDataChangedRef.current?.();
        return updated;
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : '保存工作流失败');
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [currentWorkflow, showNotice]
  );

  // Ctrl+S / Cmd+S keyboard shortcut to save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (currentWorkflow && !isSaving) {
          void handleSave();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentWorkflow, handleSave, isSaving]);

  // Create new workflow
  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newWfName.trim() || '新建自动化工作流';
    setIsCreating(true);
    try {
      const graph =
        newWfTemplate === 'starter'
          ? createStarterWorkflowGraph(kbs[0]?.id)
          : {
              nodes: [
                {
                  id: 'trigger_1',
                  type: 'trigger' as WorkflowNodeType,
                  label: '用户输入触发',
                  position: { x: 100, y: 200 },
                  config: { ...NODE_META.trigger.defaultConfig },
                },
              ],
              edges: [] as WorkflowEdge[],
            };

      const created = await api.createWorkflow({
        name,
        description: newWfDesc.trim(),
        nodes: graph.nodes,
        edges: graph.edges,
      });

      const refreshedList = await api.listWorkflows();
      setWorkflows(refreshedList);
      setCurrentWorkflow(created);
      setIsDirty(false);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setActiveRun(null);
      setRunHistory([]);
      const triggerNode = created.nodes.find((n) => n.type === 'trigger');
      setRunInput(String(triggerNode?.config?.sample_input || ''));
      fitViewForNodes(created.nodes);
      setCreateModalOpen(false);
      setNewWfName('');
      setNewWfDesc('');
      onDataChangedRef.current?.();
      showNotice('success', `已创建工作流「${created.name}」`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '创建工作流失败');
    } finally {
      setIsCreating(false);
    }
  };

  // Delete workflow
  const handleDeleteWorkflow = async () => {
    if (!currentWorkflow) return;
    setIsDeleting(true);
    try {
      const deletedName = currentWorkflow.name;
      await api.deleteWorkflow(currentWorkflow.id);
      const remaining = workflows.filter((w) => w.id !== currentWorkflow.id);
      setWorkflows(remaining);
      setDeleteConfirmOpen(false);
      if (remaining.length > 0) {
        await selectWorkflowById(remaining[0].id);
      } else {
        setCurrentWorkflow(null);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setHighlightedNodeId(null);
        setIsDirty(false);
        setActiveRun(null);
        setRunHistory([]);
        setRunPanelOpen(false);
      }
      onDataChangedRef.current?.();
      showNotice('info', `已删除工作流「${deletedName}」`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '删除工作流失败');
    } finally {
      setIsDeleting(false);
    }
  };

  // Graph mutations
  const addNode = useCallback(
    (type: WorkflowNodeType, explicitPos?: { x: number; y: number }) => {
      if (!currentWorkflow) return;
      const meta = NODE_META[type];
      const newId = generateNodeId(type, currentWorkflow.nodes);

      let position = explicitPos;
      if (!position) {
        if (currentWorkflow.nodes.length === 0) {
          position = { x: 100, y: 180 };
        } else {
          const rightMost = currentWorkflow.nodes.reduce((best, n) =>
            n.position.x > best.position.x ? n : best
          );
          const candidateX = rightMost.position.x + 320;
          const candidateY = rightMost.position.y + ((currentWorkflow.nodes.length % 3) - 1) * 44;
          position = {
            x: Math.round(candidateX),
            y: Math.max(60, Math.round(candidateY)),
          };
        }
      }

      const defaultConfig = { ...meta.defaultConfig };
      if (type === 'rag_retrieve' && kbs.length > 0) {
        defaultConfig.kb_id = kbs[0].id;
      }

      const newNode: WorkflowNode = {
        id: newId,
        type,
        label: meta.defaultLabel,
        position,
        config: defaultConfig,
      };

      setCurrentWorkflow((prev) =>
        prev ? { ...prev, nodes: [...prev.nodes, newNode] } : prev
      );
      setSelectedNodeId(newId);
      setSelectedEdgeId(null);
      setIsDirty(true);
    },
    [currentWorkflow, kbs]
  );

  const handleMoveNode = useCallback(
    (nodeId: string, position: { x: number; y: number }) => {
      setCurrentWorkflow((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, position } : n)),
        };
      });
      setIsDirty(true);
    },
    []
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, updater: (node: WorkflowNode) => WorkflowNode) => {
      setCurrentWorkflow((prev) => {
        if (!prev) return prev;
        const nextNodes = prev.nodes.map((n) => (n.id === nodeId ? updater(n) : n));
        return { ...prev, nodes: nextNodes };
      });
      setIsDirty(true);
    },
    []
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      setCurrentWorkflow((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          nodes: prev.nodes.filter((n) => n.id !== nodeId),
          edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        };
      });
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
      setIsDirty(true);
    },
    [selectedNodeId]
  );

  const handleConnect = useCallback(
    (sourceId: string, targetId: string, sourceHandle: 'default' | 'true' | 'false') => {
      if (!currentWorkflow) return;
      if (sourceId === targetId) return;

      const duplicate = currentWorkflow.edges.some(
        (e) =>
          e.source === sourceId &&
          e.target === targetId &&
          (e.source_handle || 'default') === sourceHandle
      );
      if (duplicate) {
        showNotice('info', '该连线已存在');
        return;
      }

      if (wouldCreateCycle(currentWorkflow.edges, sourceId, targetId)) {
        showNotice('warning', '无法创建循环连线：工作流必须为有向无环图 (DAG)');
        return;
      }

      const edge: WorkflowEdge = {
        id: generateEdgeId(sourceId, targetId, sourceHandle),
        source: sourceId,
        target: targetId,
        source_handle: sourceHandle,
        label:
          sourceHandle === 'true'
            ? 'True'
            : sourceHandle === 'false'
            ? 'False'
            : undefined,
      };
      setCurrentWorkflow((prev) =>
        prev ? { ...prev, edges: [...prev.edges, edge] } : prev
      );
      setIsDirty(true);
    },
    [currentWorkflow, showNotice]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      setCurrentWorkflow((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          edges: prev.edges.filter((e) => e.id !== edgeId),
        };
      });
      if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
      setIsDirty(true);
    },
    [selectedEdgeId]
  );

  const handleAutoLayout = () => {
    if (!currentWorkflow) return;
    const laidOut = autoLayoutNodes(currentWorkflow.nodes, currentWorkflow.edges);
    setCurrentWorkflow({ ...currentWorkflow, nodes: laidOut });
    setIsDirty(true);
    fitViewForNodes(laidOut);
    showNotice('info', '已按 DAG 拓扑结构自动整理布局');
  };

  // Run workflow (auto-save dirty edits first)
  const handleRunWorkflow = useCallback(async () => {
    if (!currentWorkflow) return;
    setRunPanelOpen(true);
    setRunPanelTab('debug');

    if (isDirty) {
      const saved = await handleSave(true);
      if (!saved) return;
    }

    setIsRunning(true);
    try {
      const result = await api.runWorkflow(currentWorkflow.id, { input: runInput });
      setActiveRun(result);
      setRunHistory((prev) => [result, ...prev.filter((r) => r.id !== result.id)]);
      setWorkflows((prev) =>
        prev.map((w) =>
          w.id === currentWorkflow.id
            ? { ...w, last_run_status: result.status, last_run_at: result.created_at }
            : w
        )
      );
      onDataChangedRef.current?.();
      showNotice(
        result.status === 'success' ? 'success' : 'error',
        result.status === 'success'
          ? `工作流执行成功，总耗时 ${result.duration_ms}ms`
          : '工作流执行出现异常，请展开追踪步骤查看详情'
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : '执行工作流失败');
    } finally {
      setIsRunning(false);
    }
  }, [currentWorkflow, handleSave, isDirty, runInput, showNotice]);

  // Focus & highlight node on canvas when clicking a step in RunPanel
  const handleFocusNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      setSelectedEdgeId(null);
      setHighlightedNodeId(nodeId);
      window.setTimeout(() => {
        setHighlightedNodeId((curr) => (curr === nodeId ? null : curr));
      }, 2200);
    },
    []
  );

  // Derived maps
  const stepStatusMap = useMemo(() => {
    const map: Record<string, WorkflowStepResult> = {};
    if (activeRun) {
      for (const step of activeRun.steps) {
        map[step.node_id] = step;
      }
    }
    return map;
  }, [activeRun]);

  const kbNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const kb of kbs) {
      map[kb.id] = kb.name;
    }
    return map;
  }, [kbs]);

  const selectedNode = useMemo(
    () => currentWorkflow?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [currentWorkflow, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => currentWorkflow?.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [currentWorkflow, selectedEdgeId]
  );

  const handleZoomBy = (delta: number) => {
    setViewport((prev) => ({
      ...prev,
      zoom: Number(Math.min(1.85, Math.max(0.3, prev.zoom + delta)).toFixed(2)),
    }));
  };

  if (isLoading) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-[#0B0F17] text-slate-300 gap-2.5">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
        <span className="text-sm">正在加载可视化工作流编排器...</span>
      </div>
    );
  }

  return (
    <div className="h-full w-full flex flex-col bg-[#0B0F17] text-slate-100 overflow-hidden relative">
      {/* Top Toolbar */}
      <header className="h-14 px-4 bg-[#111827] border-b border-white/10 flex items-center justify-between gap-3 shrink-0 z-30">
        {/* Left: Workflow Switcher + New + Editable Name */}
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Workflow Switcher Dropdown */}
          <div className="relative" ref={switcherRef}>
            <button
              type="button"
              onClick={() => setSwitcherOpen((o) => !o)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#161F30] hover:bg-[#1C273D] border border-white/10 text-xs font-medium text-slate-200 transition-colors"
            >
              <WorkflowIcon className="w-3.5 h-3.5 text-indigo-400" />
              <span className="max-w-[140px] truncate">
                {workflows.length > 0 ? `切换工作流 (${workflows.length})` : '暂无工作流'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {switcherOpen && (
              <div className="absolute left-0 mt-1.5 w-72 rounded-xl bg-[#161F30] border border-white/15 shadow-2xl py-1.5 z-50">
                <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-slate-400 border-b border-white/10 mb-1">
                  已有工作流
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {workflows.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-slate-400 text-center">
                      暂无工作流，请点击新建
                    </div>
                  ) : (
                    workflows.map((wf) => {
                      const active = wf.id === currentWorkflow?.id;
                      return (
                        <button
                          key={wf.id}
                          type="button"
                          onClick={() => {
                            setSwitcherOpen(false);
                            if (active) return;
                            if (isDirty) {
                              setPendingSwitchWfId(wf.id);
                            } else {
                              void selectWorkflowById(wf.id);
                            }
                          }}
                          className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                            active
                              ? 'bg-indigo-500/20 text-indigo-200'
                              : 'text-slate-200 hover:bg-white/5'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{wf.name}</div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {wf.node_count} 节点 · {wf.edge_count} 连线
                            </div>
                          </div>
                          {active && <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
                <div className="border-t border-white/10 mt-1 pt-1 px-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSwitcherOpen(false);
                      setCreateModalOpen(true);
                    }}
                    className="w-full py-1.5 px-2 rounded-lg text-xs font-medium text-indigo-300 hover:bg-indigo-500/15 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新建工作流
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>新建</span>
          </button>

          {/* Inline Editable Workflow Name */}
          {currentWorkflow && (
            <div className="flex items-center gap-2 min-w-0 pl-1 border-l border-white/10">
              <input
                type="text"
                value={currentWorkflow.name}
                onChange={(e) => {
                  setCurrentWorkflow({ ...currentWorkflow, name: e.target.value });
                  setIsDirty(true);
                }}
                aria-label="工作流名称"
                className="bg-transparent hover:bg-white/5 focus:bg-[#0B0F17] border border-transparent focus:border-indigo-400/60 rounded-md px-2 py-1 text-sm font-semibold text-slate-100 focus:outline-none w-48 lg:w-64 truncate transition-colors"
              />
              {isDirty && (
                <span
                  title="存在未保存修改"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-medium text-amber-300 shrink-0"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                  未保存
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right: Auto Layout + Zoom + Save + Delete + Run */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Auto Layout & Zoom Group */}
          <div className="hidden xl:flex items-center bg-[#0B0F17] border border-white/10 rounded-lg p-0.5">
            <button
              type="button"
              disabled={!currentWorkflow}
              onClick={handleAutoLayout}
              title="自动整理 DAG 布局"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-40 transition-colors"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
              <span>自动整理布局</span>
            </button>
            <div className="w-px h-4 bg-white/10 mx-0.5" />
            <button
              type="button"
              onClick={() => handleZoomBy(-0.1)}
              title="缩小"
              className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-1.5 text-[11px] font-mono text-slate-300 min-w-[42px] text-center">
              {Math.round(viewport.zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => handleZoomBy(0.1)}
              title="放大"
              className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!currentWorkflow}
              onClick={() => currentWorkflow && fitViewForNodes(currentWorkflow.nodes)}
              title="重置视图"
              className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-40 transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Compact Layout button on narrower desktop screens */}
          <button
            type="button"
            disabled={!currentWorkflow}
            onClick={handleAutoLayout}
            title="自动整理布局"
            className="xl:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161F30] hover:bg-white/10 border border-white/10 text-xs text-slate-200 disabled:opacity-40"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-cyan-400" />
            <span>整理</span>
          </button>

          {/* Save */}
          <button
            type="button"
            disabled={!currentWorkflow || isSaving}
            onClick={() => void handleSave()}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
              isDirty
                ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/40 text-amber-200'
                : 'bg-[#161F30] hover:bg-white/10 border-white/10 text-slate-200'
            }`}
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>保存</span>
          </button>

          {/* Delete */}
          <button
            type="button"
            disabled={!currentWorkflow}
            onClick={() => setDeleteConfirmOpen(true)}
            title="删除工作流"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs font-medium text-rose-300 disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">删除</span>
          </button>

          {/* Prominent Run Button */}
          <button
            type="button"
            disabled={!currentWorkflow || isRunning}
            onClick={() => void handleRunWorkflow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-semibold shadow-[0_0_18px_rgba(99,102,241,0.35)] disabled:opacity-50 transition-all"
          >
            {isRunning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>运行工作流</span>
          </button>
        </div>
      </header>

      {/* Main Studio Body */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Node Palette */}
          <aside className="w-[216px] shrink-0 bg-[#111827] border-r border-white/10 flex flex-col overflow-hidden">
            <div className="px-3.5 py-3 border-b border-white/10">
              <div className="text-xs font-semibold text-slate-100">节点组件库</div>
              <div className="text-[10px] text-slate-400 mt-0.5">点击或拖拽至右侧画布</div>
            </div>

            <div className="p-2.5 space-y-2 overflow-y-auto flex-1">
              {NODE_TYPE_ORDER.map((type) => {
                const meta = NODE_META[type];
                return (
                  <button
                    key={type}
                    type="button"
                    draggable
                    disabled={!currentWorkflow}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/vaultflow-node-type', type);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => addNode(type)}
                    className="w-full text-left p-2.5 rounded-xl bg-[#161F30]/80 hover:bg-[#1C2840] border border-white/10 hover:border-white/20 disabled:opacity-40 transition-all group cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${meta.badgeBg}`}
                      >
                        {renderNodeIcon(type, 'w-3.5 h-3.5')}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 group-hover:text-white truncate">
                          {meta.title}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">{type}</div>
                      </div>
                    </div>
                    <p className="mt-1.5 text-[10px] text-slate-400 leading-snug line-clamp-2">
                      {meta.shortDesc}
                    </p>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Center Interactive Canvas */}
          <div ref={canvasWrapRef} className="flex-1 min-w-0 h-full flex overflow-hidden">
            {currentWorkflow ? (
              <WorkflowCanvas
                nodes={currentWorkflow.nodes}
                edges={currentWorkflow.edges}
                viewport={viewport}
                onViewportChange={setViewport}
                selectedNodeId={selectedNodeId}
                selectedEdgeId={selectedEdgeId}
                highlightedNodeId={highlightedNodeId}
                stepStatusMap={stepStatusMap}
                kbNameMap={kbNameMap}
                onSelectNode={setSelectedNodeId}
                onSelectEdge={setSelectedEdgeId}
                onMoveNode={handleMoveNode}
                onConnect={handleConnect}
                onDeleteEdge={handleDeleteEdge}
                onDeleteNode={handleDeleteNode}
                onDropNewNode={addNode}
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center bg-[#0B0F17] p-6 text-center">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300 mb-3">
                  <WorkflowIcon className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-semibold text-slate-100 mb-1">尚未选择工作流</h3>
                <p className="text-xs text-slate-400 mb-4 max-w-sm">
                  创建一个新的可视化工作流，编排知识库检索、条件分支、大模型推理与外部 HTTP 动作。
                </p>
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  新建工作流
                </button>
              </div>
            )}
          </div>

          {/* Right Node Inspector */}
          <NodeInspector
            workflow={currentWorkflow}
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            nodes={currentWorkflow?.nodes ?? []}
            edges={currentWorkflow?.edges ?? []}
            kbs={kbs}
            onUpdateNode={handleUpdateNode}
            onDeleteNode={handleDeleteNode}
            onDeleteEdge={handleDeleteEdge}
            onUpdateWorkflowMeta={(patch) => {
              if (!currentWorkflow) return;
              setCurrentWorkflow({ ...currentWorkflow, ...patch });
              setIsDirty(true);
            }}
          />
        </div>

        {/* Bottom Run & History Drawer */}
        {currentWorkflow && (
          <RunPanel
            isOpen={runPanelOpen}
            onToggleOpen={() => setRunPanelOpen((o) => !o)}
            activeTab={runPanelTab}
            onTabChange={(tab) => {
              setRunPanelTab(tab);
              if (tab === 'history') {
                void loadRunHistory(currentWorkflow.id);
              }
            }}
            runInput={runInput}
            onRunInputChange={setRunInput}
            isRunning={isRunning}
            isDirty={isDirty}
            activeRun={activeRun}
            runHistory={runHistory}
            isLoadingHistory={isLoadingHistory}
            onExecute={() => void handleRunWorkflow()}
            onRefreshHistory={() => void loadRunHistory(currentWorkflow.id)}
            onSelectHistoryRun={(run) => {
              setActiveRun(run);
            }}
            onFocusNode={handleFocusNode}
          />
        )}
      </div>

      {/* Create Workflow Modal */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <WorkflowIcon className="w-4 h-4 text-indigo-400" />
                <h3 className="text-sm font-semibold text-slate-100">新建自动化工作流</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateWorkflow(e)} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  工作流名称
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={newWfName}
                  onChange={(e) => setNewWfName(e.target.value)}
                  placeholder="例如：合规文档智能审查流水线"
                  className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  描述（可选）
                </label>
                <textarea
                  rows={2}
                  value={newWfDesc}
                  onChange={(e) => setNewWfDesc(e.target.value)}
                  placeholder="简述输入触发条件与期望输出..."
                  className="w-full rounded-lg bg-[#0B0F17] border border-white/10 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-400 resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  初始模板
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNewWfTemplate('starter')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      newWfTemplate === 'starter'
                        ? 'bg-indigo-500/15 border-indigo-400/60 text-indigo-100'
                        : 'bg-[#0B0F17] border-white/10 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="text-xs font-semibold">RAG 问答模板</div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      触发 → 知识库检索 → 大模型 → 模板输出
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewWfTemplate('blank')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      newWfTemplate === 'blank'
                        ? 'bg-indigo-500/15 border-indigo-400/60 text-indigo-100'
                        : 'bg-[#0B0F17] border-white/10 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="text-xs font-semibold">空白画布</div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      仅包含初始触发节点，自由编排
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white disabled:opacity-50"
                >
                  {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  创建工作流
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unsaved Changes Confirm Modal on Workflow Switch */}
      {pendingSwitchWfId && currentWorkflow && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-white/15 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-100">当前工作流存在未保存修改</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  切换工作流前，是否保存对「<span className="text-slate-200">{currentWorkflow.name}</span>
                  」的修改？
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSwitchWfId(null)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = pendingSwitchWfId;
                  setPendingSwitchWfId(null);
                  void selectWorkflowById(targetId);
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-200"
              >
                放弃修改
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={async () => {
                  const targetId = pendingSwitchWfId;
                  const saved = await handleSave();
                  if (saved) {
                    setPendingSwitchWfId(null);
                    void selectWorkflowById(targetId);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white disabled:opacity-50"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                保存并切换
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteConfirmOpen && currentWorkflow && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-white/15 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-100">确认删除工作流？</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  将永久删除工作流「<span className="text-slate-200">{currentWorkflow.name}</span>
                  」及其历史运行记录，此操作不可撤销。
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300"
              >
                取消
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleDeleteWorkflow()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white disabled:opacity-50"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkflowPage;
