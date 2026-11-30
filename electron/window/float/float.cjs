const floatBall = document.getElementById('floatBall');
const floatTip = document.getElementById('floatTip');

// ── 视口感知：主进程下发窗口/显示器信息，提示层据此翻转/夹取 ──
let viewport = null; // { bounds, workArea, displayBounds, scaleFactor }

function clampValue(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// 间距/宽度只在 CSS 令牌维护一份，脚本加载时读一次
function readFloatToken(name, fallback) {
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}

const EDGE_MARGIN = readFloatToken('--float-edge-margin', 8);
const TIP_GAP = readFloatToken('--float-tip-gap', 8);
const TIP_MAX_WIDTH = readFloatToken('--float-tip-max-width', 200);
// 箭头距气泡左右边缘的安全距离
const ARROW_INSET = 12;

// 窗口在屏幕上的可视区域，换算为窗口内 client 坐标；视口未就绪时退化为整窗
function getVisibleRect() {
  if (!viewport) {
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  }
  const { bounds, workArea, displayBounds } = viewport;
  const toClient = (area) => ({
    left: Math.max(0, area.x - bounds.x),
    top: Math.max(0, area.y - bounds.y),
    right: Math.min(window.innerWidth, area.x + area.width - bounds.x),
    bottom: Math.min(window.innerHeight, area.y + area.height - bounds.y),
  });
  const work = toClient(workArea);
  // 窗口整体压在任务栏上时 work 可能为空，退回物理屏幕边界
  return (work.right - work.left < 1 || work.bottom - work.top < 1)
    ? toClient(displayBounds)
    : work;
}

/**
 * 在可视矩形内放置一个浮层。
 * anchor  : 锚点（client 坐标 {left, top, width, height}）
 * size    : 浮层尺寸 {width, height}
 * visible : getVisibleRect() 结果
 * prefer  : 优先方向（'bottom' | 'top'），放不下时自动翻转
 */
function placeFloatingBox(anchor, size, visible, prefer) {
  const preferred = prefer || 'bottom';
  const minLeft = visible.left + EDGE_MARGIN;
  const minTop = visible.top + EDGE_MARGIN;
  const maxRight = visible.right - EDGE_MARGIN;
  const maxBottom = visible.bottom - EDGE_MARGIN;

  let placement = preferred;
  let top = preferred === 'bottom'
    ? anchor.top + anchor.height + TIP_GAP
    : anchor.top - TIP_GAP - size.height;

  if (preferred === 'bottom' && top + size.height > maxBottom) {
    placement = 'top';
    top = anchor.top - TIP_GAP - size.height;
  } else if (preferred === 'top' && top < minTop) {
    placement = 'bottom';
    top = anchor.top + anchor.height + TIP_GAP;
  }
  top = clampValue(top, minTop, Math.max(minTop, maxBottom - size.height));

  const centerX = anchor.left + anchor.width / 2;
  const left = clampValue(
    centerX - size.width / 2,
    minLeft,
    Math.max(minLeft, maxRight - size.width)
  );

  return {
    left,
    top,
    placement,
    arrowX: clampValue(centerX, left + ARROW_INSET, left + size.width - ARROW_INSET) - left,
  };
}

// 提示与气泡共用同一套定位实现，避免两份夹取逻辑
window.FloatGeometry = { getVisibleRect, placeFloatingBox, edgeMargin: EDGE_MARGIN };

let isExpanded = false;
let isDragging = false;
let moved = false;
let floatConfig = [];
let collapseTimer = null;
let dragPendingFrame = false;

// ── 指针命中上报（替代主进程 250ms 光标轮询）──
// 窗口 300×300、球体尺寸居中：渲染层只在命中状态变化时发一次 IPC，
// 主进程据此决定窗口是否穿透（穿透态下 forward 仍会转发 mousemove，因此可行）。
// 球体按几何常量判定；气泡交给 elementFromPoint —— 气泡只有带按钮时才有
// pointer-events:auto（float-pet.css），因此纯台词气泡天然不会被判为命中。
// 尺寸唯一来源：pet-catalog.cjs 的 geometry
const PET_GEOMETRY = (window.PetCatalog && window.PetCatalog.geometry) || {};
const BALL_HIT_WIDTH = PET_GEOMETRY.width || 42;
const BALL_HIT_HEIGHT = PET_GEOMETRY.height || 57;
const BALL_HIT_PADDING = PET_GEOMETRY.hitPadding || 4;
let lastHit = { ball: false, bubble: false };

function reportHit(ball, bubble) {
  if (ball === lastHit.ball && bubble === lastHit.bubble) return;
  lastHit = { ball, bubble };
  if (window.electronAPI.setPointerHit) window.electronAPI.setPointerHit(lastHit);
}

function updatePointerHit(clientX, clientY) {
  const dx = Math.abs(clientX - window.innerWidth / 2);
  const dy = Math.abs(clientY - window.innerHeight / 2);
  const ball = dx <= BALL_HIT_WIDTH / 2 + BALL_HIT_PADDING
    && dy <= BALL_HIT_HEIGHT / 2 + BALL_HIT_PADDING;
  const el = document.elementFromPoint(clientX, clientY);
  const bubble = !!(el && el.closest && el.closest('.pet-bubble'));
  reportHit(ball, bubble);
}

function getTooltipContainer() {
  return document.getElementById('tooltipContainer');
}

function getIconByName(name, item) {
  if (!name) return '';
  
  // Use pre-cached icon data URL (base64) if available
  if (item && item.iconDataUrl) {
    return '<img src="' + item.iconDataUrl + '" class="app-icon plugin-icon" />';
  }
  
  // Handle plugin icon type
  // 图标已由主进程落盘为本地缓存并转成 iconDataUrl（见上方分支）；走到这里说明本地
  // 也没有图标，直接显示兜底文字，不再回退远程地址（国内网络下会破图）
  if (name.startsWith('plugin:')) {
    return '<span class="plugin-fallback-icon">插件</span>';
  }
  
  if (name.startsWith('data:image/')) {
    return '<img src="' + name + '" class="app-icon" />';
  }
  
  if (name.length > 100 && !name.includes(' ')) {
    return '<img src="data:image/png;base64,' + name + '" class="app-icon" />';
  }
  
  // 图标已由主进程统一解析为上述可识别形式，其余情况回退首字符兜底
  return '';
}

// 菜单项常驻 DOM：只切 .expanded 才会触发 float.css 里的 transform/opacity/visibility 过渡。
// 若每次展开都重建节点，元素首帧就是终态，浏览器无从计算过渡起点，飞散动画会消失。
const escapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function renderFloatBall() {
  // 重渲染会替换菜单节点，提示先收起，避免残留指向已移除的元素
  hideItemTip();
  const tooltipContainer = getTooltipContainer();
  if (floatConfig.length === 0) {
    tooltipContainer.innerHTML = '<div class="tooltip-item"><span class="float-empty">暂无配置</span></div>';
  } else {
    const itemsHTML = floatConfig.map((item, index) => {
      const iconHTML = getIconByName(item.icon, item);
      const body = iconHTML || '<span class="float-fallback-char">' + escapeHtml(item.name.charAt(0)) + '</span>';
      // 名称由共享的 #floatTip 在悬停时展示，不再加原生 title，避免悬浮时出现两个提示
      return '<div class="tooltip-item" data-index="' + index + '">' + body + '</div>';
    }).join('');
    tooltipContainer.innerHTML = itemsHTML;
  }
  positionTooltipItems();
  attachItemEvents();
  applyExpandedClass();
}

function positionTooltipItems() {
  const tooltipContainer = getTooltipContainer();
  const items = tooltipContainer.querySelectorAll('.tooltip-item');
  items.forEach((item, index) => {
    const angle = (index * 360 / items.length) - 90;
    // 半径只需让菜单项贴住桌宠形象（42x57）外沿，紧凑排布
    const radius = 52;
    const x = Math.cos((angle * Math.PI) / 180) * radius;
    const y = Math.sin((angle * Math.PI) / 180) * radius;
    item.style.setProperty('--dx', x + 'px');
    item.style.setProperty('--dy', y + 'px');
  });
}

// 展开前强制一次重排：新建的菜单项先以折叠态完成样式计算，再切展开态，过渡才有起点
function applyExpandedClass() {
  if (!isExpanded) {
    floatBall.classList.remove('expanded');
    return;
  }
  floatBall.classList.remove('expanded');
  void getTooltipContainer().offsetWidth;
  floatBall.classList.add('expanded');
}

function attachItemEvents() {
  const tooltipContainer = getTooltipContainer();
  const items = tooltipContainer.querySelectorAll('.tooltip-item');
  items.forEach(item => {
    item.addEventListener('click', handleItemClick);
    item.addEventListener('mouseenter', handleItemMouseEnter);
    item.addEventListener('mouseleave', hideItemTip);
  });
}

// 悬停菜单项：显示名称提示；同时取消球体的自动收起计时
function handleItemMouseEnter(e) {
  handleFloatBallMouseEnter();
  showItemTip(e.currentTarget);
}

// 名称提示：先设文本与最大宽度完成测量，再按可视区定位，最后显示
function showItemTip(item) {
  if (!floatTip) return;
  const configItem = floatConfig[parseInt(item.dataset.index, 10)];
  const name = configItem && configItem.name ? String(configItem.name) : '';
  if (!name) return;

  const visible = getVisibleRect();
  const ballRect = floatBall.getBoundingClientRect();

  floatTip.textContent = name;
  const maxWidth = Math.max(80, Math.min(TIP_MAX_WIDTH, visible.right - visible.left - EDGE_MARGIN * 2));
  floatTip.style.setProperty('--tip-max-width', maxWidth + 'px');

  const size = { width: floatTip.offsetWidth, height: floatTip.offsetHeight };
  const itemRect = item.getBoundingClientRect();
  const pos = placeFloatingBox(
    { left: itemRect.left, top: itemRect.top, width: itemRect.width, height: itemRect.height },
    size,
    visible,
    'bottom'
  );

  floatTip.style.setProperty('--tip-x', (pos.left - ballRect.left) + 'px');
  floatTip.style.setProperty('--tip-y', (pos.top - ballRect.top) + 'px');
  floatTip.dataset.placement = pos.placement;
  floatTip.classList.add('show');
}

function hideItemTip() {
  if (floatTip) floatTip.classList.remove('show');
}

function handleItemClick(e) {
  e.stopPropagation();
  hideItemTip();

  const index = parseInt(e.currentTarget.dataset.index, 10);
  const configItem = floatConfig[index];
  
  if (!configItem) {
    toggleExpand();
    return;
  }
  
  let actionToSend = '';
  
  if (configItem.type === 'tool') {
    // 工具的 path 是站内路由；缺路径时交给主进程回退到工具中心
    actionToSend = 'tool:' + (configItem.path || '');
  } else if (configItem.type === 'nav') {
    const path = configItem.path || configItem.action;
    if (path) {
      actionToSend = 'nav:' + path;
    }
  } else if (configItem.type === 'app') {
    const appPath = configItem.path || '';
    if (appPath) {
      actionToSend = 'open-app:' + appPath;
    }
  } else if (configItem.type === 'plugin') {
    const pluginId = configItem.action;
    if (pluginId) {
      actionToSend = 'plugin:' + pluginId;
    }
  } else if (configItem.type === 'ai') {
    const aiAction = configItem.action || 'chat';
    actionToSend = aiAction.startsWith('ai:') ? aiAction : 'ai:' + aiAction;
  } else {
    actionToSend = configItem.action || '';
  }
  
  if (actionToSend) {
    window.electronAPI.floatAction(actionToSend);
  }
  toggleExpand();
}

function toggleExpand() {
  isExpanded = !isExpanded;
  window.electronAPI.setExpanded(isExpanded);
  // 展开/收起都算交互：恢复可能被空闲暂停的形象动画
  if (window.FloatPet.wakeAnimations) window.FloatPet.wakeAnimations();
  // 展开时让桌宠闭嘴，避免台词气泡和菜单项叠在一起
  if (isExpanded) window.FloatPet.clearBubble();
  // 收起时名称提示必须立即消失
  if (!isExpanded) hideItemTip();
  // 兜底：配置还没加载完就点击时，菜单项尚未构建，先补一次构建
  if (isExpanded && getTooltipContainer().children.length === 0) {
    renderFloatBall();
    return;
  }
  applyExpandedClass();
}

// 单击即时展开（保留原有飞散动画）/ 双击打开 AI 面板。
// 用原生 dblclick + MouseEvent.detail 判定，不再用定时器延迟单击，
// 否则点击后有 200ms 空窗，看起来像「没反应 / 动画丢了」。
const DOUBLE_CLICK_ACTION = 'ai:chat';

function handleFloatBallClick(e) {
  e.stopPropagation();
  // 长按已经触发快速捕捉，松手产生的 click 不应再展开菜单
  if (longPressFired) {
    longPressFired = false;
    return;
  }
  if (moved) {
    moved = false;
    return;
  }
  // 双击产生的第二次 click 不切换菜单，交给 dblclick 处理
  if (e.detail > 1) return;
  toggleExpand();
}

function handleFloatBallDoubleClick(e) {
  e.stopPropagation();
  if (moved) {
    moved = false;
    return;
  }
  if (isExpanded) {
    // 双击时跳过收起过渡，避免菜单先闪一下再弹出面板
    floatBall.classList.add('instant');
    toggleExpand();
    // 用宏任务复位：窗口隐藏时 rAF 可能一直不触发，会连累后续所有展开动画
    setTimeout(function () {
      floatBall.classList.remove('instant');
    }, 0);
  }
  window.electronAPI.floatAction(DOUBLE_CLICK_ACTION);
}

// ── P2-3 手势层 ──
let gesturesEnabled = true;
let longPressTimer = null;
let longPressFired = false;
let pressStart = { x: 0, y: 0 };
let wheelIndex = -1;
let wheelAccum = 0;
let wheelThrottle = 0;
let wheelTimer = null;

const cancelLongPress = () => {
  clearTimeout(longPressTimer);
  longPressTimer = null;
};

function handleWheel(e) {
  if (!gesturesEnabled || !isExpanded || isDragging) return;
  e.preventDefault();
  const now = Date.now();
  wheelAccum += e.deltaY;
  if (now - wheelThrottle < 100) return;
  wheelThrottle = now;
  const nodes = Array.from(getTooltipContainer().querySelectorAll('.tooltip-item'));
  if (nodes.length === 0) return;
  const direction = wheelAccum >= 0 ? 1 : -1;
  wheelAccum = 0;
  wheelIndex = (wheelIndex + direction + nodes.length) % nodes.length;
  nodes.forEach((node, index) => node.classList.toggle('wheel-active', index === wheelIndex));
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => {
    const node = nodes[wheelIndex];
    if (node) node.click();
  }, 300);
}

function handleDragOver(e) {
  if (!gesturesEnabled || isDragging) return;
  e.preventDefault();
  floatBall.classList.add('drop-active');
  window.electronAPI.setDragOver(true);
}

function handleDragLeave(e) {
  if (e.relatedTarget) return;
  floatBall.classList.remove('drop-active');
  window.electronAPI.setDragOver(false);
}

function handleDrop(e) {
  e.preventDefault();
  floatBall.classList.remove('drop-active');
  window.electronAPI.setDragOver(false);
  const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
  const paths = files.map(file => window.electronAPI.getPathForFile(file)).filter(Boolean);
  if (paths.length === 0) return;
  Promise.resolve(window.electronAPI.shelfAdd(paths))
    .then((result) => {
      const ok = result && result.ok;
      const text = ok ? `已暂存 ${result.added} 个文件` : ((result && result.error) || '暂存失败');
      const actions = ok && result.added > 0
        ? [{ label: '查看中转站', action: 'ai:shelf' }]
        : [];
      window.FloatPet.showCard({ text, actions, ttl: 6000 });
    })
    .catch(() => window.FloatPet.showCard({ text: '暂存失败', ttl: 4000 }));
}

function handleFloatBallMouseDown(e) {
  // 只响应左键，右键留给原生菜单（否则 mouseup 被菜单吞掉会卡在拖拽态）
  if (e.button !== 0) return;
  // 气泡（收件箱/剪贴板提示）里的按钮：不能进入拖拽逻辑。
  // 一旦 setDragging(true) 会立刻 clearBubble()，按钮在 mouseup 前就被移除，click 永远不触发
  if (e.target && e.target.closest && e.target.closest('.pet-bubble')) return;
  e.preventDefault();
  hideItemTip();
  isDragging = true;
  moved = false;
  longPressFired = false;
  pressStart = { x: e.clientX, y: e.clientY };
  floatBall.classList.add('dragging');
  window.FloatPet.setDragging(true);
  window.electronAPI.dragStart();
  if (gesturesEnabled) {
    cancelLongPress();
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      if (isDragging && !moved) {
        longPressFired = true;
        window.electronAPI.floatAction('ai:capture');
      }
    }, 500);
  }
}

// 窗口位置由主进程跟随系统光标更新（保证 DPI 换算正确），这里只做节流调度：
// 高频鼠标（可达上千事件/秒）若每个事件都发一次 IPC，主进程消息队列会被灌满导致窗口无响应
function scheduleDragMove() {
  if (dragPendingFrame) return;
  dragPendingFrame = true;
  requestAnimationFrame(function () {
    dragPendingFrame = false;
    if (isDragging) window.electronAPI.dragMove();
  });
}

function handleDocumentMouseMove(e) {
  // 命中判定必须先于拖拽早退：球外/球内的穿透切换与是否拖拽无关
  updatePointerHit(e.clientX, e.clientY);
  if (!isDragging) return;
  // 快速甩动时 mouseup 可能落在窗口外丢失，按按键状态兜底结束拖拽
  if (e.buttons === 0) {
    stopDrag();
    return;
  }
  // 位移超过 4px 视为拖拽，取消长按手势
  if (longPressTimer && (Math.abs(e.clientX - pressStart.x) > 4 || Math.abs(e.clientY - pressStart.y) > 4)) {
    cancelLongPress();
  }
  moved = true;
  scheduleDragMove();
}

// 统一收口拖拽结束，供 mouseup 与窗口失焦两条路径复用
function stopDrag() {
  if (!isDragging) return;
  isDragging = false;
  cancelLongPress();
  floatBall.classList.remove('dragging');
  window.FloatPet.setDragging(false);
  window.electronAPI.dragEnd();
}

function handleDocumentClick(e) {
  if (isExpanded && !floatBall.contains(e.target)) {
    toggleExpand();
  }
}

function handleFloatBallMouseLeave() {
  if (isExpanded && !isDragging) {
    collapseTimer = setTimeout(() => {
      toggleExpand();
    }, 300);
  }
}

function handleFloatBallMouseEnter() {
  if (collapseTimer) {
    clearTimeout(collapseTimer);
    collapseTimer = null;
  }
}

function handleContextMenu(e) {
  e.preventDefault();
  window.electronAPI.showContextMenu();
}

function initFloatBall() {
  floatBall.addEventListener('click', handleFloatBallClick);
  floatBall.addEventListener('dblclick', handleFloatBallDoubleClick);
  floatBall.addEventListener('mousedown', handleFloatBallMouseDown);
  floatBall.addEventListener('mouseenter', handleFloatBallMouseEnter);
  floatBall.addEventListener('mouseleave', handleFloatBallMouseLeave);
  floatBall.addEventListener('contextmenu', handleContextMenu);
  // mousemove / mouseup 全局常驻，避免每次拖拽反复增删监听器
  document.addEventListener('mousemove', handleDocumentMouseMove, { passive: true });
  document.addEventListener('mouseup', stopDrag);
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('wheel', handleWheel, { passive: false });
  document.addEventListener('dragover', handleDragOver);
  document.addEventListener('dragleave', handleDragLeave);
  document.addEventListener('drop', handleDrop);
  // 光标移出窗口：不再收到 mousemove，必须主动上报离开，避免主进程一直保持可点击
  document.addEventListener('mouseleave', function () {
    hideItemTip();
    reportHit(false, false);
  });
  // 兜底：失焦时 mouseup 可能收不到，防止一直卡在拖拽态；同时复位命中态
  window.addEventListener('blur', function () {
    stopDrag();
    hideItemTip();
    reportHit(false, false);
  });

  if (window.electronAPI.getGesturesEnabled) {
    window.electronAPI.getGesturesEnabled()
      .then((value) => { gesturesEnabled = value !== false; })
      .catch(() => {});
  }

  // 视口：初始化主动取一次（推送可能早于订阅），之后随位置/显示器变化更新
  if (window.electronAPI.getViewport) {
    window.electronAPI.getViewport()
      .then((data) => { if (data) viewport = data; })
      .catch(() => {});
  }
  if (window.electronAPI.onViewportChanged) {
    window.electronAPI.onViewportChanged((data) => { if (data) viewport = data; });
  }
  
  async function loadData() {
    try {
      // Try to load config with cached icons first
      if (window.electronAPI.getFloatConfigWithIcons) {
        try {
          const config = await window.electronAPI.getFloatConfigWithIcons();
          if (config && Array.isArray(config) && config.length > 0) {
            floatConfig = config;
            // 如果悬浮球已展开，重新渲染以显示加载完成的配置
            // 菜单项常驻 DOM，配置加载完必须构建，否则首次点击没有可展开的节点
            renderFloatBall();
            return;
          }
        } catch (e) {
          console.warn('Failed to load config with icons, falling back to basic config');
        }
      }
      // Fallback to basic config without icons
      const config = await window.electronAPI.getFloatConfig();
      floatConfig = (config && Array.isArray(config) && config.length > 0) ? config : floatConfig;
      renderFloatBall();
    } catch (error) {
      console.error('Failed to get float config:', error);
      // 加载失败时保留现有配置，不清空
    }
  }
  
  loadData();

  // 主题跟随主窗口：只切 <html class="dark">，配色全部由 float.css 的 CSS 变量承担，
  // 因此不需要重渲染（否则会打断展开动画/位置状态）
  function applyTheme(isDark) {
    document.documentElement.classList.toggle('dark', !!isDark);
  }

  if (window.electronAPI.getTheme) {
    window.electronAPI.getTheme().then(function(data) {
      applyTheme(data && data.isDark);
    }).catch(function() {});
  }

  if (window.electronAPI.onThemeChanged) {
    window.electronAPI.onThemeChanged(function(data) {
      applyTheme(data && data.isDark);
    });
  }

  window.electronAPI.onConfigChanged(async function(newConfig) {
    // Try to load config with icons when config changes
    if (window.electronAPI.getFloatConfigWithIcons) {
      try {
        const configWithIcons = await window.electronAPI.getFloatConfigWithIcons();
        if (configWithIcons && Array.isArray(configWithIcons) && configWithIcons.length > 0) {
          floatConfig = configWithIcons;
          renderFloatBall();
          return;
        }
      } catch (e) {
        console.warn('Failed to load config with icons on change');
      }
    }
    // Fallback to the provided config（仅在 newConfig 是非空数组时才更新，避免清空）
    if (newConfig && Array.isArray(newConfig) && newConfig.length > 0) {
      floatConfig = newConfig;
      renderFloatBall();
    } else if (newConfig && Array.isArray(newConfig) && newConfig.length === 0) {
      // 空配置可能是重置操作，重新从后端加载默认配置
      try {
        const reloaded = await window.electronAPI.getFloatConfig();
        if (reloaded && Array.isArray(reloaded) && reloaded.length > 0) {
          floatConfig = reloaded;
          renderFloatBall();
        }
      } catch (e) {
        console.warn('Failed to reload float config after empty config received');
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initFloatBall);
} else {
  initFloatBall();
}
