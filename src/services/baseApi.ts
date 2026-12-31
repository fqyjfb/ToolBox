import { isElectron } from '../utils/environment';
import { DEFAULT_HOT_NEWS, getDesktopNetworkConfig } from './networkConfigCache';

// Web 环境（含 web 端、手机端）通过同源代理规避 CORS；Electron 直接请求外部 API
// 使用运行时检测（window.electron / userAgent），不依赖构建变量
const isWebApp = !isElectron();
const WEB_PRIMARY_PROXY = '/api/news';
const WEB_FALLBACK_PROXY = '/api/news-fallback';

// 请求超时（ms）：避免主源挂起导致备源切换延迟
const REQUEST_TIMEOUT = 10000;

// 合并外部 signal 与超时 signal：任一触发即中止请求
const withTimeout = (external?: AbortSignal): AbortSignal => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener('abort', () => controller.abort(), { once: true });
  }
  // 超时后清理 timer 引用，避免内存泄漏
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  return controller.signal;
};

const fetchWithUrl = async <T>(baseUrl: string, endpoint: string, options?: { signal?: AbortSignal }): Promise<T | null> => {
  try {
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: 'GET',
      signal: withTimeout(options?.signal),
      headers: { 'Content-Type': 'application/json' }
    });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    return null;
  }
};

export const baseApi = {
  async fetch<T>(endpoint: string, options?: { signal?: AbortSignal; forceRefresh?: boolean }): Promise<T | null> {
    // Web/手机端：硬编码同源代理，主源失败自动切换备源（不走设置页同步）
    if (isWebApp) {
      const primary = await fetchWithUrl<T>(WEB_PRIMARY_PROXY, endpoint, options);
      if (primary) return primary;
      return await fetchWithUrl<T>(WEB_FALLBACK_PROXY, endpoint, options);
    }

    // 桌面端：使用用户设置（支持设置页更换），主源失败自动切换备源
    const nc = await getDesktopNetworkConfig();
    const primaryUrl = nc?.hotNews?.primaryUrl || DEFAULT_HOT_NEWS.primaryUrl;
    const fallbackUrl = nc?.hotNews?.fallbackUrl || DEFAULT_HOT_NEWS.fallbackUrl;
    const primary = await fetchWithUrl<T>(primaryUrl, endpoint, options);
    if (primary) return primary;
    if (fallbackUrl && fallbackUrl !== primaryUrl) {
      return await fetchWithUrl<T>(fallbackUrl, endpoint, options);
    }
    return null;
  }
};
