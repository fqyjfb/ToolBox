import { useSensor, useSensors, PointerSensor, KeyboardSensor, type KeyboardCoordinateGetter } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

/**
 * 过阻尼弹簧曲线（ζ≈1.05）：单调收敛、无回弹。
 * dnd-kit 的 transition 由库写入行内样式，无法读取 CSS 变量，因此在此处保留字面量；
 * 必须与 src/styles/theme.css 的 --ease-spring-overdamped 完全一致。
 */
export const SPRING_OVERDAMPED_EASING =
  'linear(0, 0.089, 0.257, 0.429, 0.575, 0.691, 0.778, 0.842, 0.889, 0.922, 0.945, 0.962, 0.973, 0.981, 0.987, 0.991, 0.994, 0.996, 0.997, 0.998, 1)';

/** 排序让位 / 松手落位统一时长（与 theme.css 的 --duration-sort 一致） */
export const SORT_TRANSITION = {
  duration: 180,
  easing: SPRING_OVERDAMPED_EASING,
};

/**
 * 统一的拖拽传感器。
 *
 * @param coordinateGetter 键盘拖拽的坐标换算：默认走 sortable 的「下一个投放目标」，
 *   适用于线性排序（侧边栏 / 分类条等）；传 `false` 关闭键盘拖拽。
 *   自由网格布局（首页）传自定义的按格步长版本。
 */
export const useDndSensors = (coordinateGetter?: KeyboardCoordinateGetter | false) => {
  return useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, coordinateGetter === false
      ? undefined
      : { coordinateGetter: coordinateGetter ?? sortableKeyboardCoordinates })
  );
};
