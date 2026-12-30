import React from 'react';
import { SceneLoader } from '../web/ThemeToggleButton';

interface NewsSectionProps {
  title: string;
  loading: boolean;
  hasMore: boolean;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

/** Web / 手机端共用的资讯分栏：统一加载灵光与展开/收起交互 */
const NewsSection: React.FC<NewsSectionProps> = ({ title, loading, hasMore, expanded, onToggle, children }) => (
  <section className="lf-news-section">
    <div className="lf-news-section__head">
      <h3>{title}</h3>
      {hasMore && (
        <button type="button" className="lf-news-section__toggle" onClick={onToggle}>
          {expanded ? '收起' : '更多'}
        </button>
      )}
    </div>
    {loading ? <SceneLoader size="sm" /> : children}
  </section>
);

export default NewsSection;
