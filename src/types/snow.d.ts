/** snow-and-icicles v0.6.8 (MIT) 全局运行时类型声明 */

declare global {
  interface SnowOptions {
    [key: string]: unknown;
    preset?: string;
    density?: number;
    maxFlakes?: number;
    wind?: number;
    mist?: number;
    fog?: number;
    pile?: boolean;
    pileSelector?: string;
    warmup?: number;
    maxPileHeight?: number;
    pileRate?: number;
    icicles?: boolean;
    ground?: boolean;
    footprints?: boolean;
    snowmen?: boolean;
    rollSnowman?: boolean;
    glass?: string;
    windowSnow?: number;
    windowHits?: number;
    dblclickThrow?: boolean;
    sound?: boolean;
    toggle?: boolean;
    interactive?: boolean;
    hoverDig?: boolean;
    clickShake?: boolean;
    digRadius?: number;
    remeasureInterval?: number;
    zIndex?: number;
    topLayer?: boolean;
    respectReducedMotion?: boolean;
  }

  interface SnowController {
    start: (options?: SnowOptions) => void;
    stop: () => void;
    destroy: () => void;
    set?: (options: Partial<SnowOptions>) => void;
    lightning?: (intensity?: number) => void;
    running?: boolean;
  }

  interface Window {
    Snow?: SnowController;
  }
}

export {};
