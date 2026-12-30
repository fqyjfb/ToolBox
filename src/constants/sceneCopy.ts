import type { WebHomeTheme } from '../components/home/web/webHomeTheme';

/** Web / 手机端共用的多引擎搜索配置 */
export const SEARCH_ENGINES = [
  { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd=%s%', placeholder: '百度一下' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s%', placeholder: 'Google 搜索' },
  { id: 'bing', name: 'Bing', url: 'https://cn.bing.com/search?q=%s%', placeholder: 'Bing 搜索' },
] as const;

/** 序章文案随场景主题适配；真实业务组件、数据与导航入口八主题完全一致 */
export const HERO_COPY: Record<WebHomeTheme, { eyebrow: string; title: string; tagline: string; primary: string }> = {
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

/** 第一至终章文案：八主题各按场景意境适配，真实业务组件不变 */
export interface ChapterCopy {
  news: { title: string; lead: string };
  tools: { title: string; lead: string };
  favorites: { title: string; lead: string; empty: string };
  finale: { title: string; lead: string };
}

export const CHAPTER_COPY: Record<WebHomeTheme, ChapterCopy> = {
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
