// 国内 IP 城市定位（零 API Key）：读取访客真实 IP，显式传给国内无 Key 服务。
// 不使用 myip.ipip.net/json：它没有 ?ip= 参数，在 Edge 上只会拿到 Edge 出口 IP。
export const config = { path: '/api/ip/location' };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=21600',
};

interface IpGeoResponse {
  ret?: number;
  data?: {
    country?: string;
    country_code?: string;
    prov?: string;
    city?: string;
  };
}

interface EdgeContext {
  ip?: string;
  geo?: { country?: { code?: string } };
}

const fetchJson = async (url: string, timeoutMs: number): Promise<IpGeoResponse | null> => {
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

const normalizeCityName = (name: string): string => {
  const city = String(name || '').trim();
  if (city === '香港特别行政区') return '香港';
  if (city === '澳门特别行政区') return '澳门';
  return city.replace(/(市|地区|自治州|盟|特别行政区)$/, '');
};

export default async (request: Request, context: EdgeContext) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const geoCountry = context?.geo?.country?.code as string | undefined;
  if (geoCountry && geoCountry !== 'CN') {
    return Response.json({ error: 'NON_MAINLAND_NETWORK' }, { status: 422, headers: CORS });
  }

  const ip = context?.ip || request.headers.get('x-nf-client-connection-ip') || '';
  if (!ip) return Response.json({ error: 'LOCATION_UNAVAILABLE' }, { status: 502, headers: CORS });

  const data = await fetchJson(`https://ip9.com.cn/get?ip=${encodeURIComponent(ip)}`, 3000);
  if (data?.ret === 200 && data.data) {
    const country = String(data.data.country || '');
    const code = String(data.data.country_code || '').toUpperCase();
    if (country !== '中国' && code !== 'CN') {
      return Response.json({ error: 'NON_MAINLAND_NETWORK' }, { status: 422, headers: CORS });
    }
    const city = normalizeCityName(data.data.city);
    if (city) {
      return Response.json(
        { city, province: String(data.data.prov || ''), countryCode: 'CN', source: 'netlify-edge:ip9' },
        { headers: CORS }
      );
    }
  }

  return Response.json({ error: 'LOCATION_UNAVAILABLE' }, { status: 502, headers: CORS });
};
