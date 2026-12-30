import React from 'react';
import { useRevealAnimation } from '../../../hooks/useRevealAnimation';

/** Web / 手机端共用的滚入显现包装层，配合 WebHome.css 的 [data-reveal] 动画 */
const RevealSection: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => {
  const { ref, isVisible } = useRevealAnimation(0.1);
  return (
    <div
      ref={ref as React.RefObject<HTMLDivElement>}
      data-reveal
      className={`${isVisible ? 'is-in' : ''} ${className}`.trim()}
    >
      {children}
    </div>
  );
};

export default RevealSection;
