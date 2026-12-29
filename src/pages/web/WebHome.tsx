import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForestStage from '../../components/home/web/stages/ForestStage';
import SnowStage from '../../components/home/web/stages/SnowStage';
import SnowfallController from '../../components/home/web/SnowfallController';
import DaybreakStage from '../../components/home/web/stages/DaybreakStage';
import SeawatchStage from '../../components/home/web/stages/SeawatchStage';
import VoyageStage from '../../components/home/web/stages/VoyageStage';
import StormStage from '../../components/home/web/stages/StormStage';
import BloomStage from '../../components/home/web/stages/BloomStage';
import JiangnanStage from '../../components/home/web/stages/JiangnanStage';
import ThemeToggleButton, { SnowflakeGlyph, SunspotGlyph, TideGlyph, VoyageGlyph, BloomGlyph, JiangnanGlyph, ThemeGlyph, SceneLoader } from '../../components/home/web/ThemeToggleButton';
import { readWebHomeTheme, persistWebHomeTheme, type WebHomeTheme } from '../../components/home/web/webHomeTheme';
import { FireflySwarmLayer, HeroTitleFireflies, HeroTitleButterflies } from '../../components/home/web/FireflyIcons';
import { useWebDrawer } from '../../components/layout/WebDrawer';
import { useAuthStore } from '../../store/AuthStore';
import { useHomeFavorites } from '../../hooks/useHomeFavorites';
import { useRevealAnimation } from '../../hooks/useRevealAnimation';
import { hotNewsApi } from '../../services/hotNews';
import { loadHomeTools, WEATHER_TOOL_ID } from '../../utils/homeTools';
import { TOOL_KUBAI_MAP, FALLBACK_ICON } from '../../utils/kubaiIconMap';
import KubaiIcon from '../../components/ui/KubaiIcon';
import FavoritesBar from '../../components/home/shared/FavoritesBar';
import { DISPLAY_LIMITS } from '../../constants/timers';
import type { ItNewsItem, TodayInHistoryItem } from '../../types/hotNews';
import './WebHome.css';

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

/* 序章文案随场景主题适配；真实业务组件、数据与导航入口八主题完全一致 */
const HERO_COPY: Record<WebHomeTheme, { eyebrow: string; title: string; tagline: string; primary: string }> = {
  lumina: {
    eyebrow: '夜游森林 · NIGHT WALK',
    title: '萤森',
    tagline: '沿着萤火铺成的小径，走进一棵千年古树的梦境。',
    primary: '踏入森林',
  },
  snowmirror: {
    eyebrow: '冬日漫游 · Winter Walk',
    title: '雪境',
    tagline: '穿过落雪的松林，走到冰湖与炉火之间，慢慢走完整个冬天。',
    primary: '踏入雪境',
  },
  daybreak: {
    eyebrow: '山巅观日 · First Light',
    title: '晨曦',
    tagline: '站在山巅，抬手拨开云雾，等第一缕光越过连绵的群山。',
    primary: '开始登顶',
  },
  seawatch: {
    eyebrow: '海岸漫游 · Seawatch',
    title: '听海',
    tagline: '站在礁石上，看潮水一遍遍漫过脚边，等天光落满整片海面。',
    primary: '听潮出发',
  },
  voyage: {
    eyebrow: '星际漫游 · Voyage',
    title: '遨游',
    tagline: '把地球留在身后，沿着光的方向，去往还没被命名的地方。',
    primary: '启程出发',
  },
  storm: {
    eyebrow: '林海听涛 · Storm',
    title: '风暴',
    tagline: '风掠过林梢，云压向山脊。听一场雨，从第一阵风开始。',
    primary: '走进风暴',
  },
  bloom: {
    eyebrow: '花海漫山 · Bloom',
    title: '繁花',
    tagline: '风把春天递到山脚，第一朵花在晨雾里醒来。走进一片会呼吸的花海。',
    primary: '走进花海',
  },
  jiangnan: {
    eyebrow: '烟雨入画 · Jiangnan',
    title: '江南',
    tagline: '远山如黛，细雨落在白墙黛瓦的檐角。循着水巷与石桥，慢慢走进一幅烟雨长卷。',
    primary: '烟雨启程',
  },
};

/* 第一至终章文案：萤森 / 雪镜 / 晨曦 / 听海 / 遨游 / 风暴 / 繁花 / 江南各按场景意境适配，真实业务组件不变 */
interface ChapterCopy {
  news: { title: string; lead: string };
  tools: { title: string; lead: string };
  favorites: { title: string; lead: string; empty: string };
  finale: { title: string; lead: string };
}

const CHAPTER_COPY: Record<WebHomeTheme, ChapterCopy> = {
  lumina: {
    news: {
      title: '萤火点亮林间一隅',
      lead: '暮色漫过树冠，点点萤火沿着苔径缓缓浮起，替夜游的人照亮脚下的路。此刻的速览、科技资讯与历史今天，也像微光一样轻轻递到眼前。',
    },
    tools: {
      title: '古树年轮各司其时',
      lead: '千年古树把光阴一圈圈收进年轮，枝桠间悬着一盏盏安静的灯。你自定义的快捷工具静静陈列其中，点击便可取用，沿着小径继续向前。',
    },
    favorites: {
      title: '常去之处自有路标',
      lead: '收藏的站点像林中一枚枚路标，在夜色里替你留着去处；沿着萤径拖拽，即可重新排布它们的坐标与顺序。',
      empty: '林间尚无路标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '带着微光回到人间',
      lead: '萤火在掌心聚成一小片暖光，登录账户或在桌面继续使用 ToolBox，让这一夜拾起的灵感与效率随你同行。',
    },
  },
  snowmirror: {
    news: {
      title: '雪把声音轻轻收起',
      lead: '新雪落满枝头，脚步声被吸进厚厚的雪里；只有沿途几盏暖灯替你留着方向。此刻的速览、科技资讯与历史今天，也随风雪一并递到眼前。',
    },
    tools: {
      title: '冰面是天空的另一半',
      lead: '山坳里结了一整片澄澈的冰湖，月光与星子都落进冰里。你自定义的快捷工具静静陈列其上，点击便可推开这一面冰镜。',
    },
    favorites: {
      title: '极光漫过雪脊',
      lead: '越过冰湖，晴夜里的极光像薄纱垂落，把雪地染成淡淡的青与紫。收藏的站点如雪脊上的坐标，拖拽即可重新排布。',
      empty: '雪原上尚无坐标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '回到灯光与热茶之间',
      lead: '雪径尽头，是一间亮着窗的木屋。登录账户或在桌面继续使用 ToolBox，让壁炉与热茶替这一路收尾。',
    },
  },
  daybreak: {
    news: {
      title: '夜色还留在山脊上',
      lead: '登顶的最后一段石阶藏在暮色里，山风掠过云海。此刻的速览、科技资讯与历史今天，随第一线微凉的灰蓝一同递到你面前。',
    },
    tools: {
      title: '抬手拨开云雾',
      lead: '云海齐腰，轻轻向两侧一分，云幕裂开一道缝，第一缕金光顺着指尖漏下来——你自定义的快捷工具也在光里一一显现。',
    },
    favorites: {
      title: '云海翻涌成金',
      lead: '太阳攀上山肩，整片云海被点亮成温热的金。收藏的站点如远处初醒的峰尖浮在光里，拖拽即可调整它们的坐标。',
      empty: '云海间尚无坐标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '等第一缕光落在肩头',
      lead: '朝阳跃出山脊，金光漫过整片群山。登录账户或在桌面继续使用 ToolBox，让一整个清晨的效率都铺开在眼前。',
    },
  },
  seawatch: {
    news: {
      title: '潮声从远处漫上来',
      lead: '太阳刚离开海平线，潮水便一寸寸涨过礁石。此刻的速览、科技资讯与历史今天，也随咸涩的海风一并漫到眼前。',
    },
    tools: {
      title: '满海都是碎开的银鳞',
      lead: '云散了，日头爬到中天，波光碎成千万片游动的银亮。你自定义的快捷工具静静陈列其上，点击便可推开这一面海。',
    },
    favorites: {
      title: '落日把海烧成一片金',
      lead: '出海的渔船一张张收帆入港，收藏的站点像港湾里亮起的坐标，拖拽即可重新排布它们的方向。',
      empty: '海面上尚无坐标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '等一盏渔火为你亮起',
      lead: '夜色漫过海面，灯塔转起光柱，归港的船一盏盏点起渔火。登录账户或在桌面继续使用 ToolBox，让这一日的潮汐与效率随你同行。',
    },
  },
  voyage: {
    news: {
      title: '离地 · 轨道之上',
      lead: '推力熄灭的那一刻，世界忽然安静下来。蓝色星球在脚下缓缓转动，此刻的速览、科技资讯与历史今天，也随这一道柔和的弧线递到眼前。',
    },
    tools: {
      title: '星云 · 彩云之境',
      lead: '航程深入银河腹地，尘埃与光在引力里缓慢翻卷。你自定义的快捷工具静静悬浮其中，点击便可拾起一束微光。',
    },
    favorites: {
      title: '星环 · 巨行星',
      lead: '带环的巨人从暗处浮现，冰晶折出千万道银线。收藏的站点像沿途标定的航点，拖拽即可重新规划它们的坐标。',
      empty: '航图上尚无坐标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '跃迁 · 光年之外',
      lead: '星点被拉成流向远方的光轨，距离开始折叠。登录账户或在桌面继续使用 ToolBox，让下一趟星海航程随你一同出发。',
    },
  },
  storm: {
    news: {
      title: '风起时，云影压向山脊',
      lead: '第一缕风掠过林梢，深灰的积雨云从山脊背后翻卷上来，把天光一点点收拢。此刻的速览、科技资讯与历史今天，也随这阵风一并递到眼前。',
    },
    tools: {
      title: '骤雨抽打整片林海',
      lead: '雨线斜斜落下，树冠在风里剧烈起伏，谷间腾起薄薄水雾。你自定义的快捷工具静静陈列其中，点击便可取用，不必被风雨打断节奏。',
    },
    favorites: {
      title: '闪电照亮每一道枝干',
      lead: '分叉的电光自云底劈落，刹那间把整座林海照成银白。收藏的站点像雨幕里亮起的坐标，拖拽即可重新排布它们的方向。',
      empty: '风雨中尚无坐标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '雨霁之后，云隙漏下微光',
      lead: '风势渐歇，雨丝变得稀疏而轻，一缕清光落进湿透的林间。登录账户或在桌面继续使用 ToolBox，让这一场风雨之后的效率随你同行。',
    },
  },
  bloom: {
    news: {
      title: '第一朵花在晨雾里醒来',
      lead: '风先把春天递到山脚，嫩芽顶开湿润的土层，花苞循着光一寸寸舒展。此刻的速览、科技资讯与历史今天，也随这缕清晨的花香一并递到眼前。',
    },
    tools: {
      title: '漫山遍野都在盛放',
      lead: '桃粉、珊瑚、薰衣草紫与碎金鹅黄铺满山谷，近处连成柔软的花浪。你自定义的快捷工具静静陈列其中，点击便可取用，不必错过这一季花期。',
    },
    favorites: {
      title: '花风卷起漫天飞瓣',
      lead: '一阵风掠过山脊，花瓣离枝、蝶群随香气起伏翩飞。收藏的站点像花间亮起的坐标，拖拽即可重新排布它们的方向。',
      empty: '花海里尚无坐标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '把一整个春天收进土里',
      lead: '风渐渐歇了，花瓣轻轻落进泥土，斜阳给花海镀上一层薄金。登录账户或在桌面继续使用 ToolBox，让这一季的暖意与效率随你同行。',
    },
  },
  jiangnan: {
    news: {
      title: '檐雨淅沥，入巷青石',
      lead: '一柄油纸伞掠过湿亮的石板巷，檐角的水珠连成细帘。此刻的速览、科技资讯与历史今天，也随砚边细雨一并铺展在眼前。',
    },
    tools: {
      title: '枕水拱桥，乌篷摇过',
      lead: '石拱桥跨过碧波，乌篷船摇橹穿过桥洞，水面把白墙黛瓦揉成一片柔影。你自定义的快捷工具静静陈列其中，点击便可取用。',
    },
    favorites: {
      title: '拂岸荷风，白鹭点波',
      lead: '垂柳拂水，荷叶托珠，白鹭掠过一池烟波。收藏的站点像沿岸停泊的舟楫，拖拽即可重新排布它们的方向。',
      empty: '水巷尚无停泊的坐标，可在网址导航中添加常用书签。',
    },
    finale: {
      title: '归舟暮色，窗棂灯起',
      lead: '暮色四合，临河的窗棂一盏盏亮起，一叶归舟缓缓入画。登录账户或在桌面继续使用 ToolBox，让这一卷烟雨里的从容与效率随你同行。',
    },
  },
};

const searchTypes = [
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=%s%', placeholder: '百度一下' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s%', placeholder: 'Google 搜索' },
  { id: 'bing', name: 'Bing', url: 'https://cn.bing.com/search?q=%s%', placeholder: 'Bing 搜索' },
];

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

const LoadingDots: React.FC = () => <SceneLoader size="sm" />;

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

const NewsSection: React.FC<{
  title: string;
  loading: boolean;
  hasMore: boolean;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ title, loading, hasMore, expanded, onToggle, children }) => (
  <section className="lf-news-section">
    <div className="lf-news-section__head">
      <h3>{title}</h3>
      {hasMore && (
        <button type="button" className="lf-news-section__toggle" onClick={onToggle}>
          {expanded ? '收起' : '更多'}
        </button>
      )}
    </div>
    {loading ? <LoadingDots /> : children}
  </section>
);

const WebHome: React.FC = () => {
  const { open: openInDrawer, openLogin, isOverlayOpen } = useWebDrawer();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { favorites, handleFavoritesReorder } = useHomeFavorites();
  const [activeChapter, setActiveChapter] = useState(0);
  const [sceneTheme, setSceneTheme] = useState<WebHomeTheme>(readWebHomeTheme);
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

  const selectSceneTheme = useCallback((next: WebHomeTheme) => {
    if (next === sceneTheme) return;
    setSceneTheme(next);
    persistWebHomeTheme(next);
  }, [sceneTheme]);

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
    const current = searchTypes.find((t) => t.id === activeSearchType);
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
      {sceneTheme === 'lumina' ? (
        <>
          <ForestStage onActiveChapterChange={handleActiveChapter} />
          <FireflySwarmLayer />
        </>
      ) : sceneTheme === 'snowmirror' ? (
        <>
          <SnowStage onActiveChapterChange={handleActiveChapter} />
          <SnowfallController />
        </>
      ) : sceneTheme === 'daybreak' ? (
        <DaybreakStage onActiveChapterChange={handleActiveChapter} />
      ) : sceneTheme === 'seawatch' ? (
        <SeawatchStage onActiveChapterChange={handleActiveChapter} />
      ) : sceneTheme === 'storm' ? (
        <>
          <StormStage onActiveChapterChange={handleActiveChapter} />
          <SnowfallController variant="storm" />
        </>
      ) : sceneTheme === 'bloom' ? (
        <>
          <BloomStage onActiveChapterChange={handleActiveChapter} />
          <SnowfallController variant="bloom" />
        </>
      ) : sceneTheme === 'jiangnan' ? (
        <>
          <JiangnanStage onActiveChapterChange={handleActiveChapter} />
          <SnowfallController variant="jiangnan" />
        </>
      ) : (
        <VoyageStage onActiveChapterChange={handleActiveChapter} />
      )}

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
                {searchTypes.map((type) => (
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
                  placeholder={searchTypes.find((t) => t.id === activeSearchType)?.placeholder || '搜索...'}
                  className="lf-search-input"
                  aria-label={`使用${searchTypes.find((t) => t.id === activeSearchType)?.name}搜索`}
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
