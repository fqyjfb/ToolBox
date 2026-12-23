import { LegalHoliday, SolarDay, SolarMonth } from 'tyme4ts';

import { pad2 } from './format';

/** 月历网格中的一格 */
export interface CalendarDay {
  /** 'y-m-d'，同时作为 React key 与黄历缓存键 */
  key: string;
  year: number;
  month: number;
  day: number;
  /** 补位格（上/下月） */
  isCurrentMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  /** 农历日 + 日干支，如 '廿一戊申' */
  lunarText: string;
  /** 公历/农历传统节日，优先于农历日展示 */
  festival: string | null;
  /** 节气名（仅节气当天） */
  term: string | null;
  /** 节气换月当月的干支月，如 '戊戌月' */
  monthGanZhi: string | null;
  /** 法定节假日：休 / 调休上班 */
  holiday: '休' | '班' | null;
  /** 月相名（仅月相更替日），用于绘制月相小图标 */
  phase: string | null;
}

/** 整月网格：周一起始的 5~6 行 */
export interface CalendarMonth {
  year: number;
  month: number;
  weeks: CalendarDay[][];
}

/** 一段连续的法定放假安排（日历弹窗与假期提醒卡片共用） */
export interface HolidayBlock {
  /** 假期名称，取自 LegalHoliday.NAMES，如 '元旦' */
  name: string;
  /** 首个休假日 '2027-01-01' */
  startDate: string;
  /** 最后一个休假日 '2027-01-03' */
  endDate: string;
  /** 连续放假天数（不含调休上班日） */
  duration: number;
  /** 距今天的自然日差；今天已开始放假时为 0 */
  until: number;
  /** 该假期关联的调休上班日，仅供悬浮提示使用 */
  workdays: string[];
}

/** 单日黄历（黄历参考图全部字段） */
export interface AlmanacData {
  date: string;
  solar: string;
  weekday: string;
  lunar: string;
  yearGanZhi: string;
  zodiac: string;
  monthGanZhi: string;
  dayGanZhi: string;
  /** 宜 */
  yi: string[];
  /** 忌 */
  ji: string[];
  /** 纳音五行 */
  fiveElements: string;
  chongSha: string;
  /** 值神（黄道黑道十二神） */
  dutyGod: { name: string; luck: string };
  /** 时辰吉凶，12 项 */
  hours: { ganZhi: string; luck: string }[];
  /** 建除十二神 */
  duty: string;
  goodGods: string[];
  badGods: string[];
  /** 今日胎神 */
  fetus: string;
  /** 彭祖百忌：天干句 / 地支句 */
  pengZu: string[];
  /** 二十八星宿 */
  star28: { name: string; luck: string };
}

const LUCK_GOOD = '吉';
// 黄历按天缓存：整月悬浮会反复命中同一天，上限控制内存
const ALMANAC_CACHE_LIMIT = 400;
const almanacCache = new Map<string, AlmanacData>();

const dateKey = (year: number, month: number, day: number): string =>
  `${year}-${pad2(month)}-${pad2(day)}`;

const todayKey = (): string => {
  const now = new Date();
  return dateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
};

/** 取单日黄历（本地计算，结果按天缓存） */
export const getAlmanac = (year: number, month: number, day: number): AlmanacData => {
  const key = dateKey(year, month, day);
  const cached = almanacCache.get(key);
  if (cached) return cached;

  const solarDay = SolarDay.fromYmd(year, month, day);
  const lunarDay = solarDay.getLunarDay();
  const sixtyCycleDay = solarDay.getSixtyCycleDay();
  const dayCycle = sixtyCycleDay.getSixtyCycle();
  const pillars = lunarDay.getThreePillars();
  const gods = lunarDay.getGods();
  const star = lunarDay.getTwentyEightStar();
  const pengZu = dayCycle.getPengZu();
  const earthBranch = dayCycle.getEarthBranch();
  const twelveStar = lunarDay.getTwelveStar();

  const data: AlmanacData = {
    date: key,
    solar: `${year}年${month}月${day}日`,
    weekday: `星期${solarDay.getWeek().getName()}`,
    lunar: lunarDay.toString(),
    yearGanZhi: pillars.getYear().getName(),
    zodiac: pillars.getYear().getEarthBranch().getZodiac().getName(),
    monthGanZhi: pillars.getMonth().getName(),
    dayGanZhi: pillars.getDay().getName(),
    yi: lunarDay.getRecommends().map(taboo => taboo.getName()),
    ji: lunarDay.getAvoids().map(taboo => taboo.getName()),
    fiveElements: dayCycle.getSound().getName(),
    chongSha: `冲${earthBranch.getOpposite().getZodiac().getName()} 煞${earthBranch.getOminous().getName()}`,
    dutyGod: {
      name: twelveStar.getName(),
      luck: twelveStar.getEcliptic().getLuck().getName(),
    },
    hours: sixtyCycleDay.getHours().map(hour => ({
      ganZhi: hour.getSixtyCycle().getName(),
      luck: hour.getTwelveStar().getEcliptic().getLuck().getName(),
    })),
    duty: lunarDay.getDuty().getName(),
    goodGods: gods.filter(god => god.getLuck().getName() === LUCK_GOOD).map(god => god.getName()),
    badGods: gods.filter(god => god.getLuck().getName() !== LUCK_GOOD).map(god => god.getName()),
    fetus: lunarDay.getFetusDay().getName(),
    pengZu: [
      pengZu.getPengZuHeavenStem().getName(),
      pengZu.getPengZuEarthBranch().getName(),
    ],
    star28: {
      name: `${star.getName()}${star.getSevenStar().getName()}${star.getAnimal().getName()}`,
      luck: star.getLuck().getName(),
    },
  };

  if (almanacCache.size >= ALMANAC_CACHE_LIMIT) almanacCache.clear();
  almanacCache.set(key, data);
  return data;
};

const buildCalendarDay = (solarDay: SolarDay, currentMonth: number, today: string): CalendarDay => {
  const year = solarDay.getYear();
  const month = solarDay.getMonth();
  const day = solarDay.getDay();
  const lunarDay = solarDay.getLunarDay();
  const isTermDay = solarDay.getTermDay().getDayIndex() === 0;
  const legalHoliday = solarDay.getLegalHoliday();
  const weekday = new Date(year, month - 1, day).getDay();

  return {
    key: dateKey(year, month, day),
    year,
    month,
    day,
    isCurrentMonth: month === currentMonth,
    isToday: dateKey(year, month, day) === today,
    isWeekend: weekday === 0 || weekday === 6,
    lunarText: `${lunarDay.getName()}${lunarDay.getSixtyCycle().getName()}`,
    festival: solarDay.getFestival()?.getName() ?? lunarDay.getFestival()?.getName() ?? null,
    term: isTermDay ? solarDay.getTerm().getName() : null,
    monthGanZhi: isTermDay ? `${lunarDay.getThreePillars().getMonth().getName()}月` : null,
    holiday: legalHoliday ? (legalHoliday.isWork() ? '班' : '休') : null,
    phase: solarDay.getPhaseDay().getDayIndex() === 0 ? solarDay.getPhase().getName() : null,
  };
};

/** 取整月网格（周一起始，含上下月补位格） */
export const getMonthCalendar = (year: number, month: number): CalendarMonth => {
  const today = todayKey();
  const weeks = SolarMonth.fromYm(year, month).getWeeks(1);

  return {
    year,
    month,
    weeks: weeks.map(week => week.getDays().map(day => buildCalendarDay(day, month, today))),
  };
};

// =========================================================
// 法定假日数据同步与假期聚合：日历弹窗（getMonthCalendar）与
// 假期提醒卡片（getUpcomingHolidays）共用 LegalHoliday.DATA
// =========================================================

const DAY_MS = 86_400_000;
const HOLIDAY_RECORD_RE = /^(\d{4})(\d{2})(\d{2})([01])([0-8])[+-]\d{2}$/;
const BUNDLED_SOURCE_VERSION = '1.5.7';
const HOLIDAY_CACHE_KEY = 'toolbox:legal-holiday-sync';
const SYNC_TTL_MS = 24 * 60 * 60 * 1000;
const SYNC_TIMEOUT_MS = 3000;
const HOLIDAY_DATA_URL =
  (import.meta.env?.VITE_HOLIDAY_DATA_URL as string | undefined) ||
  'https://cdn.jsdelivr.net/gh/fqyjfb/ToolBox@master/public/data/legal-holiday.json';

interface HolidayPayload {
  version: string;
  names: string[];
  data: string;
}

interface HolidayRecord {
  ts: number;
  year: number;
  month: number;
  day: number;
  isRest: boolean;
  name: string;
}

interface HolidaySpan {
  name: string;
  startTs: number;
  endTs: number;
  duration: number;
}

let activeSourceVersion = BUNDLED_SOURCE_VERSION;
const holidayListeners = new Set<() => void>();
let syncPromise: Promise<void> | null = null;
let parsedDataRef: string | null = null;
let parsedNamesRef: string[] | null = null;
let parsedRecordsCache: HolidayRecord[] = [];

/** 当前生效的上游数据源版本，作为组件重算订阅的快照 */
export const getHolidayRevision = (): string => activeSourceVersion;

export const subscribeHolidayRevision = (listener: () => void): (() => void) => {
  holidayListeners.add(listener);
  return () => { holidayListeners.delete(listener); };
};

const compareVersion = (a: string, b: string): number => {
  const pa = a.replace(/^v/, '').split('.').map(Number);
  const pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const isValidVersion = (value: unknown): value is string =>
  typeof value === 'string' && /^v?\d+\.\d+\.\d+$/.test(value);

const countYearRecords = (data: string, year: string): number => {
  let count = 0;
  for (let i = 0; i + 13 <= data.length; i += 13) {
    if (data.startsWith(year, i)) count += 1;
  }
  return count;
};

/** 严格校验远端数据：拒绝降级、截断、乱序或非法记录，避免部分覆盖破坏既有假日 */
const parseHolidayPayload = (raw: unknown): HolidayPayload | null => {
  if (!raw || typeof raw !== 'object') return null;
  const { sourceVersion, names, data } = raw as Record<string, unknown>;
  if (!isValidVersion(sourceVersion) || compareVersion(sourceVersion, BUNDLED_SOURCE_VERSION) < 0) return null;
  if (compareVersion(sourceVersion, activeSourceVersion) <= 0) return null;
  if (
    !Array.isArray(names) ||
    names.length < LegalHoliday.NAMES.length ||
    names.some(name => typeof name !== 'string' || !name)
  ) return null;
  if (
    typeof data !== 'string' ||
    data.length % 13 !== 0 ||
    !/^(?:\d{8}[01][0-8][+-]\d{2})+$/.test(data)
  ) return null;

  const currentYear = String(new Date().getFullYear());
  let prevTs = -1;
  for (let i = 0; i < data.length; i += 13) {
    const rec = HOLIDAY_RECORD_RE.exec(data.slice(i, i + 13));
    if (!rec) return null;
    const ts = Date.UTC(Number(rec[1]), Number(rec[2]) - 1, Number(rec[3]));
    if (ts <= prevTs || Number(rec[5]) >= names.length) return null;
    prevTs = ts;
  }

  if (countYearRecords(data, currentYear) < countYearRecords(LegalHoliday.DATA, currentYear)) return null;

  return { version: sourceVersion, names: names as string[], data };
};

const applyHolidayPayload = (payload: HolidayPayload): void => {
  LegalHoliday.NAMES = payload.names;
  LegalHoliday.DATA = payload.data;
  activeSourceVersion = payload.version;
  holidayListeners.forEach(listener => listener());
};

const readCachedPayload = (): HolidayPayload | null => {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(HOLIDAY_CACHE_KEY);
    return raw ? parseHolidayPayload(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

const writeCachedPayload = (payload: HolidayPayload): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(HOLIDAY_CACHE_KEY, JSON.stringify({ ...payload, checkedAt: Date.now() }));
  } catch {
    // 隐私模式或配额不足时忽略缓存写入
  }
};

const getLastCheckedAt = (): number => {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(HOLIDAY_CACHE_KEY);
    if (!raw) return 0;
    const checkedAt = (JSON.parse(raw) as { checkedAt?: unknown }).checkedAt;
    return typeof checkedAt === 'number' ? checkedAt : 0;
  } catch {
    return 0;
  }
};

const doSyncLegalHolidayData = async (): Promise<void> => {
  const cached = readCachedPayload();
  if (cached) applyHolidayPayload(cached);
  if (Date.now() - getLastCheckedAt() < SYNC_TTL_MS) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
  try {
    // 以 24h 窗口作缓存键，既拿到上游最新数据又避免每次启动击穿 CDN
    const url = `${HOLIDAY_DATA_URL}${HOLIDAY_DATA_URL.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / SYNC_TTL_MS)}`;
    const response = await fetch(url, { signal: controller.signal, cache: 'no-cache' });
    if (!response.ok) return;
    const payload = parseHolidayPayload(await response.json());
    if (!payload) return;
    applyHolidayPayload(payload);
    writeCachedPayload(payload);
  } catch {
    // 离线 / 超时 / 解析失败：保留已打包的内置数据，不阻塞界面
  } finally {
    clearTimeout(timer);
  }
};

/** 与上游 tyme4ts 法定假日数据同步（单例，失败静默降级到内置数据） */
export const syncLegalHolidayData = (): Promise<void> => {
  if (!syncPromise) {
    syncPromise = doSyncLegalHolidayData().finally(() => { syncPromise = null; });
  }
  return syncPromise;
};

const parseHolidayRecords = (data: string, names: string[]): HolidayRecord[] => {
  const records: HolidayRecord[] = [];
  for (let i = 0; i + 13 <= data.length; i += 13) {
    const rec = HOLIDAY_RECORD_RE.exec(data.slice(i, i + 13));
    if (!rec) continue;
    const year = Number(rec[1]);
    const month = Number(rec[2]);
    const day = Number(rec[3]);
    const name = names[Number(rec[5])];
    if (!name) continue;
    records.push({
      ts: Date.UTC(year, month - 1, day),
      year,
      month,
      day,
      // 上游编码：F='1' 为休，F='0' 为调休上班（isWork() === true）
      isRest: rec[4] === '1',
      name,
    });
  }
  return records;
};

const getHolidayRecords = (): HolidayRecord[] => {
  const { DATA, NAMES } = LegalHoliday;
  if (parsedDataRef !== DATA || parsedNamesRef !== NAMES) {
    parsedDataRef = DATA;
    parsedNamesRef = NAMES;
    parsedRecordsCache = parseHolidayRecords(DATA, NAMES);
  }
  return parsedRecordsCache;
};

/** 同名且连续的「休」日合并为一个放假区间 */
const getHolidaySpans = (): HolidaySpan[] => {
  const rests = getHolidayRecords().filter(record => record.isRest).sort((a, b) => a.ts - b.ts);
  const spans: HolidaySpan[] = [];
  let current: HolidaySpan | null = null;
  for (const record of rests) {
    if (current && current.name === record.name && record.ts - current.endTs === DAY_MS) {
      current.endTs = record.ts;
      current.duration += 1;
    } else {
      current = { name: record.name, startTs: record.ts, endTs: record.ts, duration: 1 };
      spans.push(current);
    }
  }
  return spans;
};

const dateKeyFromTs = (ts: number): string => {
  const d = new Date(ts);
  return dateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
};

/** 取从 from（默认本地今天）起最近 limit 个未结束的放假安排 */
export const getUpcomingHolidays = (limit = 3, from = new Date()): HolidayBlock[] => {
  const count = Math.max(0, Math.floor(limit));
  if (count === 0) return [];

  const todayTs = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const records = getHolidayRecords();
  return getHolidaySpans()
    .filter(span => span.endTs >= todayTs)
    .sort((a, b) => a.startTs - b.startTs)
    .slice(0, count)
    .map(span => ({
      name: span.name,
      startDate: dateKeyFromTs(span.startTs),
      endDate: dateKeyFromTs(span.endTs),
      duration: span.duration,
      until: Math.max(0, Math.round((span.startTs - todayTs) / DAY_MS)),
      workdays: records
        .filter(r =>
          !r.isRest &&
          r.name === span.name &&
          r.ts >= span.startTs - 7 * DAY_MS &&
          r.ts <= span.endTs + 7 * DAY_MS,
        )
        .map(r => dateKey(r.year, r.month, r.day)),
    }));
};
