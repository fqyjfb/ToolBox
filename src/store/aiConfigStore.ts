import { create } from 'zustand';
import { localStorageService, STORAGE_KEYS } from '../services/localStorageService';
import { capabilityKey } from '../services/aiClient';
import type {
  AICapabilitySource,
  AIConfig,
  AIConfigValueSource,
  AIModel,
  AIModelCapabilities,
  AIModelInput,
  AIThinkingEffort,
  AIThinkingFormat,
} from '../types/ai';

export const CONTEXT_WINDOW_STEPS: number[] = [
  8000, 16000, 32000, 64000, 128000, 200000, 300000, 600000, 960000, 1000000,
];
export const UNKNOWN_CONTEXT_OPTIONS: number[] = [128000, 300000, 600000, 960000];
export const EFFORT_LEVELS: Exclude<AIThinkingEffort, 'auto'>[] = ['low', 'medium', 'high'];
export const THINKING_EFFORTS: AIThinkingEffort[] = ['auto', 'low', 'medium', 'high'];
export const DEFAULT_THINKING_EFFORT: AIThinkingEffort = 'auto';
export const DEFAULT_CONTEXT_WINDOW = 128000;

const THINKING_FORMATS: AIThinkingFormat[] = [
  'reasoning_effort', 'chat_template_kwargs', 'thinking.type', 'reasoning.effort', 'none',
];
const CAPABILITY_SOURCES: AICapabilitySource[] = [
  'manual', 'error-learning', 'channel-api', 'catalog', 'builtin', 'probe', 'fallback', 'auto',
];

/** Auto 运行时的轮换游标；不持久化、不进入 AIConfig，避免改动配置与 ai.json 结构 */
let rotationModelId: string | null = null;

export const createEmptyModelInput = (): AIModelInput => ({
  api_format: 'openai_chat_completions',
  base_url: '',
  use_complete_url: false,
  model_id: '',
  display_name: '',
  api_key: '',
  thinking_mode: 'follow',
  thinking_effort: DEFAULT_THINKING_EFFORT,
  thinking_effort_source: 'auto',
  context_window: DEFAULT_CONTEXT_WINDOW,
  context_window_source: 'auto',
  context_options: UNKNOWN_CONTEXT_OPTIONS,
  effort_options: [],
  reasoning_support: false,
  thinking_format: 'none',
  effort_wire: {},
  capabilities_source: 'fallback',
  server_rejected_effort: false,
  max_output_tokens: null,
  capability_alias: '',
  temperature: null,
  top_p: null,
  top_k: null,
});

function createEmptyConfig(): AIConfig {
  return {
    models: [],
    default_model_id: null,
    auto_match_enabled: true,
    auto_archive_enabled: false,
    updated_at: new Date().toISOString(),
  };
}

function generateModelId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeSource(raw: unknown): AIConfigValueSource {
  return raw === 'manual' ? 'manual' : 'auto';
}

function normalizeModel(raw: unknown, index: number): AIModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<AIModel>;
  const baseUrl = typeof item.base_url === 'string' ? item.base_url.trim() : '';
  const modelId = typeof item.model_id === 'string' ? item.model_id.trim() : '';
  if (!baseUrl || !modelId) return null;

  const now = new Date().toISOString();
  const effortSource = normalizeSource((item as { thinking_effort_source?: unknown }).thinking_effort_source);
  const contextSource = normalizeSource((item as { context_window_source?: unknown }).context_window_source);
  const rawEffort = item.thinking_effort;
  const rawContext = Number(item.context_window);

  // 旧配置没有 *_source 字段时一律视为 auto：首次能力解析会替换掉旧的固定 High/300K
  const thinkingEffort: AIThinkingEffort = effortSource === 'manual' && EFFORT_LEVELS.includes(rawEffort as Exclude<AIThinkingEffort, 'auto'>)
    ? (rawEffort as AIThinkingEffort)
    : DEFAULT_THINKING_EFFORT;
  const contextWindow = contextSource === 'manual' && Number.isFinite(rawContext) && rawContext >= 1024
    ? Math.trunc(rawContext)
    : DEFAULT_CONTEXT_WINDOW;

  const effortOptions = Array.isArray(item.effort_options)
    ? item.effort_options.filter((value): value is Exclude<AIThinkingEffort, 'auto'> => EFFORT_LEVELS.includes(value))
    : [];
  const contextOptions = Array.isArray(item.context_options)
    ? item.context_options.filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 1024)
    : [];
  const effortWire: Record<string, string> = {};
  if (item.effort_wire && typeof item.effort_wire === 'object') {
    for (const [key, value] of Object.entries(item.effort_wire)) {
      if (typeof value === 'string' && value) effortWire[key] = value;
    }
  }

  return {
    id: typeof item.id === 'string' && item.id ? item.id : `model_${index}_${generateModelId()}`,
    api_format: 'openai_chat_completions',
    base_url: baseUrl,
    use_complete_url: item.use_complete_url === true,
    model_id: modelId,
    display_name:
      typeof item.display_name === 'string' && item.display_name.trim()
        ? item.display_name.trim()
        : modelId,
    api_key: typeof item.api_key === 'string' ? item.api_key : '',
    thinking_mode:
      item.thinking_mode === 'on' || item.thinking_mode === 'off' ? item.thinking_mode : 'follow',
    thinking_effort: thinkingEffort,
    thinking_effort_source: effortSource,
    context_window: contextWindow,
    context_window_source: contextSource,
    context_options: contextOptions.length > 0 ? contextOptions : UNKNOWN_CONTEXT_OPTIONS,
    effort_options: effortOptions,
    reasoning_support: Boolean(item.reasoning_support),
    thinking_format: THINKING_FORMATS.includes(item.thinking_format as AIThinkingFormat)
      ? (item.thinking_format as AIThinkingFormat)
      : 'none',
    effort_wire: effortWire,
    capabilities_source: CAPABILITY_SOURCES.includes(item.capabilities_source as AICapabilitySource)
      ? (item.capabilities_source as AICapabilitySource)
      : 'fallback',
    server_rejected_effort: Boolean(
      (item as { server_rejected_effort?: unknown }).server_rejected_effort === true
    ),
    max_output_tokens:
      typeof item.max_output_tokens === 'number' && item.max_output_tokens > 0
        ? Math.trunc(item.max_output_tokens)
        : null,
    capability_alias: typeof item.capability_alias === 'string' ? item.capability_alias.trim() : '',
    temperature: typeof item.temperature === 'number' ? item.temperature : null,
    top_p: typeof item.top_p === 'number' ? item.top_p : null,
    top_k: typeof item.top_k === 'number' ? item.top_k : null,
    is_default: Boolean(item.is_default),
    created_at: typeof item.created_at === 'string' ? item.created_at : now,
    updated_at: typeof item.updated_at === 'string' ? item.updated_at : now,
  };
}

export function normalizeAIConfig(raw: unknown): AIConfig {
  if (!raw || typeof raw !== 'object') return createEmptyConfig();

  const source = raw as Partial<AIConfig>;
  const models = Array.isArray(source.models)
    ? source.models
        .map((item, index) => normalizeModel(item, index))
        .filter((item): item is AIModel => item !== null)
    : [];

  const defaultId = models.some((model) => model.id === source.default_model_id)
    ? (source.default_model_id as string)
    : (models[0]?.id ?? null);

  return {
    models: models.map((model) => ({ ...model, is_default: model.id === defaultId })),
    default_model_id: defaultId,
    auto_match_enabled: source.auto_match_enabled !== false,
    auto_archive_enabled: source.auto_archive_enabled === true,
    updated_at:
      typeof source.updated_at === 'string' ? source.updated_at : new Date().toISOString(),
  };
}

function readConfig(): AIConfig {
  return normalizeAIConfig(localStorageService.get<unknown>(STORAGE_KEYS.AI_CONFIG, null));
}

function persistConfig(config: AIConfig): AIConfig {
  const next = { ...config, updated_at: new Date().toISOString() };
  localStorageService.set(STORAGE_KEYS.AI_CONFIG, next);
  // 同步给主进程生成 ai.json 快照（api_key 在主进程用 safeStorage 加密落盘），供翻译浮层读取
  void window.electron?.setAIConfigSnapshot?.(next);
  return next;
}

export function resolveActiveModel(config: AIConfig): AIModel | null {
  const { models, default_model_id, auto_match_enabled } = config;
  if (models.length === 0) return null;
  if (auto_match_enabled) return models.find((model) => model.id === rotationModelId) ?? models[0];
  return models.find((model) => model.id === default_model_id) ?? models[0];
}

/** Auto 开启时按列表顺序从当前游标起构造候选序列（回绕、至多 models.length 个） */
export function getRotationCandidates(config: AIConfig): AIModel[] {
  const { models, auto_match_enabled } = config;
  if (models.length === 0) return [];
  if (!auto_match_enabled) {
    const active = resolveActiveModel(config);
    return active ? [active] : [];
  }
  const start = Math.max(0, models.findIndex((model) => model.id === rotationModelId));
  return [...models.slice(start), ...models.slice(0, start)];
}

export type ModelQuickPatch = Partial<Pick<AIModel, 'thinking_effort' | 'context_window'>>;

interface AIConfigState {
  config: AIConfig;
  addModel: (input: AIModelInput) => AIModel;
  updateModel: (id: string, input: AIModelInput) => void;
  /** 更新模型悬浮快捷配置；手动选择标记 manual，永不被自动解析覆盖 */
  updateModelConfig: (id: string, patch: ModelQuickPatch) => void;
  /** 应用主进程能力解析结果；仅更新 auto 来源字段 */
  applyCapabilities: (modelId: string, summary: AIModelCapabilities) => void;
  /** 清除网关拒绝思考参数的缓存标记，供「重新检测」重试 */
  clearReasoningRejection: (id: string) => void;
  /** 按拖拽结果重排模型列表（顺序即 Auto 轮换顺序，持久化） */
  reorderModels: (activeId: string, overId: string) => void;
  deleteModel: (id: string) => boolean;
  setDefaultModel: (id: string) => void;
  setAutoMatchEnabled: (enabled: boolean) => void;
  setAutoArchiveEnabled: (enabled: boolean) => void;
  /** Auto 开启时，失败后把轮换游标推进到下一个模型 */
  rotateActiveModel: (failedModelId: string) => void;
  /** 用主进程快照整体替换配置；persist=false 时只更新内存（翻译浮层使用） */
  replaceConfig: (config: AIConfig) => void;
}

function mapModel(config: AIConfig, id: string, updater: (model: AIModel) => AIModel): AIConfig {
  return {
    ...config,
    models: config.models.map((model) => (model.id === id ? updater(model) : model)),
  };
}

export const useAIConfigStore = create<AIConfigState>((set, get) => ({
  config: readConfig(),

  addModel: (input) => {
    const current = get().config;
    const now = new Date().toISOString();
    const model: AIModel = {
      ...input,
      id: generateModelId(),
      is_default: current.models.length === 0,
      created_at: now,
      updated_at: now,
    };

    set({
      config: persistConfig({
        ...current,
        models: [...current.models, model],
        default_model_id: current.default_model_id ?? model.id,
      }),
    });

    return model;
  },

  updateModel: (id, input) => {
    const current = get().config;
    set({
      config: persistConfig(
        mapModel(current, id, (model) => ({
          ...model,
          ...input,
          id: model.id,
          updated_at: new Date().toISOString(),
        }))
      ),
    });
  },

  updateModelConfig: (id, patch) => {
    const current = get().config;
    const now = new Date().toISOString();
    const sourcePatch: Partial<AIModel> = {};
    if (patch.thinking_effort !== undefined) sourcePatch.thinking_effort_source = 'manual';
    if (patch.context_window !== undefined) sourcePatch.context_window_source = 'manual';
    set({
      config: persistConfig(
        mapModel(current, id, (model) => ({ ...model, ...patch, ...sourcePatch, updated_at: now }))
      ),
    });
  },

  applyCapabilities: (modelId, summary) => {
    const current = get().config;
    const index = current.models.findIndex(
      (model) => model.id === modelId || (summary?.key && capabilityKey(model) === summary.key)
    );
    if (index < 0 || !summary) return;
    const model = current.models[index];
    const next: AIModel = {
      ...model,
      context_options: summary.contextOptions?.length > 0 ? summary.contextOptions : UNKNOWN_CONTEXT_OPTIONS,
      effort_options: summary.effortOptions || [],
      reasoning_support: Boolean(summary.reasoningSupport),
      thinking_format: summary.thinkingFormat || 'none',
      effort_wire: summary.effortWire || {},
      capabilities_source: summary.sources?.contextWindow || 'fallback',
      server_rejected_effort: Boolean(summary.serverRejectedEffort),
      max_output_tokens: summary.maxOutputTokens ?? null,
    };
    if (model.context_window_source !== 'manual') next.context_window = summary.contextWindow;
    if (model.thinking_effort_source !== 'manual') next.thinking_effort = 'auto';
    if (JSON.stringify(model) === JSON.stringify(next)) return;
    const models = [...current.models];
    models[index] = next;
    set({ config: persistConfig({ ...current, models }) });
  },

  clearReasoningRejection: (id) => {
    const current = get().config;
    const model = current.models.find((item) => item.id === id);
    if (!model || !model.server_rejected_effort) return;
    set({
      config: persistConfig(
        mapModel(current, id, (item) => ({ ...item, server_rejected_effort: false }))
      ),
    });
  },

  reorderModels: (activeId, overId) => {
    const current = get().config;
    const from = current.models.findIndex((model) => model.id === activeId);
    const to = current.models.findIndex((model) => model.id === overId);
    if (from < 0 || to < 0 || from === to) return;
    const models = [...current.models];
    const [moved] = models.splice(from, 1);
    models.splice(to, 0, moved);
    set({ config: persistConfig({ ...current, models }) });
  },

  deleteModel: (id) => {
    const current = get().config;
    if (current.models.length <= 1) return false;
    if (rotationModelId === id) rotationModelId = null;

    const models = current.models.filter((model) => model.id !== id);
    const defaultId =
      current.default_model_id === id ? models[0].id : current.default_model_id;

    set({
      config: persistConfig({
        ...current,
        models: models.map((model) => ({ ...model, is_default: model.id === defaultId })),
        default_model_id: defaultId,
      }),
    });

    return true;
  },

  setDefaultModel: (id) => {
    const current = get().config;
    if (!current.models.some((model) => model.id === id)) return;

    set({
      config: persistConfig({
        ...current,
        default_model_id: id,
        models: current.models.map((model) => ({ ...model, is_default: model.id === id })),
      }),
    });
  },

  setAutoMatchEnabled: (enabled) => {
    rotationModelId = null;
    const current = get().config;
    set({ config: persistConfig({ ...current, auto_match_enabled: enabled }) });
  },

  /** CAS 守卫：仅当游标仍指向失败模型时推进，避免并发请求回退游标 */
  rotateActiveModel: (failedModelId) => {
    const { models, auto_match_enabled } = get().config;
    if (!auto_match_enabled || models.length === 0) return;
    const start = Math.max(0, models.findIndex((model) => model.id === rotationModelId));
    if (models[start].id !== failedModelId) return;
    const index = models.findIndex((model) => model.id === failedModelId);
    rotationModelId = models[(index + 1) % models.length].id;
  },

  setAutoArchiveEnabled: (enabled) => {
    const current = get().config;
    set({ config: persistConfig({ ...current, auto_archive_enabled: enabled }) });
  },

  replaceConfig: (config) => {
    set({ config: normalizeAIConfig(config) });
  },
}));
