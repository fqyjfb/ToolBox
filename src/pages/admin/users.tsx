import React, { useState } from 'react'
import { Edit, Eye, Lock, ArrowUpDown, SlidersHorizontal, UserPlus } from 'lucide-react'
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
import UserFormFields from '../../components/admin/UserFormFields'
import UserPreviewModal from '../../components/admin/UserPreviewModal'
import { useNavSearch } from '../../contexts/NavSearchContext'
import {
  MEMBER_LEVEL_OPTIONS,
  MEMBER_PLAN_LEVELS,
  type BooleanPlanLimitField,
  type MemberPlanLevel,
  type MemberPlanLimitPatch,
  type MemberPlanLimitRecord,
  type MemberPlanLimits,
  type NumericPlanLimitField,
} from '../../types/memberPlanLimits'
import type { User, UserCreateRequest, UserUpdateRequest } from '../../types/user'
import {
  formatVipExpireAt,
  getMemberLevelBadgeClass,
  getStatusBadgeClass,
  getStatusText,
} from '../../utils/userDisplay'
import { validateUserForm, type UserFormErrors } from '../../utils/userValidation'

interface UserItem {
  id: string
  username: string
  name: string
  email: string
  phone: string
  memberLevel: MemberPlanLevel
  vipExpireAt: string | null
  isBanned: boolean
  createdAt: string
  address?: string
  birthday?: string
}

const emptyUserForm = (): UserCreateRequest => ({
  username: '',
  password: '',
  name: '',
  email: '',
  phone: '',
  address: '',
  birthday: '',
  memberLevel: '普通',
  vipExpireAt: '',
  isBanned: false,
})

const NUMERIC_BENEFIT_FIELDS: { field: NumericPlanLimitField; label: string }[] = [
  { field: 'keywordGenTimes', label: '每日关键词生成次数' },
  { field: 'keywordGenCount', label: '单次关键词数量' },
  { field: 'crawlResults', label: '每日采集任务数' },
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
  const [formData, setFormData] = useState<UserCreateRequest>(emptyUserForm)
  const [formErrors, setFormErrors] = useState<UserFormErrors>({})

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)
  const [createForm, setCreateForm] = useState<UserCreateRequest>(emptyUserForm)

  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false)
  const [previewUser, setPreviewUser] = useState<User | null>(null)
  const [isLoadingPreview, setIsLoadingPreview] = useState(false)

  const isAdmin = useAuthStore((s) => s.isAdmin)
  const [isBenefitsModalOpen, setIsBenefitsModalOpen] = useState(false)
  const [benefitLevel, setBenefitLevel] = useState<MemberPlanLevel>('VIP')
  const [benefitDraft, setBenefitDraft] = useState<MemberPlanLimits | null>(null)

  const createFieldChangeHandler = (setter: React.Dispatch<React.SetStateAction<UserCreateRequest>>) =>
    <K extends keyof UserCreateRequest,>(field: K, value: UserCreateRequest[K]) => {
      setter(prev => ({ ...prev, [field]: value }))
      setFormErrors(prev => ({ ...prev, [field]: undefined }))
    }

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
    mutationFn: ({ id, userData }: { id: string; userData: UserUpdateRequest }) =>
      userService.updateUser(id, userData),
    onSuccess: (result) => {
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.users() })
        addToast({ type: 'success', message: result.message })
        setIsEditModalOpen(false)
        setFormErrors({})
      } else {
        addToast({ type: 'error', message: result.message })
      }
    },
    onError: () => {
      addToast({ type: 'error', message: '更新失败' })
    },
  })

  const createUserMutation = useMutation({
    mutationFn: (data: UserCreateRequest) => userService.createUser(data),
    onSuccess: (result) => {
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: queryKeys.admin.users() })
        setCurrentPage(1)
        addToast({ type: 'success', message: result.message })
        setIsCreateModalOpen(false)
        setCreateForm(emptyUserForm())
        setFormErrors({})
      } else {
        addToast({ type: 'error', message: result.message })
      }
    },
    onError: () => {
      addToast({ type: 'error', message: '创建用户失败' })
    },
  })

  if (error) {
    addToast({ type: 'error', message: '获取用户列表失败' })
  }

  const users = data?.success ? data.data.list : []
  const total = data?.success ? data.data.total : 0

  const menuItems = [
    {
      id: 'view',
      label: '查看详情',
      icon: <Eye size={14} />,
      onClick: (user: UserItem) => {
        handleOpenPreview(user)
      },
    },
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
        username: result.data.username,
        password: '',
        name: result.data.name,
        email: result.data.email,
        phone: result.data.phone,
        address: result.data.address || '',
        birthday: result.data.birthday || '',
        memberLevel: result.data.memberLevel,
        vipExpireAt: result.data.vipExpireAt || '',
        isBanned: result.data.isBanned
      })
      setFormErrors({})
      setIsEditModalOpen(true)
    } else {
      addToast({ type: 'error', message: result.message || '获取用户信息失败' })
    }
    setIsLoadingUser(false)
  }

  const handleOpenPreview = async (user: UserItem) => {
    if (isLoadingPreview) return
    setIsLoadingPreview(true)
    const result = await userService.getUserDetail(user.id)
    if (result.success) {
      setPreviewUser(result.data)
      setIsPreviewModalOpen(true)
    } else {
      addToast({ type: 'error', message: result.message || '获取用户信息失败' })
    }
    setIsLoadingPreview(false)
  }

  const handleClosePreviewModal = () => {
    setIsPreviewModalOpen(false)
    setPreviewUser(null)
  }

  const handleCloseEditModal = () => {
    setIsEditModalOpen(false)
    setCurrentUser(null)
    setFormData(emptyUserForm())
    setFormErrors({})
  }

  const handleSubmitEdit = () => {
    if (!currentUser) return
    const nextErrors = validateUserForm(formData, 'edit')
    setFormErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    updateUserMutation.mutate({
      id: currentUser.id,
      userData: {
        name: formData.name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        address: formData.address.trim(),
        birthday: formData.birthday,
        memberLevel: formData.memberLevel,
        vipExpireAt: formData.vipExpireAt,
        isBanned: formData.isBanned,
      },
    })
  }

  const handleOpenCreateModal = () => {
    setCreateForm(emptyUserForm())
    setFormErrors({})
    setIsCreateModalOpen(true)
  }

  const handleCloseCreateModal = () => {
    setIsCreateModalOpen(false)
    setCreateForm(emptyUserForm())
    setFormErrors({})
  }

  const handleSubmitCreate = () => {
    const nextErrors = validateUserForm(createForm, 'create')
    setFormErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    createUserMutation.mutate({
      ...createForm,
      username: createForm.username.trim(),
      name: createForm.name.trim(),
      email: createForm.email.trim(),
      phone: createForm.phone.trim(),
      address: createForm.address.trim(),
    })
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
      <div className="p-4 flex-shrink-0">
        <h1 className="text-lg font-semibold text-content-primary">用户管理</h1>
      </div>
      <div className="px-4 py-3 flex-shrink-0 flex flex-col md:flex-row md:justify-between md:items-center gap-4">
        <div className="flex items-center gap-3">
            <Select
              value={memberLevelFilter}
              onChange={(v) => {
                setMemberLevelFilter(v)
                setCurrentPage(1)
              }}
              options={[{ value: '', label: '全部等级' }, ...MEMBER_LEVEL_OPTIONS]}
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
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenBenefitsModal}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-content-secondary bg-surface-secondary rounded-md hover:bg-menu-hover transition-colors"
              >
                <SlidersHorizontal className="w-3 h-3" />
                权益调整
              </button>
              <button
                type="button"
                onClick={handleOpenCreateModal}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-content-secondary bg-surface-secondary rounded-md hover:bg-menu-hover transition-colors"
              >
                <UserPlus className="w-3 h-3" />
                新增用户
              </button>
            </div>
          )}
        </div>

      <div className="flex-1 overflow-y-auto scrollbar-hide px-4 min-h-0">
        <div className="overflow-x-auto scrollbar-thin scrollbar-5px">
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
                  会员到期时间
                </th>
                <th scope="col" className="px-4 py-3 sm:px-6 text-left text-xs font-medium text-content-secondary uppercase tracking-wider">
                  状态
                </th>
              </tr>
            </thead>
            <tbody className="" style={{ backgroundColor: 'color-mix(in srgb, var(--color-card) 60%, transparent)' }}>
              {users.map((user) => (
                <tr
                  key={user.id}
                  className="hover:bg-menu-hover transition-colors cursor-pointer"
                  onClick={() => handleOpenPreview(user)}
                  onContextMenu={(e) => handleContextMenu(e, user, menuItems)}
                  title="点击查看会员详情"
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
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getMemberLevelBadgeClass(user.memberLevel)}`}>
                      {user.memberLevel}
                    </span>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap hidden md:table-cell">
                    <div className="text-sm text-content-secondary">
                      {formatVipExpireAt(user.memberLevel, user.vipExpireAt)}
                    </div>
                  </td>
                  <td className="px-4 py-3 sm:px-6 whitespace-nowrap">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getStatusBadgeClass(user.isBanned)}`}>
                      {getStatusText(user.isBanned)}
                    </span>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center">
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
        onClose={handleCloseEditModal}
        title="编辑用户"
        confirmText="保存"
        onConfirm={handleSubmitEdit}
        confirmDisabled={isLoadingUser || updateUserMutation.isPending}
        loading={updateUserMutation.isPending}
        size="lg"
        className="max-h-[85vh] flex flex-col"
        bodyClassName="p-4 flex-1 overflow-y-auto modal-detail-scroll"
      >
        {isLoadingUser ? (
          <div className="flex items-center justify-center py-8">
            <LoadingSpinner size="md" />
          </div>
        ) : currentUser ? (
          <UserFormFields
            mode="edit"
            values={formData}
            errors={formErrors}
            onChange={createFieldChangeHandler(setFormData)}
            disabled={updateUserMutation.isPending}
          />
        ) : null}
      </Modal>

      <Modal
        isOpen={isCreateModalOpen}
        onClose={handleCloseCreateModal}
        title="新增用户配置"
        confirmText="创建"
        onConfirm={handleSubmitCreate}
        confirmDisabled={createUserMutation.isPending}
        loading={createUserMutation.isPending}
        size="lg"
        className="max-h-[85vh] flex flex-col"
        bodyClassName="p-4 flex-1 overflow-y-auto modal-detail-scroll"
      >
        <UserFormFields
          mode="create"
          values={createForm}
          errors={formErrors}
          onChange={createFieldChangeHandler(setCreateForm)}
          disabled={createUserMutation.isPending}
        />
      </Modal>

      <UserPreviewModal
        isOpen={isPreviewModalOpen}
        onClose={handleClosePreviewModal}
        user={previewUser}
        loading={isLoadingPreview}
      />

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