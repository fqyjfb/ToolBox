/** 繁花花海舞台引擎类型声明：由 doc/资料/繁花/index.html 画布逻辑移植 */
export interface BloomStageOptions {
  root: HTMLElement;
  scroller: HTMLElement | null;
  onActiveChapterChange?: (active: number) => void;
  densityScale?: number;
}

export function createBloomStage(options: BloomStageOptions): () => void;
