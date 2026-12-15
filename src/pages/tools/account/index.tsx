import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Store, Globe, Mail, Phone, Building, FileText, Layers, Plus, Share2, Columns2, Rows3 } from 'lucide-react';
import { DndContext, closestCenter, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useDndSensors, SORT_TRANSITION } from '../../../hooks/useDndSensors';
import { PlatformVisibility } from '../../../types/account';
import { useAuthStore } from '../../../store/AuthStore';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { localStorageService, STORAGE_KEYS } from '../../../services/localStorageService';
import WebsitePanel, { type WebsiteListLayout } from './panels/WebsitePanel';
import ShopPanel from './panels/ShopPanel';
import SocialPanel from './panels/SocialPanel';
import EmailPanel from './panels/EmailPanel';
import PhonePanel from './panels/PhonePanel';
import CompanyPanel from './panels/CompanyPanel';
import CredentialPanel from './panels/CredentialPanel';
import GeneralPanel from './panels/GeneralPanel';
import ColumnSelector, { ColumnConfig } from '../../../components/ui/ColumnSelector';
import PlatformVisibilitySelector from '../../../components/ui/PlatformVisibilitySelector';
import { useIsCompactMode } from '../../../store/windowModeStore';
import { useOverflowItems } from '../../../hooks/useOverflowItems';
import OverflowMenu, { OverflowMenuItem } from '../../../components/ui/OverflowMenu';
import CompactSelector, { CompactSelectorItem } from '../../../components/ui/CompactSelector';

type PlatformType = 'website_account' | 'shops' | 'social' | 'emails' | 'phones' | 'companies' | 'credentials' | 'general';

interface PanelRef {
  openModal: () => void;
  setVisibleColumns: (columns: string[]) => void;
}

const columnConfigs: Record<PlatformType, ColumnConfig[]> = {
  website_account: [],
  shops: [
    { key: 'platform', label: '平台', defaultVisible: true },
    { key: 'shop_name', label: '店铺名称', defaultVisible: true },
    { key: 'account', label: '账号', defaultVisible: true },
    { key: 'contact_person', label: '联系人', defaultVisible: true },
    { key: 'phone', label: '手机', defaultVisible: true },
    { key: 'email', label: '邮箱' },
    { key: 'password', label: '密码' },
    { key: 'payment_password', label: '支付密码' },
    { key: 'shop_type', label: '店铺类型' },
    { key: 'corporation', label: '公司名称' },
    { key: 'alipay_account', label: '支付宝账号' },
    { key: 'alipay_password', label: '支付宝密码' },
    { key: 'address', label: '地址' },
    { key: 'base_deposit', label: '基础保证金' },
    { key: 'risk_deposit', label: '风险保证金' },
    { key: 'remark', label: '备注' },
  ],
  social: [
    { key: 'platform', label: '平台', defaultVisible: true },
    { key: 'user_name', label: '用户名', defaultVisible: true },
    { key: 'account', label: '账号', defaultVisible: true },
    { key: 'bind_company', label: '绑定企业', defaultVisible: true },
    { key: 'account_status', label: '状态', defaultVisible: true },
    { key: 'email', label: '邮箱' },
    { key: 'password', label: '密码' },
    { key: 'phone', label: '手机号' },
    { key: 'remark', label: '备注' },
  ],
  emails: [
    { key: 'platform', label: '平台', defaultVisible: true },
    { key: 'email', label: '邮箱', defaultVisible: true },
    { key: 'phone', label: '手机号', defaultVisible: true },
    { key: 'remark', label: '备注', defaultVisible: true },
    { key: 'password', label: '密码' },
    { key: 'verification_info', label: '验证信息' },
  ],
  phones: [
    { key: 'phone_number', label: '手机号', defaultVisible: true },
    { key: 'owner', label: '归属人', defaultVisible: true },
    { key: 'phone_operator', label: '运营商', defaultVisible: true },
    { key: 'phone_region', label: '归属地', defaultVisible: true },
    { key: 'status', label: '状态', defaultVisible: true },
    { key: 'remarks', label: '备注' },
  ],
  companies: [
    { key: 'name', label: '企业名称', defaultVisible: true },
    { key: 'unified_social_credit_code', label: '统一社会信用代码', defaultVisible: true },
    { key: 'legal_person', label: '法人', defaultVisible: true },
    { key: 'establishment_date', label: '成立日期' },
    { key: 'address', label: '注册地址' },
    { key: 'registered_capital', label: '注册资本' },
    { key: 'business_scope', label: '经营范围' },
  ],
  credentials: [
    { key: 'certificate_name', label: '证件名称', defaultVisible: true },
    { key: 'id_card_number', label: '证件号码', defaultVisible: true },
    { key: 'gender', label: '性别' },
    { key: 'birth_date', label: '出生日期' },
    { key: 'id_card_address', label: '身份证地址' },
    { key: 'bank_name', label: '开户行' },
    { key: 'bank_account', label: '银行账号' },
    { key: 'phone', label: '手机号' },
    { key: 'certificate_status', label: '状态', defaultVisible: true },
    { key: 'certificate_remark', label: '备注' },
  ],
  general: [
    { key: 'platform_name', label: '平台名称', defaultVisible: true },
    { key: 'account', label: '账号', defaultVisible: true },
    { key: 'password', label: '密码', defaultVisible: true },
    { key: 'notes', label: '备注', defaultVisible: true },
    { key: 'status', label: '状态', defaultVisible: true },
    { key: 'url', label: '网址' },
    { key: 'email', label: '邮箱' },
  ],
};

const getDefaultColumns = (platform: PlatformType): string[] => {
  return columnConfigs[platform]
    .filter(c => c.defaultVisible)
    .map(c => c.key);
};

const loadSavedColumns = (): Record<PlatformType, string[]> | null => {
  return localStorageService.get<Record<PlatformType, string[]>>(STORAGE_KEYS.ACCOUNT_COLUMNS, null as unknown as Record<PlatformType, string[]>);
};

const saveColumns = (columns: Record<PlatformType, string[]>) => {
  localStorageService.set(STORAGE_KEYS.ACCOUNT_COLUMNS, columns);
};

const loadPlatformVisibility = (): PlatformVisibility | null => {
  const saved = localStorageService.get<PlatformVisibility>(STORAGE_KEYS.PLATFORM_VISIBILITY, null as unknown as PlatformVisibility);
  if (saved) {
    const savedWithPassword = saved as PlatformVisibility & { password?: boolean };
    if ('password' in savedWithPassword && savedWithPassword.password !== undefined) {
      saved.website_account = savedWithPassword.password;
      delete (saved as unknown as Record<string, unknown>).password;
    }
    return saved;
  }
  return null;
};

const savePlatformVisibility = (visibility: PlatformVisibility) => {
  localStorageService.set(STORAGE_KEYS.PLATFORM_VISIBILITY, visibility);
};

const loadPlatformOrder = (): PlatformType[] => {
  const saved = localStorageService.get<string[]>(STORAGE_KEYS.PLATFORM_ORDER, []);
  if (saved.length > 0) {
    const validPlatforms: PlatformType[] = ['website_account', 'shops', 'social', 'emails', 'phones', 'companies', 'credentials', 'general'];
    const order = saved.map(p => p === 'password' ? 'website_account' : p)
                     .filter(p => validPlatforms.includes(p as PlatformType));
    
    const defaultOrder: PlatformType[] = ['website_account', 'shops', 'social', 'emails', 'phones', 'companies', 'credentials', 'general'];
    defaultOrder.forEach(p => {
      if (!order.includes(p)) {
        order.push(p);
      }
    });
    
    return order as PlatformType[];
  }
  return ['website_account', 'shops', 'social', 'emails', 'phones', 'companies', 'credentials', 'general'];
};

const savePlatformOrder = (order: PlatformType[]) => {
  localStorageService.set(STORAGE_KEYS.PLATFORM_ORDER, order);
};

const AccountManagerPage: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  useRequireAuth();
  // 小窗模式：平台页签与操作按钮分行，页签保持单行横向滚动
  const isCompact = useIsCompactMode();

  const [activePlatform, setActivePlatform] = useState<PlatformType>('website_account');
  const [websiteListLayout, setWebsiteListLayout] = useState<WebsiteListLayout>(() =>
    localStorageService.getString(STORAGE_KEYS.WEBSITE_ACCOUNT_LIST_LAYOUT) === 'double' ? 'double' : 'single'
  );
  const savedColumns = loadSavedColumns();
  
  const [visibleColumns, setVisibleColumns] = useState<Record<PlatformType, string[]>>(() => {
    if (savedColumns) {
      return savedColumns;
    }
    return {
      website_account: [],
      shops: getDefaultColumns('shops'),
      social: getDefaultColumns('social'),
      emails: getDefaultColumns('emails'),
      phones: getDefaultColumns('phones'),
      companies: getDefaultColumns('companies'),
      credentials: getDefaultColumns('credentials'),
      general: getDefaultColumns('general'),
    };
  });

  const [platformVisibility, setPlatformVisibility] = useState<PlatformVisibility>(() => {
    const saved = loadPlatformVisibility();
    if (saved) {
      return saved;
    }
    return {
      website_account: true,
      shops: true,
      social: true,
      emails: true,
      phones: true,
      companies: true,
      credentials: true,
      general: true,
    };
  });

  const [platformOrder, setPlatformOrder] = useState<PlatformType[]>(loadPlatformOrder);

  const sensors = useDndSensors();

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = platformOrder.findIndex(p => p === active.id);
      const newIndex = platformOrder.findIndex(p => p === over.id);
      const newOrder = arrayMove(platformOrder, oldIndex, newIndex);
      setPlatformOrder(newOrder);
      savePlatformOrder(newOrder);
    }
  }, [platformOrder]);

  const columnsRef = useRef<Record<PlatformType, string[]>>(visibleColumns);
  
  useEffect(() => {
    columnsRef.current = visibleColumns;
  }, [visibleColumns]);

  const websitePanelRef = useRef<PanelRef>(null);
  const shopPanelRef = useRef<PanelRef>(null);
  const socialPanelRef = useRef<PanelRef>(null);
  const emailPanelRef = useRef<PanelRef>(null);
  const phonePanelRef = useRef<PanelRef>(null);
  const companyPanelRef = useRef<PanelRef>(null);
  const credentialPanelRef = useRef<PanelRef>(null);
  const generalPanelRef = useRef<PanelRef>(null);

  useEffect(() => {
    saveColumns(columnsRef.current);
  }, [visibleColumns]);

  const updatePanelColumns = useCallback((columns?: string[]) => {
    const panels: Record<PlatformType, React.RefObject<PanelRef | null>> = {
      website_account: websitePanelRef,
      shops: shopPanelRef,
      social: socialPanelRef,
      emails: emailPanelRef,
      phones: phonePanelRef,
      companies: companyPanelRef,
      credentials: credentialPanelRef,
      general: generalPanelRef,
    };
    
    const currentPanel = panels[activePlatform];
    if (currentPanel?.current?.setVisibleColumns) {
      const targetColumns = columns || columnsRef.current[activePlatform];
      currentPanel.current.setVisibleColumns(targetColumns);
    }
  }, [activePlatform]);

  useEffect(() => {
    updatePanelColumns();
  }, [activePlatform, updatePanelColumns]);

  const handleColumnsChange = (columns: string[]) => {
    const newColumns = {
      ...columnsRef.current,
      [activePlatform]: columns
    };
    columnsRef.current = newColumns;
    updatePanelColumns(columns);
    setVisibleColumns(newColumns);
  };

  const platforms = [
    { id: 'website_account' as PlatformType, name: '网站', icon: Globe, showAddButton: true, addLabel: '添加网站账号' },
    { id: 'shops' as PlatformType, name: '店铺', icon: Store, showAddButton: true, addLabel: '添加店铺' },
    { id: 'social' as PlatformType, name: '社媒', icon: Share2, showAddButton: true, addLabel: '添加社媒账号' },
    { id: 'emails' as PlatformType, name: '邮箱', icon: Mail, showAddButton: true, addLabel: '添加邮箱' },
    { id: 'phones' as PlatformType, name: '手机号', icon: Phone, showAddButton: true, addLabel: '添加手机号' },
    { id: 'companies' as PlatformType, name: '企业信息', icon: Building, showAddButton: true, addLabel: '添加企业信息' },
    { id: 'credentials' as PlatformType, name: '证件信息', icon: FileText, showAddButton: true, addLabel: '添加证件信息' },
    { id: 'general' as PlatformType, name: '通用', icon: Layers, showAddButton: true, addLabel: '添加通用账号' },
  ];

  const handleAddClick = () => {
    const currentPlatform = platforms.find(p => p.id === activePlatform);
    if (!currentPlatform?.showAddButton) return;

    switch (activePlatform) {
      case 'website_account':
        websitePanelRef.current?.openModal?.();
        break;
      case 'shops':
        shopPanelRef.current?.openModal?.();
        break;
      case 'social':
        socialPanelRef.current?.openModal?.();
        break;
      case 'emails':
        emailPanelRef.current?.openModal?.();
        break;
      case 'phones':
        phonePanelRef.current?.openModal?.();
        break;
      case 'companies':
        companyPanelRef.current?.openModal?.();
        break;
      case 'credentials':
        credentialPanelRef.current?.openModal?.();
        break;
      case 'general':
        generalPanelRef.current?.openModal?.();
        break;
    }
  };

  const SortablePlatformTab: React.FC<{
    platform: typeof platforms[0];
    isActive: boolean;
    onClick: () => void;
  }> = ({ platform, isActive, onClick }) => {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: platform.id, transition: SORT_TRANSITION });
    const Icon = platform.icon;

    const style = {
      transform: CSS.Transform.toString(transform),
      transition,
      zIndex: isDragging ? 50 : 'auto',
      opacity: isDragging ? 0.5 : 1,
    };

    return (
      <div
        ref={setNodeRef}
        style={style}
        {...attributes}
        {...listeners}
        className="cursor-grab active:cursor-grabbing flex-shrink-0"
      >
        <button
          onClick={onClick}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 ${
            isActive
              ? 'bg-primary text-button-text'
              : 'bg-surface-secondary text-content-primary hover:bg-menu-hover'
          }`}
        >
          <Icon className="w-4 h-4" />
          {platform.name}
        </button>
      </div>
    );
  };

  const renderPanel = () => {
    if (!user) return null;
    
    switch (activePlatform) {
      case 'website_account':
        return <WebsitePanel userId={user.id} ref={websitePanelRef} listLayout={websiteListLayout} />;
      case 'shops':
        return <ShopPanel userId={user.id} ref={shopPanelRef} />;
      case 'social':
        return <SocialPanel userId={user.id} ref={socialPanelRef} />;
      case 'emails':
        return <EmailPanel userId={user.id} ref={emailPanelRef} />;
      case 'phones':
        return <PhonePanel userId={user.id} ref={phonePanelRef} />;
      case 'companies':
        return <CompanyPanel userId={user.id} ref={companyPanelRef} />;
      case 'credentials':
        return <CredentialPanel userId={user.id} ref={credentialPanelRef} />;
      case 'general':
        return <GeneralPanel userId={user.id} ref={generalPanelRef} />;
      default:
        return null;
    }
  };

  const visiblePlatforms = platforms
    .filter(p => platformVisibility[p.id])
    .sort((a, b) => platformOrder.indexOf(a.id) - platformOrder.indexOf(b.id));

  const currentPlatform = platforms.find(p => p.id === activePlatform);
  const websiteLayoutToggleLabel = websiteListLayout === 'single' ? '切换为双列' : '切换为单列';

  // 小窗：平台页签按可用宽度收拢，放不下的进「更多」下拉（大窗模式）
  const { containerRef, visible, overflow } = useOverflowItems(visiblePlatforms, (platform) => platform.id, { enabled: isCompact });

  const overflowMenuItems: OverflowMenuItem[] = overflow.map((platform) => ({
    key: platform.id,
    label: platform.name,
    active: activePlatform === platform.id,
    onClick: () => setActivePlatform(platform.id),
  }));

  // 小窗模式：所有平台收进 CompactSelector 下拉，原标签位置显示当前选中项
  const compactPlatformItems: CompactSelectorItem[] = visiblePlatforms.map((platform) => ({
    key: platform.id,
    label: platform.name,
    icon: <platform.icon size={14} />,
    active: activePlatform === platform.id,
    onClick: () => setActivePlatform(platform.id),
  }));

  return (
    <>
      <div className="h-full flex flex-col overflow-hidden">
          <div className={`flex-shrink-0 ${isCompact ? 'px-2' : 'px-4'}`}>
            <div className={`${isCompact ? 'flex items-center justify-between gap-1' : 'flex items-center justify-between'}`}>
              {isCompact ? (
                <CompactSelector
                  items={compactPlatformItems}
                  selectedKey={activePlatform}
                  title="切换平台"
                />
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext items={visiblePlatforms.map(p => p.id)} strategy={horizontalListSortingStrategy}>
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <div
                        ref={containerRef}
                        className="flex items-center gap-1 min-w-0 flex-1 flex-wrap"
                      >
                        {visible.map((platform) => (
                          <SortablePlatformTab
                            key={platform.id}
                            platform={platform}
                            isActive={activePlatform === platform.id}
                            onClick={() => setActivePlatform(platform.id)}
                          />
                        ))}
                      </div>
                      <OverflowMenu items={overflowMenuItems} variant="plain" />
                    </div>
                  </SortableContext>
                </DndContext>
              )}
              <div className={`flex items-center gap-1 ${isCompact ? 'justify-end' : ''}`}>
                {activePlatform === 'website_account' && !isCompact && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextLayout = websiteListLayout === 'single' ? 'double' : 'single';
                      setWebsiteListLayout(nextLayout);
                      localStorageService.setString(STORAGE_KEYS.WEBSITE_ACCOUNT_LIST_LAYOUT, nextLayout);
                    }}
                    className="p-2 text-content-secondary hover:text-content-primary hover:bg-menu-hover rounded-full transition-colors"
                    title={websiteLayoutToggleLabel}
                    aria-label={websiteLayoutToggleLabel}
                    aria-pressed={websiteListLayout === 'double'}
                  >
                    {websiteListLayout === 'single' ? <Columns2 size={16} /> : <Rows3 size={16} />}
                  </button>
                )}
                <PlatformVisibilitySelector
                  platforms={platforms}
                  visibility={platformVisibility}
                  onVisibilityChange={(visibility) => {
                    setPlatformVisibility(visibility);
                    savePlatformVisibility(visibility);
                  }}
                />
                {currentPlatform?.showAddButton && (
                  <button
                    onClick={handleAddClick}
                    className="p-2 text-content-secondary hover:text-content-primary dark:hover:text-white hover:bg-menu-hover rounded-full transition-colors"
                    title={currentPlatform.addLabel}
                  >
                    <Plus size={16} />
                  </button>
                )}
                {activePlatform !== 'website_account' && columnConfigs[activePlatform].length > 0 && (
                  <ColumnSelector
                    columns={columnConfigs[activePlatform]}
                    visibleColumns={visibleColumns[activePlatform]}
                    onColumnsChange={handleColumnsChange}
                  />
                )}
              </div>
            </div>
          </div>

          <div className={`flex-1 overflow-hidden ${isCompact ? 'p-2' : 'p-4'}`}>
          {renderPanel()}
        </div>
      </div>
    </>
  );
};

export default AccountManagerPage;