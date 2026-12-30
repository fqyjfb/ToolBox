import React, { useState, useEffect, useCallback, useLayoutEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { hotNewsApi } from '../../services/hotNews';
import { loadHomeTools, type HomeToolItem } from '../../utils/homeTools';
import type { ItNewsItem, AiNewsItem, TodayInHistoryItem } from '../../types/hotNews';
import KubaiIcon from '../../components/ui/KubaiIcon';
import { TOOL_KUBAI_MAP, FALLBACK_ICON } from '../../utils/kubaiIconMap';
import FavoritesBar from '../../components/home/shared/FavoritesBar';
import RevealSection from '../../components/home/shared/RevealSection';
import { scrollToChapter } from '../../components/home/shared/scrollToChapter';
import NewsSection from '../../components/home/shared/NewsSection';
import { useHomeFavorites } from '../../hooks/useHomeFavorites';
import { DISPLAY_LIMITS } from '../../constants/timers';
import { HERO_COPY, CHAPTER_COPY, SEARCH_ENGINES } from '../../constants/sceneCopy';
import { useSceneTheme } from '../../components/home/web/webHomeTheme';
import { HeroTitleFireflies, HeroTitleButterflies } from '../../components/home/web/FireflyIcons';
import './MobileHome.css';

/** kubai-icons 引擎仅接受 #RRGGBB，从当前场景主题的 --lf-spirit 读取，避免复制 8 份色值 */
const useSceneIconColor = (sceneTheme: string): string => {
  const [color, setColor] = useState('#7ff0c4');
  useLayoutEffect(() => {
    const shell = document.querySelector('.mobile-shell');
    const raw = shell ? getComputedStyle(shell).getPropertyValue('--lf-spirit').trim() : '';
    setColor(/^#[0-9a-f]{6}$/i.test(raw) ? raw : '#7ff0c4');
  }, [sceneTheme]);
  return color;
};

const MobileHome: React.FC = () => {
  const navigate = useNavigate();
  const [sceneTheme] = useSceneTheme();
  const iconColor = useSceneIconColor(sceneTheme);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchType, setActiveSearchType] = useState<string>(SEARCH_ENGINES[0].id);
  const [homeTools] = useState(() => loadHomeTools());
  const { favorites, handleFavoritesReorder } = useHomeFavorites();

  const [sixtySecondsData, setSixtySecondsData] = useState<string[] | null>(null);
  const [itNewsData, setItNewsData] = useState<ItNewsItem[] | null>(null);
  const [aiNewsData, setAiNewsData] = useState<AiNewsItem[] | null>(null);
  const [todayInHistoryData, setTodayInHistoryData] = useState<TodayInHistoryItem[] | null>(null);
  const [newsLoading, setNewsLoading] = useState(true);
  const [expandedNews, setExpandedNews] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const [sixty, it, ai, history] = await Promise.all([
        hotNewsApi.getSixtySecondsData({ signal: controller.signal }).catch(() => null),
        hotNewsApi.getItNews({ signal: controller.signal }).catch(() => null),
        hotNewsApi.getAiNews({ signal: controller.signal }).catch(() => null),
        hotNewsApi.getTodayInHistory({ signal: controller.signal }).catch(() => null),
      ]);
      if (controller.signal.aborted) return;
      setSixtySecondsData(sixty?.data.news ?? null);
      setItNewsData(it?.data ?? null);
      setAiNewsData(ai?.data.news ?? null);
      setTodayInHistoryData(history?.data.items ?? null);
      setNewsLoading(false);
    };
    void load();
    return () => controller.abort();
  }, []);

  const performSearch = useCallback(() => {
    const query = searchQuery.trim();
    if (!query) return;
    const currentSearchType = SEARCH_ENGINES.find(type => type.id === activeSearchType);
    if (currentSearchType?.url) {
      window.open(currentSearchType.url.replace('%s%', encodeURIComponent(query)), '_blank');
    }
  }, [searchQuery, activeSearchType]);

  const toggleExpanded = (key: string) => setExpandedNews(prev => (prev === key ? null : key));
  const quickTools: HomeToolItem[] = useMemo(
    () => homeTools.slice(0, DISPLAY_LIMITS.MOBILE_QUICK_TOOLS),
    [homeTools]
  );
  const heroCopy = HERO_COPY[sceneTheme];
  const chapterCopy = CHAPTER_COPY[sceneTheme];

  return (
    <div className="mh-home">
      {/* 序章：与 Web 端共用 .lf-* 入场、标题聚焦与灵光停栖动画 */}
      <section className="lf-chapter lf-hero" aria-labelledby="lf-h-hero">
        <div className="lf-hero__scrim" aria-hidden="true" />
        <RevealSection className="lf-hero__inner">
          <div className="lf-hero__search">
            <div className="lf-search-pills" role="group" aria-label="搜索引擎">
              {SEARCH_ENGINES.map((type) => (
                <button
                  key={type.id}
                  type="button"
                  className={`lf-search-pill${activeSearchType === type.id ? ' lf-search-pill--active' : ''}`}
                  aria-pressed={activeSearchType === type.id}
                  onClick={() => setActiveSearchType(type.id)}
                >
                  {type.name}
                </button>
              ))}
            </div>
            <div className="lf-search-wrap">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') performSearch(); }}
                placeholder={SEARCH_ENGINES.find(t => t.id === activeSearchType)?.placeholder || '搜索...'}
                className="lf-search-input"
                aria-label={`使用${SEARCH_ENGINES.find(t => t.id === activeSearchType)?.name}搜索`}
              />
              <button type="button" className="lf-search-btn" onClick={performSearch} aria-label="搜索">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
                </svg>
              </button>
            </div>
          </div>
          <p className="lf-eyebrow">{heroCopy.eyebrow}</p>
          <div className="lf-hero__title-wrap">
            <h1 className="lf-hero__title" id="lf-h-hero" data-snow-pile>{heroCopy.title}</h1>
          </div>
          <p className="lf-hero__latin">TOOLBOX WEB</p>
          <p className="lf-hero__tagline">{heroCopy.tagline}</p>
          <div className="lf-actions">
            <button type="button" className="lf-btn lf-btn--primary" onClick={() => scrollToChapter(1)}>
              {heroCopy.primary}
            </button>
            <button type="button" className="lf-btn lf-btn--ghost" onClick={() => navigate('/nav')}>
              打开导航
            </button>
          </div>
          <button type="button" className="lf-scroll-hint" onClick={() => scrollToChapter(1)} aria-label="向下滚动到热点资讯">
            <i aria-hidden="true" />向下滚动
          </button>
          {sceneTheme === 'lumina' && <HeroTitleFireflies />}
          {sceneTheme === 'bloom' && <HeroTitleButterflies />}
        </RevealSection>
      </section>

      {/* 第一章：热点资讯 */}
      <section className="lf-chapter lf-chapter--news" aria-labelledby="lf-h-1">
        <RevealSection>
          <article className="lf-card lf-card--news">
              <p className="lf-eyebrow">第一章 · Chapter I</p>
              <h2 id="lf-h-1">{chapterCopy.news.title}</h2>
              <p className="lf-lead">{chapterCopy.news.lead}</p>
              <div className="lf-news-grid">
                <NewsSection
                  title="60 秒速览"
                  loading={newsLoading}
                  theme={sceneTheme}
                  hasMore={(sixtySecondsData?.length ?? 0) > DISPLAY_LIMITS.MOBILE_SIXTY_SECONDS_NEWS}
                  expanded={expandedNews === 'sixtySeconds'}
                  onToggle={() => toggleExpanded('sixtySeconds')}
                >
                  {sixtySecondsData?.length ? (
                    <ol className="lf-news-list">
                      {(expandedNews === 'sixtySeconds' ? sixtySecondsData : sixtySecondsData.slice(0, DISPLAY_LIMITS.MOBILE_SIXTY_SECONDS_NEWS)).map((news, index) => (
                        <li key={index}><span className="lf-news-index">{index + 1}</span><span>{news}</span></li>
                      ))}
                    </ol>
                  ) : <p className="lf-empty">暂无数据</p>}
                </NewsSection>

                <NewsSection
                  title="科技资讯"
                  loading={newsLoading}
                  theme={sceneTheme}
                  hasMore={(itNewsData?.length ?? 0) > DISPLAY_LIMITS.MOBILE_IT_NEWS}
                  expanded={expandedNews === 'itNews'}
                  onToggle={() => toggleExpanded('itNews')}
                >
                  {itNewsData?.length ? (
                    <div className="lf-quotes">
                      {(expandedNews === 'itNews' ? itNewsData : itNewsData.slice(0, DISPLAY_LIMITS.MOBILE_IT_NEWS)).map((news, index) => (
                        <button key={index} type="button" className="lf-quote" onClick={() => window.open(news.link, '_blank')}>
                          <p>{news.title}</p>
                          {news.created && <footer><Clock className="w-3 h-3" />{news.created}</footer>}
                        </button>
                      ))}
                    </div>
                  ) : <p className="lf-empty">暂无数据</p>}
                </NewsSection>

                <NewsSection
                  title="历史今天"
                  loading={newsLoading}
                  theme={sceneTheme}
                  hasMore={(todayInHistoryData?.length ?? 0) > DISPLAY_LIMITS.MOBILE_TODAY_IN_HISTORY}
                  expanded={expandedNews === 'todayInHistory'}
                  onToggle={() => toggleExpanded('todayInHistory')}
                >
                  {todayInHistoryData?.length ? (
                    <ol className="lf-news-list">
                      {(expandedNews === 'todayInHistory' ? todayInHistoryData : todayInHistoryData.slice(0, DISPLAY_LIMITS.MOBILE_TODAY_IN_HISTORY)).map((item, index) => (
                        <li key={index}>
                          <span className="lf-news-index">{index + 1}</span>
                          <button type="button" className="lf-news-link" onClick={() => item.link && window.open(item.link, '_blank')}>
                            <span>{item.year ? `${item.year} · ` : ''}{item.title}</span>
                            {item.description && <small>{item.description}</small>}
                          </button>
                        </li>
                      ))}
                    </ol>
                  ) : <p className="lf-empty">暂无数据</p>}
                </NewsSection>

                <NewsSection
                  title="AI 资讯"
                  loading={newsLoading}
                  theme={sceneTheme}
                  hasMore={(aiNewsData?.length ?? 0) > DISPLAY_LIMITS.AI_NEWS}
                  expanded={expandedNews === 'aiNews'}
                  onToggle={() => toggleExpanded('aiNews')}
                >
                  {aiNewsData?.length ? (
                    <div className="lf-quotes">
                      {(expandedNews === 'aiNews' ? aiNewsData : aiNewsData.slice(0, DISPLAY_LIMITS.AI_NEWS)).map((news, index) => (
                        <button key={index} type="button" className="lf-quote" onClick={() => window.open(news.link, '_blank')}>
                          <p>{news.title}</p>
                          <footer>{news.source}</footer>
                        </button>
                      ))}
                    </div>
                  ) : <p className="lf-empty">暂无数据</p>}
                </NewsSection>
              </div>
          </article>
        </RevealSection>
      </section>

      {/* 第二章：效率工具 */}
      <section className="lf-chapter" aria-labelledby="lf-h-2">
        <RevealSection>
          <article className="lf-card">
            <p className="lf-eyebrow">第二章 · Chapter II</p>
            <h2 id="lf-h-2">{chapterCopy.tools.title}</h2>
            <p className="lf-lead">{chapterCopy.tools.lead}</p>
            <ul className="lf-features">
              {quickTools.map((tool) => (
                <li key={tool.id}>
                  <button type="button" className="lf-feature lf-feature--btn" onClick={() => navigate(tool.path)}>
                    <span className="lf-feature__icon">
                      <KubaiIcon name={TOOL_KUBAI_MAP[tool.id] || FALLBACK_ICON} color={iconColor} size={28} />
                    </span>
                    <h3>{tool.name}</h3>
                  </button>
                </li>
              ))}
            </ul>
          </article>
        </RevealSection>
      </section>

      {/* 第三章：收藏与导航 */}
      <section className="lf-chapter" aria-labelledby="lf-h-3">
        <RevealSection>
          <article className="lf-card">
            <p className="lf-eyebrow">第三章 · Chapter III</p>
            <h2 id="lf-h-3">{chapterCopy.favorites.title}</h2>
            <p className="lf-lead">{chapterCopy.favorites.lead}</p>
            {favorites.length > 0 ? (
              <div className="lf-favorites">
                <FavoritesBar favorites={favorites} onReorder={handleFavoritesReorder} />
              </div>
            ) : (
              <p className="lf-empty lf-empty--bordered">{chapterCopy.favorites.empty}</p>
            )}
          </article>
        </RevealSection>
      </section>

      {/* 终章：探索更多 */}
      <section className="lf-chapter" aria-labelledby="lf-h-4">
        <RevealSection>
          <article className="lf-card lf-cta">
            <p className="lf-eyebrow">终章 · Chapter V</p>
            <h2 id="lf-h-4">{chapterCopy.finale.title}</h2>
            <p className="lf-lead">{chapterCopy.finale.lead}</p>
            <div className="lf-actions">
              <button type="button" className="lf-btn lf-btn--primary" onClick={() => navigate('/tools')}>
                {heroCopy.primary}
              </button>
              <button type="button" className="lf-btn lf-btn--ghost" onClick={() => navigate('/tools')}>
                探索全部工具
              </button>
            </div>
          </article>
        </RevealSection>
      </section>
    </div>
  );
};

export default MobileHome;
