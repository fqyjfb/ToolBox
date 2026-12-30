import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SceneStage from '../../components/home/web/SceneStage';
import ThemeToggleButton, { SnowflakeGlyph, SunspotGlyph, TideGlyph, VoyageGlyph, BloomGlyph, JiangnanGlyph, ThemeGlyph } from '../../components/home/web/ThemeToggleButton';
import { useSceneTheme, type WebHomeTheme } from '../../components/home/web/webHomeTheme';
import { HERO_COPY, CHAPTER_COPY, SEARCH_ENGINES } from '../../constants/sceneCopy';
import { HeroTitleFireflies, HeroTitleButterflies } from '../../components/home/web/FireflyIcons';
import RevealSection from '../../components/home/shared/RevealSection';
import NewsSection from '../../components/home/shared/NewsSection';
import { useWebDrawer } from '../../components/layout/WebDrawer';
import { useAuthStore } from '../../store/AuthStore';
import { useHomeFavorites } from '../../hooks/useHomeFavorites';
import { hotNewsApi } from '../../services/hotNews';
import { loadHomeTools, WEATHER_TOOL_ID } from '../../utils/homeTools';
import { TOOL_KUBAI_MAP, FALLBACK_ICON } from '../../utils/kubaiIconMap';
import KubaiIcon from '../../components/ui/KubaiIcon';
import FavoritesBar from '../../components/home/shared/FavoritesBar';
import { DISPLAY_LIMITS } from '../../constants/timers';
import type { ItNewsItem, TodayInHistoryItem } from '../../types/hotNews';

interface ForestNavNode {
  id: string;
  label: string;
  path: string;
  desc: string;
  lantern?: 'I' | 'II' | 'III' | 'IV' | 'V';
}

/* 唯一导航配置源：萤火灯 I–V 与星图面板共用，顺序即用户指定顺序 */
const FOREST_NAV_NODES: ForestNavNode[] = [
  { id: 'news', label: '热点资讯', path: '/news', desc: '60 秒速览、科技资讯与历史今天', lantern: 'I' },
  { id: 'nav', label: '网址导航', path: '/nav', desc: '常用网站与分类书签', lantern: 'II' },
  { id: 'todo', label: '待办事项', path: '/tools/todo', desc: '把今天要做的事一一安放', lantern: 'III' },
  { id: 'tools', label: '工具库', path: '/tools', desc: '全部在线工具与实用集合', lantern: 'IV' },
  { id: 'downloads', label: '工具下载', path: '/tools/tool-downloads', desc: '获取桌面客户端与资源', lantern: 'V' },
  { id: 'memo', label: '备忘录', path: '/tools/memo', desc: '随时记下闪过的念头' },
];

/* 章节顺序与萤火灯顺序不同，高亮由章节映射决定 */
const CHAPTER_LANTERN: Record<number, string> = {
  0: 'tools',
  1: 'news',
  2: 'todo',
  3: 'nav',
  4: 'downloads',
};

/* 萤火灵光章节导航图标：与 doc/资料/萤火虫/nav-wisp.svg 及 index.html 一致，无描边无边框 */
const LanternIcon: React.FC<{ numeral: string }> = ({ numeral }) => (
  <svg viewBox="0 0 48 72" aria-hidden="true" focusable="false">
    <g className="wisp">
      <circle className="wisp__halo" cx="24" cy="41" r="19" />
      <g className="wisp__dust">
        <circle cx="10" cy="33" r="1.4" />
        <circle cx="38" cy="36" r="1.2" />
        <circle cx="24" cy="62" r="1.3" />
      </g>
      <path className="wisp__body" d="M24 26 C29 33 34 37 34 43 C34 50 29 55 24 55 C19 55 14 50 14 43 C14 37 19 33 24 26 Z" />
      <ellipse className="wisp__inner" cx="24" cy="43" rx="7" ry="10" />
      <text className="wisp__num" x="24" y="47" textAnchor="middle">{numeral}</text>
    </g>
  </svg>
);

const RuneButton: React.FC<{ label: string; path: string; theme: WebHomeTheme; onOpen: (path: string) => void }> = ({ label, path, theme, onOpen }) => (
  <button type="button" className="lf-rune" onClick={() => onOpen(path)} aria-label={`前往${label}`}>
    {theme === 'lumina' ? (
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <path className="lf-rune__stone" d="M10 38 6 20 14 6h16l8 14-4 18z" />
        <path className="lf-rune__glyph" d="M22 12v20M15 18l14 10M29 18 15 28" />
      </svg>
    ) : <ThemeGlyph theme={theme} active />}
    <span className="lf-rune__label">探索</span>
  </button>
);

const WebHome: React.FC = () => {
  const { open: openInDrawer, openLogin, isOverlayOpen } = useWebDrawer();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { favorites, handleFavoritesReorder } = useHomeFavorites();
  const [activeChapter, setActiveChapter] = useState(0);
  const [sceneTheme, selectSceneTheme] = useSceneTheme();
  const [starmapExpanded, setStarmapExpanded] = useState(false);
  const starmapRef = useRef<HTMLDialogElement>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchType, setActiveSearchType] = useState('baidu');
  const [homeTools] = useState(() => loadHomeTools());

  const [sixtySecondsData, setSixtySecondsData] = useState<string[] | null>(null);
  const [itNewsData, setItNewsData] = useState<ItNewsItem[] | null>(null);
  const [todayInHistoryData, setTodayInHistoryData] = useState<TodayInHistoryItem[] | null>(null);
  const [newsLoading, setNewsLoading] = useState(true);
  const [expandedNews, setExpandedNews] = useState<string | null>(null);

  const handleActiveChapter = useCallback((chapter: number) => setActiveChapter(chapter), []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setNewsLoading(true);
    Promise.all([
      hotNewsApi.getSixtySecondsData({ signal }),
      hotNewsApi.getItNews({ signal }),
      hotNewsApi.getTodayInHistory({ signal }),
    ]).then(([sixty, it, history]) => {
      if (signal.aborted) return;
      setSixtySecondsData(sixty?.data.news ?? null);
      setItNewsData(it?.data ?? null);
      setTodayInHistoryData(history?.data.items ?? null);
    }).catch(() => {
      /* 资讯加载失败时保留空态，不影响首页其余功能 */
    }).finally(() => {
      if (!signal.aborted) setNewsLoading(false);
    });
    return () => controller.abort();
  }, []);

  const quickTools = useMemo(
    () => homeTools
      .filter((tool) => tool.id !== WEATHER_TOOL_ID && tool.id !== 'translate')
      .slice(0, DISPLAY_LIMITS.WEB_QUICK_TOOLS),
    [homeTools]
  );

  const performSearch = () => {
    const query = searchQuery.trim();
    if (!query) return;
    const current = SEARCH_ENGINES.find((t) => t.id === activeSearchType);
    if (current?.url) window.open(current.url.replace('%s%', encodeURIComponent(query)), '_blank');
  };

  const openStarmap = () => {
    if (typeof starmapRef.current?.showModal === 'function') {
      starmapRef.current.showModal();
      setStarmapExpanded(true);
    }
  };

  const navigateFromStarmap = (path: string) => {
    starmapRef.current?.close();
    openInDrawer(path);
  };

  const handleAccount = () => {
    starmapRef.current?.close();
    if (isAuthenticated) openInDrawer('/tools/profile');
    else openLogin();
  };

  const scrollToChapter = (index: number) => {
    const scroller = document.querySelector('.lf-main')?.closest('main') as HTMLElement | null;
    const sections = document.querySelectorAll<HTMLElement>('.lf-chapter');
    const target = sections[index];
    if (!target) return;
    if (scroller) {
      scroller.scrollTo({ top: target.offsetTop, behavior: 'smooth' });
    } else {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const toggleExpanded = (key: string) => setExpandedNews((prev) => (prev === key ? null : key));
  const lanternNodes = FOREST_NAV_NODES.filter((node): node is ForestNavNode & { lantern: string } => Boolean(node.lantern));
  const heroCopy = HERO_COPY[sceneTheme];
  const chapterCopy = CHAPTER_COPY[sceneTheme];

  return (
    <div className={`web-home${isOverlayOpen ? ' lf-home--overlay-open' : ''}`} data-scene-theme={sceneTheme}>
      <SceneStage theme={sceneTheme} onActiveChapterChange={handleActiveChapter} />

      {/* 隐藏式导航 A：挂在前景树枝上的萤火灯 */}
      <nav className="lf-lanterns" aria-label="章节与功能导航">
        <svg className="lf-lanterns__branch" viewBox="0 0 400 42" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0 L400 0 L400 10 C330 16 280 6 220 14 C150 24 90 8 0 20 Z" fill="#050f0e" />
        </svg>
        {lanternNodes.map((node) => (
          <button
            key={node.id}
            type="button"
            className="lf-lantern"
            aria-label={`${node.lantern} · ${node.label}`}
            aria-current={CHAPTER_LANTERN[activeChapter] === node.id ? 'true' : undefined}
            onClick={() => openInDrawer(node.path)}
          >
            {/* 遨游与风暴参考页隐藏式导航 A 采用同一航点星标几何，共用 VoyageGlyph */}
            {sceneTheme === 'lumina'
              ? <LanternIcon numeral={node.lantern} />
              : sceneTheme === 'snowmirror'
                ? <SnowflakeGlyph numeral={node.lantern} />
                : sceneTheme === 'daybreak'
                  ? <SunspotGlyph numeral={node.lantern} />
                  : sceneTheme === 'seawatch'
                    ? <TideGlyph numeral={node.lantern} />
                    : sceneTheme === 'bloom'
                      ? <BloomGlyph numeral={node.lantern} />
                      : sceneTheme === 'jiangnan'
                        ? <JiangnanGlyph numeral={node.lantern} />
                        : <VoyageGlyph numeral={node.lantern} />}
            <span className="lf-lantern__label">{node.label}</span>
          </button>
        ))}
      </nav>

      {/* 隐藏式导航 B：月亮 = 星图菜单开关 */}
      <button
        type="button"
        className="lf-moon"
        aria-haspopup="dialog"
        aria-controls="lf-starmap"
        aria-expanded={starmapExpanded}
        aria-label="打开星图导航"
        onClick={openStarmap}
      >
        <span className="lf-moon__hint" aria-hidden="true">星图导航</span>
      </button>

      <dialog
        id="lf-starmap"
        className="lf-starmap"
        aria-labelledby="lf-starmap-title"
        ref={starmapRef}
        onClose={() => setStarmapExpanded(false)}
        onClick={(e) => { if (e.target === starmapRef.current) starmapRef.current?.close(); }}
      >
        <div className="lf-starmap__panel">
          <div className="lf-starmap__head">
            <h2 className="lf-starmap__title" id="lf-starmap-title">星图导航</h2>
            <button type="button" className="lf-starmap__close" aria-label="关闭星图导航" onClick={() => starmapRef.current?.close()}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <ol>
            {FOREST_NAV_NODES.map((node) => (
              <li key={node.id}>
                <button type="button" onClick={() => navigateFromStarmap(node.path)}>
                  <span className="lf-num">{node.lantern ?? '✦'}</span>
                  <span>
                    <span className="lf-name">{node.label}</span>
                    <span className="lf-desc">{node.desc}</span>
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" onClick={handleAccount}>
                <span className="lf-num">✧</span>
                <span>
                  <span className="lf-name">{isAuthenticated ? '个人中心' : '登录 / 注册'}</span>
                  <span className="lf-desc">{isAuthenticated ? '查看账户信息' : '进入 ToolBox 账户'}</span>
                </span>
              </button>
            </li>
          </ol>
        </div>
      </dialog>

      <main className="lf-main">
        {/* 序章 */}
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
                  placeholder={SEARCH_ENGINES.find((t) => t.id === activeSearchType)?.placeholder || '搜索...'}
                  className="lf-search-input"
                  aria-label={`使用${SEARCH_ENGINES.find((t) => t.id === activeSearchType)?.name}搜索`}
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
              <button type="button" className="lf-btn lf-btn--primary" onClick={() => openInDrawer('/tools')}>{heroCopy.primary}</button>
              <button type="button" className="lf-btn lf-btn--ghost" onClick={openStarmap}>打开星图</button>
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
                  hasMore={(sixtySecondsData?.length ?? 0) > DISPLAY_LIMITS.WEB_SIXTY_SECONDS_NEWS}
                  expanded={expandedNews === 'sixtySeconds'}
                  onToggle={() => toggleExpanded('sixtySeconds')}
                >
                  {sixtySecondsData?.length ? (
                    <ol className="lf-news-list">
                      {(expandedNews === 'sixtySeconds' ? sixtySecondsData : sixtySecondsData.slice(0, DISPLAY_LIMITS.WEB_SIXTY_SECONDS_NEWS)).map((item, i) => (
                        <li key={i}><span className="lf-news-index">{i + 1}</span><span>{item}</span></li>
                      ))}
                    </ol>
                  ) : <p className="lf-empty">暂无数据</p>}
                </NewsSection>

                <NewsSection
                  title="科技资讯"
                  loading={newsLoading}
                  hasMore={(itNewsData?.length ?? 0) > DISPLAY_LIMITS.WEB_IT_NEWS}
                  expanded={expandedNews === 'itNews'}
                  onToggle={() => toggleExpanded('itNews')}
                >
                  {itNewsData?.length ? (
                    <div className="lf-quotes">
                      {(expandedNews === 'itNews' ? itNewsData : itNewsData.slice(0, DISPLAY_LIMITS.WEB_IT_NEWS)).map((item, i) => (
                        <button key={i} type="button" className="lf-quote" onClick={() => window.open(item.link, '_blank')}>
                          <p>{item.title}</p>
                          {item.created && <footer>{item.created}</footer>}
                        </button>
                      ))}
                    </div>
                  ) : <p className="lf-empty">暂无数据</p>}
                </NewsSection>

                <NewsSection
                  title="历史今天"
                  loading={newsLoading}
                  hasMore={(todayInHistoryData?.length ?? 0) > DISPLAY_LIMITS.WEB_TODAY_IN_HISTORY}
                  expanded={expandedNews === 'todayInHistory'}
                  onToggle={() => toggleExpanded('todayInHistory')}
                >
                  {todayInHistoryData?.length ? (
                    <ol className="lf-news-list">
                      {(expandedNews === 'todayInHistory' ? todayInHistoryData : todayInHistoryData.slice(0, DISPLAY_LIMITS.WEB_TODAY_IN_HISTORY)).map((item, i) => (
                        <li key={i}>
                          <span className="lf-news-index">{i + 1}</span>
                          <button
                            type="button"
                            className="lf-news-link"
                            onClick={() => { if (item.link) window.open(item.link, '_blank'); }}
                          >
                            <span>{item.year ? `${item.year} · ` : ''}{item.title}</span>
                            {item.description && <small>{item.description}</small>}
                          </button>
                        </li>
                      ))}
                    </ol>
                  ) : <p className="lf-empty">暂无数据</p>}
                </NewsSection>
              </div>
              <RuneButton label="热点资讯" path="/news" theme={sceneTheme} onOpen={openInDrawer} />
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
              <ul className="lf-features lf-features--3">
                {quickTools.map((tool) => (
                  <li key={tool.id}>
                    <button type="button" className="lf-feature lf-feature--btn" onClick={() => openInDrawer(tool.path)}>
                      <span className="lf-feature__icon">
                        <KubaiIcon name={TOOL_KUBAI_MAP[tool.id] || FALLBACK_ICON} color="#7ff0c4" size={28} />
                      </span>
                      <h3>{tool.name}</h3>
                    </button>
                  </li>
                ))}
              </ul>
              <RuneButton label="工具库" path="/tools" theme={sceneTheme} onOpen={openInDrawer} />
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
              <RuneButton label="网址导航" path="/nav" theme={sceneTheme} onOpen={openInDrawer} />
            </article>
          </RevealSection>
        </section>

        {/* 终章：账户与下载 */}
        <section className="lf-chapter" aria-labelledby="lf-h-4">
          <RevealSection>
            <article className="lf-card lf-cta">
              <p className="lf-eyebrow">终章 · Chapter V</p>
              <h2 id="lf-h-4">{chapterCopy.finale.title}</h2>
              <p className="lf-lead">{chapterCopy.finale.lead}</p>
              <div className="lf-actions">
                <button
                  type="button"
                  className="lf-btn lf-btn--primary"
                  onClick={() => (isAuthenticated ? openInDrawer('/tools/profile') : openLogin())}
                >
                  {isAuthenticated ? '个人中心' : '登录 / 注册'}
                </button>
                <button type="button" className="lf-btn lf-btn--ghost" onClick={() => openInDrawer('/tools/tool-downloads')}>
                  工具下载
                </button>
              </div>
            </article>
          </RevealSection>
        </section>
      </main>

      <footer className="lf-site-footer">
        <p>ToolBox Web Edition · 高效便捷的在线工具平台</p>
        <p>© 2026 ToolBox. All rights reserved.</p>
      </footer>

      <ThemeToggleButton theme={sceneTheme} onSelect={selectSceneTheme} />
    </div>
  );
};

export default WebHome;
