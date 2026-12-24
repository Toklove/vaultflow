import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  RotateCcw,
  Save,
  Server,
  Sliders,
  Sparkles,
  Trash2,
  Wifi,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import type {
  EmbeddingProvider,
  LLMProvider,
  ProviderTestResult,
  Settings,
  SettingsUpdatePayload,
} from '../types/api';

interface SettingsPageProps {
  onSettingsUpdated?: (settings: Settings) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function isMaskedApiKey(val?: string | null): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed.startsWith('***') || trimmed.startsWith('sk-***');
}

function normalizeSettings(data: Settings): Settings {
  return {
    ...data,
    openai_api_key: isMaskedApiKey(data.openai_api_key) ? '' : data.openai_api_key || '',
  };
}

function buildSettingsUpdatePayload(data: Settings): SettingsUpdatePayload {
  const { openai_api_key_set: _ignored, openai_api_key, ...rest } = data;
  const payload: SettingsUpdatePayload = { ...rest };
  const trimmedKey = (openai_api_key || '').trim();
  if (trimmedKey && !isMaskedApiKey(trimmedKey)) {
    payload.openai_api_key = trimmedKey;
  }
  return payload;
}

const DEFAULT_SETTINGS: Settings = {
  llm_provider: 'local_fallback',
  openai_base_url: 'https://api.openai.com/v1',
  openai_api_key: '',
  openai_api_key_set: false,
  openai_model: 'gpt-4o-mini',
  openai_embedding_model: 'text-embedding-3-small',
  ollama_base_url: 'http://127.0.0.1:11434',
  ollama_model: 'qwen2.5:7b',
  ollama_embedding_model: 'nomic-embed-text',
  embedding_provider: 'local_tfidf',
  chunk_size: 500,
  chunk_overlap: 80,
  top_k: 5,
  hybrid_alpha: 0.6,
};

const LLM_OPTIONS: Array<{
  id: LLMProvider;
  title: string;
  badge: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'local_fallback',
    title: '离线内置引擎',
    badge: '零配置推荐',
    desc: '无需 API Key 或 GPU，基于检索上下文生成结构化 Markdown 回答与精准 [1] 引用。',
    icon: HardDrive,
  },
  {
    id: 'ollama',
    title: '本地 Ollama',
    badge: '私有化推理',
    desc: '对接本机或局域网 Ollama（Qwen2.5 / Llama3 / DeepSeek 等），数据全程不出内网。',
    icon: Server,
  },
  {
    id: 'openai',
    title: 'OpenAI 兼容接口',
    badge: '云端 / 自建',
    desc: '兼容 OpenAI、DeepSeek、通义千问、vLLM、OneAPI 等标准 /chat/completions 服务。',
    icon: Cloud,
  },
];

const EMBEDDING_OPTIONS: Array<{
  id: EmbeddingProvider;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'local_tfidf',
    title: '本地 TF-IDF 混合向量',
    badge: '零依赖',
    desc: '确定性中英文字符/词 N-gram 哈希与 TF-IDF 余弦向量，开箱即用。',
  },
  {
    id: 'ollama',
    title: 'Ollama 向量模型',
    badge: '本地语义',
    desc: '调用本地 Ollama /api/embeddings（如 nomic-embed-text、bge-m3）。',
  },
  {
    id: 'openai',
    title: 'OpenAI 兼容向量',
    badge: '高精度',
    desc: '调用兼容 /embeddings 端点（如 text-embedding-3-small、bge-large-zh）。',
  },
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  onSettingsUpdated,
  onDirtyChange,
}) => {
  const toast = useToast();
  const [form, setForm] = useState<Settings>(DEFAULT_SETTINGS);
  const [savedSnapshot, setSavedSnapshot] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clearingKey, setClearingKey] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingTarget, setTestingTarget] = useState<'llm' | 'embedding' | null>(null);
  const [llmTestResult, setLlmTestResult] = useState<ProviderTestResult | null>(null);
  const [embTestResult, setEmbTestResult] = useState<ProviderTestResult | null>(null);

  const onSettingsUpdatedRef = useRef(onSettingsUpdated);
  onSettingsUpdatedRef.current = onSettingsUpdated;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getSettings()
      .then((raw) => {
        if (cancelled) return;
        const data = normalizeSettings(raw);
        setForm(data);
        setSavedSnapshot(data);
        onSettingsUpdatedRef.current?.(data);
      })
      .catch((err) => {
        if (cancelled) return;
        toastRef.current.error('加载系统配置失败', err instanceof Error ? err.message : undefined);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isDirty = JSON.stringify(form) !== JSON.stringify(savedSnapshot);

  useEffect(() => {
    onDirtyChangeRef.current?.(isDirty);
  }, [isDirty]);

  useEffect(() => {
    return () => {
      onDirtyChangeRef.current?.(false);
    };
  }, []);

  const maxOverlap = Math.min(400, Math.max(0, form.chunk_size - 50));

  const updateField = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleChunkSizeChange = (nextSize: number) => {
    const nextMaxOverlap = Math.min(400, Math.max(0, nextSize - 50));
    setForm((prev) => ({
      ...prev,
      chunk_size: nextSize,
      chunk_overlap: Math.min(prev.chunk_overlap, nextMaxOverlap),
    }));
  };

  const handleClearApiKey = async () => {
    setClearingKey(true);
    try {
      const updated = normalizeSettings(
        await api.updateSettings({ clear_openai_api_key: true }),
      );
      setForm((prev) => ({
        ...prev,
        openai_api_key: '',
        openai_api_key_set: updated.openai_api_key_set ?? false,
      }));
      setSavedSnapshot((prev) => ({
        ...prev,
        openai_api_key: '',
        openai_api_key_set: updated.openai_api_key_set ?? false,
      }));
      onSettingsUpdatedRef.current?.(updated);
      toast.success('已清除 OpenAI API 密钥');
    } catch (err) {
      toast.error('清除密钥失败', err instanceof Error ? err.message : undefined);
    } finally {
      setClearingKey(false);
    }
  };

  const handleSave = async (): Promise<boolean> => {
    if (form.chunk_overlap >= form.chunk_size) {
      toast.error('参数校验失败', '分块重叠长度必须小于分块大小');
      return false;
    }
    setSaving(true);
    try {
      const updated = normalizeSettings(
        await api.updateSettings(buildSettingsUpdatePayload(form)),
      );
      setForm(updated);
      setSavedSnapshot(updated);
      onSettingsUpdatedRef.current?.(updated);
      toast.success('配置已保存', '模型引擎与 RAG 默认参数已生效');
      return true;
    } catch (err) {
      toast.error('保存配置失败', err instanceof Error ? err.message : undefined);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setForm(savedSnapshot);
    toast.info('已还原未保存的修改');
  };

  const handleTest = async (target: 'llm' | 'embedding') => {
    if (isDirty && form.chunk_overlap >= form.chunk_size) {
      toast.error('参数校验失败', '分块重叠长度必须小于分块大小');
      return;
    }
    setTestingTarget(target);
    try {
      if (isDirty) {
        const updated = normalizeSettings(
          await api.updateSettings(buildSettingsUpdatePayload(form)),
        );
        setForm(updated);
        setSavedSnapshot(updated);
        onSettingsUpdatedRef.current?.(updated);
      }
      const res = await api.testProvider(target);
      if (target === 'llm') {
        setLlmTestResult(res);
      } else {
        setEmbTestResult(res);
      }
      if (res.ok) {
        toast.success(
          `${target === 'llm' ? 'LLM' : 'Embedding'} 连接测试通过`,
          `${res.provider} (${res.model}) · ${res.latency_ms}ms`,
        );
      } else {
        toast.warning(
          `${target === 'llm' ? 'LLM' : 'Embedding'} 连接异常`,
          res.message,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '测试请求失败';
      const failedResult: ProviderTestResult = {
        ok: false,
        provider: target === 'llm' ? form.llm_provider : form.embedding_provider,
        model: '-',
        latency_ms: 0,
        message: msg,
      };
      if (target === 'llm') setLlmTestResult(failedResult);
      else setEmbTestResult(failedResult);
      toast.error('连接测试失败', msg);
    } finally {
      setTestingTarget(null);
    }
  };

  const vectorWeightPct = Math.round(form.hybrid_alpha * 100);
  const keywordWeightPct = 100 - vectorWeightPct;

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0B0F17] text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-400" />
        正在加载配置...
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#0B0F17] p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Top Action Bar */}
        <div className="flex flex-col justify-between gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-white">模型与系统配置</h1>
              {isDirty && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                  有未保存修改
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-400">
              配置大语言模型、向量嵌入引擎及 RAG 分块召回默认参数，支持离线内置、Ollama 与 OpenAI 兼容端点无缝切换。
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleReset}
              disabled={!isDirty || saving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-sm text-slate-300 transition hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" />
              重置
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-sm font-medium text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              保存配置
            </button>
          </div>
        </div>

        {/* Section 1: LLM Provider */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#111827] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/15 text-indigo-400">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">大语言模型 (LLM Provider)</h2>
                <p className="text-xs text-slate-400">
                  用于 RAG 问答生成与工作流中的大模型处理节点
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleTest('llm')}
              disabled={testingTarget !== null}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-500/15 px-3.5 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
            >
              {testingTarget === 'llm' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wifi className="h-3.5 w-3.5" />
              )}
              测试连接 (LLM)
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
            {LLM_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = form.llm_provider === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField('llm_provider', opt.id)}
                  className={`flex flex-col rounded-xl border p-4 text-left transition ${
                    selected
                      ? 'border-indigo-500/60 bg-indigo-500/10 ring-1 ring-indigo-500/30'
                      : 'border-white/[0.08] bg-[#161F30]/60 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon
                      className={`h-4 w-4 ${selected ? 'text-indigo-300' : 'text-slate-400'}`}
                    />
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        selected
                          ? 'bg-indigo-500/25 text-indigo-200'
                          : 'bg-white/[0.06] text-slate-400'
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                  <div className="mt-3 text-sm font-semibold text-white">{opt.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Dynamic LLM Provider Fields */}
          <div className="mt-5 rounded-xl border border-white/[0.07] bg-[#0D1320] p-4">
            {form.llm_provider === 'local_fallback' && (
              <div className="flex items-start gap-3 text-xs leading-relaxed text-slate-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <span className="font-medium text-emerald-300">已启用离线内置 RAG 推理模式：</span>
                  完全在本地运行，无需外部网络或 API Key。系统会自动提取高相关知识片段并合成带{' '}
                  <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-indigo-300">
                    [1]
                  </code>{' '}
                  溯源标注的 Markdown 回答，随时可切换至 Ollama 或 OpenAI 兼容模型。
                </div>
              </div>
            )}

            {form.llm_provider === 'ollama' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Ollama 服务地址 (Base URL)
                  </label>
                  <input
                    type="text"
                    value={form.ollama_base_url}
                    onChange={(e) => updateField('ollama_base_url', e.target.value)}
                    placeholder="http://127.0.0.1:11434"
                    className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    对话模型名称 (Ollama Model)
                  </label>
                  <input
                    type="text"
                    value={form.ollama_model}
                    onChange={(e) => updateField('ollama_model', e.target.value)}
                    placeholder="qwen2.5:7b"
                    className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            )}

            {form.llm_provider === 'openai' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    API Base URL
                  </label>
                  <input
                    type="text"
                    value={form.openai_base_url}
                    onChange={(e) => updateField('openai_base_url', e.target.value)}
                    placeholder="https://api.openai.com/v1"
                    className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    模型名称 (Model)
                  </label>
                  <input
                    type="text"
                    value={form.openai_model}
                    onChange={(e) => updateField('openai_model', e.target.value)}
                    placeholder="gpt-4o-mini"
                    className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-slate-300">API Key</label>
                    {form.openai_api_key_set && (
                      <div className="flex items-center gap-2">
                        {!form.openai_api_key && (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                            已保存密钥（留空保持不变）
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleClearApiKey()}
                          disabled={clearingKey}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          {clearingKey ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          清除密钥
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={form.openai_api_key}
                      onChange={(e) => updateField('openai_api_key', e.target.value)}
                      placeholder={
                        form.openai_api_key_set ? '••••••••••••••••（已配置，输入新密钥可覆盖）' : 'sk-...'
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#111827] py-2 pr-10 pl-3 font-mono text-sm text-slate-100 outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200"
                      aria-label={showApiKey ? '隐藏密钥' : '显示密钥'}
                    >
                      {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {llmTestResult && (
            <div
              className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                llmTestResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {llmTestResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                )}
                <span className="font-medium">
                  {llmTestResult.ok ? '连接正常' : '连接失败'}：
                </span>
                <span>{llmTestResult.message}</span>
              </div>
              <div className="flex items-center gap-2 font-mono">
                <span className="rounded bg-black/25 px-2 py-0.5">
                  {llmTestResult.provider} / {llmTestResult.model}
                </span>
                <span className="rounded bg-black/25 px-2 py-0.5">
                  {llmTestResult.latency_ms}ms
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Section 2: Embedding Provider */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#111827] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/15 text-cyan-400">
                <Cpu className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">
                  向量嵌入引擎 (Embedding Provider)
                </h2>
                <p className="text-xs text-slate-400">
                  用于知识库文档分块向量化及语义检索召回
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleTest('embedding')}
              disabled={testingTarget !== null}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/15 px-3.5 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
            >
              {testingTarget === 'embedding' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wifi className="h-3.5 w-3.5" />
              )}
              测试连接 (Embedding)
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
            {EMBEDDING_OPTIONS.map((opt) => {
              const selected = form.embedding_provider === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField('embedding_provider', opt.id)}
                  className={`flex flex-col rounded-xl border p-4 text-left transition ${
                    selected
                      ? 'border-cyan-500/60 bg-cyan-500/10 ring-1 ring-cyan-500/30'
                      : 'border-white/[0.08] bg-[#161F30]/60 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">{opt.title}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        selected
                          ? 'bg-cyan-500/25 text-cyan-200'
                          : 'bg-white/[0.06] text-slate-400'
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          {form.embedding_provider === 'ollama' && (
            <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-white/[0.07] bg-[#0D1320] p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Ollama 服务地址
                </label>
                <input
                  type="text"
                  value={form.ollama_base_url}
                  onChange={(e) => updateField('ollama_base_url', e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Ollama Embedding 模型
                </label>
                <input
                  type="text"
                  value={form.ollama_embedding_model}
                  onChange={(e) => updateField('ollama_embedding_model', e.target.value)}
                  placeholder="nomic-embed-text"
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
            </div>
          )}

          {form.embedding_provider === 'openai' && (
            <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-white/[0.07] bg-[#0D1320] p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  OpenAI API Base URL
                </label>
                <input
                  type="text"
                  value={form.openai_base_url}
                  onChange={(e) => updateField('openai_base_url', e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Embedding 模型名称
                </label>
                <input
                  type="text"
                  value={form.openai_embedding_model}
                  onChange={(e) => updateField('openai_embedding_model', e.target.value)}
                  placeholder="text-embedding-3-small"
                  className="w-full rounded-lg border border-white/10 bg-[#111827] px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                />
              </div>
              {form.llm_provider !== 'openai' && (
                <div className="sm:col-span-2">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-slate-300">OpenAI API Key</label>
                    {form.openai_api_key_set && (
                      <div className="flex items-center gap-2">
                        {!form.openai_api_key && (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                            已保存密钥（留空保持不变）
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleClearApiKey()}
                          disabled={clearingKey}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          {clearingKey ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          清除密钥
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={form.openai_api_key}
                      onChange={(e) => updateField('openai_api_key', e.target.value)}
                      placeholder={
                        form.openai_api_key_set ? '••••••••••••••••（已配置，输入新密钥可覆盖）' : 'sk-...'
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#111827] py-2 pr-10 pl-3 font-mono text-sm text-slate-100 outline-none focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200"
                      aria-label={showApiKey ? '隐藏密钥' : '显示密钥'}
                    >
                      {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {embTestResult && (
            <div
              className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                embTestResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {embTestResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                )}
                <span className="font-medium">
                  {embTestResult.ok ? '向量服务正常' : '连接失败'}：
                </span>
                <span>{embTestResult.message}</span>
              </div>
              <div className="flex items-center gap-2 font-mono">
                <span className="rounded bg-black/25 px-2 py-0.5">
                  {embTestResult.provider} / {embTestResult.model}
                </span>
                <span className="rounded bg-black/25 px-2 py-0.5">
                  {embTestResult.latency_ms}ms
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Section 3: RAG Defaults */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#111827] p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <Sliders className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">RAG 分块与混合检索默认参数</h2>
              <p className="text-xs text-slate-400">
                新建知识库与默认对话召回时使用的基础超参数
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2">
            {/* chunk_size */}
            <div className="rounded-xl border border-white/[0.07] bg-[#0D1320] p-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">默认分块大小 (chunk_size)</label>
                <span className="font-mono text-sm font-semibold text-indigo-300">
                  {form.chunk_size} 字符
                </span>
              </div>
              <input
                type="range"
                min={150}
                max={2000}
                step={50}
                value={form.chunk_size}
                onChange={(e) => handleChunkSizeChange(Number(e.target.value))}
                className="mt-3 w-full accent-indigo-500"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                <span>150（细粒度）</span>
                <span>500（推荐）</span>
                <span>2000（长上下文）</span>
              </div>
            </div>

            {/* chunk_overlap */}
            <div className="rounded-xl border border-white/[0.07] bg-[#0D1320] p-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">
                  分块重叠长度 (chunk_overlap)
                </label>
                <span className="font-mono text-sm font-semibold text-indigo-300">
                  {form.chunk_overlap} 字符
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={maxOverlap}
                step={10}
                value={Math.min(form.chunk_overlap, maxOverlap)}
                onChange={(e) =>
                  updateField('chunk_overlap', Math.min(Number(e.target.value), maxOverlap))
                }
                className="mt-3 w-full accent-indigo-500"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                <span>0（无重叠）</span>
                <span>上限 {maxOverlap}（需小于分块大小）</span>
                <span>{maxOverlap}</span>
              </div>
            </div>

            {/* top_k */}
            <div className="rounded-xl border border-white/[0.07] bg-[#0D1320] p-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">默认召回条数 (top_k)</label>
                <span className="font-mono text-sm font-semibold text-cyan-300">
                  Top {form.top_k}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={form.top_k}
                onChange={(e) => updateField('top_k', Number(e.target.value))}
                className="mt-3 w-full accent-cyan-500"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                <span>1</span>
                <span>5（均衡）</span>
                <span>12</span>
              </div>
            </div>

            {/* hybrid_alpha */}
            <div className="rounded-xl border border-white/[0.07] bg-[#0D1320] p-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">
                  混合检索权重 (hybrid_alpha)
                </label>
                <span className="font-mono text-sm font-semibold text-emerald-300">
                  {form.hybrid_alpha.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={form.hybrid_alpha}
                onChange={(e) => updateField('hybrid_alpha', Number(e.target.value))}
                className="mt-3 w-full accent-emerald-500"
              />
              <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="bg-indigo-500 transition-all"
                  style={{ width: `${vectorWeightPct}%` }}
                />
                <div
                  className="bg-cyan-400 transition-all"
                  style={{ width: `${keywordWeightPct}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[10px] text-slate-400">
                <span>向量语义 {vectorWeightPct}%</span>
                <span>BM25 关键词 {keywordWeightPct}%</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default SettingsPage;
