import { useState, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../queries/keys';
import {
  detectCurrentLocation,
  getWeatherLocation,
  subscribeWeatherCity,
  WeatherLocationError,
} from '../utils/weatherLocation';
import { locationQuery, weatherQuery, weatherForecastQuery } from '../services/weatherQueries';

/**
 * 天气数据获取：首页天气卡片与头部天气入口共用。
 * 负责城市定位（三端统一）、实时天气 / 预报拉取，以及每分钟刷新当前时间。
 *
 * 实时天气与预报改走 React Query 缓存（见 services/weatherQueries.ts）：
 * 两个入口按 city 命中同一份缓存，避免同一城市重复发起两轮网络请求。
 * 对外返回值与原先保持一致（含手动刷新入口 fetchWeather）。
 */
export const useWeather = () => {
  const queryClient = useQueryClient();
  const [currentTime, setCurrentTime] = useState(new Date());
  const locQuery = useQuery(locationQuery());
  const city = locQuery.data?.city || '';
  const isInitialized = !!city;

  // 城市或桌面自定义网络配置变更时同步 query 缓存并刷新天气，
  // 避免旧的 locationQuery 缓存把新城市覆盖回去。
  useEffect(() => {
    const unsubscribeCity = subscribeWeatherCity(() => {
      queryClient.setQueryData(queryKeys.weather.location(), getWeatherLocation());
      queryClient.invalidateQueries({ queryKey: queryKeys.weather.all });
    });
    const unsubscribeSetting = window.electron?.onSettingChanged?.((setting) => {
      if (setting?.name === 'networkConfig') {
        queryClient.invalidateQueries({ queryKey: queryKeys.weather.all });
      }
    });
    return () => {
      unsubscribeCity();
      unsubscribeSetting?.();
    };
  }, [queryClient]);

  useEffect(() => {
    const interval = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(interval);
  }, []);

  // 城市确定后才发起：避免先用默认城市请求一次、定位完成后再请求一次
  const currentWeather = useQuery({ ...weatherQuery(city), enabled: isInitialized });
  const forecastResult = useQuery({ ...weatherForecastQuery(city), enabled: isInitialized });

  const fetchWeather = useCallback(async () => {
    if (locQuery.isError) {
      try {
        const loc = await detectCurrentLocation({ force: true });
        queryClient.setQueryData(queryKeys.weather.location(), loc);
        await queryClient.invalidateQueries({ queryKey: queryKeys.weather.all });
      } catch { /* 仍定位受限时保持当前友好提示 */ }
      return;
    }
    await Promise.all([
      queryClient.refetchQueries({ queryKey: weatherQuery(city).queryKey }),
      queryClient.refetchQueries({ queryKey: weatherForecastQuery(city).queryKey }),
    ]);
  }, [queryClient, city, locQuery.isError]);

  const weatherData = currentWeather.data ?? null;
  const forecast = forecastResult.data ?? [];

  // 天气快照推给主进程：悬浮球「今日天气/启动卡」的内容源（ai.json 同款快照惯例，主进程不重复发请求）。
  // 预格式化成一行文案，主进程只做过期判断与展示；Web 端 window.electron 不存在，自动跳过；推送失败静默。
  useEffect(() => {
    if (!weatherData || !window.electron?.floatDailySnapshot) return;
    try {
      const { location, weather } = weatherData;
      window.electron.floatDailySnapshot({
        weather: { summary: `${location.name} ${weather.temperature}°C ${weather.condition}`, updatedAt: Date.now() },
      });
    } catch { /* 快照仅是缓存，推送失败静默 */ }
  }, [weatherData]);

  // isFetching 对应原实现「请求进行中」的语义（手动刷新时同样为 true）
  const loading = locQuery.isPending || currentWeather.isFetching || forecastResult.isFetching;
  let error = '';
  let errorCode: 'NON_MAINLAND_NETWORK' | 'WEATHER_UNAVAILABLE' | '' = '';
  if (locQuery.error instanceof WeatherLocationError && locQuery.error.code === 'NON_MAINLAND_NETWORK') {
    error = '暂未定位到城市';
    errorCode = 'NON_MAINLAND_NETWORK';
  } else if (currentWeather.isError || forecastResult.isError) {
    error = '天气暂时加载失败';
    errorCode = 'WEATHER_UNAVAILABLE';
  } else if (currentWeather.isSuccess && !currentWeather.data) {
    error = '暂未获取到天气';
    errorCode = 'WEATHER_UNAVAILABLE';
  }

  return { weatherData, forecast, loading, error, errorCode, currentTime, city, fetchWeather };
};
