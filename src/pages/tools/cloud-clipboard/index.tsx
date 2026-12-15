import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Clipboard, Plus, Trash2, Edit, ClipboardPaste, Tag, Copy } from 'lucide-react';
import { DndContext, closestCenter, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useDndSensors, SORT_TRANSITION } from '../../../hooks/useDndSensors';
import { clipboardService } from '../../../services/ClipboardService';
import { openUrl } from '../../../services/browserService';
import { ClipboardCategory, ClipboardItem } from '../../../types/clipboard';
import { useAuthStore } from '../../../store/AuthStore';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { useToastStore } from '../../../store/toastStore';
import { useNavSearch } from '../../../contexts/NavSearchContext';
import { logError } from '../../../services/loggerService';

import LoadingSpinner from '../../../components/ui/LoadingSpinner';
import { useConfirmDialog } from '../../../hooks/useConfirmDialog';
import ContextMenu, { ContextMenuItem } from '../../../components/ui/ContextMenu';
import Modal from '../../../components/ui/Modal';
import ConfirmDialog from '../../../components/ui/ConfirmDialog';
import Pagination from '../../../components/ui/Pagination';
import { modalControlClass } from '../account/shared';
import { useIsCompactMode } from '../../../store/windowModeStore';
import CompactSelector, { CompactSelectorItem } from '../../../components/ui/CompactSelector';
import ClipboardFormModal from './ClipboardFormModal';

const LinkWithCopy: React.FC<{ url: string; onCopy: (url: string) => void }> = ({ url, onCopy }) => {
  return (
    <span className="inline-flex items-center gap-1">
      <button
        onClick={(e) => {
          e.stopPropagation();
          onCopy(url);
        }}
        className="p-0.5 bg-surface-secondary rounded hover:bg-menu-hover transition-colors"
        title="复制链接"
      >
        <Clipboard className="w-3 h-3 text-content-secondary" />
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          openUrl(url);
        }}
        className="text-primary hover:text-primary-hover transition-colors text-sm bg-transparent border-none p-0 cursor-pointer"
      >
        {url}
      </button>
    </span>
  );
};

const SortableCategoryButton: React.FC<{
  category: ClipboardCategory;
  isSelected: boolean;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}> = ({ category, isSelected, onClick, onContextMenu }) => {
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
      className="cursor-grab active:cursor-grabbing"
    >
      <button
        onClick={onClick}
        onContextMenu={onContextMenu}
        className={`px-3 py-1.5 text-sm font-medium rounded-full transition-colors flex items-center gap-1 flex-shrink-0 whitespace-nowrap ${
          isSelected
            ? 'bg-primary text-button-text'
            : 'bg-surface-secondary text-content-primary hover:bg-menu-hover'
        }`}
      >
        <Tag size={12} />
        {category.name}
      </button>
    </div>
  );
};

const CloudClipboardPage: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useRequireAuth();
  const addToast = useToastStore((state) => state.addToast);
  // 小窗模式：分类栏改单行横向滚动（不换行），操作按钮独立成行
  const isCompact = useIsCompactMode();
  const { searchQuery, isSearchActive } = useNavSearch();
  const [categories, setCategories] = useState<ClipboardCategory[]>([]);

  const sensors = useDndSensors();
  const [items, setItems] = useState<ClipboardItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [newItemContent, setNewItemContent] = useState<string>('');
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [newItemCategoryId, setNewItemCategoryId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<ClipboardItem | null>(null);
  const [editingItemCategoryId, setEditingItemCategoryId] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState<ClipboardCategory | null>(null);
  const [showAddItemModal, setShowAddItemModal] = useState<boolean>(false);
  const [showEditItemModal, setShowEditItemModal] = useState<boolean>(false);
  const [showAddCategoryModal, setShowAddCategoryModal] = useState<boolean>(false);
  const [showEditCategoryModal, setShowEditCategoryModal] = useState<boolean>(false);
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [previewItem, setPreviewItem] = useState<ClipboardItem | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [totalItems, setTotalItems] = useState<number>(0);
  
  const [contextMenu, setContextMenu] = useState<{
    isOpen: boolean;
    x: number;
    y: number;
    type: 'item' | 'category' | 'empty';
    targetId?: string;
  }>({
    isOpen: false,
    x: 0,
    y: 0,
    type: 'empty'
  });

  useEffect(() => {
    if (user) {
      loadCategories();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const loadCategories = async () => {
    if (!user) return;
    
    try {
      setLoading(true);
      const categoriesData = await clipboardService.getCategories(user.id);
      setCategories(categoriesData);
    } catch (error) {
      logError('Error loading categories', 'CloudClipboardPage', error as Error);
      addToast({ message: '加载分类失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = categories.findIndex(c => c.id === active.id);
      const newIndex = categories.findIndex(c => c.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        const newCategories = arrayMove(categories, oldIndex, newIndex);
        setCategories(newCategories);
        if (user) {
          clipboardService.updateCategoryOrder(user.id, newCategories.map(c => c.id))
            .catch(error => {
              logError('Error updating category order', 'CloudClipboardPage', error as Error);
              addToast({ message: '更新分类排序失败', type: 'error' });
            });
        }
      }
    }
  }, [categories, user, addToast]);

  const listReqIdRef = useRef(0);
  const prevPageSizeRef = useRef(pageSize);

  useEffect(() => {
    setCurrentPage(1);
    loadItems(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, selectedCategory, searchQuery, isSearchActive]);

  useEffect(() => {
    if (prevPageSizeRef.current === pageSize) return;
    prevPageSizeRef.current = pageSize;
    setCurrentPage(1);
    loadItems(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageSize]);

  const loadItems = async (pageNum: number = 1) => {
    if (!user) return;
    const reqId = ++listReqIdRef.current;
    
    try {
      setLoading(true);
      let result;
      
      if (isSearchActive && searchQuery.trim()) {
        result = await clipboardService.searchItems(user.id, searchQuery.trim(), pageNum, pageSize);
      } else {
        const categoryId = selectedCategory || undefined;
        result = await clipboardService.getItems(user.id, categoryId, pageNum, pageSize);
      }
      
      if (reqId !== listReqIdRef.current) return;
      
      setItems(result.list);
      setTotalItems(result.total);
      setCurrentPage(pageNum);
    } catch (error) {
      if (reqId !== listReqIdRef.current) return;
      logError('Error loading items', 'CloudClipboardPage', error as Error);
      addToast({ message: '加载项目失败', type: 'error' });
    } finally {
      if (reqId === listReqIdRef.current) setLoading(false);
    }
  };

  const handleCreateCategory = async () => {
    if (!user || !newCategoryName.trim()) return;
    
    try {
      setLoading(true);
      await clipboardService.createCategory(user.id, {
        name: newCategoryName.trim()
      });
      await loadCategories();
      setNewCategoryName('');
      setShowAddCategoryModal(false);
      addToast({ message: '分类添加成功', type: 'success' });
    } catch (error) {
      logError('Error creating category', 'CloudClipboardPage', error as Error);
      addToast({ message: '添加分类失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateCategory = async () => {
    if (!editingCategory || !user) return;
    
    try {
      setLoading(true);
      await clipboardService.updateCategory(user.id, editingCategory.id, {
        name: editingCategory.name
      });
      await loadCategories();
      setEditingCategory(null);
      setShowEditCategoryModal(false);
      addToast({ message: '分类修改成功', type: 'success' });
    } catch (error) {
      logError('Error updating category', 'CloudClipboardPage', error as Error);
      addToast({ message: '修改分类失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCategory = useCallback(async (categoryId: string) => {
    if (!user) return;
    try {
      setLoading(true);
      await clipboardService.deleteCategory(user.id, categoryId);
      await loadCategories();
      if (selectedCategory === categoryId) {
        setSelectedCategory(null);
      }
      addToast({ message: '分类删除成功', type: 'success' });
    } catch (error) {
      logError('Error deleting category', 'CloudClipboardPage', error as Error);
      addToast({ message: '删除分类失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [user, clipboardService, loadCategories, selectedCategory, addToast]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreateItem = async () => {
    if (!user || !newItemContent.trim()) return;
    
    try {
      setLoading(true);
      await clipboardService.createItem(user.id, {
        category_id: newItemCategoryId,
        content: newItemContent.trim()
      });
      setNewItemContent('');
      setNewItemCategoryId(null);
      setShowAddItemModal(false);
      await loadItems(1);
      addToast({ message: '项目添加成功', type: 'success' });
    } catch (error) {
      logError('Error creating item', 'CloudClipboardPage', error as Error);
      addToast({ message: '添加项目失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateItem = async () => {
    if (!editingItem || !user) return;
    
    try {
      setLoading(true);
      await clipboardService.updateItem(user.id, editingItem.id, {
        content: editingItem.content,
        category_id: editingItemCategoryId
      });
      setEditingItem(null);
      setEditingItemCategoryId(null);
      setShowEditItemModal(false);
      await loadItems(1);
      addToast({ message: '项目修改成功', type: 'success' });
    } catch (error) {
      logError('Error updating item', 'CloudClipboardPage', error as Error);
      addToast({ message: '修改项目失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteItem = useCallback(async (itemId: string) => {
    if (!user) return;
    try {
      setLoading(true);
      await clipboardService.deleteItem(user.id, itemId);
      await loadItems(1);
      addToast({ message: '项目删除成功', type: 'success' });
    } catch (error) {
      logError('Error deleting item', 'CloudClipboardPage', error as Error);
      addToast({ message: '删除项目失败', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [user, clipboardService, addToast]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCopyItem = useCallback(async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      addToast({ message: '复制成功', type: 'success' });
    } catch (error) {
      logError('Error copying to clipboard', 'CloudClipboardPage', error as Error);
      addToast({ message: '浏览器权限限制，请手动复制', type: 'warning' });
    }
  }, [addToast]);

  const handleCopyUrl = useCallback(async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      addToast({ message: '链接已复制', type: 'success' });
    } catch (error) {
      logError('Error copying URL', 'CloudClipboardPage', error as Error);
      addToast({ message: '复制失败', type: 'error' });
    }
  }, [addToast]);

  const handleQuickPaste = async () => {
    if (!user) return;
    
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return;
      
      setLoading(true);
      await clipboardService.createItem(user.id, {
        category_id: selectedCategory || null,
        content: text.trim()
      });
      await loadItems(1);
      addToast({ message: '快速粘贴成功', type: 'success' });
    } catch (error) {
      logError('Error quick pasting', 'CloudClipboardPage', error as Error);
      addToast({ message: '浏览器权限限制，请手动粘贴', type: 'warning' });
    } finally {
      setLoading(false);
    }
  };

  const handleContextMenu = useCallback((e: React.MouseEvent, type: 'item' | 'category' | 'empty', targetId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      type,
      targetId
    });
  }, []);

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(prev => ({ ...prev, isOpen: false }));
  }, []);

  const { confirmDialog, handleOpenConfirmDialog, handleCloseConfirmDialog } = useConfirmDialog(handleCloseContextMenu);

  const getContextMenuItems = useCallback((): ContextMenuItem[] => {
    if (contextMenu.type === 'item' && contextMenu.targetId) {
      const item = items.find(i => i.id === contextMenu.targetId);
      if (!item) return [];
      
      return [
        {
          id: 'copy',
          label: '复制',
          icon: <Clipboard className="w-4 h-4" />,
          onClick: () => {
            handleCopyItem(item.content);
            handleCloseContextMenu();
          }
        },
        {
          id: 'edit',
          label: '编辑',
          icon: <Edit className="w-4 h-4" />,
          onClick: () => {
            setEditingItem(item);
            setEditingItemCategoryId(item.category_id);
            setShowEditItemModal(true);
            handleCloseContextMenu();
          }
        },
        { id: 'divider1', label: '', divider: true },
        {
          id: 'delete',
          label: '删除',
          icon: <Trash2 className="w-4 h-4" />,
          onClick: () => handleOpenConfirmDialog('删除确认', '确定要删除这个项目吗？', () => handleDeleteItem(item.id))
        }
      ];
    }

    if (contextMenu.type === 'category' && contextMenu.targetId) {
      const category = categories.find(c => c.id === contextMenu.targetId);
      if (!category) return [];
      
      return [
        {
          id: 'edit',
          label: '编辑',
          icon: <Edit className="w-4 h-4" />,
          onClick: () => {
            setEditingCategory(category);
            setShowEditCategoryModal(true);
            handleCloseContextMenu();
          }
        },
        { id: 'divider1', label: '', divider: true },
        {
          id: 'delete',
          label: '删除',
          icon: <Trash2 className="w-4 h-4" />,
          onClick: () => handleOpenConfirmDialog('删除确认', '确定要删除这个分类吗？', () => handleDeleteCategory(category.id))
        }
      ];
    }

    if (contextMenu.type === 'empty') {
      return [
        {
          id: 'add-item',
          label: '添加项目',
          icon: <Plus className="w-4 h-4" />,
          onClick: () => {
            setShowAddItemModal(true);
            handleCloseContextMenu();
          }
        },
        {
          id: 'add-category',
          label: '添加分类',
          icon: <Tag className="w-4 h-4" />,
          onClick: () => {
            setShowAddCategoryModal(true);
            handleCloseContextMenu();
          }
        }
      ];
    }

    return [];
  }, [contextMenu.type, contextMenu.targetId, items, categories, handleCopyItem, handleDeleteItem, handleDeleteCategory, handleCloseContextMenu, handleOpenConfirmDialog]);

  const handleCloseAddItemModal = () => {
    setShowAddItemModal(false);
    setNewItemContent('');
  };

  const handleCloseEditItemModal = () => {
    setShowEditItemModal(false);
    setEditingItem(null);
  };

  const handleCloseAddCategoryModal = () => {
    setShowAddCategoryModal(false);
    setNewCategoryName('');
  };

  const handleCloseEditCategoryModal = () => {
    setShowEditCategoryModal(false);
    setEditingCategory(null);
  };

  const handleOpenPreview = (item: ClipboardItem) => {
    setPreviewItem(item);
    setShowPreviewModal(true);
  };

  const handleClosePreview = () => {
    setShowPreviewModal(false);
    setPreviewItem(null);
  };

  // 小窗：分类收进 CompactSelector 下拉（与账号管理一致），大窗保持横向胶囊
  const compactCategoryItems: CompactSelectorItem[] = [
    {
      key: 'all',
      label: '全部',
      icon: <Tag size={14} />,
      active: selectedCategory === null,
      onClick: () => setSelectedCategory(null),
    },
    ...categories.map((category) => ({
      key: category.id,
      label: category.name,
      icon: <Tag size={14} />,
      active: selectedCategory === category.id,
      onClick: () => setSelectedCategory(category.id),
      onContextMenu: (e: React.MouseEvent) => handleContextMenu(e, 'category', category.id),
    })),
  ];

  if (!isAuthenticated) {
    return null;
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={categories.map(c => c.id)} strategy={horizontalListSortingStrategy}>
        <div
          className="h-full flex flex-col overflow-hidden"
          onContextMenu={(e) => handleContextMenu(e, 'empty')}
        >
          <div className={`${isCompact ? 'mb-2' : 'mb-4'} flex-shrink-0`}>
            <div className={`${isCompact ? 'flex flex-col items-stretch gap-2 mb-2' : 'flex items-center justify-between mb-4'}`}>
              {isCompact ? (
                <div className="flex items-center gap-1 px-1 pb-2 flex-shrink-0">
                  <CompactSelector
                    items={compactCategoryItems}
                    selectedKey={selectedCategory ?? 'all'}
                    title="切换分类"
                    emptyText="暂无分类"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-1 min-w-0 flex-1">
                  <div className="flex items-center min-w-0 flex-1 gap-2 flex-wrap">
                    <button
                      onClick={() => setSelectedCategory(null)}
                      className={`px-3 py-1.5 text-sm font-medium rounded-full transition-colors flex items-center gap-1 flex-shrink-0 whitespace-nowrap ${
                        selectedCategory === null
                          ? 'bg-primary text-button-text'
                          : 'bg-surface-secondary text-content-primary hover:bg-menu-hover'
                      }`}
                    >
                      <Tag size={12} />
                      全部
                    </button>
                    {categories.map((category) => (
                      <SortableCategoryButton
                        key={category.id}
                        category={category}
                        isSelected={selectedCategory === category.id}
                        onClick={() => setSelectedCategory(category.id)}
                        onContextMenu={(e) => handleContextMenu(e, 'category', category.id)}
                      />
                    ))}
                  </div>
                </div>
              )}
              <div className={`flex gap-2 ${isCompact ? 'justify-end' : ''}`}>
                <button
                  onClick={handleQuickPaste}
                  className="p-1.5 text-content-secondary hover:text-content-primary dark:text-content-tertiary dark:hover:text-gray-200 bg-surface-secondary hover:bg-menu-hover dark:bg-surface dark:hover:bg-menu-hover rounded-md transition-colors"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        <div className="space-y-3 flex-1 overflow-y-auto scrollbar-hide">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <LoadingSpinner size="lg" />
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8">
              <Clipboard className="w-10 h-10 text-content-tertiary mb-3" />
              <p className="text-content-secondary text-sm">暂无剪贴板项目</p>
            </div>
          ) : (
            items.map((item) => (
              <div 
                key={item.id} 
                className="rounded-md p-3 cursor-pointer bg-card-60 hover:bg-surface-secondary dark:hover:bg-surface-50 transition-colors"
                onClick={() => handleOpenPreview(item)}
                onContextMenu={(e) => handleContextMenu(e, 'item', item.id)}
              >
                <div className="flex items-start gap-3">
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopyItem(item.content);
                    }}
                    className="p-2 text-content-secondary hover:text-primary rounded transition-colors flex-shrink-0"
                  >
                    <Clipboard className="w-4 h-4" />
                  </button>
                  <p className="text-content-secondary whitespace-pre-wrap break-words text-sm flex-1">
                    {item.content.split(/(https?:\/\/[^\s]+)/g).map((part, index) => {
                      if (part.match(/^https?:\/\/[^\s]+$/)) {
                        return (
                          <LinkWithCopy key={index} url={part} onCopy={handleCopyUrl} />
                        );
                      }
                      return part;
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-2 mt-2">
                  {item.category_id && (
                    <span className="text-xs font-medium bg-toast-info-bg text-toast-info-text px-2 py-0.5 rounded-full">
                      {categories.find(c => c.id === item.category_id)?.name}
                    </span>
                  )}
                  <span className="text-xs text-content-secondary ml-auto">
                    {new Date(item.created_at).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex-shrink-0">
          <Pagination
            currentPage={currentPage}
            total={totalItems}
            pageSize={pageSize}
            onPageChange={loadItems}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setCurrentPage(1);
            }}
          />
        </div>

        <ClipboardFormModal
          isOpen={showAddItemModal}
          onClose={handleCloseAddItemModal}
          content={newItemContent}
          categoryId={newItemCategoryId}
          categories={categories}
          onContentChange={setNewItemContent}
          onCategoryChange={setNewItemCategoryId}
          onConfirm={handleCreateItem}
        />

        {/* 编辑复用与新增/首页同一个表单组件，避免两套 UI 各自演进 */}
        <ClipboardFormModal
          isOpen={showEditItemModal}
          onClose={handleCloseEditItemModal}
          content={editingItem?.content ?? ''}
          categoryId={editingItemCategoryId}
          categories={categories}
          onContentChange={(v) => setEditingItem((prev) => (prev ? { ...prev, content: v } : prev))}
          onCategoryChange={setEditingItemCategoryId}
          onConfirm={handleUpdateItem}
          modalTitle="编辑项目"
          confirmText="保存"
        />

        <Modal
          isOpen={showPreviewModal}
          onClose={handleClosePreview}
          title="剪贴板详情"
          showCancel={false}
          showConfirm={false}
        >
          {previewItem && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {previewItem.category_id && (
                    <span className="text-xs font-medium bg-toast-info-bg text-toast-info-text px-2 py-0.5 rounded-full">
                      {categories.find(c => c.id === previewItem.category_id)?.name}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-content-secondary">
                    {new Date(previewItem.created_at).toLocaleString()}
                  </span>
                  <button
                    onClick={() => {
                      setEditingItem(previewItem);
                      setEditingItemCategoryId(previewItem.category_id);
                      setShowEditItemModal(true);
                      handleClosePreview();
                    }}
                    className="p-1 text-content-tertiary hover:text-content-secondary dark:hover:text-content-secondary transition-colors"
                    title="编辑"
                  >
                    <Edit size={14} />
                  </button>
                </div>
              </div>
              <div className="rounded-lg p-4 min-h-[120px] max-h-64 overflow-auto relative group scrollbar-hide bg-card-60">
                <button
                  onClick={() => handleCopyItem(previewItem.content)}
                  className="absolute top-2 right-2 p-1.5 text-content-tertiary hover:text-content-secondary dark:hover:text-content-secondary opacity-0 group-hover:opacity-100 transition-opacity rounded hover:bg-menu-hover dark:hover:bg-surface"
                  title="复制内容"
                >
                  <Copy size={14} />
                </button>
                <p className="text-sm text-content-primary whitespace-pre-wrap break-words">
                  {(previewItem.content || '暂无内容').split(/(https?:\/\/[^\s]+)/g).map((part, index) => {
                    if (part.match(/^https?:\/\/[^\s]+$/)) {
                      return <LinkWithCopy key={index} url={part} onCopy={handleCopyUrl} />;
                    }
                    return part;
                  })}
                </p>
              </div>
            </div>
          )}
        </Modal>

        <Modal
          isOpen={showAddCategoryModal}
          onClose={handleCloseAddCategoryModal}
          title="添加分类"
          confirmText="添加"
          onConfirm={handleCreateCategory}
          confirmDisabled={!newCategoryName.trim()}
        >
          <div className="space-y-2">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="分类名称"
              className={modalControlClass}
            />
          </div>
        </Modal>

        <Modal
          isOpen={showEditCategoryModal}
          onClose={handleCloseEditCategoryModal}
          title="编辑分类"
          confirmText="保存"
          onConfirm={handleUpdateCategory}
        >
          {editingCategory && (
            <div className="space-y-2">
              <input
                type="text"
                value={editingCategory.name}
                onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                placeholder="分类名称"
                className={modalControlClass}
              />
            </div>
          )}
        </Modal>

      <ContextMenu
        isOpen={contextMenu.isOpen}
        x={contextMenu.x}
        y={contextMenu.y}
        items={getContextMenuItems()}
        onClose={handleCloseContextMenu}
      />

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        onClose={handleCloseConfirmDialog}
        onConfirm={confirmDialog.onConfirm}
        title={confirmDialog.title}
        message={confirmDialog.message}
      />
      </div>
      </SortableContext>
    </DndContext>
  );
};

export default CloudClipboardPage;