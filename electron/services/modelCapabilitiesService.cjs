/**
 * AI 模型能力解析与缓存（唯一数据源）。
 *
 * 参考 Hermes-Wiki 的解析链、Lumi 的能力目录与方言映射、
 * dsh-model-capability-detector 的来源优先级与探测策略实现：
 * - 缓存键 model_id@base_url，落在 settings.json 的 modelCapabilities（24h TTL），不写 ai.json
 * - 解析链：manual(99) → error-learning(80) → channel-api(70) → catalog(60) → builtin(50) → probe(40) → fallback(0)
 * - 高等级来源可替换低等级自动结果；同级保留旧值；manual 永不被自动覆盖
 * - 渲染层与悬浮球通过 ai.json 中的能力投影字段使用同一套请求体口径，无需每请求走 IPC
 */
const { loadSettings, saveSettings, loadAIConfigSnapshot } = require('../lib/config.cjs');

const CACHE_TTL = 24 * 60 * 60 * 1000;
const CATALOG_FAILURE_COOLDOWN = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 3000;
const PROBE_TIMEOUT_MS = 8000;
const CATALOG_URL = 'https://models.dev/api.json';
const DEFAULT_CONTEXT_WINDOW = 128000;
const CHARS_PER_TOKEN = 2;

// 与 src/store/aiConfigStore.ts 的 CONTEXT_WINDOW_STEPS 保持一致
const CONTEXT_STEPS = [8000, 16000, 32000, 64000, 128000, 200000, 300000, 600000, 960000, 1000000];
const UNKNOWN_CONTEXT_OPTIONS = [128000, 300000, 600000, 960000];
const EFFORT_ORDER = ['low', 'medium', 'high'];

const SOURCE_RANK = {
  manual: 99,
  'error-learning': 80,
  'channel-api': 70,
  catalog: 60,
  builtin: 50,
  probe: 40,
  fallback: 0,
  none: -1,
};

// 仅作兜底的常见模型核验表：按 key 长度降序最长 key 优先匹配，channelVerified=false
const BUILTIN_TABLE = [
  { key: 'deepseek-reasoner', contextWindow: 64000, reasoningSupport: true, effortOptions: [] },
  { key: 'deepseek-chat', contextWindow: 64000, reasoningSupport: false, effortOptions: [] },
  { key: 'gemini-2.5', contextWindow: 1000000, reasoningSupport: true, effortOptions: [] },
  { key: 'claude-sonnet', contextWindow: 200000, reasoningSupport: true, effortOptions: [] },
  { key: 'claude-opus', contextWindow: 200000, reasoningSupport: true, effortOptions: [] },
  { key: 'claude-haiku', contextWindow: 200000, reasoningSupport: true, effortOptions: [] },
  { key: 'qwen-plus', contextWindow: 131072, reasoningSupport: false, effortOptions: [] },
  { key: 'qwen-max', contextWindow: 131072, reasoningSupport: false, effortOptions: [] },
  { key: 'qwen3', contextWindow: 131072, reasoningSupport: true, effortOptions: [], thinkingFormat: 'chat_template_kwargs' },
  { key: 'o3-mini', contextWindow: 200000, reasoningSupport: true, effortOptions: ['low', 'medium', 'high'] },
  { key: 'o4-mini', contextWindow: 200000, reasoningSupport: true, effortOptions: ['low', 'medium', 'high'] },
  { key: 'gpt-4.1', contextWindow: 1000000, reasoningSupport: false, effortOptions: [] },
  { key: 'gpt-4o', contextWindow: 128000, reasoningSupport: false, effortOptions: [] },
  { key: 'ernie-4.5', contextWindow: 128000, reasoningSupport: false, effortOptions: [] },
  { key: 'kimi-k2', contextWindow: 128000, reasoningSupport: false, effortOptions: [] },
  { key: 'glm-4', contextWindow: 128000, reasoningSupport: false, effortOptions: [] },
].sort((a, b) => b.key.length - a.key.length);

let catalog = null;
let catalogFetchedAt = 0;
let catalogFailureAt = 0;
let catalogPromise = null;
const inflightResolutions = new Map();
const inflightProbes = new Map();
const eventListeners = new Set();

const clone = (value) => (value ? JSON.parse(JSON.stringify(value)) : value);

function getCache() {
  const settings = loadSettings();
  return settings && settings.modelCapabilities && typeof settings.modelCapabilities === 'object'
    ? settings.modelCapabilities
    : {};
}

function capabilityKey(model) {
  const modelId = String(model?.model_id || '').trim();
  const baseUrl = String(model?.base_url || '').trim().replace(/\/+$/, '');
  return modelId && baseUrl ? `${modelId}@${baseUrl}` : '';
}

function saveCacheEntry(key, entry) {
  if (!key || !entry) return false;
  const settings = loadSettings();
  const capabilities = { ...getCache() };
  const previous = capabilities[key];
  if (previous && JSON.stringify(stripVolatile(previous)) === JSON.stringify(stripVolatile(entry))) {
    return false;
  }
  capabilities[key] = entry;
  saveSettings({ ...settings, modelCapabilities: capabilities });
  return true;
}

function stripVolatile(entry) {
  const { updatedAt, ...rest } = entry || {};
  return rest;
}

function onCapabilitiesUpdated(listener) {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}

function notifyUpdated(key, model) {
  const summary = toSummary(model, getCache()[key]);
  if (!summary) return;
  for (const listener of eventListeners) {
    try { listener(summary); } catch { /* 通知失败不影响解析结果 */ }
  }
}

/** 字段升级：仅当来源等级严格高于当前来源时替换；同级保留旧值 */
function mergeField(entry, field, value, source) {
  if (value === undefined || value === null || value === '') return false;
  const currentSource = entry.sources?.[field] || 'none';
  if ((SOURCE_RANK[source] ?? 0) <= (SOURCE_RANK[currentSource] ?? 0)) return false;
  entry[field] = value;
  entry.sources = { ...entry.sources, [field]: source };
  return true;
}

function normalizeContextWindow(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 1024 && num <= 100000000 ? Math.trunc(num) : null;
}

const EFFORT_SYNONYMS = {
  minimal: 'low', low: 'low', relaxed: 'low',
  medium: 'medium', moderate: 'medium', default: 'medium',
  high: 'high', max: 'high', maximum: 'high',
};

/** 从渠道/目录返回的档位列表中归一化出真实可用档位与原始线格式映射 */
function normalizeEfforts(raw) {
  const items = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' ? Object.keys(raw) : []);
  const options = [];
  const wire = {};
  for (const item of items) {
    const token = typeof item === 'string'
      ? item
      : (item && typeof item === 'object' ? (item.id || item.name || item.value) : null);
    if (typeof token !== 'string') continue;
    const effort = EFFORT_SYNONYMS[token.trim().toLowerCase()];
    if (!effort || options.includes(effort)) continue;
    options.push(effort);
    wire[effort] = token;
  }
  options.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b));
  return { options, wire };
}

function pickContextStep(contextWindow) {
  const window = Number(contextWindow) || DEFAULT_CONTEXT_WINDOW;
  let picked = CONTEXT_STEPS[0];
  for (const step of CONTEXT_STEPS) {
    if (step <= window) picked = step;
  }
  return picked;
}

function contextOptionsFor(entry, source) {
  const window = Number(entry?.contextWindow);
  if (!Number.isFinite(window) || window <= 0) return UNKNOWN_CONTEXT_OPTIONS;
  if (source === 'fallback') return UNKNOWN_CONTEXT_OPTIONS;
  const steps = CONTEXT_STEPS.filter((step) => step <= window);
  return steps.length > 0 ? steps : [CONTEXT_STEPS[0]];
}

/** 为输出预留空间，同时不超过总窗口的 90% */
function resolveTokenBudget(entry) {
  const window = Number(entry?.contextWindow) || DEFAULT_CONTEXT_WINDOW;
  const declaredOutput = Number(entry?.maxOutputTokens);
  const reserve = Number.isFinite(declaredOutput) && declaredOutput > 0
    ? Math.min(declaredOutput, Math.floor(window * 0.25))
    : Math.min(8192, Math.floor(window * 0.25));
  return Math.max(1024, Math.floor(Math.min(window - reserve, window * 0.9)));
}

function limitChatMessages(messages, maxTokens) {
  const budget = Math.max(1024, maxTokens * CHARS_PER_TOKEN);
  const system = messages.filter((message) => message.role === 'system');
  const others = messages.filter((message) => message.role !== 'system');
  let remain = budget;
  const keptSystem = system.map((message) => {
    if (remain <= 0) return { ...message, content: '' };
    const content = String(message.content || '');
    const take = Math.min(content.length, remain);
    remain -= take;
    return take === content.length ? message : { ...message, content: content.slice(-take) };
  });
  const kept = [];
  for (let index = others.length - 1; index >= 0; index -= 1) {
    const message = others[index];
    const content = String(message.content || '');
    if (content.length <= remain) {
      kept.unshift(message);
      remain -= content.length;
    } else {
      if (remain > 0) kept.unshift({ ...message, content: content.slice(-remain) });
      break;
    }
  }
  if (kept.length === 0 && others.length > 0) {
    const last = others[others.length - 1];
    const content = String(last.content || '');
    kept.push({ ...last, content: content.slice(-Math.min(content.length, budget)) });
  }
  return [...keptSystem.filter((message) => message.content), ...kept];
}

function normalizeMatchKey(value) {
  return String(value || '').toLowerCase().replace(/[._\s]/g, '');
}

/** L7: 从用户已配置的 base_url 拉取 /models，绝不把 api_key 发往其它域名 */
function buildModelsUrls(model) {
  const base = String(model.base_url || '').trim().replace(/\/+$/, '');
  const candidates = [];
  const push = (url) => { if (url && !candidates.includes(url)) candidates.push(url); };
  if (model.use_complete_url) {
    push(base.replace(/\/chat\/completions$/i, '/models'));
  }
  push(`${base}/models`);
  push(`${base}/v1/models`);
  if (/\/v1$/i.test(base)) push(`${base.replace(/\/v1$/i, '')}/models`);
  return candidates.slice(0, 3);
}

function parseModelsPayload(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.models)) return data.models;
  if (data.models && typeof data.models === 'object') {
    return Object.entries(data.models).map(([id, value]) =>
      (value && typeof value === 'object' ? { id, ...value } : { id })
    );
  }
  return [];
}

function extractChannelInfo(entry) {
  const info = {};
  const contextCandidates = [
    entry.contextWindow, entry.context_window, entry.context_length, entry.contextLength,
    entry.max_context_length, entry.max_model_len, entry.limit?.context,
    entry.top_provider?.context_length, entry.max_context_tokens,
  ];
  for (const candidate of contextCandidates) {
    const normalized = normalizeContextWindow(candidate);
    if (normalized) { info.contextWindow = normalized; break; }
  }
  const output = Number(entry.max_output_tokens ?? entry.maxOutputTokens ?? entry.max_tokens);
  if (Number.isFinite(output) && output >= 128 && output <= 1000000) info.maxOutputTokens = Math.trunc(output);

  const reasoningObj = entry.reasoning && typeof entry.reasoning === 'object' ? entry.reasoning : {};
  const supportedParams = Array.isArray(entry.supported_parameters) ? entry.supported_parameters : [];
  const effortsRaw = reasoningObj.supported_efforts
    || entry.reasoning_efforts || entry.thinking_levels
    || reasoningObj.options || entry.reasoning_options;
  const { options, wire } = normalizeEfforts(effortsRaw);
  if (options.length > 0) info.effortOptions = options;
  if (Object.keys(wire).length > 0) info.effortWire = wire;

  const supported = reasoningObj.supported === true
    || entry.reasoning === true
    || entry.supports_reasoning === true
    || options.length > 0
    || supportedParams.includes('reasoning_effort')
    || (Array.isArray(entry.thinking_levels) && entry.thinking_levels.length > 0);
  if (supported) info.reasoningSupport = true;

  if (reasoningObj.type === 'thinking' || entry.thinking?.type) info.thinkingFormat = 'thinking.type';
  else if (reasoningObj.effort || entry.reasoning?.effort) info.thinkingFormat = 'reasoning.effort';
  else if (options.length > 0 || supportedParams.includes('reasoning_effort')) info.thinkingFormat = 'reasoning_effort';
  else if (Array.isArray(entry.thinking_levels) && entry.thinking_levels.length > 0) info.thinkingFormat = 'chat_template_kwargs';
  return info;
}

async function fetchJson(url, options = {}) {
  const { headers = {}, timeoutMs = REQUEST_TIMEOUT_MS } = options;
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function applyChannelApi(model, entry) {
  const headers = {};
  if (model.api_key) headers.Authorization = `Bearer ${model.api_key}`;
  const target = String(model.capability_alias || model.model_id).trim().toLowerCase();
  for (const url of buildModelsUrls(model)) {
    try {
      const data = await fetchJson(url, { headers });
      const list = parseModelsPayload(data);
      const found = list.find((item) => String(item?.id || item?.name || '').trim().toLowerCase() === target);
      if (!found) continue;
      const info = extractChannelInfo(found);
      if (info.contextWindow) mergeField(entry, 'contextWindow', info.contextWindow, 'channel-api');
      if (info.maxOutputTokens) mergeField(entry, 'maxOutputTokens', info.maxOutputTokens, 'channel-api');
      if (info.reasoningSupport) mergeField(entry, 'reasoningSupport', true, 'channel-api');
      if (info.effortOptions) mergeField(entry, 'effortOptions', info.effortOptions, 'channel-api');
      if (info.effortWire) mergeField(entry, 'effortWire', info.effortWire, 'channel-api');
      if (info.thinkingFormat) mergeField(entry, 'thinkingFormat', info.thinkingFormat, 'channel-api');
      entry.channelVerified = true;
      break;
    } catch {
      // 单个候选地址失败静默尝试下一个；全失败由下一级来源兜底
    }
  }
  return entry;
}

/** L6: models.dev 能力目录，24h 缓存 + 5min 失败冷却 + 全局单飞 */
async function loadCatalog() {
  const now = Date.now();
  if (catalog && now - catalogFetchedAt < CACHE_TTL) return catalog;
  if (catalogFailureAt && now - catalogFailureAt < CATALOG_FAILURE_COOLDOWN) return catalog;
  if (catalogPromise) return catalogPromise;

  catalogPromise = (async () => {
    try {
      const data = await fetchJson(CATALOG_URL, { timeoutMs: REQUEST_TIMEOUT_MS });
      if (data && typeof data === 'object') {
        catalog = data;
        catalogFetchedAt = Date.now();
        catalogFailureAt = 0;
      }
    } catch {
      catalogFailureAt = Date.now();
    } finally {
      catalogPromise = null;
    }
    return catalog;
  })();
  return catalogPromise;
}

function findCatalogMatches(data, query) {
  const matches = [];
  const normalized = normalizeMatchKey(query);
  // 精确 → 去 provider 前缀 → 分隔符归一化（忽略点/横线/大小写，保留日期与 :变体）
  const stripped = normalized.includes('/') ? normalized.slice(normalized.lastIndexOf('/') + 1) : normalized;
  for (const provider of Object.values(data || {})) {
    if (!provider || typeof provider !== 'object') continue;
    for (const item of Object.values(provider)) {
      if (!item || typeof item !== 'object') continue;
      const id = normalizeMatchKey(item.id || item.name);
      if (id === normalized || id === stripped) matches.push(item);
    }
  }
  return matches;
}

async function applyCatalog(model, entry) {
  const data = await loadCatalog();
  if (!data) return entry;
  const query = String(model.capability_alias || model.model_id).trim();
  const matches = findCatalogMatches(data, query);
  if (matches.length === 0) return entry;

  const pickUnanimous = (extract) => {
    const values = matches.map(extract).filter((value) => value !== undefined && value !== null && value !== '');
    if (values.length === 0 || values.length !== matches.length) return null;
    const first = JSON.stringify(values[0]);
    return values.every((value) => JSON.stringify(value) === first) ? values[0] : null;
  };

  const contextWindow = normalizeContextWindow(pickUnanimous((item) => item.limit?.context ?? item.context_length));
  if (contextWindow) mergeField(entry, 'contextWindow', contextWindow, 'catalog');
  const output = Number(pickUnanimous((item) => item.limit?.output ?? item.max_output_tokens));
  if (Number.isFinite(output) && output > 0) mergeField(entry, 'maxOutputTokens', output, 'catalog');

  const reasoning = pickUnanimous((item) => item.reasoning);
  if (reasoning === true || (reasoning && typeof reasoning === 'object' && reasoning.supported !== false)) {
    mergeField(entry, 'reasoningSupport', true, 'catalog');
  }
  const effortOptionsRaw = pickUnanimous((item) => item.reasoning_options ?? item.reasoning?.options ?? item.thinking_levels);
  const { options, wire } = normalizeEfforts(effortOptionsRaw);
  if (options.length > 0) {
    mergeField(entry, 'effortOptions', options, 'catalog');
    if (Object.keys(wire).length > 0) mergeField(entry, 'effortWire', wire, 'catalog');
    mergeField(entry, 'thinkingFormat', 'reasoning_effort', 'catalog');
  }
  return entry;
}

/** L5: 内置核验表（最长 key 优先模糊匹配），只兜底，不覆盖高等级来源 */
function applyBuiltin(model, entry) {
  const query = normalizeMatchKey(model.capability_alias || model.model_id);
  if (!query) return entry;
  const hit = BUILTIN_TABLE.find((item) => query.includes(normalizeMatchKey(item.key)));
  if (!hit) return entry;
  mergeField(entry, 'contextWindow', hit.contextWindow, 'builtin');
  mergeField(entry, 'reasoningSupport', hit.reasoningSupport, 'builtin');
  if (hit.effortOptions && hit.effortOptions.length > 0) {
    mergeField(entry, 'effortOptions', hit.effortOptions, 'builtin');
  }
  if (hit.thinkingFormat) mergeField(entry, 'thinkingFormat', hit.thinkingFormat, 'builtin');
  return entry;
}

/** L0: 未知模型保守回落 128K + 不发送思考参数 */
function applyFallback(entry) {
  const has = (field) => entry.sources?.[field] && entry.sources[field] !== 'none';
  if (!has('contextWindow')) {
    entry.contextWindow = DEFAULT_CONTEXT_WINDOW;
    entry.sources = { ...entry.sources, contextWindow: 'fallback' };
  }
  if (!has('reasoningSupport')) {
    entry.reasoningSupport = false;
    entry.sources = { ...entry.sources, reasoningSupport: 'fallback' };
  }
  if (!has('thinkingFormat')) {
    entry.thinkingFormat = 'none';
    entry.sources = { ...entry.sources, thinkingFormat: 'fallback' };
  }
  if (!entry.effortOptions) entry.effortOptions = [];
  if (!entry.effortWire) entry.effortWire = {};
  return entry;
}

/** L99: 用户手选值等级最高，自动解析永不覆盖 */
function applyManual(model, entry) {
  if (model.context_window_source === 'manual') {
    const window = normalizeContextWindow(model.context_window);
    if (window) mergeField(entry, 'contextWindow', window, 'manual');
  }
  if (model.thinking_effort_source === 'manual' && model.thinking_effort && model.thinking_effort !== 'auto') {
    entry.manualEffort = model.thinking_effort;
    const options = Array.isArray(entry.effortOptions) ? [...entry.effortOptions] : [];
    if (!options.includes(model.thinking_effort)) options.push(model.thinking_effort);
    options.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b));
    entry.effortOptions = options;
    entry.reasoningSupport = true;
    entry.sources = {
      ...entry.sources,
      effortOptions: 'manual',
      reasoningSupport: 'manual',
    };
    if ((!entry.thinkingFormat || entry.thinkingFormat === 'none') && !entry.serverRejectedEffort) {
      entry.thinkingFormat = 'reasoning_effort';
      entry.sources = { ...entry.sources, thinkingFormat: 'manual' };
    }
  }
  return entry;
}

function emptyEntry() {
  return { sources: {}, effortOptions: [], effortWire: {}, reasoningSupport: false, thinkingFormat: 'none' };
}

async function buildFromChain(model, stale, force = false) {
  // force 时清空所有自动来源重新解析；manual 值由 applyManual 从模型上恢复
  const entry = force || !stale ? emptyEntry() : clone(stale);
  await applyChannelApi(model, entry);
  await applyCatalog(model, entry);
  applyBuiltin(model, entry);
  applyFallback(entry);
  applyManual(model, entry);
  entry.updatedAt = new Date().toISOString();
  entry.channelVerified = entry.channelVerified === true || entry.sources?.contextWindow === 'channel-api';
  return entry;
}

function toSummary(model, entry) {
  if (!model) return null;
  const key = capabilityKey(model);
  const source = entry?.sources?.contextWindow || 'fallback';
  const contextWindow = normalizeContextWindow(entry?.contextWindow) || DEFAULT_CONTEXT_WINDOW;
  const effortOptions = Array.isArray(entry?.effortOptions)
    ? entry.effortOptions.filter((item) => EFFORT_ORDER.includes(item))
    : [];
  return {
    key,
    modelId: model.id || '',
    contextWindow,
    maxOutputTokens: Number(entry?.maxOutputTokens) || null,
    contextOptions: contextOptionsFor(entry, source),
    reasoningSupport: Boolean(entry?.reasoningSupport || effortOptions.length > 0 || entry?.manualEffort),
    effortOptions,
    thinkingFormat: entry?.thinkingFormat || 'none',
    effortWire: entry?.effortWire || {},
    sources: entry?.sources || {},
    serverRejectedEffort: Boolean(entry?.serverRejectedEffort),
    channelVerified: Boolean(entry?.channelVerified),
    updatedAt: entry?.updatedAt || null,
  };
}

function findModelById(modelId) {
  const snapshot = loadAIConfigSnapshot();
  const models = snapshot && Array.isArray(snapshot.models) ? snapshot.models : [];
  return models.find((item) => item.id === modelId) || null;
}

function resolveModelArg(options = {}) {
  return options.model || (options.modelId ? findModelById(options.modelId) : null);
}

/** 解析单个模型能力：缓存命中即返回，过期时后台刷新，未命中走完整解析链 */
async function resolveCapabilities(options = {}) {
  const model = resolveModelArg(options);
  const key = capabilityKey(model);
  if (!key) return null;
  if (inflightResolutions.has(key)) return inflightResolutions.get(key);

  const task = (async () => {
    const cached = getCache()[key];
    const fresh = cached && Date.now() - Date.parse(cached.updatedAt || 0) < CACHE_TTL;
    if (cached && fresh && !options.force) {
      const entry = clone(cached);
      applyManual(model, entry);
      return toSummary(model, entry);
    }
    if (cached && !fresh && !options.force) {
      // 过期缓存先返回旧值不阻塞请求，后台单飞刷新并在完成后通知设置页
      refreshInBackground(key, model);
      return toSummary(model, cached);
    }
    const entry = await buildFromChain(model, cached, Boolean(options.force));
    if (saveCacheEntry(key, entry)) notifyUpdated(key, model);
    return toSummary(model, entry);
  })().finally(() => inflightResolutions.delete(key));

  inflightResolutions.set(key, task);
  return task;
}

function refreshInBackground(key, model) {
  if (inflightResolutions.has(key)) return;
  const task = (async () => {
    const entry = await buildFromChain(model, getCache()[key], false);
    if (saveCacheEntry(key, entry)) notifyUpdated(key, model);
  })().catch(() => { /* 后台刷新失败沿用旧缓存 */ })
    .finally(() => inflightResolutions.delete(key));
  inflightResolutions.set(key, task);
}

async function forceRefreshCapabilities(options = {}) {
  const model = resolveModelArg(options);
  const key = capabilityKey(model);
  if (!key) return null;
  if (options.probe) return probeCapabilities({ model, force: true });
  const cached = getCache()[key];
  const entry = await buildFromChain(model, cached, true);
  if (saveCacheEntry(key, entry)) notifyUpdated(key, model);
  return toSummary(model, entry);
}

/** P2: 从服务端错误解析真实上下文上限并下调缓存，只降不升 */
function parseContextLimitFromError(message) {
  const text = String(message || '');
  const patterns = [
    { pattern: /maximum context length is\s*(\d{3,})/i, group: 1 },
    { pattern: /context length(?: limit)?(?: is| of)?\s*(\d{3,})/i, group: 1 },
    { pattern: /(\d{3,})\s*tokens?\s*>\s*(\d{3,})\s*(?:maximum|limit|context)/i, group: 2 },
    { pattern: /exceed(?:s|ed)?\s*(?:the\s*)?(\d{3,})\s*tokens?\s*(?:context|limit)/i, group: 1 },
  ];
  for (const { pattern, group } of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const value = normalizeContextWindow(match[group]);
    if (value) return value;
  }
  return null;
}

function learnContextLimit(key, message) {
  const limit = parseContextLimitFromError(message);
  if (!key || !limit) return null;
  const entry = getCache()[key];
  const current = normalizeContextWindow(entry?.contextWindow);
  if (current && current <= limit) return null;
  const next = {
    ...(entry ? clone(entry) : emptyEntry()),
    contextWindow: limit,
    channelVerified: true,
    updatedAt: new Date().toISOString(),
  };
  next.sources = { ...(entry?.sources || {}), contextWindow: 'error-learning' };
  if (saveCacheEntry(key, next)) {
    // 用缓存键反查配置，确保通知里带正确的 model.id
    const snapshot = loadAIConfigSnapshot();
    const found = (snapshot?.models || []).find((item) => capabilityKey(item) === key);
    notifyUpdated(key, found);
  }
  return limit;
}

/** 400 未知思考参数时写回缓存：之后不再向该网关发送思考参数 */
function markReasoningUnsupported(key) {
  if (!key) return;
  const entry = getCache()[key];
  const next = {
    ...(entry ? clone(entry) : emptyEntry()),
    thinkingFormat: 'none',
    serverRejectedEffort: true,
    reasoningSupport: false,
    effortOptions: [],
    updatedAt: new Date().toISOString(),
  };
  next.sources = {
    ...(entry?.sources || {}),
    thinkingFormat: 'channel-api',
    reasoningSupport: 'channel-api',
    effortOptions: 'channel-api',
  };
  if (saveCacheEntry(key, next)) {
    const snapshot = loadAIConfigSnapshot();
    const found = (snapshot?.models || []).find((item) => capabilityKey(item) === key);
    notifyUpdated(key, found);
  }
}

/** P3: 按消息复杂度本地判档，并钳制到模型真实档位词表 */
function autoEffortForMessages(messages, effortOptions = []) {
  const text = (Array.isArray(messages) ? messages : [])
    .map((message) => String(message?.content || ''))
    .join('\n');
  let score = 0;
  if (text.length > 1200) score += 1;
  if (text.length > 4000) score += 1;
  if (text.length > 12000) score += 1;
  if ((text.match(/```/g) || []).length >= 2) score += 1;
  if (/traceback|stack\s*trace|exception|报错|异常|错误/i.test(text)) score += 1;
  if (/重构|分析|推理|设计|对比|优化|实现|explain|refactor|analyze|design|debug/i.test(text)) score += 1;
  const target = score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low';
  const options = Array.isArray(effortOptions) ? effortOptions.filter((item) => EFFORT_ORDER.includes(item)) : [];
  if (options.length === 0) return null;
  if (options.includes(target)) return target;
  // 声明跨度不足时取最近档（优先低一档保守处理）
  const targetIndex = EFFORT_ORDER.indexOf(target);
  let best = options[0];
  let bestDistance = Infinity;
  for (const option of options) {
    const distance = Math.abs(EFFORT_ORDER.indexOf(option) - targetIndex);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = option;
    }
  }
  return best;
}

function resolveEffort(model, entry, messages) {
  if (model.thinking_mode === 'off') return null;
  const format = entry?.thinkingFormat || 'none';
  if (format === 'none' || entry?.serverRejectedEffort) return null;
  const options = Array.isArray(entry?.effortOptions)
    ? entry.effortOptions.filter((item) => EFFORT_ORDER.includes(item))
    : [];
  if (options.length === 0 && format !== 'chat_template_kwargs') return null;
  const selected = model.thinking_effort;
  if (model.thinking_effort_source === 'manual' && selected && selected !== 'auto') {
    // 手动优先：直通用户所选档位，不被能力词表钳制
    return selected;
  }
  if (selected && selected !== 'auto' && EFFORT_ORDER.includes(selected)) {
    return options.length === 0 ? selected : clampEffort(selected, options);
  }
  if (format === 'chat_template_kwargs') {
    return model.thinking_mode === 'on' ? 'high' : (autoEffortForMessages(messages, options) || 'high');
  }
  return autoEffortForMessages(messages, options);
}

function clampEffort(effort, options) {
  if (options.includes(effort)) return effort;
  const index = EFFORT_ORDER.indexOf(effort);
  let best = options[0];
  let bestDistance = Infinity;
  for (const option of options) {
    const distance = Math.abs(EFFORT_ORDER.indexOf(option) - index);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = option;
    }
  }
  return best;
}

function wireEffort(entry, effort) {
  const wire = entry?.effortWire;
  return (wire && typeof wire[effort] === 'string' && wire[effort]) ? wire[effort] : effort;
}

/** 请求体补丁：与 src/services/aiClient.ts 的 buildModelBodyPatch 同口径，读取 ai.json 中的能力投影 */
function buildModelBodyPatch(model, messages = [], options = {}) {
  const entry = {
    contextWindow: Number(model.context_window) || DEFAULT_CONTEXT_WINDOW,
    maxOutputTokens: Number(model.max_output_tokens) || null,
    effortOptions: Array.isArray(model.effort_options) ? model.effort_options : [],
    effortWire: model.effort_wire && typeof model.effort_wire === 'object' ? model.effort_wire : {},
    thinkingFormat: model.thinking_format || 'none',
    serverRejectedEffort: Boolean(model.server_rejected_effort),
    reasoningSupport: Boolean(model.reasoning_support),
  };
  const budget = resolveTokenBudget(entry);
  const patch = { messages: limitChatMessages(messages, budget) };
  const format = entry.serverRejectedEffort ? 'none' : entry.thinkingFormat;
  const effort = resolveEffort(model, entry, messages);
  if (format === 'reasoning_effort' && effort) {
    patch.reasoning_effort = wireEffort(entry, effort);
  } else if (format === 'chat_template_kwargs') {
    patch.chat_template_kwargs = {
      enable_thinking: model.thinking_mode === 'on' ? true : model.thinking_mode === 'off' ? false : effort !== 'low',
    };
  } else if (format === 'thinking.type' && effort) {
    patch.thinking = { type: wireEffort(entry, effort) };
  } else if (format === 'reasoning.effort' && effort) {
    patch.reasoning = { effort: wireEffort(entry, effort) };
  }
  if (options.maxTokens !== undefined) patch.max_tokens = options.maxTokens;
  return patch;
}

/** L4: 主动极小请求探测（默认关闭，仅用户点击时执行；并发去重，单次 8s 超时） */
async function probeCapabilities(options = {}) {
  const model = options.model || resolveModelArg(options);
  const key = capabilityKey(model);
  if (!key) return null;
  if (inflightProbes.has(key)) return inflightProbes.get(key);

  const task = (async () => {
    const baseUrl = String(model.base_url || '').trim();
    const url = model.use_complete_url ? baseUrl : `${baseUrl.replace(/\/$/, '')}/chat/completions`;
    if (!/^https?:\/\//i.test(url)) return toSummary(model, getCache()[key]);

    const headers = { 'Content-Type': 'application/json' };
    if (model.api_key) headers.Authorization = `Bearer ${model.api_key}`;
    const probe = async (extra) => {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        body: JSON.stringify({
          model: model.model_id,
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 16,
          stream: false,
          ...extra,
        }),
      });
      const text = await response.text().catch(() => '');
      let error = '';
      let hasReasoning = false;
      try {
        const data = JSON.parse(text);
        error = String(data?.error?.message || data?.message || '');
        const message = data?.choices?.[0]?.message || {};
        hasReasoning = Boolean(message.reasoning_content || message.reasoning);
      } catch { /* 非 JSON 响应按文本判断 */ }
      if (!error && /reasoning_content/i.test(text)) hasReasoning = true;
      return { ok: response.ok, status: response.status, error, hasReasoning };
    };

    const seen = [];
    const accepted = [];
    const tasks = [
      ['invalid', { reasoning_effort: '__toolbox_probe__' }],
      ...EFFORT_ORDER.map((effort) => [effort, { reasoning_effort: effort }]),
      ['toggle-on', { chat_template_kwargs: { enable_thinking: true } }],
      ['toggle-off', { chat_template_kwargs: { enable_thinking: false } }],
      ['thinking.type', { thinking: { type: 'enabled' } }],
      ['reasoning.effort', { reasoning: { effort: 'medium' } }],
    ];
    // 最多 4 个并发，单次 8s 超时，避免探测拖垮界面或产生过多费用
    for (let start = 0; start < tasks.length; start += 4) {
      const batch = tasks.slice(start, start + 4);
      const results = await Promise.all(batch.map(async ([name, extra]) => {
        try { return { name, ...(await probe(extra)) }; }
        catch { return { name, ok: false, status: 0, error: '', hasReasoning: false }; }
      }));
      for (const result of results) {
        seen.push(result);
        if (result.ok && result.hasReasoning) accepted.push(result.name);
      }
    }

    const entry = clone(getCache()[key] || emptyEntry());
    const effortOptions = accepted.filter((name) => EFFORT_ORDER.includes(name));
    const format = accepted.includes('thinking.type') ? 'thinking.type'
      : accepted.includes('reasoning.effort') ? 'reasoning.effort'
      : effortOptions.length > 0 ? 'reasoning_effort'
      : (accepted.some((name) => name.startsWith('toggle')) ? 'chat_template_kwargs' : 'none');
    const rejected = seen.length > 0 && seen.every((result) => !result.ok && /reasoning_effort|unknown parameter|unrecognized|unexpected field/i.test(result.error));
    if (rejected) {
      entry.serverRejectedEffort = true;
      mergeField(entry, 'thinkingFormat', 'none', 'channel-api');
    } else if (format !== 'none') {
      mergeField(entry, 'reasoningSupport', true, 'probe');
      mergeField(entry, 'thinkingFormat', format, 'probe');
      if (effortOptions.length > 0) mergeField(entry, 'effortOptions', effortOptions, 'probe');
    }
    applyManual(model, entry);
    entry.updatedAt = new Date().toISOString();
    if (saveCacheEntry(key, entry)) notifyUpdated(key, model);
    return toSummary(model, entry);
  })().finally(() => inflightProbes.delete(key));

  inflightProbes.set(key, task);
  return task;
}

module.exports = {
  capabilityKey,
  resolveCapabilities,
  forceRefreshCapabilities,
  probeCapabilities,
  learnContextLimit,
  markReasoningUnsupported,
  parseContextLimitFromError,
  buildModelBodyPatch,
  autoEffortForMessages,
  resolveTokenBudget,
  limitChatMessages,
  pickContextStep,
  onCapabilitiesUpdated,
  CONTEXT_STEPS,
  EFFORT_ORDER,
  DEFAULT_CONTEXT_WINDOW,
};
