import { useSyncExternalStore } from 'react';
import { getHolidayRevision, subscribeHolidayRevision } from '../utils/almanac';

/** 订阅上游法定假日数据热更新，触发日历弹窗与假期提醒卡片重算 */
export const useHolidayRevision = (): string =>
  useSyncExternalStore(subscribeHolidayRevision, getHolidayRevision, getHolidayRevision);
