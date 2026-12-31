import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Droplets, Gauge, Sun, Cloud, CloudSun, CloudRain, CloudSnow, Wind, Clock, MapPin, AlertTriangle, Search } from 'lucide-react';
import { apiService } from '../../../services/api';
import {
  detectCurrentLocation,
  getWeatherLocation,
  normalizeCityName,
  setManualWeatherCity,
  subscribeWeatherCity,
  WeatherLocationError,
} from '../../../utils/weatherLocation';
import { locationQuery } from '../../../services/weatherQueries';
import { queryKeys } from '../../../queries/keys';
import type { WeatherInfo, DailyForecast, HourlyForecast } from '../../../types/weather';
import LoadingSpinner from '../../../components/ui/LoadingSpinner';
import { DISPLAY_LIMITS } from '../../../constants/timers';
import { getDayName, formatShortDate } from '../../../utils/format';

const WeatherPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const locQuery = useQuery(locationQuery());
  const city = locQuery.data?.city || '';
  const [weatherData, setWeatherData] = useState<WeatherInfo | null>(null);
  const [dailyForecast, setDailyForecast] = useState<DailyForecast[]>([]);
  const [hourlyForecast, setHourlyForecast] = useState<HourlyForecast[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchCity, setSearchCity] = useState('');

  const fetchWeather = useCallback(async () => {
    if (!city) return;
    const queryCity = normalizeCityName(city);
    setLoading(true);
    setError('');

    try {
      const data = await apiService.getWeather(queryCity);
      if (data?.data) {
        setWeatherData(data.data);
      } else {
        setError('天气数据暂时为空');
      }

      const forecastData = await apiService.getWeatherForecast(queryCity, 7);
      if (forecastData?.data?.daily_forecast) {
        setDailyForecast(forecastData.data.daily_forecast);
      }
      if (forecastData?.data?.hourly_forecast) {
        const hourlyData = forecastData.data.hourly_forecast.slice(0, DISPLAY_LIMITS.HOURLY_FORECAST);
        setHourlyForecast(hourlyData);
      }
    } catch {
      setError('天气服务暂时不可用');
    } finally {
      setLoading(false);
    }
  }, [city]);

  const handleSearchCity = () => {
    if (searchCity.trim()) {
      setManualWeatherCity(searchCity.trim());
      setSearchCity('');
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearchCity();
    }
  };

  const handleLocationClick = () => {
    navigate('/settings');
  };

  useEffect(() => {
    const unsubscribe = subscribeWeatherCity(() => {
      queryClient.setQueryData(queryKeys.weather.location(), getWeatherLocation());
      queryClient.invalidateQueries({ queryKey: queryKeys.weather.all });
    });
    const unsubscribeSetting = window.electron?.onSettingChanged?.((setting) => {
      if (setting?.name === 'networkConfig') {
        queryClient.invalidateQueries({ queryKey: queryKeys.weather.all });
      }
    });
    return () => {
      unsubscribe();
      unsubscribeSetting?.();
    };
  }, [queryClient]);

  useEffect(() => {
    if (city) {
      const timer = setTimeout(() => fetchWeather(), 0);
      return () => clearTimeout(timer);
    }
  }, [city, fetchWeather]);

  const isLocationBlocked =
    locQuery.error instanceof WeatherLocationError && locQuery.error.code === 'NON_MAINLAND_NETWORK';

  const handleRetry = async () => {
    if (isLocationBlocked) {
      try {
        const loc = await detectCurrentLocation({ force: true });
        queryClient.setQueryData(queryKeys.weather.location(), loc);
        await queryClient.invalidateQueries({ queryKey: queryKeys.weather.all });
      } catch { /* 仍定位受限时保持当前友好提示 */ }
      return;
    }
    await fetchWeather();
  };

  const formatHour = (datetime: string) => {
    return datetime.split(' ')[1]?.slice(0, DISPLAY_LIMITS.TIME_SLICE_LENGTH) || '';
  };

  const getWeatherIcon = (condition: string) => {
    const lowerCondition = condition.toLowerCase();
    if (lowerCondition.includes('晴')) return <Sun className="w-4 h-4 text-yellow-500" />;
    if (lowerCondition.includes('多云')) return <CloudSun className="w-4 h-4 text-yellow-500" />;
    if (lowerCondition.includes('雨')) return <CloudRain className="w-4 h-4 text-blue-500" />;
    if (lowerCondition.includes('雪')) return <CloudSnow className="w-4 h-4 text-blue-300" />;
    if (lowerCondition.includes('阴')) return <Cloud className="w-4 h-4 text-content-tertiary" />;
    return <Cloud className="w-4 h-4 text-content-tertiary" />;
  };

  const getLargeWeatherIcon = (condition: string) => {
    const lowerCondition = condition.toLowerCase();
    if (lowerCondition.includes('晴')) return <Sun className="w-16 h-16 text-yellow-400" />;
    if (lowerCondition.includes('多云')) return <CloudSun className="w-16 h-16 text-yellow-400" />;
    if (lowerCondition.includes('雨')) return <CloudRain className="w-16 h-16 text-blue-400" />;
    if (lowerCondition.includes('雪')) return <CloudSnow className="w-16 h-16 text-blue-200" />;
    if (lowerCondition.includes('阴')) return <Cloud className="w-16 h-16 text-content-tertiary" />;
    return <Cloud className="w-16 h-16 text-content-tertiary" />;
  };

  const getAQIColor = (level: number) => {
    switch (level) {
      case 1: return 'text-green-600 dark:text-green-400';
      case 2: return 'text-yellow-600 dark:text-yellow-400';
      case 3: return 'text-orange-600 dark:text-orange-400';
      case 4: return 'text-red-600 dark:text-red-400';
      case 5: return 'text-purple-600 dark:text-purple-400';
      default: return 'text-content-secondary';
    }
  };

  const getAQIBgColor = (level: number) => {
    switch (level) {
      case 1: return 'bg-toast-success-bg';
      case 2: return 'bg-yellow-100 dark:bg-yellow-900/30';
      case 3: return 'bg-orange-100 dark:bg-orange-900/30';
      case 4: return 'bg-toast-error-bg';
      case 5: return 'bg-purple-100 dark:bg-purple-900/30';
      default: return 'bg-surface-secondary';
    }
  };

  const getAQILevelText = (level: number) => {
    switch (level) {
      case 1: return '优';
      case 2: return '良';
      case 3: return '轻度污染';
      case 4: return '中度污染';
      case 5: return '重度污染';
      default: return '未知';
    }
  };

  const getLifeIndexLevelColor = (level: string) => {
    const levelMap: Record<string, string> = {
      '炎热': 'bg-toast-error-bg text-toast-error-text',
      '易发': 'bg-toast-error-bg text-toast-error-text',
      '不宜': 'bg-toast-error-bg text-toast-error-text',
      '较差': 'bg-toast-error-bg text-toast-error-text',
      '较不舒适': 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600 dark:text-yellow-400',
      '较不宜': 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600 dark:text-yellow-400',
      '一般': 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600 dark:text-yellow-400',
      '部分时间开启': 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600 dark:text-yellow-400',
      '良': 'bg-toast-success-bg text-toast-success-text',
      '少发': 'bg-toast-success-bg text-toast-success-text',
      '无': 'bg-toast-success-bg text-toast-success-text',
      '不需要': 'bg-toast-success-bg text-toast-success-text',
      '弱': 'bg-toast-success-bg text-toast-success-text',
      '最弱': 'bg-toast-success-bg text-toast-success-text',
      '防脱水': 'bg-toast-info-bg text-toast-info-text',
    };
    return levelMap[level] || 'bg-surface-secondary text-content-secondary';
  };

  const getAlertLevelStyle = (level: string) => {
    const levelMap: Record<string, string> = {
      '蓝色': 'bg-toast-info-bg border-blue-500 text-toast-info-text',
      '黄色': 'bg-yellow-50 dark:bg-yellow-900/30 border-yellow-500 text-yellow-700 dark:text-yellow-200',
      '橙色': 'bg-orange-50 dark:bg-orange-900/30 border-orange-500 text-orange-700 dark:text-orange-200',
      '红色': 'bg-toast-error-bg border-red-500 text-toast-error-text',
    };
    return levelMap[level] || 'bg-surface-secondary-50 border-gray-500 text-content-secondary';
  };

  const getAlertDetailColor = (level: string) => {
    const levelMap: Record<string, string> = {
      '蓝色': 'text-blue-600 dark:text-blue-300',
      '黄色': 'text-yellow-700 dark:text-yellow-300',
      '橙色': 'text-orange-700 dark:text-orange-300',
      '红色': 'text-red-700 dark:text-red-300',
    };
    return levelMap[level] || 'text-content-secondary';
  };

  const getLifeIndexBadgeColor = (level: string) => {
    const levelMap: Record<string, string> = {
      '炎热': 'bg-red-500 dark:bg-red-600 text-white',
      '易发': 'bg-red-500 dark:bg-red-600 text-white',
      '不宜': 'bg-red-500 dark:bg-red-600 text-white',
      '较差': 'bg-red-500 dark:bg-red-600 text-white',
      '较不舒适': 'bg-orange-500 dark:bg-orange-600 text-white',
      '较不宜': 'bg-orange-500 dark:bg-orange-600 text-white',
      '一般': 'bg-orange-500 dark:bg-orange-600 text-white',
      '部分时间开启': 'bg-yellow-500 dark:bg-yellow-600 text-white',
      '良': 'bg-green-500 dark:bg-green-600 text-white',
      '少发': 'bg-green-500 dark:bg-green-600 text-white',
      '无': 'bg-green-500 dark:bg-green-600 text-white',
      '不需要': 'bg-green-500 dark:bg-green-600 text-white',
      '弱': 'bg-green-500 dark:bg-green-600 text-white',
      '最弱': 'bg-green-500 dark:bg-green-600 text-white',
      '防脱水': 'bg-blue-500 dark:bg-blue-600 text-white',
    };
    return levelMap[level] || 'bg-gray-500 dark:bg-menu-hover text-white';
  };

  const getLifeIndexBadgeText = (level: string) => {
    const levelMap: Record<string, string> = {
      '炎热': '热',
      '易发': '易发',
      '不宜': '不宜',
      '较差': '差',
      '较不舒适': '较不适',
      '较不宜': '较不宜',
      '一般': '一般',
      '部分时间开启': '部分',
      '良': '良',
      '少发': '少发',
      '无': '无',
      '不需要': '无需',
      '弱': '弱',
      '最弱': '最弱',
      '防脱水': '防脱水',
    };
    return levelMap[level] || level;
  };

  if (locQuery.isPending || loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (isLocationBlocked || error || !weatherData) {
    return (
      <div className="overflow-y-auto max-h-[calc(100vh-80px)] scrollbar-hide">
        <div className="bg-surface rounded-lg shadow-md overflow-hidden">
          <div className="bg-surface-secondary-50 px-6 py-10 text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-surface flex items-center justify-center">
              <Cloud className="w-7 h-7 text-content-tertiary" />
            </div>
            <h3 className="text-base font-semibold text-content-primary mb-1.5">
              {isLocationBlocked ? '暂时无法自动获取位置' : '天气暂时没能加载出来'}
            </h3>
            <p className="text-xs text-content-secondary leading-relaxed max-w-sm mx-auto">
              {isLocationBlocked
                ? '当前网络暂不支持自动定位，直接搜索城市就能查看天气，也可以在设置中手动指定城市。'
                : '可能是网络波动或天气服务繁忙，稍后重试就好；也可以直接搜索其它城市查看。'}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={handleRetry}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-button-text bg-primary hover:bg-primary-hover rounded-md transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {isLocationBlocked ? '重新定位' : '重新加载'}
              </button>
              <button
                onClick={() => navigate('/settings')}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-content-secondary bg-surface hover:bg-menu-hover rounded-md transition-colors"
              >
                <MapPin className="w-3.5 h-3.5" />
                手动设置城市
              </button>
            </div>

            <div className="mt-6 pt-5 border-t border-content flex flex-wrap items-center justify-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-content-tertiary" />
                <input
                  type="text"
                  value={searchCity}
                  onChange={(e) => setSearchCity(e.target.value)}
                  onKeyDown={handleKeyPress}
                  placeholder="输入城市名，如 南京"
                  className="pl-8 pr-3 py-1.5 text-xs border border-content bg-surface rounded-md text-content-primary placeholder:text-content-tertiary w-48"
                />
              </div>
              <button
                onClick={handleSearchCity}
                className="px-3 py-1.5 text-xs font-medium text-button-text bg-primary hover:bg-primary-hover rounded-md transition-colors"
              >
                查询天气
              </button>
            </div>
            <p className="mt-2.5 text-[11px] text-content-tertiary">支持国内城市，输入「南京」或「南京市」都可以</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-y-auto max-h-[calc(100vh-80px)] scrollbar-hide">
      <div className="bg-surface rounded-lg shadow-md overflow-hidden">
        <div className="bg-gradient-to-br from-blue-600 to-blue-700 p-4 text-white">
          <div className="flex items-center justify-between mb-3">
            <button
              onClick={handleLocationClick}
              className="flex items-center gap-2 hover:bg-white/10 rounded-md px-1 py-0.5 transition-colors"
              title="点击进入设置页面修改城市"
            >
              <MapPin className="w-4 h-4 opacity-80" />
              <span className="text-sm opacity-80">{weatherData.location?.city || city}</span>
            </button>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 opacity-60" />
                <input
                  type="text"
                  value={searchCity}
                  onChange={(e) => setSearchCity(e.target.value)}
                  onKeyPress={handleKeyPress}
                  placeholder="搜索城市"
                  className="pl-7 pr-2 py-1.5 text-xs bg-white/20 border border-white/30 rounded-md placeholder:text-white/50 w-28"
                />
              </div>
              <span className="text-xs opacity-70">{weatherData.weather?.updated || '-'}</span>
              <button
                onClick={fetchWeather}
                disabled={loading}
                className="p-1 hover:bg-white/20 rounded transition-colors disabled:opacity-50"
                title="刷新天气"
              >
                {loading ? <LoadingSpinner size="xs" /> : <RefreshCw className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          
          <div className="flex flex-col md:flex-row gap-4">
            <div className="w-full md:w-1/4">
              <div className="flex items-center gap-3">
                <div className="text-center">
                  {getLargeWeatherIcon(weatherData.weather?.condition || '')}
                  <p className="text-sm font-medium mt-1">{weatherData.weather?.condition || '未知'}</p>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-bold">{weatherData.weather?.temperature ?? '--'}</span>
                    <span className="text-base opacity-80">°C</span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-xs opacity-70">
                      {weatherData.weather?.wind_direction ?? '--'} {weatherData.weather?.wind_power ?? ''}级
                    </span>
                    <span className="text-xs opacity-70">|</span>
                    <span className="text-xs opacity-70">湿度 {weatherData.weather?.humidity ?? '--'}%</span>
                  </div>
                  {weatherData.air_quality && (
                    <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs mt-1 ${getAQIBgColor(weatherData.air_quality.level)} ${getAQIColor(weatherData.air_quality.level)}`}>
                      <Gauge className="w-3 h-3" />
                      <span>{getAQILevelText(weatherData.air_quality.level)}</span>
                      <span className="opacity-70">AQI {weatherData.air_quality.aqi}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
            
            {weatherData.life_indices && weatherData.life_indices.length > 0 && (
              <div className="w-full md:flex-1 md:flex md:flex-col md:justify-end">
                <h3 className="text-xs font-semibold opacity-80 mb-1">生活指数</h3>
                <div className="flex flex-wrap gap-1">
                  {weatherData.life_indices.map((index, idx) => (
                    <div
                      key={idx}
                      className={`px-1.5 py-0.5 rounded text-xs-plus whitespace-nowrap cursor-help transition-transform hover:scale-105 ${getLifeIndexLevelColor(index.level)}`}
                      title={index.description}
                    >
                      <span className="font-medium">{index.name}</span>
                      <span className={`ml-1 px-1 py-0.25 rounded-full text-3xs font-semibold ${getLifeIndexBadgeColor(index.level)}`}>
                        {getLifeIndexBadgeText(index.level)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="p-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            <div className="bg-surface-secondary-50 rounded-lg p-3 text-center">
              <Droplets className="w-5 h-5 text-blue-500 mx-auto mb-1.5" />
              <p className="text-xs text-content-secondary">湿度</p>
              <p className="text-sm font-semibold text-content-primary">{weatherData.weather?.humidity ?? '--'}%</p>
            </div>
            <div className="bg-surface-secondary-50 rounded-lg p-3 text-center">
              <Wind className="w-5 h-5 text-blue-500 mx-auto mb-1.5" />
              <p className="text-xs text-content-secondary">风速</p>
              <p className="text-sm font-semibold text-content-primary">{weatherData.weather?.wind_power ?? '--'}级</p>
            </div>
            <div className="bg-surface-secondary-50 rounded-lg p-3 text-center">
              <Gauge className="w-5 h-5 text-blue-500 mx-auto mb-1.5" />
              <p className="text-xs text-content-secondary">气压</p>
              <p className="text-sm font-semibold text-content-primary">{weatherData.weather?.pressure ?? '--'}hPa</p>
            </div>
            <div className="bg-surface-secondary-50 rounded-lg p-3 text-center">
              <CloudRain className="w-5 h-5 text-blue-500 mx-auto mb-1.5" />
              <p className="text-xs text-content-secondary">降水</p>
              <p className="text-sm font-semibold text-content-primary">{weatherData.weather?.precipitation ?? '--'}mm</p>
            </div>
            {weatherData.sunrise && (
              <div className="bg-surface-secondary-50 rounded-lg p-3 text-center">
                <div className="flex items-center justify-center gap-1 mb-1.5">
                  <Sun className="w-5 h-5 text-orange-500" />
                  <Clock className="w-5 h-5 text-indigo-500" />
                </div>
                <p className="text-xs text-content-secondary">日出/日落</p>
                <p className="text-sm font-semibold text-content-primary">
                  {weatherData.sunrise.sunrise_desc}/{weatherData.sunrise.sunset_desc}
                </p>
              </div>
            )}
          </div>
        </div>

        {hourlyForecast.length > 0 && (
          <div className="p-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-content-primary">24小时预报</h3>
              <span className="text-xs text-content-secondary">每小时更新</span>
            </div>
            <div className="overflow-x-auto hourly-scroll-container scrollbar-visible">
              <div className="flex gap-1.5" style={{ width: 'fit-content' }}>
                {hourlyForecast.map((hour, index) => (
                  <div key={index} className="flex-shrink-0 w-14 flex flex-col items-center py-2 px-2 bg-surface-secondary-50 rounded-lg">
                    <span className="text-xs text-content-secondary mb-1">{formatHour(hour.datetime)}</span>
                    <div className="mb-1.5">{getWeatherIcon(hour.condition || '')}</div>
                    <span className="text-xs font-semibold text-content-primary">{hour.temperature}°</span>
                    <span className="text-xs text-content-secondary mt-0.5">{hour.wind_direction} {hour.wind_power}级</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {dailyForecast.length > 0 && (
          <div className="p-3">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-content-primary">7天预报</h3>
              <span className="text-xs text-content-secondary">每日更新</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {dailyForecast.map((day, index) => (
                <div key={index} className="bg-surface-secondary-50 rounded-lg p-3 text-center">
                  <p className="text-sm font-semibold text-content-primary mb-0.5">{getDayName(day.date, { includeAfterTomorrow: false })}</p>
                  <p className="text-xs text-content-secondary mb-2">{formatShortDate(new Date(day.date))}</p>
                  <div className="flex items-center justify-center gap-1 mb-2">
                    {getWeatherIcon(day.day_condition || '')}
                    <span className="text-xs text-content-secondary">{day.day_condition}</span>
                  </div>
                  <div className="flex items-center justify-center gap-1 mb-2">
                    <span className="text-sm font-semibold text-content-primary">{day.max_temperature}°</span>
                    <span className="text-content-secondary">/</span>
                    <span className="text-sm text-content-secondary">{day.min_temperature}°</span>
                  </div>
                  <div className="text-xs text-content-secondary">
                    {day.day_wind_direction} {day.day_wind_power}级
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {weatherData.alerts && weatherData.alerts.length > 0 && (
          <div className="p-3">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-content-primary">天气预警</h3>
            </div>
            {weatherData.alerts.map((alert, idx) => (
              <div key={idx} className={`p-3 rounded-lg border-l-4 ${getAlertLevelStyle(alert.level)}`}>
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  <div>
                    <span className="font-semibold text-sm">{alert.type}</span>
                    <span className="text-xs ml-2">{alert.level}预警</span>
                  </div>
                </div>
                <p className={`text-xs leading-relaxed ${getAlertDetailColor(alert.level)}`}>{alert.detail}</p>
                <p className={`text-xs mt-2 ${getAlertDetailColor(alert.level)} opacity-70`}>{alert.updated}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default WeatherPage;