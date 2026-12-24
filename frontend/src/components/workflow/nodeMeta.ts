import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeType,
} from '../../types/api';

export const NODE_WIDTH = 256;
export const INPUT_PORT_Y = 62;
export const OUTPUT_PORT_Y = 62;
export const CONDITION_TRUE_Y = 94;
export const CONDITION_FALSE_Y = 122;

export interface NodeTypeMeta {
  type: WorkflowNodeType;
  title: string;
  shortDesc: string;
  headerBg: string;
  headerBorder: string;
  accentText: string;
  badgeBg: string;
  ringColor: string;
  portColor: string;
  edgeStroke: string;
  hasInput: boolean;
  defaultLabel: string;
  idPrefix: string;
  defaultConfig: Record<string, any>;
}

export const NODE_TYPE_ORDER: WorkflowNodeType[] = [
  'trigger',
  'rag_retrieve',
  'llm',
  'condition',
  'http_request',
  'template',
];

export const NODE_META: Record<WorkflowNodeType, NodeTypeMeta> = {
  trigger: {
    type: 'trigger',
    title: '触发输入',
    shortDesc: '工作流入口，定义用户输入与示例数据',
    headerBg: 'bg-emerald-500/15',
    headerBorder: 'border-emerald-500/25',
    accentText: 'text-emerald-300',
    badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
    ringColor: 'ring-emerald-400/70',
    portColor: '#34d399',
    edgeStroke: '#34d399',
    hasInput: false,
    defaultLabel: '用户输入触发',
    idPrefix: 'trigger',
    defaultConfig: {
      sample_input: '请介绍企业私有部署的架构要求与安全规范。',
    },
  },
  rag_retrieve: {
    type: 'rag_retrieve',
    title: '知识库检索',
    shortDesc: '从知识库中混合/向量/关键词召回文档片段',
    headerBg: 'bg-cyan-500/15',
    headerBorder: 'border-cyan-500/25',
    accentText: 'text-cyan-300',
    badgeBg: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
    ringColor: 'ring-cyan-400/70',
    portColor: '#22d3ee',
    edgeStroke: '#22d3ee',
    hasInput: true,
    defaultLabel: '知识库检索',
    idPrefix: 'rag',
    defaultConfig: {
      kb_id: '',
      query_template: '{{input}}',
      top_k: 4,
      mode: 'hybrid',
    },
  },
  llm: {
    type: 'llm',
    title: '大模型处理',
    shortDesc: '结合系统提示词与上下文生成结构化回答',
    headerBg: 'bg-indigo-500/15',
    headerBorder: 'border-indigo-500/25',
    accentText: 'text-indigo-300',
    badgeBg: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
    ringColor: 'ring-indigo-400/70',
    portColor: '#818cf8',
    edgeStroke: '#818cf8',
    hasInput: true,
    defaultLabel: 'LLM 推理生成',
    idPrefix: 'llm',
    defaultConfig: {
      system_prompt: '你是专业的企业知识库助手，请基于提供的检索内容准确、简洁地作答，并给出清晰结论。',
      user_prompt: '用户问题：{{input}}\n\n参考上下文：\n{{rag_1.output}}',
      temperature: 0.3,
      model_override: '',
    },
  },
  condition: {
    type: 'condition',
    title: '条件分支',
    shortDesc: '根据表达式判断走 True 或 False 分支',
    headerBg: 'bg-amber-500/15',
    headerBorder: 'border-amber-500/25',
    accentText: 'text-amber-300',
    badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    ringColor: 'ring-amber-400/70',
    portColor: '#fbbf24',
    edgeStroke: '#fbbf24',
    hasInput: true,
    defaultLabel: '命中条件判断',
    idPrefix: 'cond',
    defaultConfig: {
      expression: '{{rag_1.output}}',
      operator: 'not_empty',
      value: '',
    },
  },
  http_request: {
    type: 'http_request',
    title: 'HTTP 请求',
    shortDesc: '调用外部 Webhook 或内部 REST API 接口',
    headerBg: 'bg-blue-500/15',
    headerBorder: 'border-blue-500/25',
    accentText: 'text-blue-300',
    badgeBg: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
    ringColor: 'ring-blue-400/70',
    portColor: '#60a5fa',
    edgeStroke: '#60a5fa',
    hasInput: true,
    defaultLabel: 'HTTP Webhook',
    idPrefix: 'http',
    defaultConfig: {
      method: 'POST',
      url: 'https://httpbin.org/post',
      headers_json: '{\n  "Content-Type": "application/json"\n}',
      body_template: '{\n  "query": "{{input}}"\n}',
      timeout_sec: 10,
    },
  },
  template: {
    type: 'template',
    title: '模板输出',
    shortDesc: '拼接变量并格式化输出最终结果',
    headerBg: 'bg-rose-500/15',
    headerBorder: 'border-rose-500/25',
    accentText: 'text-rose-300',
    badgeBg: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
    ringColor: 'ring-rose-400/70',
    portColor: '#fb7185',
    edgeStroke: '#fb7185',
    hasInput: true,
    defaultLabel: '格式化输出',
    idPrefix: 'tpl',
    defaultConfig: {
      template: '### 处理结果\n\n{{input}}',
    },
  },
};

export function generateNodeId(type: WorkflowNodeType, existingNodes: WorkflowNode[]): string {
  const prefix = NODE_META[type].idPrefix;
  const existing = new Set(existingNodes.map((n) => n.id));
  let idx = 1;
  while (existing.has(`${prefix}_${idx}`)) {
    idx += 1;
  }
  return `${prefix}_${idx}`;
}

export function generateEdgeId(
  source: string,
  target: string,
  handle: 'default' | 'true' | 'false' = 'default'
): string {
  const suffix = handle === 'default' ? '' : `_${handle}`;
  return `e_${source}${suffix}_to_${target}`;
}

export function getOutputPortPosition(
  node: WorkflowNode,
  handle: 'default' | 'true' | 'false' = 'default'
): { x: number; y: number } {
  const x = node.position.x + NODE_WIDTH;
  if (node.type === 'condition') {
    const y =
      handle === 'false'
        ? node.position.y + CONDITION_FALSE_Y
        : node.position.y + CONDITION_TRUE_Y;
    return { x, y };
  }
  return { x, y: node.position.y + OUTPUT_PORT_Y };
}

export function getInputPortPosition(node: WorkflowNode): { x: number; y: number } {
  return {
    x: node.position.x,
    y: node.position.y + INPUT_PORT_Y,
  };
}

export function computeBezierPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number
): { path: string; midX: number; midY: number } {
  const dx = tx - sx;
  const dy = ty - sy;
  const controlOffset =
    dx >= 0
      ? Math.max(64, Math.min(180, Math.abs(dx) * 0.48))
      : Math.max(96, Math.min(220, Math.abs(dx) * 0.5 + 60));

  const cx1 = sx + controlOffset;
  const cy1 = sy + (dx < -40 ? (dy >= 0 ? 45 : -45) : 0);
  const cx2 = tx - controlOffset;
  const cy2 = ty + (dx < -40 ? (dy >= 0 ? -45 : 45) : 0);

  const path = `M ${sx} ${sy} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${tx} ${ty}`;
  // Cubic bezier at t = 0.5
  const midX = 0.125 * sx + 0.375 * cx1 + 0.375 * cx2 + 0.125 * tx;
  const midY = 0.125 * sy + 0.375 * cy1 + 0.375 * cy2 + 0.125 * ty;

  return { path, midX, midY };
}

/**
 * Returns upstream variable chips available to a node, based on graph reachability
 * (plus always including {{input}}).
 */
export function getAvailableVariables(
  targetNodeId: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): { token: string; label: string; nodeType?: WorkflowNodeType }[] {
  const vars: { token: string; label: string; nodeType?: WorkflowNodeType }[] = [
    { token: '{{input}}', label: '初始输入 (input)', nodeType: 'trigger' },
  ];

  // Reverse BFS from targetNodeId to find ancestors
  const reverseAdj = new Map<string, string[]>();
  for (const edge of edges) {
    const list = reverseAdj.get(edge.target) ?? [];
    list.push(edge.source);
    reverseAdj.set(edge.target, list);
  }

  const visited = new Set<string>();
  const queue: string[] = [...(reverseAdj.get(targetNodeId) ?? [])];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr) || curr === targetNodeId) continue;
    visited.add(curr);
    for (const parent of reverseAdj.get(curr) ?? []) {
      if (!visited.has(parent)) queue.push(parent);
    }
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const orderedAncestors = nodes.filter((n) => visited.has(n.id));

  for (const n of orderedAncestors) {
    vars.push({
      token: `{{${n.id}.output}}`,
      label: `${n.label} (${n.id}.output)`,
      nodeType: n.type,
    });
    if (n.type === 'rag_retrieve') {
      vars.push({
        token: `{{${n.id}.context}}`,
        label: `${n.label} 上下文 (${n.id}.context)`,
        nodeType: n.type,
      });
    }
  }

  // If node isn't connected yet, also offer other non-self nodes gently so users can still wire templates
  if (orderedAncestors.length === 0) {
    for (const n of nodes) {
      if (n.id === targetNodeId || n.type === 'trigger' || !nodeMap.has(n.id)) continue;
      vars.push({
        token: `{{${n.id}.output}}`,
        label: `${n.label} (${n.id}.output)`,
        nodeType: n.type,
      });
    }
  }

  return vars;
}

/**
 * Computes clean left-to-right DAG columns for nodes.
 */
export function autoLayoutNodes(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): WorkflowNode[] {
  if (nodes.length === 0) return nodes;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const outEdges = new Map<string, WorkflowEdge[]>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outEdges.set(n.id, []);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target) || e.source === e.target) continue;
    outEdges.get(e.source)!.push(e);
    inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
  }

  // Assign column levels using Kahn's topological relaxation (longest path)
  const level = new Map<string, number>();
  const queue: string[] = [];

  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      level.set(n.id, 0);
      queue.push(n.id);
    }
  }

  // Sort roots so triggers come first
  queue.sort((a, b) => {
    const na = nodeMap.get(a)!;
    const nb = nodeMap.get(b)!;
    if (na.type === 'trigger' && nb.type !== 'trigger') return -1;
    if (nb.type === 'trigger' && na.type !== 'trigger') return 1;
    return na.position.y - nb.position.y;
  });

  const processed = new Set<string>();
  const rowHint = new Map<string, number>();

  while (queue.length > 0) {
    const curr = queue.shift()!;
    processed.add(curr);
    const currLevel = level.get(curr) ?? 0;
    const currHint = rowHint.get(curr) ?? 0;

    for (const edge of outEdges.get(curr) ?? []) {
      const next = edge.target;
      const nextLevel = Math.max(level.get(next) ?? 0, currLevel + 1);
      level.set(next, nextLevel);

      // Give true branches upper hint and false branches lower hint
      const branchBias =
        edge.source_handle === 'true' ? -0.5 : edge.source_handle === 'false' ? 0.5 : 0;
      if (!rowHint.has(next)) {
        rowHint.set(next, currHint + branchBias);
      }

      const deg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, deg);
      if (deg <= 0 && !processed.has(next)) {
        queue.push(next);
      }
    }
  }

  // Handle any disconnected or cyclic nodes not visited
  for (const n of nodes) {
    if (!level.has(n.id)) {
      level.set(n.id, 0);
    }
  }

  // Group nodes by column
  const columns = new Map<number, WorkflowNode[]>();
  for (const n of nodes) {
    const col = level.get(n.id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(n);
    columns.set(col, list);
  }

  const colSpacing = 336;
  const rowSpacing = 176;
  const startX = 72;
  const centerY = 260;

  const updatedPos = new Map<string, { x: number; y: number }>();

  for (const [col, colNodes] of columns.entries()) {
    colNodes.sort((a, b) => {
      const ha = rowHint.get(a.id) ?? 0;
      const hb = rowHint.get(b.id) ?? 0;
      if (ha !== hb) return ha - hb;
      return a.position.y - b.position.y;
    });

    const totalHeight = (colNodes.length - 1) * rowSpacing;
    const startY = Math.max(64, Math.round(centerY - totalHeight / 2));

    colNodes.forEach((node, idx) => {
      updatedPos.set(node.id, {
        x: startX + col * colSpacing,
        y: startY + idx * rowSpacing,
      });
    });
  }

  return nodes.map((n) => ({
    ...n,
    position: updatedPos.get(n.id) ?? n.position,
  }));
}

export function getNodePreviewLine(node: WorkflowNode): string {
  const cfg = node.config || {};
  switch (node.type) {
    case 'trigger':
      return cfg.sample_input ? String(cfg.sample_input) : '等待输入参数 {{input}}';
    case 'rag_retrieve': {
      const modeMap: Record<string, string> = {
        hybrid: '混合检索',
        vector: '向量检索',
        keyword: '关键词',
      };
      const modeLabel = modeMap[cfg.mode] || '混合检索';
      const topK = cfg.top_k ?? 4;
      return `${modeLabel} · Top ${topK} · ${cfg.query_template || '{{input}}'}`;
    }
    case 'llm': {
      const temp = cfg.temperature ?? 0.3;
      const model = cfg.model_override ? ` · ${cfg.model_override}` : '';
      return `温度 ${temp}${model} · ${cfg.user_prompt ? String(cfg.user_prompt).slice(0, 42) : '配置提示词'}`;
    }
    case 'condition': {
      const opMap: Record<string, string> = {
        not_empty: '非空',
        contains: '包含',
        equals: '等于',
        gt_length: '长度 >',
      };
      const op = opMap[cfg.operator] || cfg.operator || '非空';
      const val = cfg.operator === 'not_empty' ? '' : ` "${cfg.value ?? ''}"`;
      return `${cfg.expression || '{{input}}'} ${op}${val}`;
    }
    case 'http_request':
      return `${(cfg.method || 'GET').toUpperCase()} ${cfg.url || '未配置 URL'}`;
    case 'template':
      return cfg.template ? String(cfg.template) : '配置输出模板...';
    default:
      return '';
  }
}

export function createStarterWorkflowGraph(defaultKbId?: string): {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
} {
  const nodes: WorkflowNode[] = [
    {
      id: 'trigger_1',
      type: 'trigger',
      label: '用户输入触发',
      position: { x: 72, y: 210 },
      config: {
        sample_input: '请总结我们的核心技术架构与私有部署注意事项。',
      },
    },
    {
      id: 'rag_1',
      type: 'rag_retrieve',
      label: '知识库检索',
      position: { x: 408, y: 210 },
      config: {
        kb_id: defaultKbId || '',
        query_template: '{{input}}',
        top_k: 4,
        mode: 'hybrid',
      },
    },
    {
      id: 'llm_1',
      type: 'llm',
      label: '大模型归纳回答',
      position: { x: 744, y: 210 },
      config: {
        system_prompt: '你是严谨的企业知识助手，请根据检索到的资料生成条理清晰的中文解答。',
        user_prompt: '问题：{{input}}\n\n知识库参考：\n{{rag_1.output}}',
        temperature: 0.3,
        model_override: '',
      },
    },
    {
      id: 'tpl_1',
      type: 'template',
      label: '结构化输出',
      position: { x: 1080, y: 210 },
      config: {
        template: '## 智能问答结果\n\n**提问**：{{input}}\n\n**回复**：\n{{llm_1.output}}',
      },
    },
  ];

  const edges: WorkflowEdge[] = [
    { id: 'e_trigger_1_to_rag_1', source: 'trigger_1', target: 'rag_1', source_handle: 'default' },
    { id: 'e_rag_1_to_llm_1', source: 'rag_1', target: 'llm_1', source_handle: 'default' },
    { id: 'e_llm_1_to_tpl_1', source: 'llm_1', target: 'tpl_1', source_handle: 'default' },
  ];

  return { nodes, edges };
}
