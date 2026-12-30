import React from 'react';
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
import type { WebHomeTheme } from './webHomeTheme';

interface SceneStageProps {
  theme: WebHomeTheme;
  onActiveChapterChange?: (chapter: number) => void;
  /** 手机端下调粒子密度以减轻移动端渲染负担，Web 端保持默认 1 */
  densityScale?: number;
}

/** Web 首页与手机端共用的八套场景舞台与粒子层：同一时刻只挂载一套，切换时完整清理 */
const SceneStage: React.FC<SceneStageProps> = ({ theme, onActiveChapterChange, densityScale = 1 }) => (
  <>
    {theme === 'lumina' ? (
      <>
        <ForestStage onActiveChapterChange={onActiveChapterChange} />
        <FireflySwarmLayer />
      </>
    ) : theme === 'snowmirror' ? (
      <>
        <SnowStage onActiveChapterChange={onActiveChapterChange} />
        <SnowfallController densityScale={densityScale} />
      </>
    ) : theme === 'daybreak' ? (
      <DaybreakStage onActiveChapterChange={onActiveChapterChange} />
    ) : theme === 'seawatch' ? (
      <SeawatchStage onActiveChapterChange={onActiveChapterChange} />
    ) : theme === 'storm' ? (
      <>
        <StormStage onActiveChapterChange={onActiveChapterChange} />
        <SnowfallController variant="storm" densityScale={densityScale} />
      </>
    ) : theme === 'bloom' ? (
      <>
        <BloomStage onActiveChapterChange={onActiveChapterChange} />
        <SnowfallController variant="bloom" densityScale={densityScale} />
      </>
    ) : theme === 'jiangnan' ? (
      <>
        <JiangnanStage onActiveChapterChange={onActiveChapterChange} />
        <SnowfallController variant="jiangnan" densityScale={densityScale} />
      </>
    ) : (
      <VoyageStage onActiveChapterChange={onActiveChapterChange} />
    )}
  </>
);

export default SceneStage;
