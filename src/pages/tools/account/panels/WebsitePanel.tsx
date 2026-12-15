import React, { useState, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react';
import { Plus, Edit, Trash2, Copy, Share2, Tag, ChevronDown, RefreshCw, ExternalLink, Eye, LogIn } from 'lucide-react';
import { DndContext, closestCenter, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useDndSensors, SORT_TRANSITION } from '../../../../hooks/useDndSensors';
import { websiteAccountService } from '../../../../services/WebsiteAccountService';
import { accountService } from '../../../../services/AccountService';
import { WebsiteAccount, WebsiteAccountCategory, WebsiteAccountRequest } from '../../../../types/websiteAccount';
import { Email, Phone } from '../../../../types/account';
import { useToastStore } from '../../../../store/toastStore';
import { useThemeStore } from '../../../../store/themeStore';
import { useNavSearch } from '../../../../contexts/NavSearchContext';
import LoadingSpinner from '../../../../components/ui/LoadingSpinner';
import Modal from '../../../../components/ui/Modal';
import ConfirmDialog from '../../../../components/ui/ConfirmDialog';
import Pagination from '../../../../components/ui/Pagination';
import ContextMenu, { ContextMenuItem } from '../../../../components/ui/ContextMenu';
import PreviewModal from '../../../../components/ui/PreviewModal';
import SelectWithCustom from '../../../../components/forms/SelectWithCustom';
import Select from '../../../../components/ui/Select';
import PasswordInput from '../../../../components/forms/PasswordInput';
import { logError } from '../../../../services/loggerService';
import { openUrl } from '../../../../services/browserService';
import { localStorageService, STORAGE_KEYS } from '../../../../services/localStorageService';
import AutoResizeTextarea from '../../../../components/ui/AutoResizeTextarea';
import { useIsCompactMode } from '../../../../store/windowModeStore';
import { useOverflowItems } from '../../../../hooks/useOverflowItems';
import { useHoverMenu } from '../../../../hooks/useHoverMenu';
import OverflowMenu, { OverflowMenuItem } from '../../../../components/ui/OverflowMenu';
import CompactSelector, { CompactSelectorItem } from '../../../../components/ui/CompactSelector';
import { useConfirmDialog } from '../../../../hooks/useConfirmDialog';
import { modalControlClass, modalTextareaClass } from '../shared';

const findCategoryById = (catList: WebsiteAccountCategory[], targetId: string): WebsiteAccountCategory | undefined => {
  for (const cat of catList) {
    if (cat.id === targetId) return cat;
    if (cat.children) {
      const found = findCategoryById(cat.children, targetId);
      if (found) return found;
    }
  }
  return undefined;
};

export type WebsiteListLayout = 'single' | 'double';

interface WebsitePanelProps {
  userId: string;
  listLayout: WebsiteListLayout;
}

interface WebsitePanelRef {
  openModal: () => void;
  setVisibleColumns: (columns: string[]) => void;
}

const SortableCategoryItem: React.FC<{
  category: WebsiteAccountCategory;
  isActive: boolean;
  isExpanded: boolean;
  onClick: (e: React.MouseEvent) => void;
  onArrowClick: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  getCategoryColor: (name: string) => { bg: string; text: string; dot: string };
}> = ({ category, isActive, isExpanded, onClick, onArrowClick, onContextMenu, getCategoryColor }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: category.id, transition: SORT_TRANSITION });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 'auto',
    opacity: isDragging ? 0.5 : 1,
    scale: isDragging ? 1.05 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className="relative z-10 flex-shrink-0 cursor-grab active:cursor-grabbing"
    >
      <button
        onClick={onClick}
        onContextMenu={onContextMenu}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-all duration-200 ${
          isActive
            ? 'bg-primary text-button-text'
            : 'bg-surface-secondary text-content-primary hover:bg-menu-hover'
        }`}
      >
        <div className={`w-1.5 h-1.5 rounded-full ${getCategoryColor(category.name).dot}`}></div>
        <span>{category.name}</span>
        {category.children && category.children.length > 0 && (
          <button
            onClick={(e) => { e.stopPropagation(); onArrowClick(e); }}
            className="ml-0.5 p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <ChevronDown className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
          </button>
        )}
      </button>
    </div>
  );
};

const WebsitePanel = forwardRef<WebsitePanelRef, WebsitePanelProps>(({ userId, listLayout }, ref) => {
  const addToast = useToastStore((state) => state.addToast);
  const isDark = useThemeStore((state) => state.isDark);
  const isCompact = useIsCompactMode();
  const isDoubleColumn = listLayout === 'double' && !isCompact;
  const { searchQuery, isSearchActive } = useNavSearch();

  const [categories, setCategories] = useState<WebsiteAccountCategory[]>([]);
  const [accounts, setAccounts] = useState<WebsiteAccount[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);

  const [showCategoryModal, setShowCategoryModal] = useState<boolean>(false);
  const [showItemModal, setShowItemModal] = useState<boolean>(false);
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [previewItem, setPreviewItem] = useState<WebsiteAccount | null>(null);
  const [editingCategory, setEditingCategory] = useState<WebsiteAccountCategory | null>(null);
  const [editingItem, setEditingItem] = useState<WebsiteAccount | null>(null);

  const [categoryForm, setCategoryForm] = useState<{ name: string; parent_id: string | null }>({ name: '', parent_id: null });
  const [accountForm, setAccountForm] = useState<WebsiteAccountRequest>({
    category_id: null, name: '', url: '', username: '', password: '',
    email: '', phone: '', security_question: '', date: '', status: 'active', notes: ''
  });

  const [selectedParentCategory, setSelectedParentCategory] = useState<string | null>(null);

  const [emails, setEmails] = useState<Email[]>([]);
  const [phones, setPhones] = useState<Phone[]>([]);

  // 大窗模式主分类的悬浮子菜单：进入即展开、离开延迟关闭，同一时刻只展开一个
  const { openKey: openCategoryId, closeMenu: closeCategoryMenu, toggleMenu: toggleCategoryMenu, getTriggerProps: getCategoryTriggerProps } = useHoverMenu();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.category-dropdown-container')) {
        closeCategoryMenu();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [closeCategoryMenu]);

  const sensors = useDndSensors();

  const handleCategoriesDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      setCategories(prev => {
        const newCategories = arrayMove(prev, prev.findIndex(cat => cat.id === active.id), prev.findIndex(cat => cat.id === over.id));
        
        const mainCategoryIds = newCategories
          .filter(cat => cat.parent_id === null)
          .map(cat => cat.id);
        
        localStorageService.set(`${STORAGE_KEYS.WEBSITE_ACCOUNT_CATEGORY_ORDER}_${userId}`, mainCategoryIds);
        
        return newCategories;
      });
    }
  }, [userId]);

  const [contextMenu, setContextMenu] = useState<{
    isOpen: boolean; x: number; y: number; type: 'item' | 'category' | 'empty'; targetId?: string;
  }>({ isOpen: false, x: 0, y: 0, type: 'empty' });

  const { confirmDialog, handleOpenConfirmDialog, handleCloseConfirmDialog } = useConfirmDialog();

  const categoryColors = [
    { bg: 'bg-blue-50', text: 'text-blue-600', dot: 'bg-blue-500' },
    { bg: 'bg-green-50', text: 'text-green-600', dot: 'bg-green-500' },
    { bg: 'bg-purple-50', text: 'text-purple-600', dot: 'bg-purple-500' },
    { bg: 'bg-pink-50', text: 'text-pink-600', dot: 'bg-pink-500' },
    { bg: 'bg-yellow-50', text: 'text-yellow-600', dot: 'bg-yellow-500' },
    { bg: 'bg-orange-50', text: 'text-orange-600', dot: 'bg-orange-500' },
    { bg: 'bg-cyan-50', text: 'text-cyan-600', dot: 'bg-cyan-500' },
    { bg: 'bg-red-50', text: 'text-red-600', dot: 'bg-red-500' },
    { bg: 'bg-indigo-50', text: 'text-indigo-600', dot: 'bg-indigo-500' },
    { bg: 'bg-teal-50', text: 'text-teal-600', dot: 'bg-teal-500' },
  ];

  const getCategoryColor = (categoryName: string) => {
    const hash = categoryName.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    return categoryColors[hash % categoryColors.length];
  };

  const loadCategories = useCallback(async () => {
    try {
      setLoading(true);
      const response = await websiteAccountService.getCategories(userId);
      
      const savedOrder = localStorageService.get<string[]>(`${STORAGE_KEYS.WEBSITE_ACCOUNT_CATEGORY_ORDER}_${userId}`, []);
      let sortedCategories = response;
      
      if (savedOrder.length > 0) {
        const sortedMainCategories: WebsiteAccountCategory[] = [];
        const remainingMainCategories: WebsiteAccountCategory[] = [...response];
        
        for (const id of savedOrder) {
          const index = remainingMainCategories.findIndex(c => c.id === id);
          if (index !== -1) {
            sortedMainCategories.push(remainingMainCategories.splice(index, 1)[0]);
          }
        }
        
        sortedCategories = [...sortedMainCategories, ...remainingMainCategories];
      }
      
      setCategories(sortedCategories);
    } catch (error) {
      logError('加载分类失败', 'WebsitePanel', error as Error);
      addToast({ message: '加载分类失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [userId, addToast]);

  const loadEmails = useCallback(async () => {
    try {
      const result = await accountService.getEmails(userId, 1, 100);
      setEmails(result.list);
    } catch (error) {
      logError('加载邮箱数据失败', 'WebsitePanel', error as Error);
    }
  }, [userId]);

  const loadPhones = useCallback(async () => {
    try {
      const result = await accountService.getPhones(userId, 1, 100);
      setPhones(result.list);
    } catch (error) {
      logError('加载手机数据失败', 'WebsitePanel', error as Error);
    }
  }, [userId]);

  useEffect(() => {
    loadCategories();
    loadEmails();
    loadPhones();
  }, [loadCategories, loadEmails, loadPhones]);

  const loadAccounts = useCallback(async (pageNum: number = 1, categoryId?: string | null, categoriesList?: WebsiteAccountCategory[]) => {
    try {
      setLoading(true);
      let result;

      if (isSearchActive && searchQuery.trim()) {
        result = await websiteAccountService.searchAccounts(userId, searchQuery.trim(), pageNum, pageSize);
      } else {
        const currentCategories = categoriesList || categories;
        const currentCategoryId = categoryId !== undefined ? categoryId : selectedCategory;

        if (currentCategoryId) {
          const collectCategoryIds = (category: WebsiteAccountCategory): string[] => {
            const ids: string[] = [category.id];
            if (category.children && category.children.length > 0) {
              for (const child of category.children) {
                ids.push(...collectCategoryIds(child));
              }
            }
            return ids;
          };

          const category = findCategoryById(currentCategories, currentCategoryId);
          const categoryFilter = category ? collectCategoryIds(category) : undefined;
          result = await websiteAccountService.getAccounts(userId, categoryFilter, pageNum, pageSize);
        } else {
          result = await websiteAccountService.getAccounts(userId, undefined, pageNum, pageSize);
        }
      }

      setAccounts(result.list);
      setTotal(result.total);
      setCurrentPage(pageNum);
    } catch (error) {
      logError('加载账号列表失败', 'WebsitePanel', error as Error);
      addToast({ message: '加载账号失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [userId, isSearchActive, searchQuery, categories, selectedCategory, pageSize, addToast]);

  // 仅更新每页条数，由现有加载逻辑统一重置页码并刷新数据
  useEffect(() => {
    setPageSize(isDoubleColumn ? 20 : 10);
  }, [isDoubleColumn]);

  useEffect(() => {
    if (categories.length > 0) {
      setCurrentPage(1);
      loadAccounts(1);
    }
  }, [categories, selectedCategory, loadAccounts]);

  useEffect(() => {
    if (currentPage > 1 && categories.length > 0) {
      loadAccounts(currentPage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, categories]);

  const handleCategorySelect = useCallback((categoryId: string | null) => {
    setSelectedCategory(categoryId);
    setCurrentPage(1);
    loadAccounts(1, categoryId);
  }, [loadAccounts]);

  // 小窗：分类按可用宽度收拢，放不下的进「更多」下拉（大窗模式）
  const categoryBarItems: Array<{ key: string; category?: WebsiteAccountCategory }> = [
    { key: 'all' },
    ...categories.map((category) => ({ key: category.id, category })),
  ];
  const { containerRef, visible, overflow } = useOverflowItems(categoryBarItems, (item) => item.key, { enabled: isCompact });

  // 小窗模式：主分类收进 CompactSelector 下拉，原分类位置显示当前选中项
  const mainCategories = categories.filter(c => !c.parent_id);
  // 小窗模式：「全部」固定为第一个标签，不进下拉列表
  const compactCategoryItems: CompactSelectorItem[] = mainCategories.map((category) => ({
    key: category.id,
    label: category.name,
    color: getCategoryColor(category.name).dot.replace('bg-', '').replace('-500', ''),
    active: selectedCategory === category.id,
    onClick: () => handleCategorySelect(category.id),
    onContextMenu: (e: React.MouseEvent) => handleContextMenu(e, 'category', category.id),
  }));

  // 小窗模式：主分类 + 子分类 两级 CompactSelector
  // 选中子分类时，通过 parent_id 回溯到主分类，保证两级选择器都可见
  const selectedCategoryData = selectedCategory ? findCategoryById(categories, selectedCategory) : null;
  const activeMainCategory = selectedCategoryData?.parent_id
    ? findCategoryById(categories, selectedCategoryData.parent_id)
    : (selectedCategoryData?.parent_id ? null : selectedCategoryData);
  const activeMainCategoryChildren = activeMainCategory?.children || [];
  const selectedChildCategory = selectedCategoryData?.parent_id ? selectedCategoryData : null;

  // 小窗模式：子分类 CompactSelector 选项（基于当前主分类的子分类列表）
  const compactChildItems: CompactSelectorItem[] = activeMainCategoryChildren.map((child) => ({
    key: child.id,
    label: child.name,
    color: getCategoryColor(child.name).dot.replace('bg-', '').replace('-500', ''),
    active: selectedCategory === child.id,
    onClick: () => handleCategorySelect(child.id),
    onContextMenu: (e: React.MouseEvent) => handleContextMenu(e, 'category', child.id),
  }));

  const openCategoryModal = useCallback((category: WebsiteAccountCategory | null = null, parentCategory: WebsiteAccountCategory | null = null) => {
    if (category) {
      setEditingCategory(category);
      setCategoryForm({ name: category.name, parent_id: category.parent_id });
    } else if (parentCategory) {
      setEditingCategory(null);
      setCategoryForm({ name: '', parent_id: parentCategory.id });
    } else {
      setEditingCategory(null);
      setCategoryForm({ name: '', parent_id: null });
    }
    setShowCategoryModal(true);
  }, []);

  const saveCategory = useCallback(async () => {
    if (!categoryForm.name.trim()) return;
    try {
      setLoading(true);
      if (editingCategory) {
        await websiteAccountService.updateCategory(userId, editingCategory.id, categoryForm);
        addToast({ message: '分类更新成功', type: 'success' });
      } else {
        await websiteAccountService.createCategory(userId, categoryForm);
        addToast({ message: '分类创建成功', type: 'success' });
      }
      await loadCategories();
      setShowCategoryModal(false);
    } catch (error) {
      logError('保存分类失败', 'WebsitePanel', error as Error);
      addToast({ message: '保存分类失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [categoryForm, editingCategory, userId, loadCategories, addToast]);

  const handleDeleteCategory = useCallback(async (categoryId: string) => {
    try {
      setLoading(true);
      await websiteAccountService.deleteCategory(userId, categoryId);
      await loadCategories();
      if (selectedCategory === categoryId) {
        setSelectedCategory(null);
      }
      addToast({ message: '分类删除成功', type: 'success' });
    } catch (error) {
      logError('删除分类失败', 'WebsitePanel', error as Error);
      addToast({ message: '删除分类失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [userId, loadCategories, selectedCategory, addToast]);

  useImperativeHandle(ref, () => ({
    openModal: () => openItemModal(null),
    setVisibleColumns: () => {}
  }));

  const openItemModal = useCallback((item: WebsiteAccount | null = null) => {
    setEditingItem(item);
    const today = new Date().toISOString().split('T')[0];

    if (item) {
      setAccountForm({
        category_id: item.category_id, name: item.name, url: item.url, username: item.username,
        password: item.password, email: item.email, phone: item.phone,
        security_question: item.security_question, date: item.date, status: item.status, notes: item.notes
      });
      const itemCategory = findCategoryById(categories, item.category_id || '');
      if (itemCategory) {
        if (itemCategory.parent_id) {
          const parentCat = findCategoryById(categories, itemCategory.parent_id);
          setSelectedParentCategory(parentCat?.id || null);
        } else {
          setSelectedParentCategory(itemCategory.id);
        }
      } else {
        setSelectedParentCategory(null);
      }
    } else {
      const mainCategories = categories.filter(c => !c.parent_id);
      const defaultCategory = mainCategories.length > 0 ? mainCategories[0].id : null;
      setSelectedParentCategory(defaultCategory);
      setAccountForm({
        category_id: defaultCategory || null, name: '', url: '', username: '', password: '',
        email: '', phone: '', security_question: '', date: today, status: 'active', notes: ''
      });
    }
    setShowItemModal(true);
  }, [categories]);

  const saveItem = useCallback(async () => {
    if (!accountForm.name.trim() || !accountForm.password.trim()) return;
    try {
      setLoading(true);
      if (editingItem) {
        await websiteAccountService.updateAccount(userId, editingItem.id, accountForm);
      } else {
        await websiteAccountService.createAccount(userId, accountForm);
      }
      addToast({ message: editingItem ? '更新成功' : '创建成功', type: 'success' });
      await loadAccounts(1);
      setShowItemModal(false);
      setEditingItem(null);
    } catch (error) {
      logError('保存失败', 'WebsitePanel', error as Error);
      addToast({ message: '保存失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [accountForm, editingItem, userId, loadAccounts, addToast]);

  const handleDeleteItem = useCallback(async (id: string) => {
    try {
      setLoading(true);
      await websiteAccountService.deleteAccount(userId, id);
      addToast({ message: '删除成功', type: 'success' });
      await loadAccounts(currentPage);
    } catch (error) {
      logError('删除失败', 'WebsitePanel', error as Error);
      addToast({ message: '删除失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [userId, loadAccounts, currentPage, addToast]);

  const handleCopyPassword = useCallback(async (password: string) => {
    try {
      await navigator.clipboard.writeText(password);
      addToast({ message: '密码已复制到剪贴板', type: 'success' });
    } catch (error) {
      logError('复制密码失败', 'WebsitePanel', error as Error);
      addToast({ message: '浏览器权限限制，请手动复制', type: 'warning' });
    }
  }, [addToast]);

  const handleCopyText = useCallback(async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast({ message, type: 'success' });
    } catch (error) {
      logError('复制失败', 'WebsitePanel', error as Error);
      addToast({ message: '浏览器权限限制，请手动复制', type: 'warning' });
    }
  }, [addToast]);

  const handleSharePassword = useCallback(async (account: WebsiteAccount) => {
    try {
      let shareContent = `${account.name}\n`;
      shareContent += account.url ? `网址: ${account.url}\n` : '';
      shareContent += account.username ? `用户名: ${account.username}\n` : '';
      shareContent += `密码: ${account.password}\n`;
      shareContent += account.email ? `邮箱: ${account.email}\n` : '';
      shareContent += account.phone ? `手机号: ${account.phone}\n` : '';
      shareContent += account.security_question ? `密保: ${account.security_question}\n` : '';
      shareContent += account.notes ? `备注: ${account.notes}\n` : '';
      await navigator.clipboard.writeText(shareContent.trim());
      addToast({ message: '账号信息已复制到剪贴板', type: 'success' });
    } catch (error) {
      logError('分享账号失败', 'WebsitePanel', error as Error);
      addToast({ message: '浏览器权限限制，请手动复制', type: 'warning' });
    }
  }, [addToast]);

  const handleQuickLogin = useCallback((account: WebsiteAccount) => {
    if (account.url) {
      openUrl(account.url);
    }
    const fields: QuickLoginField[] = [
      { label: '用户名', value: account.username },
      { label: '密码', value: account.password },
      { label: '邮箱', value: account.email },
      { label: '电话', value: account.phone }
    ].filter(f => f.value);
    window.electron?.openQuickLogin({ title: account.name, url: account.url, isDark, fields });
  }, [isDark]);

  const handleRowClick = useCallback((account: WebsiteAccount) => {
    setPreviewItem(account);
    setShowPreviewModal(true);
  }, []);

  const generatePassword = useCallback(() => {
    const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
    let password = '';
    for (let i = 0; i < 16; i++) {
      password += charset.charAt(Math.floor(Math.random() * charset.length));
    }
    setAccountForm(prev => ({ ...prev, password }));
  }, []);

  const handlePageChange = useCallback((newPage: number) => {
    setCurrentPage(newPage);
    loadAccounts(newPage);
  }, [loadAccounts]);

  const handlePageSizeChange = useCallback((newPageSize: number) => {
    setPageSize(newPageSize);
    setCurrentPage(1);
    loadAccounts(1);
  }, [loadAccounts]);

  const handleContextMenu = useCallback((e: React.MouseEvent, type: 'item' | 'category' | 'empty', targetId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ isOpen: true, x: e.clientX, y: e.clientY, type, targetId });
  }, []);

  const overflowMenuItems: OverflowMenuItem[] = overflow.map((item) => ({
    key: item.key,
    label: item.category?.name ?? '全部',
    active: item.category ? selectedCategory === item.category.id : selectedCategory === null,
    onClick: () => handleCategorySelect(item.category?.id ?? null),
    onContextMenu: item.category ? (e) => handleContextMenu(e, 'category', item.category!.id) : undefined,
  }));

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(prev => ({ ...prev, isOpen: false }));
  }, []);

  const getContextMenuItems = useCallback((): ContextMenuItem[] => {
    if (contextMenu.type === 'item' && contextMenu.targetId) {
      const account = accounts.find(p => p.id === contextMenu.targetId);
      if (!account) return [];

      return [
         { id: 'quick-login', label: '便捷登录', icon: <LogIn className="w-4 h-4" />, onClick: () => { handleQuickLogin(account); handleCloseContextMenu(); } },
        { id: 'view', label: '查看详情', icon: <Eye className="w-4 h-4" />, onClick: () => { handleRowClick(account); handleCloseContextMenu(); } },
        { id: 'copy-username', label: '复制账号', icon: <Copy className="w-4 h-4" />, onClick: () => { handleCopyText(account.username || '', '用户名已复制'); handleCloseContextMenu(); } },
        { id: 'copy-pwd', label: '复制密码', icon: <Copy className="w-4 h-4" />, onClick: () => { handleCopyPassword(account.password); handleCloseContextMenu(); } },    
        { id: 'divider1', label: '', divider: true },
        { id: 'edit', label: '编辑', icon: <Edit className="w-4 h-4" />, onClick: async () => { await openItemModal(account); handleCloseContextMenu(); } },
        { id: 'divider2', label: '', divider: true },
        { id: 'delete', label: '删除', icon: <Trash2 className="w-4 h-4" />, onClick: () => handleOpenConfirmDialog('删除确认', '确定要删除这个账号吗？', () => handleDeleteItem(account.id)) }
      ];
    }

    if (contextMenu.type === 'category' && contextMenu.targetId) {
      const category = findCategoryById(categories, contextMenu.targetId);
      if (!category) return [];

      return [
        { id: 'edit', label: '编辑', icon: <Edit className="w-4 h-4" />, onClick: () => { openCategoryModal(category); handleCloseContextMenu(); } },
        { id: 'add-category', label: '添加分类', icon: <Tag className="w-4 h-4" />, onClick: () => { openCategoryModal(); handleCloseContextMenu(); } },
        { id: 'add-subcategory', label: '添加子分类', icon: <Plus className="w-4 h-4" />, onClick: () => { openCategoryModal(null, category); handleCloseContextMenu(); } },
        { id: 'divider1', label: '', divider: true },
        { id: 'delete', label: '删除', icon: <Trash2 className="w-4 h-4" />, onClick: () => handleOpenConfirmDialog('删除确认', '确定要删除这个分类吗？', () => handleDeleteCategory(category.id)) }
      ];
    }

    if (contextMenu.type === 'empty') {
      return [
        { id: 'add-account', label: '添加账号', icon: <Plus className="w-4 h-4" />, onClick: async () => { await openItemModal(); handleCloseContextMenu(); } },
        { id: 'add-category', label: '添加分类', icon: <Tag className="w-4 h-4" />, onClick: () => { openCategoryModal(); handleCloseContextMenu(); } }
      ];
    }

    return [];
  }, [contextMenu.type, contextMenu.targetId, accounts, categories, handleCloseContextMenu, handleOpenConfirmDialog, handleCopyPassword, handleCopyText, handleQuickLogin, handleDeleteCategory, handleDeleteItem, openItemModal, openCategoryModal, handleRowClick]);

  const renderAccountItem = (account: WebsiteAccount) => (
    <div key={account.id} className="bg-surface-secondary rounded-lg p-3 cursor-pointer hover:bg-menu-hover transition-colors" onClick={() => handleRowClick(account)} onContextMenu={(e) => handleContextMenu(e, 'item', account.id)}>
      <div className="flex items-center gap-3">
        <div className="flex-shrink-0 flex flex-col items-center">
          <svg className="w-5 h-5" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
            <path d="M504.32 513.1264m-450.816 0a450.816 450.816 0 1 0 901.632 0 450.816 450.816 0 1 0-901.632 0Z" fill="#E9F4FF" />
            <path d="M656.384 365.7728h167.3728c16.4352 0 29.7984-13.3632 29.7984-29.7984 0-16.4352-13.3632-29.7984-29.7984-29.7984H656.384a29.7984 29.7984 0 1 0 0 59.5968zM823.7056 458.2912h-144.5376c-16.4352 0-29.7984 13.3632-29.7984 29.7984 0 16.4352 13.3632 29.7984 29.7984 29.7984h144.5376a29.7984 29.7984 0 1 0 0-59.5968zM823.7056 620.2368h-72.2432c-16.4352 0-29.7984 13.3632-29.7984 29.7984 0 16.4352 13.3632 29.7984 29.7984 29.7984h72.2432a29.7984 29.7984 0 1 0 0-59.5968zM524.4928 471.2448C558.08 444.3136 579.584 402.944 579.584 356.608c0-81.1008-65.9456-147.0464-147.0464-147.0464-81.1008 0-147.0464 65.9456-147.0464 147.0464 0 46.2848 21.5552 87.6544 55.0912 114.6368-105.1648 33.3824-181.6064 131.8912-181.6064 247.9104 0 32.6656 26.5728 59.1872 59.1872 59.1872h428.6464c32.6656 0 59.1872-26.5728 59.1872-59.1872 0.1024-116.0192-76.3392-214.528-181.504-247.9104z m8.2432 230.5024H332.3904c-16.4352 0-29.7984-13.3632-29.7984-29.7984s13.3632-29.7984 29.7984-29.7984h200.3456c16.4352 0 29.7984 13.3632 29.7984 29.7984s-13.3632 29.7984-29.7984 29.7984z" fill="#2595E8" />
            <path d="M714.3936 306.176H656.384c-16.4352 0-29.7984 13.3632-29.7984 29.7984 0 16.4352 13.3632 29.7984 29.7984 29.7984h64.5632c-0.768-20.2752-2.9696-40.192-6.5536-59.5968zM679.168 458.2912c-16.4352 0-29.7984 13.3632-29.7984 29.7984 0 16.4352 13.3632 29.7984 29.7984 29.7984h19.0464c6.7072-19.2512 12.032-39.168 15.872-59.5968h-34.9184zM524.4928 471.2448C558.08 444.3136 579.584 402.944 579.584 356.608c0-81.0496-65.9456-147.0464-147.0464-147.0464-81.0496 0-147.0464 65.9456-147.0464 147.0464 0 46.2848 21.5552 87.6544 55.0912 114.6368-105.1648 33.3824-181.6064 131.8912-181.6064 247.9104 0 32.6656 26.5728 59.1872 59.1872 59.1872h208.1792c103.4752-31.1296 189.8496-101.5808 241.8688-194.048-32.3584-53.1456-83.2512-93.8496-143.7184-113.0496z m8.2432 230.5024H332.3904c-16.4352 0-29.7984-13.3632-29.7984-29.7984 0-16.4352 13.3632-29.7984 29.7984-29.7984h200.3456a29.7984 29.7984 0 1 1 0 59.5968z" fill="#3A9CED" />
            <path d="M169.0112 647.9872c8.0896 0.4608 16.2304 0.768 24.4224 0.768 139.6736 0 263.168-69.1712 338.2784-175.0528-2.4064-0.8192-4.7616-1.6896-7.168-2.4576 10.2912-8.2944 19.456-17.92 27.1872-28.6208 7.4752-12.8512 14.2848-26.112 20.4288-39.8336 4.8128-14.5408 7.5264-30.0544 7.5264-46.2336 0-81.0496-65.9456-147.0464-147.0464-147.0464-81.0496 0-147.0464 65.9456-147.0464 147.0464 0 46.2848 21.5552 87.6544 55.0912 114.6368-82.8416 26.3168-147.8144 92.9792-171.6736 176.7936z" fill="#59ADF8" />
            <path d="M482.5088 218.3168c-15.616-5.632-32.4096-8.7552-49.92-8.7552-81.0496 0-147.0464 65.9456-147.0464 147.0464 0 30.1056 9.1648 58.112 24.7808 81.4592 80.1792-50.688 141.7216-128.0512 172.1856-219.7504z" fill="#6BC2FC" />
          </svg>
          {account.category_name && <span className={`mt-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full ${getCategoryColor(account.category_name).bg} ${getCategoryColor(account.category_name).text}`}>{account.category_name}</span>}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-content-primary truncate">
              {account.url ? (
                <button 
                  onClick={(e) => { e.stopPropagation(); openUrl(account.url); }}
                  className="flex items-center gap-1 text-primary hover:text-primary-hover transition-colors truncate"
                  title="点击打开网站"
                >
                  <span className="truncate">{account.name}</span>
                  <ExternalLink className="w-3 h-3 flex-shrink-0" />
                </button>
              ) : account.name}
            </h3>
            <span className={`flex-shrink-0 px-1.5 py-0.5 text-[10px] font-medium rounded-full ${account.status === 'active' ? 'bg-green-50 text-green-600' : account.status === 'inactive' ? 'bg-yellow-50 text-yellow-600' : 'bg-red-50 text-red-600'}`}>
              {account.status === 'active' ? '活跃' : account.status === 'inactive' ? '非活跃' : '已过期'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-content-secondary mt-1">
            {account.username && <div className="flex items-center gap-1.5"><span className="font-medium text-content-secondary">账号:</span><span className="text-content-primary truncate max-w-[100px]">{account.username}</span><button onClick={(e) => { e.stopPropagation(); handleCopyText(account.username, '用户名已复制'); }} className="text-content-tertiary hover:text-content-secondary dark:hover:text-content-secondary p-0.5 rounded hover:bg-menu-hover dark:hover:bg-surface transition-colors" title="复制用户名"><Copy className="w-3 h-3" /></button></div>}
            {account.email && <div className="flex items-center gap-1.5"><span className="font-medium text-content-secondary">邮箱:</span><span className="text-content-primary truncate max-w-[120px]">{account.email}</span><button onClick={(e) => { e.stopPropagation(); handleCopyText(account.email, '邮箱已复制'); }} className="text-content-tertiary hover:text-content-secondary dark:hover:text-content-secondary p-0.5 rounded hover:bg-menu-hover dark:hover:bg-surface transition-colors" title="复制邮箱"><Copy className="w-3 h-3" /></button></div>}
            {account.phone && <div className="flex items-center gap-1.5"><span className="font-medium text-content-secondary">手机:</span><span className="text-content-primary">{account.phone}</span><button onClick={(e) => { e.stopPropagation(); handleCopyText(account.phone, '手机号已复制'); }} className="text-content-tertiary hover:text-content-secondary dark:hover:text-content-secondary p-0.5 rounded hover:bg-menu-hover dark:hover:bg-surface transition-colors" title="复制手机号"><Copy className="w-3 h-3" /></button></div>}
            {account.notes && <div className="flex items-center gap-1.5"><span className="font-medium text-content-secondary">备注:</span><span className="text-content-primary truncate max-w-[120px]">{account.notes}</span></div>}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button onClick={(e) => { e.stopPropagation(); handleCopyPassword(account.password); }} className="p-1.5 text-content-tertiary hover:text-content-secondary dark:hover:text-content-secondary rounded-md hover:bg-menu-hover dark:hover:bg-surface transition-colors" title="复制密码">
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
              <path d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          <button onClick={(e) => { e.stopPropagation(); handleSharePassword(account); }} className="p-1.5 text-content-tertiary hover:text-content-secondary dark:hover:text-content-secondary rounded-md hover:bg-menu-hover dark:hover:bg-surface transition-colors" title="分享账号">
            <Share2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-full flex flex-col" onClick={handleCloseContextMenu}>
      <div className={`${isCompact ? 'mb-2' : 'mb-4'} flex-shrink-0`}>
        <div className={`${isCompact ? 'flex flex-col items-stretch gap-1' : 'flex items-center justify-between'}`}>
          <div className="flex-1 min-w-0 category-dropdown-container relative">
            <div className={isCompact ? 'py-1' : 'rounded-lg px-3'}>
              {isCompact ? (
                <div className="flex items-center gap-1 min-w-0">
                  {/* 「全部」固定为第一个标签，不进下拉 */}
                  <button
                    onClick={() => handleCategorySelect(null)}
                    className={`text-xs px-2.5 py-1 rounded-full transition-colors flex-shrink-0 whitespace-nowrap ${selectedCategory === null ? 'bg-primary text-button-text' : 'bg-surface-secondary text-content-primary hover:bg-menu-hover'}`}
                  >
                    全部
                  </button>
                  {/* 主分类 CompactSelector */}
                  <CompactSelector
                    items={compactCategoryItems}
                    selectedKey={selectedCategoryData?.parent_id ? selectedCategoryData.parent_id : (selectedCategory ?? '')}
                    title="切换分类"
                    emptyText="暂无分类"
                  />
                  {/* 子分类 CompactSelector（选中主分类且有子分类时显示） */}
                  {activeMainCategoryChildren.length > 0 && (
                    <CompactSelector
                      items={compactChildItems}
                      selectedKey={selectedChildCategory?.id ?? ''}
                      title="切换子分类"
                      emptyText="暂无子分类"
                      isSubLevel
                    />
                  )}
                </div>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleCategoriesDragEnd}
                >
                  <SortableContext items={categories.map(c => c.id)} strategy={horizontalListSortingStrategy}>
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        ref={containerRef}
                        className="flex items-center min-w-0 flex-1 gap-2 flex-wrap"
                      >
                        {visible.map((item) =>
                          item.category ? (
                            <div
                              key={item.key}
                              className="relative"
                              {...getCategoryTriggerProps(item.category.id)}
                            >
                              <SortableCategoryItem
                                category={item.category}
                                isActive={selectedCategory === item.category.id}
                                isExpanded={openCategoryId === item.category.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCategorySelect(item.category!.id);
                                }}
                                onArrowClick={(e) => {
                                  e.stopPropagation();
                                  toggleCategoryMenu(item.category!.id);
                                }}
                                onContextMenu={(e) => handleContextMenu(e, 'category', item.category!.id)}
                                getCategoryColor={getCategoryColor}
                              />
                              {item.category.children && item.category.children.length > 0 && openCategoryId === item.category.id && (
                                /* 外层 pt-1 负责与分类标签的视觉间距，同时把间距纳入悬浮区域，避免鼠标跨越空隙时菜单关闭 */
                                <div className="absolute top-full left-0 pt-1 z-20">
                                  <div className="bg-bg-primary rounded-lg shadow-lg border border-border min-w-[120px] max-w-[180px] py-1">
                                    {item.category.children.map(child => (
                                      <button
                                        key={child.id}
                                        onClick={() => {
                                          handleCategorySelect(child.id);
                                          closeCategoryMenu();
                                        }}
                                        onContextMenu={(e) => handleContextMenu(e, 'category', child.id)}
                                        className={`w-full flex items-center gap-1.5 px-3 py-1.5 text-left text-xs transition-colors ${
                                          selectedCategory === child.id
                                            ? 'bg-surface-secondary text-content-primary'
                                            : 'text-text-primary hover:bg-bg-secondary'
                                        }`}
                                      >
                                        <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${getCategoryColor(child.name).dot}`}></div>
                                        <span className="truncate">{child.name}</span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <button
                              key={item.key}
                              onClick={() => handleCategorySelect(null)}
                              className={`text-xs px-2.5 py-1 rounded-full transition-colors flex-shrink-0 whitespace-nowrap ${selectedCategory === null ? 'bg-primary text-button-text' : 'bg-surface-secondary text-content-primary hover:bg-menu-hover'}`}
                            >
                              全部
                            </button>
                          )
                        )}
                        {categories.length === 0 && (
                          <div className="text-xs text-content-tertiary">暂无分类</div>
                        )}
                      </div>
                      <OverflowMenu items={overflowMenuItems} />
                    </div>
                  </SortableContext>
                </DndContext>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-hide">
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <LoadingSpinner size="lg" />
          </div>
        ) : accounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12">
            <div className="w-12 h-12 rounded-full bg-surface-secondary flex items-center justify-center mb-4">
              <svg className="w-6 h-6 text-content-tertiary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
                <path d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <p className="text-content-secondary text-sm">暂无网站账号</p>
          </div>
        ) : (
          <div className={`grid content-start gap-2 ${isDoubleColumn ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {accounts.map(renderAccountItem)}
          </div>
        )}
      </div>

      <Pagination className="mt-2" currentPage={currentPage} total={total} pageSize={pageSize} onPageChange={handlePageChange} onPageSizeChange={handlePageSizeChange} />

      <Modal isOpen={showCategoryModal} onClose={() => setShowCategoryModal(false)} title={editingCategory ? '编辑分类' : '添加分类'} confirmText="保存" onConfirm={saveCategory}>
        <div className="space-y-2">
          <input type="text" value={categoryForm.name} onChange={(e) => setCategoryForm(prev => ({ ...prev, name: e.target.value }))} placeholder="分类名称" className={modalControlClass} />
        </div>
      </Modal>

      <Modal isOpen={showItemModal} onClose={() => { setShowItemModal(false); setEditingItem(null); }} title={editingItem ? '编辑网站账号' : '添加网站账号'} confirmText="保存" onConfirm={saveItem}>
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Select 
              value={selectedParentCategory || ''} 
              onChange={(v) => {
                const parentId = v || null;
                setSelectedParentCategory(parentId);
                const parentCategory = categories.find(c => c.id === parentId);
                const children = parentCategory?.children || [];
                if (children.length > 0) {
                  setAccountForm(prev => ({ ...prev, category_id: children[0].id }));
                } else {
                  setAccountForm(prev => ({ ...prev, category_id: parentId }));
                }
              }}
              options={[
                { value: '', label: '选择主分类' },
                ...categories.filter(c => !c.parent_id).map(category => ({ value: category.id, label: category.name }))
              ]}
              className={modalControlClass}
            />
            <Select 
              value={accountForm.category_id || ''} 
              onChange={(v) => setAccountForm(prev => ({ ...prev, category_id: v || null }))}
              options={[
                { value: '', label: '选择子分类' },
                ...(selectedParentCategory ? (() => {
                  const parentCategory = categories.find(c => c.id === selectedParentCategory);
                  if (parentCategory && parentCategory.children && parentCategory.children.length > 0) {
                    return parentCategory.children.map(child => ({ value: child.id, label: child.name }));
                  }
                  return [];
                })() : [])
              ]}
              className={modalControlClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="text" value={accountForm.name} onChange={(e) => setAccountForm(prev => ({ ...prev, name: e.target.value }))} placeholder="网站名称" className={modalControlClass} />
            <input type="text" value={accountForm.url} onChange={(e) => setAccountForm(prev => ({ ...prev, url: e.target.value }))} placeholder="网站地址" className={modalControlClass} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="text" value={accountForm.username} onChange={(e) => setAccountForm(prev => ({ ...prev, username: e.target.value }))} placeholder="用户名" className={modalControlClass} />
            <PasswordInput
              value={accountForm.password}
              onChange={(value) => setAccountForm(prev => ({ ...prev, password: value }))}
              placeholder="密码"
              className={modalControlClass}
              extraButton={
                <button
                  onClick={generatePassword}
                  className="text-content-tertiary hover:text-content-secondary transition-colors"
                  title="生成密码"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <SelectWithCustom
              value={accountForm.email}
              onChange={(value) => setAccountForm(prev => ({ ...prev, email: value }))}
              options={emails.map(e => ({ id: e.id, label: e.email }))}
              placeholder="邮箱"
              className={modalControlClass}
            />
            <SelectWithCustom
              value={accountForm.phone}
              onChange={(value) => setAccountForm(prev => ({ ...prev, phone: value }))}
              options={phones.map(p => ({ id: p.id, label: p.phone_number }))}
              placeholder="手机号"
              className={modalControlClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={accountForm.date} onChange={(e) => setAccountForm(prev => ({ ...prev, date: e.target.value }))} className={`${modalControlClass} date-control`} />
            <Select
              value={accountForm.status}
              onChange={(v) => setAccountForm(prev => ({ ...prev, status: v as 'active' | 'inactive' | 'expired' }))}
              options={[
                { value: 'active', label: '活跃' },
                { value: 'inactive', label: '非活跃' },
                { value: 'expired', label: '已过期' }
              ]}
              className={modalControlClass}
            />
          </div>
          <AutoResizeTextarea value={accountForm.security_question} onChange={(e) => setAccountForm(prev => ({ ...prev, security_question: e.target.value }))} placeholder="安全问题及答案" className={modalTextareaClass} />
          <AutoResizeTextarea value={accountForm.notes} onChange={(e) => setAccountForm(prev => ({ ...prev, notes: e.target.value }))} placeholder="备注" className={modalTextareaClass} />
        </div>
      </Modal>

      <ConfirmDialog isOpen={confirmDialog.isOpen} onClose={handleCloseConfirmDialog} onConfirm={() => { confirmDialog.onConfirm(); handleCloseConfirmDialog(); }} title={confirmDialog.title} message={confirmDialog.message} />

      <ContextMenu isOpen={contextMenu.isOpen} x={contextMenu.x} y={contextMenu.y} items={getContextMenuItems()} onClose={handleCloseContextMenu} />

      <PreviewModal
        isOpen={showPreviewModal}
        onClose={() => setShowPreviewModal(false)}
        item={previewItem}
        title={previewItem?.name || '网站账号详情'}
      />
    </div>
  );
});

export default WebsitePanel;