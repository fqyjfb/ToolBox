import React, { useMemo, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Home, Zap, FileText, User, Settings, Info, X, Grid3X3, LayoutDashboard, Package, Wrench } from 'lucide-react';
import { useShallow } from 'zustand/shallow';
import { DndContext, closestCenter, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useDndSensors, SORT_TRANSITION } from '../../hooks/useDndSensors';
import { preloadToolByIntent } from '../../hooks/usePreloadTools';
import { useAuthStore } from '../../store/AuthStore';
import { useSidebarStore } from '../../store/sidebarStore';
import { useIsCompactMode } from '../../store/windowModeStore';
import { usePluginStore } from '../../store/pluginStore';
import { ALL_TOOLS, ToolInfo } from '../../constants/tools';
import CachedIcon from '../ui/CachedIcon';
import { getLocalPluginIcon } from '../../generated/pluginLocalIcons';
import KubaiIcon from '../ui/KubaiIcon';
import { TOOL_KUBAI_MAP, FALLBACK_ICON } from '../../utils/kubaiIconMap';
import Tooltip from '../ui/Tooltip';
import { isElectron } from '../../utils/environment';
import { pluginApi } from '../../services/pluginApi';
import './Sidebar.css';

const Sidebar: React.FC<{ forceCollapsed?: boolean; hideLogo?: boolean }> = ({ forceCollapsed = false, hideLogo = false }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const isDesktop = isElectron();

  const { isCollapsed, isVisible, compactHidden, pinnedToolIds, removePinnedTool, reorderPinnedTools } = useSidebarStore(useShallow((s) => ({
    isCollapsed: s.isCollapsed,
    isVisible: s.isVisible,
    compactHidden: s.compactHidden,
    pinnedToolIds: s.pinnedToolIds,
    removePinnedTool: s.removePinnedTool,
    reorderPinnedTools: s.reorderPinnedTools,
  })));
  // 小窗（CompactLayout）强制折叠：只影响读取、不写回 store，不污染大窗的折叠/展开偏好
  const collapsed = forceCollapsed || isCollapsed;
  // 小窗隐藏态由标题栏按钮控制；大窗下 isCompact 为 false，该标记不生效
  const isCompact = useIsCompactMode();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const installedPlugins = usePluginStore((s) => s.installedPlugins);
  const [pluginButtons, setPluginButtons] = useState<{ id: string; icon: React.ReactNode; label: string; onClick: () => void }[]>([]);

  const isActive = (path: string) => location.pathname === path;
  const isStartsWith = (prefix: string) => location.pathname.startsWith(prefix);

  const pinnedTools = useMemo(() => {
    return pinnedToolIds.map((id) => {
      const tool = ALL_TOOLS.find((t) => t.id === id);
      if (tool) return tool;
      const plugin = installedPlugins.find((p) => p.id === id && p.enabled);
      if (plugin) {
        return {
          id: plugin.id,
          name: plugin.name,
          path: `/tools/${plugin.id}`,
          iconName: plugin.iconName,
          iconUrl: plugin.iconUrl,
          color: plugin.color,
          textColor: plugin.textColor,
        } as ToolInfo & { iconUrl?: string };
      }
      return null;
    }).filter(Boolean) as (ToolInfo & { iconUrl?: string })[];
  }, [pinnedToolIds, installedPlugins]);

  const fixedItems = [
    { id: 'home', title: '首页', icon: <Home className="w-4 h-4 flex-shrink-0" />, path: '/', active: isActive('/') },
    ...(isDesktop ? [{ id: 'launch', title: '快启动', icon: <Zap className="w-4 h-4 flex-shrink-0" />, path: '/launch', active: isActive('/launch') }] : []),
    { id: 'notes', title: '记事本', icon: <FileText className="w-4 h-4 flex-shrink-0" />, path: '/tools/notes', active: isStartsWith('/tools/notes') },
    { id: 'tools', title: '工具中心', icon: <Grid3X3 className="w-4 h-4 flex-shrink-0" />, path: '/tools', active: isActive('/tools') },
    { id: 'plugin-store', title: '插件商店', icon: <Package className="w-4 h-4 flex-shrink-0" />, path: '/tools/plugin-store', active: isActive('/tools/plugin-store') },
    { id: 'offline-tools', title: '离线工具', icon: <Wrench className="w-4 h-4 flex-shrink-0" />, path: '/tools/offline-tools', active: isActive('/tools/offline-tools') },
  ];

  // 插件图标优先取本地（public/plugins/icons），其余远程地址走 CachedIcon（主进程本地缓存），
  // 避免国内网络下破图
  const renderToolIcon = (tool: ToolInfo & { iconUrl?: string }) => {
    const kubaiName = TOOL_KUBAI_MAP[tool.id] || FALLBACK_ICON;
    const fallbackIcon = <KubaiIcon name={kubaiName} color={tool.color} size={16} />;
    const toolIcon = getLocalPluginIcon(tool.id, tool.iconUrl) ?? tool.iconUrl;
    if (!toolIcon) return fallbackIcon;
    return (
      <CachedIcon
        url={toolIcon}
        name={tool.name}
        type="plugin"
        iconOnly
        className="w-4 h-4 flex-shrink-0 object-contain"
        fallbackIcon={fallbackIcon}
      />
    );
  };

  const sensors = useDndSensors(false);

  useEffect(() => {
    const handleButtonsChange = (buttons: { id: string; icon: string; label: string; onClick: () => void }[]) => {
      const pluginButtonsData = buttons.map(btn => ({
        id: btn.id,
        icon: <KubaiIcon name={TOOL_KUBAI_MAP[btn.id] || FALLBACK_ICON} size={16} />,
        label: btn.label,
        onClick: () => btn.onClick(),
      }));
      setPluginButtons(pluginButtonsData);
    };

    pluginApi.addSidebarButtonListener(handleButtonsChange);
    return () => pluginApi.removeSidebarButtonListener(handleButtonsChange);
  }, []);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const activeIndex = pinnedToolIds.indexOf(active.id as string);
      const overIndex = pinnedToolIds.indexOf(over.id as string);
      if (activeIndex !== -1 && overIndex !== -1) {
        reorderPinnedTools(arrayMove(pinnedToolIds, activeIndex, overIndex));
      }
    }
  };

  if (!isVisible || (isCompact && compactHidden)) return null;

  return (
    <aside className={`sidebar-root ${collapsed ? 'collapsed' : 'expanded'}`} style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
      {/* 小窗模式：logo 由标题栏下方个人信息区承担，侧栏不再显示 */}
      {!hideLogo && (
        <div className="sidebar-logo" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={() => navigate('/')}>
          <img src="./favicon.svg" alt="ToolBox" className="w-8 h-8 flex-shrink-0" />
          {!collapsed && <span className="text-sm font-semibold text-content-primary whitespace-nowrap">ToolBox</span>}
        </div>
      )}

      <nav className="sidebar-fixed" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {fixedItems.map((item) => (
          <NavItem
            key={item.id}
            icon={item.icon}
            title={item.title}
            active={item.active}
            collapsed={collapsed}
            onClick={() => navigate(item.path)}
            // 记事本已从常驻预载改为意图预载：悬停侧栏入口时提前拉取页面模块
            onMouseEnter={item.id === 'notes' ? () => preloadToolByIntent('notes') : undefined}
          />
        ))}
      </nav>

      {!collapsed && <div className="sidebar-divider" />}

      <nav className="sidebar-pinned" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {pinnedTools.length === 0 && !collapsed && (
          <div className="text-xs text-content-secondary px-3 py-2">右键工具卡片添加到此处</div>
        )}
        {!collapsed && pinnedTools.length > 0 ? (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={pinnedToolIds} strategy={verticalListSortingStrategy}>
              <div className="space-y-1">
                {pinnedTools.map((tool) => {
                  const iconElement = renderToolIcon(tool);
                  const plugin = installedPlugins.find((p) => p.id === tool.id);
                  return (
                    <SortableNavItem
                      key={tool.id}
                      id={tool.id}
                      icon={iconElement}
                      title={tool.name}
                      active={isActive(tool.path)}
                      onClick={() => {
                        if (plugin) {
                          pluginApi.openPluginWindow(tool.id);
                        } else {
                          navigate(tool.path);
                        }
                      }}
                      onRemove={() => removePinnedTool(tool.id)}
                    />
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>
        ) : (
          pinnedTools.map((tool) => {
              const iconElement = renderToolIcon(tool);
              const plugin = installedPlugins.find((p) => p.id === tool.id);
              return (
                <NavItem
                  key={tool.id}
                  icon={iconElement}
                  title={tool.name}
                  active={isActive(tool.path)}
                  collapsed={collapsed}
                  onClick={() => {
                    if (plugin) {
                      pluginApi.openPluginWindow(tool.id);
                    } else {
                      navigate(tool.path);
                    }
                  }}
                  onRemove={() => removePinnedTool(tool.id)}
                />
              );
            })
        )}
      </nav>

      <div className="sidebar-bottom" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {pluginButtons.length > 0 && !collapsed && <div className="sidebar-divider" />}
        {pluginButtons.length > 0 && (
          <div className={`flex items-center gap-1 px-1 ${collapsed ? 'flex-col' : 'mb-2'}`}>
            {pluginButtons.map((btn) => (
              <SidebarBottomButton key={btn.id} icon={btn.icon} title={btn.label} onClick={btn.onClick} />
            ))}
          </div>
        )}
        <div className={`flex items-center gap-1 px-1 ${collapsed ? 'flex-col' : ''}`}>
          <SidebarBottomButton icon={<User className="w-4 h-4" />} title={isAuthenticated ? '个人信息' : '登录'} active={isActive('/tools/profile') || isActive('/login')} onClick={() => navigate(isAuthenticated ? '/tools/profile' : '/login')} />
          {isAdmin && (
            <SidebarBottomButton icon={<LayoutDashboard className="w-4 h-4" />} title="管理" active={isStartsWith('/admin')} onClick={() => navigate('/admin')} />
          )}
          <SidebarBottomButton icon={<Settings className="w-4 h-4" />} title="设置" active={isStartsWith('/settings')} onClick={() => navigate('/settings')} />
          <SidebarBottomButton icon={<Info className="w-4 h-4" />} title="关于" active={isActive('/about')} onClick={() => navigate('/about')} />
        </div>
      </div>
    </aside>
  );
};

interface NavItemProps {
  icon: React.ReactNode;
  title: string;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
  onRemove?: () => void;
  onMouseEnter?: () => void;
}

const NavItem: React.FC<NavItemProps> = ({ icon, title, active, collapsed, onClick, onRemove, onMouseEnter }) => (
  <div className="relative group">
    {/* 收起态图标旁没有文字，用自定义气泡补提示；展开态文案已可见，不再提示 */}
    <Tooltip title={collapsed ? title : ''} position="right" className="w-full">
      <button
        className={`sidebar-nav-item w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium text-left ${
          active ? 'sidebar-nav-item--active text-button-text shadow-sm' : 'text-content-primary'
        } ${collapsed ? 'justify-center' : ''}`}
        onClick={onClick}
        onMouseEnter={onMouseEnter}
      >
        {collapsed ? <span className="w-5 h-5 flex-shrink-0 flex items-center justify-center">{icon}</span> : icon}
        {!collapsed && <span className="whitespace-nowrap">{title}</span>}
      </button>
    </Tooltip>
    {!collapsed && onRemove && (
      <Tooltip title="移除" className="absolute right-2 top-1/2 -translate-y-1/2">
        <button className="w-5 h-5 flex items-center justify-center rounded text-content-tertiary hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => { e.stopPropagation(); onRemove(); }}>
          <X className="w-3 h-3" />
        </button>
      </Tooltip>
    )}
  </div>
);

interface SortableNavItemProps {
  id: string;
  icon: React.ReactNode;
  title: string;
  active: boolean;
  onClick: () => void;
  onRemove?: () => void;
}

const SortableNavItem: React.FC<SortableNavItemProps> = ({ id, icon, title, active, onClick, onRemove }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, transition: SORT_TRANSITION });
  const style = { transform: CSS.Transform.toString(transform), transition: [transition, 'scale 180ms var(--ease-spring-overdamped)'].filter(Boolean).join(', '), zIndex: isDragging ? 50 : 'auto', opacity: isDragging ? 0.5 : 1, scale: isDragging ? 1.05 : 1 };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} className="relative group cursor-grab active:cursor-grabbing">
      <button
        className={`sidebar-nav-item w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium text-left ${
          active ? 'sidebar-nav-item--active text-button-text shadow-sm' : 'text-content-primary'
        }`}
        onClick={onClick}
      >
        {icon}
        <span className="whitespace-nowrap flex-1">{title}</span>
      </button>
      {onRemove && (
        <Tooltip title="移除" className="absolute right-2 top-1/2 -translate-y-1/2">
          <button className="w-5 h-5 flex items-center justify-center rounded text-content-tertiary hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => { e.stopPropagation(); onRemove(); }}>
            <X className="w-3 h-3" />
          </button>
        </Tooltip>
      )}
    </div>
  );
};

interface SidebarBottomButtonProps {
  icon: React.ReactNode;
  title: string;
  onClick: () => void;
  /** 当前路由命中该按钮时高亮（底部按钮此前完全无激活态） */
  active?: boolean;
}

// 气泡方向与主导航（NavItem 收起态）保持一致：统一从右侧弹出
const SidebarBottomButton: React.FC<SidebarBottomButtonProps> = ({ icon, title, onClick, active }) => (
  <Tooltip title={title} position="right">
    <button
      className={`sidebar-nav-item flex items-center justify-center w-8 h-8 rounded-md ${
        active ? 'sidebar-nav-item--active text-button-text' : 'text-content-primary'
      }`}
      onClick={onClick}
    >
      {icon}
    </button>
  </Tooltip>
);

export default React.memo(Sidebar);