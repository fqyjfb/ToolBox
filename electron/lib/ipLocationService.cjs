/**
 * 桌面端国内 IP 城市定位（零 API Key）。
 *
 * 数据源优先级：
 * 1. 用户自定义 networkConfig.ipLocation.endpoint（自建零 Key 端点）
 * 2. 国内无 Key HTTPS 源获取当前出口 IP（ip9.com.cn → myip.ipip.net），
 *    再用本地 ip2region_v4.xdb 离线库解析中文省/市；xdb 无结果时用 HTTPS 源自身结果
 * 3. 断网或 HTTPS 源不可达时，用最近一次缓存的公网 IP 查本地 xdb（离线能力）
 *
 * 明确非中国大陆 → { error: 'NON_MAINLAND_NETWORK' }；
 * 全部不可达 → { error: 'LOCATION_UNAVAILABLE' }（渲染层静默回退南京）。
 * 不在此处定义兜底城市，避免与前端 weatherLocation.ts 重复。
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { getNetworkConfig } = require('./config.cjs');
const { createXdbReader } = require('./ip2regionReader.cjs');

const DEFAULT_TIMEOUT = 3500;
const IP_CACHE_TTL = 30 * 24 * 60 * 60 * 1000;

const cachePath = () => path.join(app.getPath('userData'), 'ip-location-cache.json');
let cachedReader = null;

const getXdbPath = () => app.isPackaged
  ? path.join(process.resourcesPath, 'ip2region_v4.xdb')
  : path.join(__dirname, '..', 'assets', 'ip2region_v4.xdb');

const getReader = () => {
  if (cachedReader) return cachedReader.reader;
  const dbPath = getXdbPath();
  if (!fs.existsSync(dbPath)) return null;
  try {
    cachedReader = { reader: createXdbReader(dbPath), path: dbPath };
    return cachedReader.reader;
  } catch (error) {
    console.warn('[ipLocation] 离线库加载失败，降级到网络源:', error && error.message);
    return null;
  }
};

const loadCachedIp = () => {
  try {
    const data = JSON.parse(fs.readFileSync(cachePath(), 'utf-8'));
    if (data && typeof data.ip === 'string' && Date.now() - (data.updatedAt || 0) < IP_CACHE_TTL) {
      return data.ip;
    }
  } catch { /* 无缓存或解析失败 */ }
  return '';
};

const saveCachedIp = (ip) => {
  if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return;
  try {
    fs.writeFileSync(cachePath(), JSON.stringify({ ip, updatedAt: Date.now() }));
  } catch { /* 缓存写入失败不影响定位 */ }
};

const normalizeCityName = (name) => {
  let city = String(name || '').trim();
  if (!city) return '';
  if (city === '香港特别行政区') return '香港';
  if (city === '澳门特别行政区') return '澳门';
  return city.replace(/(市|地区|自治州|盟|特别行政区)$/, '');
};

/**
 * 统一解析：返回国内位置对象、'NON_MAINLAND'（明确非大陆）或 null（无有效数据）。
 */
const parseDomesticLocation = (data, source) => {
  if (typeof data === 'string') {
    const parts = data.split('|');
    if (parts.length < 5) return null;
    const hasCountryCode = /^[A-Za-z]{2}$/.test(parts[4]);
    const country = parts[0];
    const countryCode = hasCountryCode ? parts[4].toUpperCase() : '';
    const province = hasCountryCode ? parts[1] : parts[2];
    const city = hasCountryCode ? parts[2] : parts[3];
    const isDomestic = country === '中国' || countryCode === 'CN';
    if (!isDomestic) return 'NON_MAINLAND';
    const normalized = normalizeCityName(city);
    if (!normalized) return null;
    return { city: normalized, province: province === '0' ? '' : province, countryCode: 'CN', source };
  }

  if (!data || typeof data !== 'object') return null;

  // 规范 ResolvedLocation（自定义端点）
  if (data.countryCode || data.country_code) {
    const code = String(data.countryCode || data.country_code).toUpperCase();
    if (code !== 'CN') return 'NON_MAINLAND';
    const normalized = normalizeCityName(data.city);
    if (!normalized) return null;
    return { city: normalized, province: String(data.province || data.prov || ''), countryCode: 'CN', source };
  }

  // ip9.com.cn/get：{ ret: 200, data: { country, country_code, prov, city, ip } }
  if (data.ret === 200 && data.data && typeof data.data === 'object') {
    const country = String(data.data.country || '');
    const code = String(data.data.country_code || '').toUpperCase();
    if (country !== '中国' && code !== 'CN') return 'NON_MAINLAND';
    const normalized = normalizeCityName(data.data.city);
    if (!normalized) return null;
    return { city: normalized, province: String(data.data.prov || ''), countryCode: 'CN', source };
  }

  // myip.ipip.net/json：{ ret: 'ok', data: { ip, location: [国家, 省, 市, '', ISP] } }
  if (data.ret === 'ok' && data.data && Array.isArray(data.data.location)) {
    const loc = data.data.location;
    if (loc[0] !== '中国') return 'NON_MAINLAND';
    const normalized = normalizeCityName(loc[2]);
    if (!normalized) return null;
    return { city: normalized, province: String(loc[1] || ''), countryCode: 'CN', source };
  }

  return null;
};

const fetchJson = async (url, timeoutMs) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const lookupXdb = (ip, source) => {
  if (!ip) return null;
  const reader = getReader();
  if (!reader) return null;
  try {
    const region = reader.search(ip);
    return parseDomesticLocation(region, source);
  } catch {
    return null;
  }
};

const locateDomesticCity = async () => {
  const cfg = getNetworkConfig().ipLocation || {};
  const timeout = Number(cfg.requestTimeout) > 0 ? Number(cfg.requestTimeout) : DEFAULT_TIMEOUT;

  // 1. 用户自定义零 Key 端点优先
  if (cfg.endpoint && /^https?:\/\//.test(cfg.endpoint)) {
    const data = await fetchJson(cfg.endpoint, timeout);
    if (data) {
      const parsed = parseDomesticLocation(data, 'custom:endpoint');
      if (parsed === 'NON_MAINLAND') return { error: 'NON_MAINLAND_NETWORK' };
      if (parsed) return parsed;
      if (data.ip) saveCachedIp(data.ip);
    }
  }

  // 2. 获取本机当前出口 IP 及网络源位置（ip9 → myip）
  let publicIp = '';
  let httpLocation = null;
  const ip9 = await fetchJson('https://ip9.com.cn/get', timeout);
  if (ip9) {
    const parsed = parseDomesticLocation(ip9, 'ip9.com.cn');
    if (parsed === 'NON_MAINLAND') return { error: 'NON_MAINLAND_NETWORK' };
    if (parsed) httpLocation = parsed;
    if (ip9.data && typeof ip9.data.ip === 'string') publicIp = ip9.data.ip;
  }
  if (!publicIp || !httpLocation) {
    const ipip = await fetchJson('https://myip.ipip.net/json', timeout);
    if (ipip) {
      const parsed = parseDomesticLocation(ipip, 'myip.ipip.net');
      if (parsed === 'NON_MAINLAND') return { error: 'NON_MAINLAND_NETWORK' };
      if (parsed && !httpLocation) httpLocation = parsed;
      if (!publicIp && ipip.data && typeof ipip.data.ip === 'string') publicIp = ipip.data.ip;
    }
  }
  if (publicIp) saveCachedIp(publicIp);

  // 3. 离线 xdb 优先解析中文省/市（用最新公网 IP；断网时用缓存 IP）
  const xdbLocation = lookupXdb(publicIp || loadCachedIp(), 'ip2region:xdb');
  if (xdbLocation === 'NON_MAINLAND') return { error: 'NON_MAINLAND_NETWORK' };
  if (xdbLocation) return xdbLocation;

  // 4. xdb 无结果时回退到网络源结果
  if (httpLocation) return httpLocation;

  return { error: 'LOCATION_UNAVAILABLE' };
};

module.exports = { locateDomesticCity };
