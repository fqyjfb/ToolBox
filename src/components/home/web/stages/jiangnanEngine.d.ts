/** 江南烟雨舞台引擎类型声明：由 doc/资料/江南/index.html 画布逻辑裁剪移植 */
export interface JiangnanStageOptions {
  root: HTMLElement;
  scroller: HTMLElement | null;
  onActiveChapterChange?: (active: number) => void;
}

export function createJiangnanStage(options: JiangnanStageOptions): () => void;
