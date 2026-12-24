import type { AIChatMessage, AIChatOptions, AIModel, AIThinkingEffort, AIThinkingFormat } from '../types/ai';

const CHARS_PER_TOKEN = 2;
const DEFAULT_CONTEXT_WINDOW = 128000;
const EFFORT_ORDER: AIThinkingEffort[] = ['low', 'medium', 'high'];

export function isModelConfigured(model: AIModel | null | undefined): model is AIModel {
  return Boolean(model && model.base_url.trim() && model.model_id.trim());
}

export function buildChatUrl(model: AIModel): string {
  if (model.use_complete_url) return model.base_url.trim();
  return `${model.base_url.trim().replace(/\/$/, '')}/chat/completions`;
}

export function capabilityKey(model: AIModel): string {
  const modelId = model.model_id.trim();
  const baseUrl = model.base_url.trim().replace(/\/+$/, '');
  return modelId && baseUrl ? `${modelId}@${baseUrl}` : '';
}

/** 为输出预留空间，同时不超过总窗口的 90%；与主进程 modelCapabilitiesService 同口径 */
export function resolveTokenBudget(contextWindow: number, maxOutputTokens?: number | null): number {
  const window = Number(contextWindow) || DEFAULT_CONTEXT_WINDOW;
  const declared = Number(maxOutputTokens);
  const reserve = Number.isFinite(declared) && declared > 0
    ? Math.min(declared, Math.floor(window * 0.25))
    : Math.min(8192, Math.floor(window * 0.25));
  return Math.max(1024, Math.floor(Math.min(window - reserve, window * 0.9)));
}

/** 按上下文窗口裁剪消息：保留 system 与最近消息，超长单条取尾部；不修改原数组 */
export function limitChatMessages(messages: AIChatMessage[], maxTokens: number): AIChatMessage[] {
  const budget = Math.max(1024, maxTokens * CHARS_PER_TOKEN);
  const system = messages.filter((message) => message.role === 'system');
  const others = messages.filter((message) => message.role !== 'system');
  let remain = budget;
  const keptSystem = system.map((message) => {
    if (remain <= 0) return { ...message, content: '' };
    const take = Math.min(message.content.length, remain);
    remain -= take;
    return take === message.content.length ? message : { ...message, content: message.content.slice(-take) };
  });
  const kept: AIChatMessage[] = [];
  for (let index = others.length - 1; index >= 0; index -= 1) {
    const message = others[index];
    if (message.content.length <= remain) {
      kept.unshift(message);
      remain -= message.content.length;
    } else {
      if (remain > 0) kept.unshift({ ...message, content: message.content.slice(-remain) });
      break;
    }
  }
  if (kept.length === 0 && others.length > 0) {
    const last = others[others.length - 1];
    kept.push({ ...last, content: last.content.slice(-Math.min(last.content.length, budget)) });
  }
  return [...keptSystem.filter((message) => message.content), ...kept];
}

function clampEffort(effort: AIThinkingEffort, options: AIThinkingEffort[]): AIThinkingEffort {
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

/** 按消息复杂度本地判档并钳制到模型真实档位；零外部调用、零额外计费 */
export function autoEffortForMessages(messages: AIChatMessage[], effortOptions: AIThinkingEffort[]): AIThinkingEffort | null {
  const options = effortOptions.filter((item) => EFFORT_ORDER.includes(item));
  if (options.length === 0) return null;
  const text = messages.map((message) => message.content || '').join('\n');
  let score = 0;
  if (text.length > 1200) score += 1;
  if (text.length > 4000) score += 1;
  if (text.length > 12000) score += 1;
  if ((text.match(/```/g) || []).length >= 2) score += 1;
  if (/traceback|stack\s*trace|exception|报错|异常|错误/i.test(text)) score += 1;
  if (/重构|分析|推理|设计|对比|优化|实现|explain|refactor|analyze|design|debug/i.test(text)) score += 1;
  const target: AIThinkingEffort = score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low';
  return clampEffort(target, options);
}

function resolveEffort(model: AIModel, messages: AIChatMessage[]): AIThinkingEffort | null {
  if (model.thinking_mode === 'off') return null;
  const format = model.server_rejected_effort ? 'none' : model.thinking_format;
  if (format === 'none') return null;
  const options = model.effort_options.filter((item) => EFFORT_ORDER.includes(item));
  if (options.length === 0 && format !== 'chat_template_kwargs') return null;
  const selected = model.thinking_effort;
  if (model.thinking_effort_source === 'manual' && selected && selected !== 'auto') return selected;
  if (selected && selected !== 'auto' && EFFORT_ORDER.includes(selected)) {
    return options.length === 0 ? selected : clampEffort(selected, options);
  }
  if (format === 'chat_template_kwargs') {
    return model.thinking_mode === 'on' ? 'high' : (autoEffortForMessages(messages, options) || 'high');
  }
  return autoEffortForMessages(messages, options);
}

function wireEffort(effortWire: Record<string, string>, effort: AIThinkingEffort): string {
  return effortWire?.[effort] || effort;
}

/**
 * 请求体补丁：与主进程 modelCapabilitiesService.buildModelBodyPatch 同口径，
 * 读取主进程解析后回写到模型上的能力投影字段。
 */
export function buildModelBodyPatch(
  model: AIModel,
  messages: AIChatMessage[],
  options: { maxTokens?: number } = {}
): Record<string, unknown> {
  const budget = resolveTokenBudget(model.context_window, model.max_output_tokens);
  const patch: Record<string, unknown> = {
    messages: limitChatMessages(messages, budget),
  };
  const format: AIThinkingFormat = model.server_rejected_effort ? 'none' : model.thinking_format;
  const effort = resolveEffort(model, messages);
  const wire: Record<string, string> = model.effort_wire || {};

  if (format === 'reasoning_effort' && effort) {
    patch.reasoning_effort = wireEffort(wire, effort);
  } else if (format === 'chat_template_kwargs') {
    patch.chat_template_kwargs = {
      enable_thinking: model.thinking_mode === 'on' ? true : model.thinking_mode === 'off' ? false : effort !== 'low',
    };
  } else if (format === 'thinking.type' && effort) {
    patch.thinking = { type: wireEffort(wire, effort) };
  } else if (format === 'reasoning.effort' && effort) {
    patch.reasoning = { effort: wireEffort(wire, effort) };
  }
  if (options.maxTokens !== undefined) patch.max_tokens = options.maxTokens;
  return patch;
}

export async function requestChat(
  model: AIModel,
  messages: AIChatMessage[],
  options: AIChatOptions = {}
): Promise<string> {
  const url = buildChatUrl(model);
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('接口地址需以 http:// 或 https:// 开头');
  }
  if (!window.electron?.ai) {
    throw new Error('当前环境不支持 AI 请求');
  }

  const inputMessages = options.systemPrompt
    ? [{ role: 'system' as const, content: options.systemPrompt }, ...messages]
    : messages;
  const body: Record<string, unknown> = {
    model: model.model_id,
    ...buildModelBodyPatch(model, inputMessages, options),
    stream: false,
  };

  const temperature = options.temperature !== undefined ? options.temperature : model.temperature;
  if (temperature !== null && temperature !== undefined) body.temperature = temperature;
  if (model.top_p !== null) body.top_p = model.top_p;
  if (model.top_k !== null) body.top_k = model.top_k;

  const result = await window.electron.ai.chat({
    url,
    apiKey: model.api_key,
    body,
    capabilityKey: capabilityKey(model),
    timeoutMs: options.timeoutMs ?? 60000,
  });

  if (!result.success || !result.content) {
    throw new Error(result.error || 'AI 请求失败');
  }

  return result.content;
}

export async function checkModelConnectivity(
  model: AIModel
): Promise<{ valid: boolean; message: string }> {
  if (!isModelConfigured(model)) {
    return { valid: false, message: '请填写模型 ID 与 API 地址' };
  }

  try {
    const url = buildChatUrl(model);
    const body = {
      model: model.model_id,
      messages: [{ role: 'user', content: 'ping' }],
      stream: false,
      max_tokens: 8,
    };

    const result = await window.electron?.ai.chat({ url, apiKey: model.api_key, body, timeoutMs: 15000 });
    if (!result) return { valid: false, message: '当前环境不支持 AI 请求' };
    if (result.success) return { valid: true, message: '连接成功' };
    return { valid: false, message: result.error || '连接失败' };
  } catch (error) {
    return {
      valid: false,
      message: error instanceof Error ? error.message : '连接失败',
    };
  }
}
