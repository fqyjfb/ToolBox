/** 江南烟雨舞台引擎类型声明：由 doc/资料/江南/index.html 画布逻辑裁剪移植 */
export interface JiangnanStageOptions {
  root: HTMLElement;
  scroller: HTMLElement | null;
  onActiveChapterChange?: (active: number) => void;
  densityScale?: number;
  /** 桌面端背景层模式：飞燕可停落在首页卡片 / 搜索框顶沿 */
  ambient?: boolean;
  /** 手机端隔离宿主：为 true 时不绘制江南人物叙事 */
  mobile?: boolean;
}

export function createJiangnanStage(options: JiangnanStageOptions): () => void;
