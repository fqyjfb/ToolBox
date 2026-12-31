import type { NetworkConfig } from '../types/network';

/**
 * networkConfig 的桌面端统一出口：
 * - subscribeNetworkConfigInvalidate：收到 setting-changed 时通知各模块清缓存；
 * - getDesktopNetworkConfig：渲染层读取并逐字段补默认值的唯一出口，
 *   避免各模块重复读取 getSettings() 与漏补默认导致空 URL。
 *   桌面主进程定位走 getNetworkConfig()（config.cjs），语义与此处一致。
 *
 * 默认值需与 electron/lib/config.cjs 的 defaultNetworkConfig 保持一致。
 * 注意：get-settings 返回的是 loadSettings() 原始值，NetworkTab 以 '' 表示默认，
 * 因此这里必须逐字段兜底，不能只做对象浅合并。
 */
export const DEFAULT_HOT_NEWS = {
  primaryUrl: 'https://60api.fqy-jfb.workers.dev/v2',
  fallbackUrl: 'https://60s.okbaike.com/v2',
};

let cachedDesktopConfig: NetworkConfig | null = null;
const listeners = new Set<() => void>();

const invalidate = () => {
  cachedDesktopConfig = null;
  listeners.forEach(listener => listener());
};

if (typeof window !== 'undefined' && window.electron?.onSettingChanged) {
  window.electron.onSettingChanged((setting) => {
    if (setting?.name === 'networkConfig') invalidate();
  });
}

export function subscribeNetworkConfigInvalidate(onInvalidate: () => void): () => void {
  listeners.add(onInvalidate);
  return () => { listeners.delete(onInvalidate); };
}

export async function getDesktopNetworkConfig(): Promise<NetworkConfig | null> {
  if (!window.electron?.getSettings) return null;
  if (cachedDesktopConfig) return cachedDesktopConfig;

  try {
    const settings = await window.electron.getSettings();
    const raw = settings.find(s => s.name === 'networkConfig')?.value as Partial<NetworkConfig> | undefined;
    if (raw) {
      cachedDesktopConfig = {
        appUpdate: {
          checkUrl: raw.appUpdate?.checkUrl || '',
          repoUrl: raw.appUpdate?.repoUrl || '',
          requestTimeout: raw.appUpdate?.requestTimeout || 0,
        },
        hotNews: {
          primaryUrl: raw.hotNews?.primaryUrl || DEFAULT_HOT_NEWS.primaryUrl,
          fallbackUrl: raw.hotNews?.fallbackUrl || DEFAULT_HOT_NEWS.fallbackUrl,
          requestTimeout: raw.hotNews?.requestTimeout || 0,
        },
        pluginStore: {
          registryUrls: raw.pluginStore?.registryUrls || [],
          githubRawMirrors: raw.pluginStore?.githubRawMirrors || [],
          githubApiMirrors: raw.pluginStore?.githubApiMirrors || [],
          requestTimeout: raw.pluginStore?.requestTimeout || 0,
        },
        iconCache: {
          ttl: raw.iconCache?.ttl || 0,
          maxItems: raw.iconCache?.maxItems || 0,
          requestTimeout: raw.iconCache?.requestTimeout || 0,
        },
        ipLocation: {
          endpoint: raw.ipLocation?.endpoint || '',
          requestTimeout: raw.ipLocation?.requestTimeout || 0,
        },
      };
      return cachedDesktopConfig;
    }
  } catch { /* 读取失败时降级到默认配置 */ }

  // 无配置或读取失败：返回规范化的空配置，hotNews 逐字段兜底，避免空 URL
  cachedDesktopConfig = {
    appUpdate: { checkUrl: '', repoUrl: '', requestTimeout: 0 },
    hotNews: { ...DEFAULT_HOT_NEWS, requestTimeout: 0 },
    pluginStore: { registryUrls: [], githubRawMirrors: [], githubApiMirrors: [], requestTimeout: 0 },
    iconCache: { ttl: 0, maxItems: 0, requestTimeout: 0 },
    ipLocation: { endpoint: '', requestTimeout: 0 },
  };
  return cachedDesktopConfig;
}
