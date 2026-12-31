import React, { useEffect } from 'react';
import ForestStage from './stages/ForestStage';
import SnowStage from './stages/SnowStage';
import DaybreakStage from './stages/DaybreakStage';
import SeawatchStage from './stages/SeawatchStage';
import VoyageStage from './stages/VoyageStage';
import StormStage from './stages/StormStage';
import BloomStage from './stages/BloomStage';
import JiangnanStage from './stages/JiangnanStage';
import { FireflySwarmLayer } from './FireflyIcons';
import SnowfallController from './SnowfallController';
import SnowHeroLetters from './SnowHeroLetters';
import { attachPointerParallax } from './stageUtils';
import type { WebHomeTheme } from './webHomeTheme';

/* 与风暴一致的鼠标跟随：萤森 / 雪境 / 晨曦 / 听海 / 遨游共用同一套视差驱动 */
const POINTER_PARALLAX_STAGE: Partial<Record<WebHomeTheme, string>> = {
  lumina: '.lf-stage',
  snowmirror: '.ls-stage',
  daybreak: '.ld-stage',
  seawatch: '.sw-stage',
  voyage: '.vy-stage',
};

interface SceneStageProps {
  theme: WebHomeTheme;
  onActiveChapterChange?: (chapter: number) => void;
  /** 手机端下调粒子与画布密度以减轻移动端渲染负担，Web 端保持默认 1 */
  densityScale?: number;
  /** 桌面端背景层模式：由 DesktopSceneBackdrop 传入，Web / 手机端不传 */
  ambient?: boolean;
  /** 桌面端背景层容器：由 DesktopSceneBackdrop / MobileSceneBackdrop 传入，Web 端不传 */
  container?: HTMLElement | null;
  /** 手机端隔离宿主模式：粒子限制在背景层内，且禁用鼠标视差 */
  mobile?: boolean;
}

/** Web 首页、手机端与桌面背景共用的八套场景舞台与粒子层：同一时刻只挂载一套，切换时完整清理 */
const SceneStage: React.FC<SceneStageProps> = React.memo(({
  theme,
  onActiveChapterChange,
  densityScale = 1,
  ambient = false,
  container = null,
  mobile = false,
}) => {
  useEffect(() => {
    if (mobile) return;
    const selector = POINTER_PARALLAX_STAGE[theme];
    if (!selector) return;
    return attachPointerParallax(document.querySelector<HTMLElement>(selector));
  }, [theme, mobile]);

  return (
  <>
    {theme === 'lumina' ? (
      <>
        <ForestStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} />
        <FireflySwarmLayer densityScale={densityScale} />
      </>
    ) : theme === 'snowmirror' ? (
      <>
        <SnowStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} />
        <SnowfallController densityScale={densityScale} ambient={ambient} container={container} mobile={mobile} />
        {!ambient && !mobile && <SnowHeroLetters densityScale={densityScale} />}
      </>
    ) : theme === 'daybreak' ? (
      <DaybreakStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} />
    ) : theme === 'seawatch' ? (
      <SeawatchStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} />
    ) : theme === 'storm' ? (
      <>
        <StormStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} />
        <SnowfallController variant="storm" densityScale={densityScale} ambient={ambient} container={container} mobile={mobile} />
      </>
    ) : theme === 'bloom' ? (
      <>
        <BloomStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} />
        <SnowfallController variant="bloom" densityScale={densityScale} ambient={ambient} container={container} mobile={mobile} />
      </>
    ) : theme === 'jiangnan' ? (
      <>
        <JiangnanStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} ambient={ambient} mobile={mobile} />
        <SnowfallController variant="jiangnan" densityScale={densityScale} ambient={ambient} container={container} mobile={mobile} />
      </>
    ) : (
      <VoyageStage onActiveChapterChange={onActiveChapterChange} densityScale={densityScale} />
    )}
  </>
  );
});

SceneStage.displayName = 'SceneStage';

export default SceneStage;
