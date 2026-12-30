import React, { useEffect, useMemo } from 'react';

export type SnowVariant = 'snowmirror' | 'storm' | 'bloom' | 'jiangnan';

/** 雪镜 / 风暴 / 繁花 / 江南共用同一份 snow-and-icicles v0.6.8 资产，按主题分流配置，避免重复资源与控制器 */
const SNOW_OPTIONS: Record<SnowVariant, SnowOptions> = {
  snowmirror: {
    preset: 'gentle',
    density: 0.9,
    maxFlakes: 260,
    wind: 0.25,
    mist: 0.6,
    fog: 0.3,
    /* 序章：标题「雪境」+ 搜索框 / 引擎胶囊 / 主按钮积雪与除雪互动；其余章节仅外容器 .lf-card 积雪与冰锥。
       眉标 / 拉丁副标 / 导语 / 资讯条目等文字组件不进入选择器，保证清晰可读 */
    pile: true,
    pileSelector: '.lf-hero__title, .lf-search-wrap, .lf-search-pill, .lf-hero .lf-actions .lf-btn, .lf-card',
    warmup: 25,
    maxPileHeight: 28,
    pileRate: 1.5,
    icicles: true,
    ground: false,
    footprints: false,
    snowmen: false,
    rollSnowman: false,
    glass: 'none',
    windowSnow: 0,
    windowHits: 0,
    dblclickThrow: false,
    sound: false,
    toggle: false,
    interactive: true,
    hoverDig: true,
    clickShake: true,
    digRadius: 18,
    /* 雪在内容之上、隐藏导航之下，且不浮到星图 dialog 之上 */
    zIndex: 5,
    topLayer: false,
    respectReducedMotion: true,
  },
  storm: {
    /* doc/资料/风暴/index.html §8：暴雨、狂风阵风、湿玻璃；闪电由风暴舞台统一调度 */
    preset: 'storm',
    weather: 'rain',
    glass: 'wet',
    density: 1.5,
    maxFlakes: 700,
    wind: 2.0,
    gustStrength: 1.4,
    gustFrequency: 1.6,
    fog: 0.55,
    mist: 0,
    lightning: 0,
    pile: false,
    icicles: false,
    ground: false,
    footprints: false,
    snowmen: false,
    rollSnowman: false,
    frost: false,
    windowSnow: 2.4,
    windowHits: 0,
    dblclickThrow: false,
    snowballs: false,
    sound: false,
    toggle: false,
    interactive: false,
    /* 雨幕在内容之上、隐藏导航之下，且不浮到 dialog 之上 */
    zIndex: 5,
    topLayer: false,
    respectReducedMotion: true,
  },
  bloom: {
    /* doc/资料/繁花/index.html §8：preset:'petals' 默认 density:0，须显式提高密度并关闭雪景默认项 */
    preset: 'petals',
    density: 1.35,
    maxFlakes: 360,
    wind: 0.55,
    gusts: true,
    gustStrength: 0.9,
    gustFrequency: 0.9,
    fallSpeed: 0.85,
    sizeScale: 1.7,
    /* 花瓣吸附到序章拉丁副标 / 导语 / 按钮与章节卡片，鼠标滑过吹走、点击震落 */
    pile: true,
    pileSelector: '.lf-hero__latin, .lf-hero__tagline, .lf-hero .lf-actions .lf-btn, .lf-card',
    warmup: 0,
    maxPileHeight: 14,
    pileRate: 0.9,
    icicles: false,
    ground: false,
    footprints: false,
    snowmen: false,
    rollSnowman: false,
    frost: false,
    glass: 'none',
    mist: 0,
    fog: 0,
    windowSnow: 0,
    windowHits: 0,
    dblclickThrow: false,
    snowballs: false,
    sound: false,
    toggle: false,
    interactive: true,
    hoverDig: true,
    clickShake: true,
    digRadius: 18,
    zIndex: 5,
    topLayer: false,
    respectReducedMotion: true,
  },
  jiangnan: {
    /* doc/资料/江南/index.html §10：preset:'rain' 细雨斜落 + 屏幕玻璃凝水珠 + 卡片/按钮檐口滴水 */
    preset: 'rain',
    density: 1.45,
    maxFlakes: 820,
    wind: 0.48,
    gusts: true,
    gustStrength: 0.62,
    gustFrequency: 0.7,
    fallSpeed: 1.05,
    sizeScale: 0.95,
    pile: true,
    pileSelector: '.lf-card, .lf-hero .lf-btn',
    warmup: 0,
    icicles: false,
    ground: false,
    footprints: false,
    snowmen: false,
    rollSnowman: false,
    frost: false,
    glass: 'wet',
    windowSnow: 1.4,
    fog: 0.28,
    sound: false,
    toggle: false,
    interactive: true,
    hoverDig: true,
    clickShake: false,
    digRadius: 18,
    /* 细雨在内容之上、隐藏导航之下，且不浮到 dialog 之上 */
    zIndex: 5,
    topLayer: false,
    respectReducedMotion: true,
  },
};

interface SnowfallControllerProps {
  /** 默认雪镜；风暴 / 繁花 / 江南传入对应 variant 复用同一动态导入与生命周期 */
  variant?: SnowVariant;
  /** 粒子密度倍率：手机端传 0.5 降低 GPU / DOM 开销，Web 端保持默认 1 */
  densityScale?: number;
}

/** 雪镜 / 风暴 / 繁花 / 江南飘雪、暴雨、飞瓣与细雨生命周期：卸载时 destroy 清理全部 DOM 与监听 */
const SnowfallController: React.FC<SnowfallControllerProps> = ({ variant = 'snowmirror', densityScale = 1 }) => {
  const options = useMemo(() => {
    const base = SNOW_OPTIONS[variant];
    if (densityScale === 1) return base;
    return {
      ...base,
      density: base.density !== undefined ? base.density * densityScale : undefined,
      maxFlakes: base.maxFlakes !== undefined ? Math.round(base.maxFlakes * densityScale) : undefined,
    };
  }, [variant, densityScale]);

  useEffect(() => {
    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let cancelled = false;
    let started = false;
    let heroObserver: IntersectionObserver | null = null;

    const setIcicles = (enabled: boolean) => {
      window.Snow?.set?.({ icicles: enabled });
    };

    const watchHero = () => {
      heroObserver?.disconnect();
      const hero = document.querySelector('.lf-hero');
      if (!hero || typeof IntersectionObserver === 'undefined') return;
      heroObserver = new IntersectionObserver((entries) => {
        /* 序章可见时关闭冰锥（文字组件与搜索/按钮只积雪），滚离序章后仅外容器 .lf-card 出现冰锥 */
        setIcicles(!entries[0]?.isIntersecting);
      }, { threshold: 0.05 });
      heroObserver.observe(hero);
    };

    const onReady = () => {
      started = true;
      if (variant === 'snowmirror') {
        setIcicles(false);
        watchHero();
      }
    };

    const startOrStop = () => {
      if (cancelled) return;
      window.Snow?.destroy();
      heroObserver?.disconnect();
      heroObserver = null;
      started = false;
      if (reducedMQ.matches) return;
      /* 按需动态导入，仅雪镜 / 风暴 / 繁花 / 江南主题加载，避免拖累默认萤森首屏；兼容 UMD 挂到 window 或走 ESM default */
      if (window.Snow) {
        window.Snow.start(options);
        onReady();
        return;
      }
      void import('../../../assets/snow/snow.min.js').then((mod) => {
        if (cancelled || reducedMQ.matches) return;
        const runtime = (window.Snow ?? mod.default) as SnowController | undefined;
        if (!runtime) return;
        window.Snow = runtime;
        runtime.start(options);
        onReady();
      });
    };

    /* SPA 下 window.load 早已触发，直接在 effect 中启动 */
    startOrStop();
    reducedMQ.addEventListener?.('change', startOrStop);

    return () => {
      cancelled = true;
      heroObserver?.disconnect();
      reducedMQ.removeEventListener?.('change', startOrStop);
      if (started) window.Snow?.destroy();
    };
  }, [options, variant]);

  return null;
};

export default SnowfallController;
