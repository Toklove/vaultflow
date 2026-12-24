import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileText,
  GitBranch,
  Globe,
  MinusCircle,
  Play,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowStepResult,
} from '../../types/api';
import {
  CONDITION_FALSE_Y,
  CONDITION_TRUE_Y,
  INPUT_PORT_Y,
  NODE_META,
  NODE_WIDTH,
  OUTPUT_PORT_Y,
  computeBezierPath,
  getInputPortPosition,
  getNodePreviewLine,
  getOutputPortPosition,
} from './nodeMeta';

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

interface ConnectingState {
  sourceId: string;
  sourceHandle: 'default' | 'true' | 'false';
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

interface WorkflowCanvasProps {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  viewport: CanvasViewport;
  onViewportChange: (vp: CanvasViewport) => void;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  highlightedNodeId?: string | null;
  stepStatusMap: Record<string, WorkflowStepResult>;
  kbNameMap: Record<string, string>;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onMoveNode: (nodeId: string, position: { x: number; y: number }) => void;
  onConnect: (
    sourceId: string,
    targetId: string,
    sourceHandle: 'default' | 'true' | 'false'
  ) => void;
  onDeleteEdge: (edgeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onDropNewNode: (type: WorkflowNodeType, position: { x: number; y: number }) => void;
}

export function renderNodeIcon(type: WorkflowNodeType, className = 'w-4 h-4') {
  switch (type) {
    case 'trigger':
      return <Play className={className} />;
    case 'rag_retrieve':
      return <Database className={className} />;
    case 'llm':
      return <Sparkles className={className} />;
    case 'condition':
      return <GitBranch className={className} />;
    case 'http_request':
      return <Globe className={className} />;
    case 'template':
      return <FileText className={className} />;
  }
}

export const WorkflowCanvas: React.FC<WorkflowCanvasProps> = ({
  nodes,
  edges,
  viewport,
  onViewportChange,
  selectedNodeId,
  selectedEdgeId,
  highlightedNodeId,
  stepStatusMap,
  kbNameMap,
  onSelectNode,
  onSelectEdge,
  onMoveNode,
  onConnect,
  onDeleteEdge,
  onDeleteNode,
  onDropNewNode,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; vpX: number; vpY: number } | null>(
    null
  );

  const dragNodeRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);

  const [connecting, setConnecting] = useState<ConnectingState | null>(null);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [hoveredOutputPortId, setHoveredOutputPortId] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom,
      };
    },
    [viewport]
  );

  // Keyboard shortcuts: Escape cancels connecting; Delete/Backspace deletes selected edge or node
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConnecting(null);
        setHoveredTargetId(null);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditingText) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedEdgeId) {
          e.preventDefault();
          onDeleteEdge(selectedEdgeId);
        } else if (selectedNodeId) {
          e.preventDefault();
          onDeleteNode(selectedNodeId);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedEdgeId, selectedNodeId, onDeleteEdge, onDeleteNode]);

  // Global pointer move / up for smooth dragging, panning, and wire pulling
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (panStartRef.current) {
        const dx = e.clientX - panStartRef.current.clientX;
        const dy = e.clientY - panStartRef.current.clientY;
        onViewportChange({
          ...viewport,
          x: panStartRef.current.vpX + dx,
          y: panStartRef.current.vpY + dy,
        });
        return;
      }

      if (dragNodeRef.current) {
        const { nodeId, startClientX, startClientY, origX, origY } = dragNodeRef.current;
        const dx = (e.clientX - startClientX) / viewport.zoom;
        const dy = (e.clientY - startClientY) / viewport.zoom;
        onMoveNode(nodeId, {
          x: Math.round(origX + dx),
          y: Math.round(origY + dy),
        });
        return;
      }

      if (connecting) {
        const pt = screenToWorld(e.clientX, e.clientY);
        setConnecting((prev) => (prev ? { ...prev, currX: pt.x, currY: pt.y } : null));
      }
    };

    const handlePointerUp = () => {
      if (panStartRef.current) {
        panStartRef.current = null;
        setIsPanning(false);
      }
      if (dragNodeRef.current) {
        dragNodeRef.current = null;
        setDraggingNodeId(null);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [connecting, onMoveNode, onViewportChange, screenToWorld, viewport]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Only pan when clicking empty canvas background
    if (connecting) {
      setConnecting(null);
      setHoveredTargetId(null);
      return;
    }
    onSelectNode(null);
    onSelectEdge(null);
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      vpX: viewport.x,
      vpY: viewport.y,
    };
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    // Zoom on Ctrl/Meta+wheel or trackpad pinch; pan on plain wheel
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = containerRef.current.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextZoom = Math.min(1.85, Math.max(0.3, Number((viewport.zoom * factor).toFixed(3))));
      const worldX = (mouseX - viewport.x) / viewport.zoom;
      const worldY = (mouseY - viewport.y) / viewport.zoom;
      onViewportChange({
        zoom: nextZoom,
        x: mouseX - worldX * nextZoom,
        y: mouseY - worldY * nextZoom,
      });
    } else {
      onViewportChange({
        ...viewport,
        x: viewport.x - e.deltaX,
        y: viewport.y - e.deltaY,
      });
    }
  };

  const startNodeDrag = (e: React.PointerEvent, node: WorkflowNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    // If currently wiring and user clicks on another node's body with an input port, connect to it!
    if (connecting && connecting.sourceId !== node.id && NODE_META[node.type].hasInput) {
      onConnect(connecting.sourceId, node.id, connecting.sourceHandle);
      setConnecting(null);
      setHoveredTargetId(null);
      return;
    }

    onSelectNode(node.id);
    onSelectEdge(null);
    setDraggingNodeId(node.id);
    dragNodeRef.current = {
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.position.x,
      origY: node.position.y,
    };
  };

  const handleOutputPortPointerDown = (
    e: React.PointerEvent,
    node: WorkflowNode,
    handle: 'default' | 'true' | 'false'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const start = getOutputPortPosition(node, handle);
    setConnecting({
      sourceId: node.id,
      sourceHandle: handle,
      startX: start.x,
      startY: start.y,
      currX: start.x + 24,
      currY: start.y,
    });
  };

  const completeConnectionTo = (e: React.PointerEvent, targetNode: WorkflowNode) => {
    e.stopPropagation();
    if (!connecting) return;
    if (connecting.sourceId !== targetNode.id && NODE_META[targetNode.type].hasInput) {
      onConnect(connecting.sourceId, targetNode.id, connecting.sourceHandle);
    }
    setConnecting(null);
    setHoveredTargetId(null);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('application/vaultflow-node-type')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    }
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const nodeType = e.dataTransfer.getData('application/vaultflow-node-type') as WorkflowNodeType;
    if (!nodeType || !NODE_META[nodeType]) return;
    const world = screenToWorld(e.clientX, e.clientY);
    onDropNewNode(nodeType, {
      x: Math.round(world.x - NODE_WIDTH / 2),
      y: Math.round(world.y - 52),
    });
  };

  // Compute rendered edges with active execution state
  const renderedEdges = useMemo(() => {
    return edges
      .map((edge) => {
        const source = nodeMap.get(edge.source);
        const target = nodeMap.get(edge.target);
        if (!source || !target) return null;

        const handle = edge.source_handle || 'default';
        const start = getOutputPortPosition(source, handle);
        const end = getInputPortPosition(target);
        const { path, midX, midY } = computeBezierPath(start.x, start.y, end.x, end.y);

        const sourceStep = stepStatusMap[source.id];
        const targetStep = stepStatusMap[target.id];
        const conditionBranchMatches =
          source.type !== 'condition' ||
          !sourceStep ||
          sourceStep.output === handle ||
          (handle === 'default' && sourceStep.output === 'true');
        const isExecutedPath =
          sourceStep?.status === 'success' &&
          conditionBranchMatches &&
          (targetStep?.status === 'success' || targetStep?.status === 'error');
        const isSkippedPath =
          targetStep?.status === 'skipped' ||
          (source.type === 'condition' &&
            sourceStep?.status === 'success' &&
            !conditionBranchMatches);

        const isSelected = selectedEdgeId === edge.id;
        let strokeColor = '#475569';
        if (handle === 'true') strokeColor = '#10b981';
        else if (handle === 'false') strokeColor = '#f59e0b';
        else if (isExecutedPath) strokeColor = '#6366f1';

        if (isSelected) strokeColor = '#38bdf8';
        if (isSkippedPath && !isSelected) strokeColor = '#334155';

        const pillLabel =
          edge.label || (handle === 'true' ? 'True' : handle === 'false' ? 'False' : undefined);

        return {
          edge,
          handle,
          path,
          midX,
          midY,
          strokeColor,
          isSelected,
          isExecutedPath,
          isSkippedPath,
          pillLabel,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [edges, nodeMap, selectedEdgeId, stepStatusMap]);

  const connectingCurve = useMemo(() => {
    if (!connecting) return null;
    return computeBezierPath(
      connecting.startX,
      connecting.startY,
      connecting.currX,
      connecting.currY
    );
  }, [connecting]);

  const gridSize = Math.max(12, 24 * viewport.zoom);

  return (
    <div
      ref={containerRef}
      onPointerDown={handleCanvasPointerDown}
      onWheel={handleWheel}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative flex-1 h-full overflow-hidden select-none bg-[#0B0F17] ${
        isPanning ? 'cursor-grabbing' : connecting ? 'cursor-crosshair' : 'cursor-grab'
      } ${isDragOver ? 'ring-2 ring-inset ring-indigo-500/60' : ''}`}
      style={{
        backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.16) 1.25px, transparent 1.25px)',
        backgroundSize: `${gridSize}px ${gridSize}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
    >
      {/* Inline SVG animation styles for executed edge pulse */}
      <style>{`
        @keyframes vfDashFlow {
          to { stroke-dashoffset: -28; }
        }
        .vf-edge-pulse {
          animation: vfDashFlow 1.1s linear infinite;
        }
      `}</style>

      {/* Subtle ambient glow */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(99,102,241,0.06),transparent_45%),radial-gradient(circle_at_80%_80%,rgba(6,182,212,0.05),transparent_45%)]" />

      {/* Connecting banner hint */}
      {connecting && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-xs text-indigo-200 backdrop-blur-md shadow-lg">
          <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
          <span>拖动或点击目标节点的左侧输入端口完成连线（按 Esc 取消）</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setConnecting(null);
            }}
            className="ml-1 text-indigo-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* World transform container */}
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        }}
      >
        {/* SVG Edges Layer */}
        <svg
          className="absolute top-0 left-0 overflow-visible pointer-events-none"
          width="1"
          height="1"
        >
          <defs>
            <marker
              id="vf-arrow-default"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#64748b" />
            </marker>
            <marker
              id="vf-arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#818cf8" />
            </marker>
            <marker
              id="vf-arrow-true"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#10b981" />
            </marker>
            <marker
              id="vf-arrow-false"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#f59e0b" />
            </marker>
            <marker
              id="vf-arrow-selected"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#38bdf8" />
            </marker>
          </defs>

          {renderedEdges.map(
            ({
              edge,
              handle,
              path,
              strokeColor,
              isSelected,
              isExecutedPath,
              isSkippedPath,
            }) => {
              const markerId = isSelected
                ? 'url(#vf-arrow-selected)'
                : handle === 'true'
                ? 'url(#vf-arrow-true)'
                : handle === 'false'
                ? 'url(#vf-arrow-false)'
                : isExecutedPath
                ? 'url(#vf-arrow-active)'
                : 'url(#vf-arrow-default)';

              return (
                <g key={edge.id} className="pointer-events-auto cursor-pointer">
                  {/* Wide transparent hit target */}
                  <path
                    d={path}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={18}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectEdge(edge.id);
                      onSelectNode(null);
                    }}
                  />
                  {/* Glow under selected or active executed path */}
                  {(isSelected || isExecutedPath) && (
                    <path
                      d={path}
                      fill="none"
                      stroke={strokeColor}
                      strokeOpacity={isSelected ? 0.35 : 0.22}
                      strokeWidth={isSelected ? 7 : 6}
                    />
                  )}
                  {/* Base edge path */}
                  <path
                    d={path}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isSelected ? 2.6 : 2}
                    strokeDasharray={isSkippedPath ? '5 5' : undefined}
                    strokeOpacity={isSkippedPath ? 0.55 : 0.92}
                    markerEnd={markerId}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectEdge(edge.id);
                      onSelectNode(null);
                    }}
                  />
                  {/* Animated dash pulse overlay on executed paths */}
                  {isExecutedPath && !isSkippedPath && (
                    <path
                      d={path}
                      fill="none"
                      stroke="#e0e7ff"
                      strokeWidth={2}
                      strokeDasharray="6 22"
                      strokeLinecap="round"
                      strokeOpacity={0.85}
                      className="vf-edge-pulse pointer-events-none"
                    />
                  )}
                </g>
              );
            }
          )}

          {/* Live wire while connecting */}
          {connectingCurve && (
            <path
              d={connectingCurve.path}
              fill="none"
              stroke={
                connecting?.sourceHandle === 'true'
                  ? '#10b981'
                  : connecting?.sourceHandle === 'false'
                  ? '#f59e0b'
                  : '#38bdf8'
              }
              strokeWidth={2.4}
              strokeDasharray="6 6"
              className="vf-edge-pulse"
            />
          )}
        </svg>

        {/* HTML Edge Label Pills & Delete Buttons */}
        {renderedEdges.map(({ edge, handle, midX, midY, isSelected, pillLabel }) => {
          if (!pillLabel && !isSelected) return null;
          return (
            <div
              key={`label-${edge.id}`}
              style={{
                left: `${midX}px`,
                top: `${midY}px`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectEdge(edge.id);
                onSelectNode(null);
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-1"
            >
              {pillLabel && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide border shadow-sm backdrop-blur-md cursor-pointer ${
                    handle === 'true'
                      ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/40'
                      : handle === 'false'
                      ? 'bg-amber-950/90 text-amber-300 border-amber-500/40'
                      : 'bg-slate-900/90 text-slate-200 border-white/15'
                  } ${isSelected ? 'ring-2 ring-sky-400/70' : ''}`}
                >
                  {pillLabel}
                </span>
              )}
              {isSelected && (
                <button
                  type="button"
                  title="删除连线"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteEdge(edge.id);
                  }}
                  className="w-5 h-5 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-md border border-rose-300/40 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        {/* Nodes Layer */}
        {nodes.map((node) => {
          const meta = NODE_META[node.type] ?? NODE_META.template;
          const isSelected = selectedNodeId === node.id;
          const isHighlighted = highlightedNodeId === node.id;
          const isDragging = draggingNodeId === node.id;
          const step = stepStatusMap[node.id];
          const canAcceptWire =
            Boolean(connecting) &&
            connecting!.sourceId !== node.id &&
            meta.hasInput;

          const previewText =
            node.type === 'rag_retrieve' && node.config?.kb_id && kbNameMap[node.config.kb_id]
              ? `知识库: ${kbNameMap[node.config.kb_id]} · Top ${node.config.top_k ?? 4}`
              : getNodePreviewLine(node);

          return (
            <div
              key={node.id}
              onPointerDown={(e) => startNodeDrag(e, node)}
              style={{
                left: `${node.position.x}px`,
                top: `${node.position.y}px`,
                width: `${NODE_WIDTH}px`,
              }}
              className={`absolute rounded-xl bg-[#131B2C]/95 backdrop-blur-md border transition-shadow ${
                isSelected
                  ? `border-indigo-400/80 ring-2 ${meta.ringColor} shadow-[0_0_28px_rgba(99,102,241,0.22)] z-20`
                  : isHighlighted
                  ? 'border-sky-400/90 ring-2 ring-sky-400/60 shadow-[0_0_24px_rgba(56,189,248,0.28)] z-20'
                  : 'border-white/10 hover:border-white/20 shadow-[0_8px_24px_rgba(0,0,0,0.45)] z-10'
              } ${isDragging ? 'cursor-grabbing' : 'cursor-pointer'} ${
                step?.status === 'skipped' ? 'opacity-65' : ''
              }`}
            >
              {/* Input Port (Left) */}
              {meta.hasInput && (
                <button
                  type="button"
                  title="输入端口（拖入或点击以连接）"
                  style={{ top: `${INPUT_PORT_Y}px` }}
                  onPointerUp={(e) => completeConnectionTo(e, node)}
                  onPointerDown={(e) => {
                    if (connecting) {
                      completeConnectionTo(e, node);
                    } else {
                      e.stopPropagation();
                    }
                  }}
                  onPointerEnter={() => {
                    if (canAcceptWire) setHoveredTargetId(node.id);
                  }}
                  onPointerLeave={() => {
                    if (hoveredTargetId === node.id) setHoveredTargetId(null);
                  }}
                  className={`absolute -left-[8px] -translate-y-1/2 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-transform z-30 ${
                    canAcceptWire
                      ? hoveredTargetId === node.id
                        ? 'scale-125 bg-sky-400 border-white shadow-[0_0_12px_rgba(56,189,248,0.9)]'
                        : 'scale-110 bg-slate-800 border-sky-400 animate-pulse'
                      : 'bg-[#0B0F17] border-slate-400/80 hover:border-white hover:scale-110'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                </button>
              )}

              {/* Output Port(s) (Right) */}
              {node.type === 'condition' ? (
                <>
                  {/* True Port */}
                  <button
                    type="button"
                    title="True 满足分支（拖动或点击以连线）"
                    style={{ top: `${CONDITION_TRUE_Y}px` }}
                    onPointerDown={(e) => handleOutputPortPointerDown(e, node, 'true')}
                    className="group absolute -right-[8px] -translate-y-1/2 w-4 h-4 rounded-full bg-emerald-500/20 border-2 border-emerald-400 hover:bg-emerald-400 hover:scale-125 transition-transform flex items-center justify-center z-30"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 group-hover:bg-slate-950" />
                  </button>
                  {/* False Port */}
                  <button
                    type="button"
                    title="False 不满足分支（拖动或点击以连线）"
                    style={{ top: `${CONDITION_FALSE_Y}px` }}
                    onPointerDown={(e) => handleOutputPortPointerDown(e, node, 'false')}
                    className="group absolute -right-[8px] -translate-y-1/2 w-4 h-4 rounded-full bg-amber-500/20 border-2 border-amber-400 hover:bg-amber-400 hover:scale-125 transition-transform flex items-center justify-center z-30"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 group-hover:bg-slate-950" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  title="输出端口（拖动或点击以连线）"
                  style={{
                    top: `${OUTPUT_PORT_Y}px`,
                    borderColor: hoveredOutputPortId === node.id ? '#ffffff' : meta.portColor,
                  }}
                  onPointerDown={(e) => handleOutputPortPointerDown(e, node, 'default')}
                  onMouseEnter={() => setHoveredOutputPortId(node.id)}
                  onMouseLeave={() =>
                    setHoveredOutputPortId((curr) => (curr === node.id ? null : curr))
                  }
                  className="group absolute -right-[8px] -translate-y-1/2 w-4 h-4 rounded-full bg-[#0B0F17] border-2 hover:scale-125 transition-transform flex items-center justify-center z-30"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: meta.portColor }}
                  />
                </button>
              )}

              {/* Execution Status Badge Overlay (Top-Right) */}
              {step && (
                <div
                  className={`absolute -top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] font-medium flex items-center gap-1 border shadow-md backdrop-blur-md z-30 ${
                    step.status === 'success'
                      ? 'bg-emerald-950/95 text-emerald-300 border-emerald-500/50'
                      : step.status === 'error'
                      ? 'bg-rose-950/95 text-rose-300 border-rose-500/50'
                      : 'bg-slate-900/95 text-slate-400 border-slate-600/60'
                  }`}
                >
                  {step.status === 'success' && (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      <span>{step.duration_ms}ms</span>
                    </>
                  )}
                  {step.status === 'skipped' && (
                    <>
                      <MinusCircle className="w-3 h-3 text-slate-400" />
                      <span>已跳过</span>
                    </>
                  )}
                  {step.status === 'error' && (
                    <>
                      <AlertCircle className="w-3 h-3 text-rose-400" />
                      <span>失败</span>
                    </>
                  )}
                </div>
              )}

              {/* Node Header */}
              <div
                className={`px-3 py-2 rounded-t-[11px] border-b flex items-center justify-between gap-2 ${meta.headerBg} ${meta.headerBorder}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-md bg-slate-950/50 border border-white/10 flex items-center justify-center shrink-0 ${meta.accentText}`}
                  >
                    {renderNodeIcon(node.type, 'w-3.5 h-3.5')}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {node.label || meta.defaultLabel}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono truncate">{node.id}</div>
                  </div>
                </div>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 font-medium ${meta.badgeBg}`}
                >
                  {meta.title}
                </span>
              </div>

              {/* Node Body */}
              <div
                className={`px-3 py-2.5 flex flex-col justify-between gap-2 ${
                  node.type === 'condition' ? 'min-h-[92px]' : 'min-h-[58px]'
                }`}
              >
                {node.type === 'condition' ? (
                  <>
                    <div className="text-[11px] text-slate-300 font-mono truncate bg-slate-950/60 px-2 py-1 rounded border border-white/5">
                      {previewText}
                    </div>
                    <span
                      style={{ top: `${CONDITION_TRUE_Y}px` }}
                      className="pointer-events-none absolute right-3 -translate-y-1/2 text-[10px] font-medium text-emerald-300 flex items-center gap-1"
                    >
                      满足 (True)
                    </span>
                    <span
                      style={{ top: `${CONDITION_FALSE_Y}px` }}
                      className="pointer-events-none absolute right-3 -translate-y-1/2 text-[10px] font-medium text-amber-300 flex items-center gap-1"
                    >
                      不满足 (False)
                    </span>
                  </>
                ) : (
                  <div className="text-[11px] text-slate-300/90 leading-relaxed line-clamp-2 break-all">
                    {previewText}
                  </div>
                )}

                {isSelected && (
                  <div className="flex items-center justify-between pt-1 border-t border-white/5 text-[10px] text-slate-400">
                    <span>点击右侧端口拉出连线</span>
                    <button
                      type="button"
                      title="删除节点"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNode(node.id);
                      }}
                      className="text-rose-400 hover:text-rose-300 flex items-center gap-0.5"
                    >
                      <Trash2 className="w-3 h-3" />
                      删除
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Empty Canvas Prompt */}
      {nodes.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="text-center px-6 py-5 rounded-2xl bg-[#111827]/80 border border-white/10 backdrop-blur-md">
            <div className="text-sm font-medium text-slate-200 mb-1">画布为空</div>
            <div className="text-xs text-slate-400">
              从左侧节点面板点击或拖拽节点到画布，连接端口即可构建自动化工作流
            </div>
          </div>
        </div>
      )}

      {/* Subtle Bottom-Left Canvas Hint */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#111827]/80 border border-white/10 text-[11px] text-slate-400 backdrop-blur-md">
        <span>拖拽空白平移</span>
        <span className="text-slate-600">·</span>
        <span>Ctrl+滚轮缩放</span>
        <span className="text-slate-600">·</span>
        <span>点击端口连线</span>
        <span className="text-slate-600">·</span>
        <span className="font-mono text-slate-300">{Math.round(viewport.zoom * 100)}%</span>
      </div>
    </div>
  );
};
