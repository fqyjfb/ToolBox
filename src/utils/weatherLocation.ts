import localStorageService, { STORAGE_KEYS } from '../services/localStorageService';
import { isElectron } from './environment';

// 唯一兜底常量：国内网络静默不可达时保留原 getCurrentCity() 的「南京」静默兜底，
// 不弹错误、天气继续正常加载；不作为启动默认城市，也不散落在其它文件。
const DOMESTIC_FALLBACK_CITY = '南京';
const LOCATION_CACHE_TTL = 24 * 60 * 60 * 1000;
const LOCATION_TIMEOUT = 3500;
const WEATHER_CITY_CHANGED_EVENT = 'toolbox:weather-city-changed';

export type LocationSource =
  | 'netlify-edge:ip9'
  | 'ip9.com.cn'
  | 'myip.ipip.net'
  | 'ip2region:xdb'
  | 'custom:endpoint'
  | 'saved'
  | 'manual'
  | 'fallback:domestic-unreachable';

export type WeatherLocationErrorCode = 'NON_MAINLAND_NETWORK' | 'LOCATION_UNAVAILABLE';

export interface ResolvedLocation {
  city: string;
  province?: string;
  countryCode: 'CN';
  source: LocationSource | string;
  detectedAt: number;
  isManual?: boolean;
}

export class WeatherLocationError extends Error {
  readonly code: WeatherLocationErrorCode;

  constructor(code: WeatherLocationErrorCode) {
    super(code);
    this.name = 'WeatherLocationError';
    this.code = code;
  }
}

interface LocationMeta {
  province?: string;
  countryCode: 'CN';
  source: string;
  detectedAt: number;
  isManual: boolean;
}

interface LocationApiResponse {
  countryCode?: string;
  country_code?: string;
  city?: string;
  province?: string;
  prov?: string;
  source?: string;
  detectedAt?: number;
  ret?: number | string;
  data?: {
    country?: string;
    country_code?: string;
    prov?: string;
    city?: string;
    ip?: string;
    location?: string[];
  };
}

export const normalizeCityName = (name?: string): string => {
  const city = String(name || '').trim();
  if (city === '香港特别行政区') return '香港';
  if (city === '澳门特别行政区') return '澳门';
  return city.replace(/(市|地区|自治州|盟|特别行政区)$/, '');
};

const buildFallbackLocation = (): ResolvedLocation => ({
  city: DOMESTIC_FALLBACK_CITY,
  province: '江苏',
  countryCode: 'CN',
  source: 'fallback:domestic-unreachable',
  detectedAt: Date.now(),
  isManual: false,
});

/** 统一解析各来源；'NON_MAINLAND' 表示明确非中国大陆，null 表示无有效结果 */
const parseLocationResponse = (data: unknown, source: string): ResolvedLocation | 'NON_MAINLAND' | null => {
  if (typeof data === 'string') {
    const parts = data.split('|');
    if (parts.length < 5) return null;
    const hasCountryCode = /^[A-Za-z]{2}$/.test(parts[4]);
    const country = parts[0];
    const countryCode = hasCountryCode ? parts[4].toUpperCase() : '';
    if (country !== '中国' && countryCode !== 'CN') return 'NON_MAINLAND';
    const city = normalizeCityName(hasCountryCode ? parts[2] : parts[3]);
    if (!city) return null;
    return {
      city,
      province: (hasCountryCode ? parts[1] : parts[2]) || '',
      countryCode: 'CN',
      source,
      detectedAt: Date.now(),
    };
  }

  if (!data || typeof data !== 'object') return null;
  const obj = data as LocationApiResponse;

  // 规范 ResolvedLocation（Edge / 桌面自定义端点）
  if (obj.countryCode || obj.country_code) {
    if (String(obj.countryCode || obj.country_code).toUpperCase() !== 'CN') return 'NON_MAINLAND';
    const city = normalizeCityName(obj.city);
    if (!city) return null;
    return {
      city,
      province: String(obj.province || obj.prov || ''),
      countryCode: 'CN',
      source: String(obj.source || source),
      detectedAt: Number(obj.detectedAt) || Date.now(),
    };
  }

  // ip9.com.cn/get（Edge 开发代理与自建端点）
  if (obj.ret === 200 && obj.data && typeof obj.data === 'object') {
    const country = String(obj.data.country || '');
    const code = String(obj.data.country_code || '').toUpperCase();
    if (country !== '中国' && code !== 'CN') return 'NON_MAINLAND';
    const city = normalizeCityName(obj.data.city);
    if (!city) return null;
    return {
      city,
      province: String(obj.data.prov || ''),
      countryCode: 'CN',
      source,
      detectedAt: Date.now(),
    };
  }

  // myip.ipip.net/json
  if (obj.ret === 'ok' && obj.data && Array.isArray(obj.data.location)) {
    if (obj.data.location[0] !== '中国') return 'NON_MAINLAND';
    const city = normalizeCityName(obj.data.location[2]);
    if (!city) return null;
    return {
      city,
      province: String(obj.data.location[1] || ''),
      countryCode: 'CN',
      source,
      detectedAt: Date.now(),
    };
  }

  return null;
};

const readMeta = (): LocationMeta | null =>
  localStorageService.get<LocationMeta | null>(STORAGE_KEYS.WEATHER_LOCATION_META, null);

const notifyWeatherCityChanged = () => {
  try {
    window.dispatchEvent(new CustomEvent(WEATHER_CITY_CHANGED_EVENT));
  } catch { /* 非浏览器环境忽略 */ }
};

export const saveResolvedLocation = (loc: ResolvedLocation): void => {
  const normalized = normalizeCityName(loc.city);
  const previous = localStorageService.getString(STORAGE_KEYS.WEATHER_CITY);
  localStorageService.setString(STORAGE_KEYS.WEATHER_CITY, normalized);
  const meta: LocationMeta = {
    province: loc.province || '',
    countryCode: 'CN',
    source: loc.source,
    detectedAt: loc.detectedAt || Date.now(),
    isManual: !!loc.isManual,
  };
  localStorageService.set(STORAGE_KEYS.WEATHER_LOCATION_META, meta);
  // 城市未变化时不广播，避免冷启动定位回写触发重复天气请求
  if (previous !== normalized) notifyWeatherCityChanged();
};

export const getWeatherLocation = (): ResolvedLocation | null => {
  const savedCity = localStorageService.getString(STORAGE_KEYS.WEATHER_CITY);
  if (!savedCity) return null;
  const meta = readMeta();
  // 兼容仅有旧版 WEATHER_CITY 字符串的安装
  if (!meta || typeof meta !== 'object') {
    return {
      city: normalizeCityName(savedCity),
      countryCode: 'CN',
      source: 'saved',
      detectedAt: 0,
      isManual: true,
    };
  }
  return {
    city: normalizeCityName(savedCity),
    province: meta.province,
    countryCode: 'CN',
    source: meta.source || 'saved',
    detectedAt: Number(meta.detectedAt) || 0,
    isManual: !!meta.isManual,
  };
};

export const setManualWeatherCity = (city: string): ResolvedLocation => {
  const loc: ResolvedLocation = {
    city: normalizeCityName(city),
    countryCode: 'CN',
    source: 'manual',
    detectedAt: Date.now(),
    isManual: true,
  };
  saveResolvedLocation(loc);
  return loc;
};

export const subscribeWeatherCity = (listener: () => void): (() => void) => {
  try {
    window.addEventListener(WEATHER_CITY_CHANGED_EVENT, listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.WEATHER_CITY) listener();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(WEATHER_CITY_CHANGED_EVENT, listener);
      window.removeEventListener('storage', onStorage);
    };
  } catch {
    return () => {};
  }
};

let inflight: Promise<ResolvedLocation> | null = null;

export const detectCurrentLocation = async (options?: { force?: boolean; timeoutMs?: number }): Promise<ResolvedLocation> => {
  if (!options?.force) {
    const saved = getWeatherLocation();
    if (saved && (saved.isManual || Date.now() - saved.detectedAt < LOCATION_CACHE_TTL)) {
      return saved;
    }
  }
  if (inflight) return inflight;
  const electronLocate = window.electron?.ip?.locate;
  if (isElectron() && !electronLocate) {
    return buildFallbackLocation();
  }

  const timeoutMs = options?.timeoutMs || LOCATION_TIMEOUT;
  const task = (async (): Promise<ResolvedLocation> => {
    let loc: ResolvedLocation;
    if (isElectron() && electronLocate) {
      try {
        const result = await electronLocate();
        if (result && 'error' in result) {
          if (result.error === 'NON_MAINLAND_NETWORK') throw new WeatherLocationError('NON_MAINLAND_NETWORK');
          // LOCATION_UNAVAILABLE：国内静默不可达，保留南京兜底
          loc = buildFallbackLocation();
        } else {
          const parsed = parseLocationResponse(result, String(result.source || 'ip:locate'));
          if (parsed === 'NON_MAINLAND') throw new WeatherLocationError('NON_MAINLAND_NETWORK');
          loc = parsed || buildFallbackLocation();
        }
      } catch (error) {
        if (error instanceof WeatherLocationError) throw error;
        loc = buildFallbackLocation();
      }
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch('/api/ip/location', { signal: controller.signal });
        if (response.status === 422) throw new WeatherLocationError('NON_MAINLAND_NETWORK');
        if (!response.ok) {
          // 502 LOCATION_UNAVAILABLE 或上游异常：国内静默不可达
          loc = buildFallbackLocation();
        } else {
          const data = await response.json();
          const parsed = parseLocationResponse(data, String(data?.source || 'netlify-edge'));
          if (parsed === 'NON_MAINLAND') throw new WeatherLocationError('NON_MAINLAND_NETWORK');
          loc = parsed || buildFallbackLocation();
        }
      } catch (error) {
        if (error instanceof WeatherLocationError) throw error;
        // 断网 / 超时：沿用原静默兜底
        loc = buildFallbackLocation();
      } finally {
        clearTimeout(timer);
      }
    }

    saveResolvedLocation(loc);
    return loc;
  })().finally(() => { inflight = null; });

  inflight = task;
  return task;
};
