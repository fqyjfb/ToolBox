import React, { useState } from 'react'
import { Edit, Lock, ArrowUpDown, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { userService } from '../../services/UserService'
import { memberPlanLimitService } from '../../services/MemberPlanLimitService'
import { queryKeys } from '../../queries/keys'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import Pagination from '../../components/ui/Pagination'
import { useToastStore } from '../../store/toastStore'
import { useAuthStore } from '../../store/AuthStore'
import ContextMenu from '../../components/ui/ContextMenu'
import { useContextMenu } from '../../hooks/useContextMenu'
import Modal from '../../components/ui/Modal'
import Select from '../../components/ui/Select'
import ToggleSwitch from '../../components/settings/ToggleSwitch'
import CompactUnsupportedHint from '../../components/ui/CompactUnsupportedHint'
import { useNavSearch } from '../../contexts/NavSearchContext'
import {
  MEMBER_PLAN_LEVELS,
  type BooleanPlanLimitField,
  type MemberPlanLevel,
  type MemberPlanLimitPatch,
  type MemberPlanLimitRecord,
  type MemberPlanLimits,
  type NumericPlanLimitField,
} from '../../types/memberPlanLimits'

interface UserItem {
  id: string
  username: string
  name: string
  email: string
  phone: string
  memberLevel: string
  vipExpireAt: string | null
  isBanned: boolean
  createdAt: string
  address?: string
  birthday?: string
}

const NUMERIC_BENEFIT_FIELDS: { field: NumericPlanLimitField; label: string }[] = [
  { field: 'keywordGenTimes', label: '每日关键词生成次数' },
  { field: 'keywordGenCount', label: '单次关键词数量' },
  { field: 'crawlResults', label: '每日采集/导入条数' },
  { field: 'aiScoreItems', label: '每日 AI 打分条数' },
  { field: 'waAccounts', label: 'WA 账号上限' },
  { field: 'emailAccounts', label: '邮箱账号上限' },
]

const BOOLEAN_BENEFIT_FIELDS: { field: BooleanPlanLimitField; label: string }[] = [
  { field: 'allowFullAuto', label: '全自动任务' },
  { field: 'allowQuick', label: '快捷功能' },
  { field: 'allowTemplateAi', label: '模板 AI 文案' },
  { field: 'allowProfileAi', label: 'AI 生成画像' },
  { field: 'allowWebsiteEnrich', label: '官网完善信息' },
]

const toBenefitPatch = (record: MemberPlanLimitRecord): MemberPlanLimitPatch => ({
  keywordGenTimes: record.keywordGenTimes,
  keywordGenCount: record.keywordGenCount,
  crawlResults: record.crawlResults,
  aiScoreItems: record.aiScoreItems,
  waAccounts: record.waAccounts,
  emailAccounts: record.emailAccounts,
  allowFullAuto: record.allowFullAuto,
  allowQuick: record.allowQuick,
  allowTemplateAi: record.allowTemplateAi,
  allowProfileAi: record.allowProfileAi,
  allowWebsiteEnrich: record.allowWebsiteEnrich,
})

const UserListPage: React.FC = () => {
  const queryClient = useQueryClient()
  const addToast = useToastStore((s) => s.addToast)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const { searchQuery } = useNavSearch()
  const [sortBy, setSortBy] = useState('created_at')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [memberLevelFilter, setMemberLevelFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState<UserItem | null>(null)
  const [isLoadingUser, setIsLoadingUser] = useState(false)
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    birthday: '',
    memberLevel: '普通',
    vipExpireAt: '',
    isBanned: false
  })

  const isAdmin = useAuthStore((s) => s.isAdmin)
  const [isBenefitsModalOpen, setIsBenefitsModalOpen] = useState(false)
  const [benefitLevel, setBenefitLevel] = useState<MemberPlanLevel>('VIP')
  const [benefitDraft, setBenefitDraft] = useState<MemberPlanLimits | null>(null)

  const {
    data: planLimits,
    isLoading: isPlanLimitsLoading,
    isError: isPlanLimitsError,
    error: planLimitsError,
    refetch: refetchPlanLimits,
  } = useQuery({
    queryKey: queryKeys.admin.planLimits(),
    queryFn: memberPlanLimitService.getAllPlanLimits,
    enabled: isBenefitsModalOpen && isAdmin,
  })

  const updatePlanLimitMutation = useMutation({
    mutationFn: ({ level, patch }: { level: MemberPlanLevel; patch: MemberPlanLimitPatch }) =>
      memberPlanLimitService.updatePlanLimit(level, patch),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.planLimits() })
      addToast({ type: 'success', message: '权益配置已保存' })
      setIsBenefitsModalOpen(false)
      setBenefitDraft(null)
    },
    onError: (err) => {
      addToast({ type: 'error', message: err instanceof Error ? err.message : '保存权益配置失败' })
    },
  })

  const { contextMenu, handleContextMenu, handleClose, handleItemClick } = useContextMenu<UserItem>()
  
  const { data, isLoading, error } = useQuery({
    queryKey: [...queryKeys.admin.users(), currentPage, pageSize, searchQuery, sortBy, sortOrder, memberLevelFilter, statusFilter],
    queryFn: () => userService.getUserList(
      currentPage,
      pageSize,
      searchQuery,
      sortBy,
      sortOrder,
      memberLevelFilter,
      statusFilter
    ),
    staleTime: 5 * 60 * 1000,
  })

  const updateUserMutation = useMutation({
    mutationFn: ({ id, userData }: { id: string; userData: typeof formData }) =>
      userService.updateUser(id, userData),
    onSuccess: (result) => {
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.users() })
        addToast({ type: 'success', message: result.message })
        setIsEditModalOpen(false)
      } else {
        addToast({ type: 'error', message: result.message })
      }
    },
    onError: () => {
      addToast({ type: 'error', message: '更新失败' })
    },
  })

  if (error) {
    addToast({ type: 'error', message: '获取用户列表失败' })
  }

  const users = data?.success ? data.data.list : []
  const total = data?.success ? data.data.total : 0

  const menuItems = [
    {
      id: 'edit',
      label: '编辑',
      icon: <Edit size={14} />,
      onClick: (user: UserItem) => {
        handleEditUser(user)
      },
    },
    {
      id: 'reset-password',
      label: '重置密码',
      icon: <Lock size={14} />,
      onClick: async (user: UserItem) => {
        const result = await userService.resetPassword(user.id)
        if (result.success) {
          addToast({ type: 'success', message: result.message })
        } else {
          addToast({ type: 'error', message: result.message })
        }
      },
    },
  ]

  const handleEditUser = async (user: UserItem) => {
    setIsLoadingUser(true)
    const result = await userService.getUserDetail(user.id)
    if (result.success) {
      setCurrentUser(result.data)
      setFormData({
        name: result.data.name,
        email: result.data.email,
        phone: result.data.phone,
        address: result.data.address || '',
        birthday: result.data.birthday || '',
        memberLevel: result.data.memberLevel,
        vipExpireAt: result.data.vipExpireAt || '',
        isBanned: result.data.isBanned
      })
      setIsEditModalOpen(true)
    } else {
      addToast({ type: 'error', message: result.message || '获取用户信息失败' })
    }
    setIsLoadingUser(false)
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.target
    setFormData(prev => ({ ...prev, [name]: checked }))
  }

  const handleSubmitEdit = () => {
    if (!currentUser) return
    updateUserMutation.mutate({ id: currentUser.id, userData: formData })
  }

  const handleOpenBenefitsModal = () => {
    setBenefitLevel('VIP')
    // 关闭时会清空草稿；重新打开需从 query 缓存重建，否则 effect 因 planLimits 引用未变而不会重跑
    setBenefitDraft(planLimits ?? null)
    setIsBenefitsModalOpen(true)
  }

  const handleCloseBenefitsModal = () => {
    setIsBenefitsModalOpen(false)
    setBenefitDraft(null)
  }

  const updateBenefitDraft = (field: string, value: number | boolean | null) => {
    setBenefitDraft(prev => {
      if (!prev) return prev
      return {
        ...prev,
        [benefitLevel]: { ...prev[benefitLevel], [field]: value } as MemberPlanLimitRecord,
      }
    })
  }

  const handleBenefitNumberChange = (field: NumericPlanLimitField, rawValue: string) => {
    const value = rawValue.trim()
    if (value === '') {
      updateBenefitDraft(field, null)
      return
    }
    const numberValue = Number(value)
    if (!Number.isInteger(numberValue) || numberValue < 0) return
    updateBenefitDraft(field, numberValue)
  }

  const handleBenefitUnlimitedChange = (field: NumericPlanLimitField, unlimited: boolean) => {
    updateBenefitDraft(field, unlimited ? null : 0)
  }

  const handleBenefitToggleChange = (field: BooleanPlanLimitField, enabled: boolean) => {
    updateBenefitDraft(field, enabled)
  }

  const handleSubmitBenefits = () => {
    if (!isAdmin || !benefitDraft) return
    updatePlanLimitMutation.mutate({
      level: benefitLevel,
      patch: toBenefitPatch(benefitDraft[benefitLevel]),
    })
  }

  React.useEffect(() => {
    if (isBenefitsModalOpen && planLimits) setBenefitDraft(planLimits)
  }, [isBenefitsModalOpen, planLimits])

  // 搜索词来自头部统一搜索框，变化时回到第一页
  React.useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery])

  const handleSort = (field: string) => {
    const newSortOrder = sortBy === field && sortOrder === 'desc' ? 'asc' : 'desc'
    setSortBy(field)
    setSortOrder(newSortOrder)
    setCurrentPage(1)
  }

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage)
  }

  const handlePageSizeChange = (newPageSize: number) => {
    setPageSize(newPageSize)
    setCurrentPage(1)
  }

  const handleResetFilters = () => {
    setMemberLevelFilter('')
    setStatusFilter('')
    setCurrentPage(1)
  }

  const renderSortIcon = (field: string) => {
    if (sortBy !== field) return <ArrowUpDown className="w-3 h-3 text-content-secondary" />
    return sortOrder === 'asc' ? (
      <ArrowUpDown className="w-3 h-3 text-blue-400 transform rotate-180" />
    ) : (
      <ArrowUpDown className="w-3 h-3 text-blue-400" />
    )
  }

  const renderBenefitsForm = () => {
    if (!isAdmin) {
      return <div className="py-8 text-center text-sm text-content-secondary">无权限查看会员权益配置</div>
    }
    if (isPlanLimitsLoading) {
      return (
        <div className="flex items-center justify-center py-8">
          <LoadingSpinner size="md" />
        </div>
      )
    }
    if (isPlanLimitsError) {
      return (
        <div className="py-8 text-center space-y-3">
          <div className="text-sm text-red-500">
            {planLimitsError instanceof Error ? planLimitsError.message : '加载权益配置失败'}
          </div>
          <button
            type="button"
            onClick={() => refetchPlanLimits()}
            className="px-3 py-1 text-xs text-content-secondary bg-surface-secondary rounded-md hover:bg-menu-hover"
          >
            重试
          </button>
        </div>
      )
    }
    if (!benefitDraft) {
      return (
        <div className="flex items-center justify-center py-8">
          <LoadingSpinner size="md" />
        </div>
      )
    }

    const record = benefitDraft[benefitLevel]

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {MEMBER_PLAN_LEVELS.map(level => (
            <button
              key={level}
              type="button"
              onClick={() => setBenefitLevel(level)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                level === benefitLevel
                  ? 'bg-primary text-button-text'
                  : 'bg-surface-secondary text-content-secondary hover:bg-menu-hover'
              }`}
            >
              {level}
            </button>
          ))}
          <span className="ml-auto text-xs text-content-secondary">当前版本：{record.version}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {NUMERIC_BENEFIT_FIELDS.map(({ field, label }) => (
            <div key={field} className="space-y-1">
              <label className="block text-xs font-medium text-content-secondary">{label}</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={record[field] ?? ''}
                  onChange={(e) => handleBenefitNumberChange(field, e.target.value)}
                  disabled={record[field] === null || updatePlanLimitMutation.isPending}
                  placeholder="不限"
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm"
                />
                <label className="flex items-center gap-1 text-xs text-content-secondary whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={record[field] === null}
                    onChange={(e) => handleBenefitUnlimitedChange(field, e.target.checked)}
                    disabled={updatePlanLimitMutation.isPending}
                    className="w-3.5 h-3.5 text-blue-600 border-gray-300 rounded"
                  />
                  不限
                </label>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
          {BOOLEAN_BENEFIT_FIELDS.map(({ field, label }) => (
            <div key={field} className="flex items-center justify-between px-2 py-1.5 rounded-md bg-surface-40">
              <span className="text-xs text-content-secondary">{label}</span>
              <ToggleSwitch
                checked={record[field]}
                onChange={(enabled) => handleBenefitToggleChange(field, enabled)}
              />
            </div>
          ))}
        </div>

        <div className="text-xs text-content-secondary space-y-1">
          <p>数值留空或勾选「不限」表示不限制；0 表示该等级禁止使用。</p>
          <p>永久会员固定全部不限，不在此处编辑。</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <CompactUnsupportedHint />
      <div className="p-4 flex items-center justify-between flex-shrink-0">
        <h1 className="text-lg font-semibold text-content-primary">用户管理</h1>
        <button
          onClick={handleResetFilters}
          className="flex items-center gap-1 px-2 py-1 text-content-secondary hover:bg-menu-hover text-xs font-medium transition-colors"
        >
          <RefreshCw className="w-3 h-3" />
          重置
        </button>
      </div>
      <div className="px-4 py-3 flex-shrink-0 flex flex-col md:flex-row md:justify-between md:items-center gap-4">
        <div className="flex items-center gap-3">
            <Select
              value={memberLevelFilter}
              onChange={(v) => {
                setMemberLevelFilter(v)
                setCurrentPage(1)
              }}
              options={[
                { value: '', label: '全部等级' },
                { value: '普通', label: '普通' },
                { value: 'VIP', label: 'VIP' },
                { value: 'SVIP', label: 'SVIP' }
              ]}
              className="px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-xs"
            />
            <Select
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v)
                setCurrentPage(1)
              }}
              options={[
                { value: '', label: '全部状态' },
                { value: 'active', label: '正常' },
                { value: 'banned', label: '已封禁' }
              ]}
              className="px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-xs"
            />
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={handleOpenBenefitsModal}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-content-secondary bg-surface-secondary rounded-md hover:bg-menu-hover transition-colors"
            >
              <SlidersHorizontal className="w-3 h-3" />
              权益调整
            </button>
          )}
        </div>

      <div className="flex-1 overflow-y-auto scrollbar-hide px-4 min-h-0">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex items-center justify-center min-h-[60vh]">
              <LoadingSpinner size="lg" />
            </div>
          ) : (
            <table className="min-w-full">
            <thead className="bg-surface-60 sticky top-0 z-10">
              <tr>
                <th 
                  scope="col" 
                  className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider cursor-pointer hover:bg-menu-hover"
                  onClick={() => handleSort('username')}
                >
                  <div className="flex items-center gap-1">
                    用户名
                    {renderSortIcon('username')}
                  </div>
                </th>
                <th 
                  scope="col" 
                  className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider cursor-pointer hover:bg-menu-hover"
                  onClick={() => handleSort('name')}
                >
                  <div className="flex items-center gap-1">
                    姓名
                    {renderSortIcon('name')}
                  </div>
                </th>
                <th scope="col" className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider">
                  邮箱
                </th>
                <th scope="col" className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider">
                  手机号
                </th>
                <th scope="col" className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider">
                  会员等级
                </th>
                <th scope="col" className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider hidden md:table-cell">
                  VIP到期时间
                </th>
                <th scope="col" className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider">
                  状态
                </th>
                <th 
                  scope="col" 
                  className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider cursor-pointer hover:bg-menu-hover"
                  onClick={() => handleSort('created_at')}
                >
                  <div className="flex items-center gap-1">
                    创建时间
                    {renderSortIcon('created_at')}
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="" style={{ backgroundColor: 'color-mix(in srgb, var(--color-card) 60%, transparent)' }}>
              {users.map((user) => (
                <tr
                  key={user.id}
                  className="hover:bg-menu-hover transition-colors cursor-pointer"
                  onContextMenu={(e) => handleContextMenu(e, user, menuItems)}
                >
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <div className="text-sm font-medium text-content-primary">
                      {user.username}
                    </div>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <div className="text-sm text-content-secondary">
                      {user.name}
                    </div>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <div className="text-sm text-content-secondary">
                      {user.email}
                    </div>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <div className="text-sm text-content-secondary">
                      {user.phone}
                    </div>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                      user.memberLevel === 'VIP' ? 'bg-purple-100 dark:bg-purple-500/30 text-purple-800 dark:text-purple-300' : 
                      user.memberLevel === 'SVIP' ? 'bg-yellow-100 dark:bg-yellow-500/30 text-yellow-800 dark:text-yellow-300' : 
                      'bg-surface-secondary text-content-primary'
                    }`}>
                      {user.memberLevel}
                    </span>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap hidden md:table-cell">
                    <div className="text-sm text-content-secondary">
                      {user.vipExpireAt ? new Date(user.vipExpireAt).toLocaleDateString() : '永久'}
                    </div>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                      user.isBanned ? 'bg-red-100 dark:bg-red-500/30 text-red-800 dark:text-red-300' : 
                      'bg-green-100 dark:bg-green-500/30 text-green-800 dark:text-green-300'
                    }`}>
                      {user.isBanned ? '已封禁' : '正常'}
                    </span>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <div className="text-sm text-content-secondary">
                      {new Date(user.createdAt).toLocaleString()}
                    </div>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center">
                    <div className="text-content-secondary">暂无数据</div>
                  </td>
                </tr>
              )}
            </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="flex-shrink-0 px-4 py-3">
        <Pagination
          currentPage={currentPage}
          total={total}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
        />
      </div>

      {contextMenu && (
        <ContextMenu
          isOpen={!!contextMenu}
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items.map(item => ({
            id: item.id,
            label: item.label,
            icon: item.icon,
            onClick: () => handleItemClick(item.onClick),
          }))}
          onClose={handleClose}
        />
      )}

      <Modal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false)
          setCurrentUser(null)
        }}
        title="编辑用户"
        confirmText="保存"
        onConfirm={handleSubmitEdit}
        confirmDisabled={isLoadingUser || updateUserMutation.isPending}
        size="lg"
      >
        {isLoadingUser ? (
          <div className="flex items-center justify-center py-8">
            <LoadingSpinner size="md" />
          </div>
        ) : currentUser ? (
          <form className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-content-secondary mb-1">
                  用户名
                </label>
                <input
                  type="text"
                  value={currentUser.username}
                  disabled
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-gray-100 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-content-secondary mb-1">
                  姓名
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-content-secondary mb-1">
                  邮箱
                </label>
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-content-secondary mb-1">
                  手机号
                </label>
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleInputChange}
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-content-secondary mb-1">
                  会员等级
                </label>
                <Select
                  value={formData.memberLevel}
                  onChange={(v) => setFormData(prev => ({ ...prev, memberLevel: v }))}
                  options={[
                    { value: '普通', label: '普通' },
                    { value: 'VIP', label: 'VIP' },
                    { value: 'SVIP', label: 'SVIP' }
                  ]}
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-content-secondary mb-1">
                  VIP到期时间
                </label>
                <input
                  type="date"
                  name="vipExpireAt"
                  value={formData.vipExpireAt ? formData.vipExpireAt.split('T')[0] : ''}
                  onChange={handleInputChange}
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm"
                  disabled={formData.memberLevel === '普通'}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-content-secondary mb-1">
                  生日
                </label>
                <input
                  type="date"
                  name="birthday"
                  value={formData.birthday ? formData.birthday.split('T')[0] : ''}
                  onChange={handleInputChange}
                  className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm"
                />
              </div>
              <div className="flex items-center justify-center">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    name="isBanned"
                    checked={formData.isBanned}
                    onChange={handleCheckboxChange}
                    className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  />
                  <label className="text-sm text-content-secondary">
                    封禁用户
                  </label>
                </div>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-content-secondary mb-1">
                地址
              </label>
              <textarea
                name="address"
                value={formData.address}
                onChange={handleInputChange}
                rows={3}
                className="w-full px-2 py-1 border border-content rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm resize-none"
              />
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        isOpen={isBenefitsModalOpen}
        onClose={handleCloseBenefitsModal}
        title="权益调整"
        confirmText="保存"
        onConfirm={handleSubmitBenefits}
        confirmDisabled={
          !isAdmin ||
          isPlanLimitsLoading ||
          isPlanLimitsError ||
          !benefitDraft ||
          updatePlanLimitMutation.isPending
        }
        loading={updatePlanLimitMutation.isPending}
        size="xl"
        className="max-h-[85vh] flex flex-col"
        bodyClassName="p-4 flex-1 overflow-y-auto modal-detail-scroll"
      >
        {renderBenefitsForm()}
      </Modal>
    </div>
  )
}

export default UserListPage