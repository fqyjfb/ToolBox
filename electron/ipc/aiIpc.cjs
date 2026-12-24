const { ipcMain } = require('electron');

const DEFAULT_TIMEOUT_MS = 60000;
const MAX_TIMEOUT_MS = 180000;

let activeChatRequests = 0;

function normalizeTimeout(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.max(Math.trunc(num), 1000), MAX_TIMEOUT_MS);
}

function extractContent(data) {
  const message = data?.choices?.[0]?.message;
  if (!message) return '';
  let content = '';
  if (typeof message.content === 'string') content += message.content;
  if (typeof message.reasoning_content === 'string' && message.reasoning_content) content += message.reasoning_content;
  if (Array.isArray(message.content)) {
    content = message.content
      .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('');
  }
  return content;
}

const THINKING_PARAMS = ['reasoning_effort', 'chat_template_kwargs', 'thinking', 'reasoning'];

/** 服务端拒绝思考参数等未知字段时，允许去掉这些字段重试一次 */
function isUnsupportedParamError(result) {
  const message = String(result?.error || '').toLowerCase();
  return result?.status === 400
    && /reasoning_effort|chat_template_kwargs|enable_thinking|unknown parameter|unrecognized|extra inputs|additional properties|unexpected field/.test(message);
}

function stripThinkingParams(body) {
  const next = { ...body };
  for (const key of THINKING_PARAMS) delete next[key];
  return next;
}

async function handleChat(_event, payload) {
  const { url, apiKey, body, timeoutMs, capabilityKey } = payload || {};

  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return { success: false, error: 'API 地址无效' };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { success: false, error: '请求参数无效' };
  }

  const controller = new AbortController();
  activeChatRequests++;
  const timer = setTimeout(() => controller.abort(), normalizeTimeout(timeoutMs));

  // 去掉服务端错误里的 OpenAIException/ServiceUnavailableError 前缀，
  // 只保留对用户有意义的部分，避免整条消息被截断或看不懂。
  const trimApiError = (raw) => {
    const msg = String(raw || '');
    // 去掉 "ServiceUnavailableError: ServiceUnavailableError: OpenAIException - " 等前缀
    const cleaned = msg.replace(/^[A-Za-z]+(?:Exception|Error)[:：\s]*/g, '').trim();
    // 去掉 "xxx.xxxError: xxxError: " 这种嵌套前缀
    return cleaned.replace(/^[A-Za-z$.]+Error[:：]\s*/, '').trim() || msg;
  };

  const headers = { 'Content-Type': 'application/json' };
  if (typeof apiKey === 'string' && apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const send = async (requestBody) => {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }

    if (!response.ok) {
      const rawMsg = data?.error?.message || data?.message || '';
      const cleaned = trimApiError(rawMsg);
      return {
        success: false,
        status: response.status,
        error: cleaned || `AI 请求失败 (${response.status})`,
      };
    }

    const content = extractContent(data);
    if (!content.trim()) {
      return { success: false, error: 'AI 未返回内容' };
    }

    return { success: true, content };
  };

  try {
    let result = await send(body);
    const hasThinkingParam = THINKING_PARAMS.some((key) => body[key] !== undefined);
    if (!result.success && hasThinkingParam && isUnsupportedParamError(result)) {
      result = await send(stripThinkingParams(body));
      // 重试成功后把「网关不支持思考参数」写回能力缓存，避免后续每次都先撞 400
      if (result.success && capabilityKey) {
        require('../services/modelCapabilitiesService.cjs').markReasoningUnsupported(capabilityKey);
      }
    }
    if (!result.success && capabilityKey) {
      require('../services/modelCapabilitiesService.cjs').learnContextLimit(capabilityKey, result.error);
    }
    return result;
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    return {
      success: false,
      error: aborted ? 'AI 请求超时，请稍后再试或换个更快的模型' : (error?.message || 'AI 请求失败'),
    };
  } finally {
    clearTimeout(timer);
    activeChatRequests--;
  }
}

function registerAIIpc() {
  ipcMain.handle('ai-chat', handleChat);

  const capabilities = require('../services/modelCapabilitiesService.cjs');
  ipcMain.handle('ai:capabilities-resolve', (_event, payload) => capabilities.resolveCapabilities(payload || {}));
  ipcMain.handle('ai:capabilities-refresh', (_event, payload) => capabilities.forceRefreshCapabilities(payload || {}));
  ipcMain.handle('ai:capabilities-probe', (_event, payload) => capabilities.probeCapabilities(payload || {}));
  // 能力缓存后台刷新 / 错误自学习后通知设置页同步显示与提示
  capabilities.onCapabilitiesUpdated((summary) => {
    try {
      const { getMainWindow } = require('../window/mainWindow.cjs');
      const win = getMainWindow();
      if (win && !win.isDestroyed()) win.webContents.send('ai:capabilities-updated', summary);
    } catch { /* 主窗口尚未创建时忽略 */ }
  });

  // 悬浮球/面板的 AI 通道与主窗共用同一套请求实现，挂在同一注册点
  require('../services/floatAssistantService.cjs').registerFloatAIIpc();
}

module.exports = {
  registerAIIpc,
  handleChat,
  isUnsupportedParamError,
  stripThinkingParams,
  hasActiveChatRequests: () => activeChatRequests > 0,
};
