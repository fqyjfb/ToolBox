import type { MemberPlanLevel } from '../types/memberPlanLimits'

export const getMemberLevelBadgeClass = (level: MemberPlanLevel): string => {
  if (level === 'VIP') {
    return 'bg-purple-100 dark:bg-purple-500/30 text-purple-800 dark:text-purple-300'
  }
  if (level === 'SVIP') {
    return 'bg-yellow-100 dark:bg-yellow-500/30 text-yellow-800 dark:text-yellow-300'
  }
  if (level === '企业会员') {
    return 'bg-blue-100 dark:bg-blue-500/30 text-blue-800 dark:text-blue-300'
  }
  return 'bg-surface-secondary text-content-primary'
}

export const getStatusBadgeClass = (isBanned: boolean): string =>
  isBanned
    ? 'bg-red-100 dark:bg-red-500/30 text-red-800 dark:text-red-300'
    : 'bg-green-100 dark:bg-green-500/30 text-green-800 dark:text-green-300'

export const getStatusText = (isBanned: boolean): string => (isBanned ? '已封禁' : '正常')

export const formatVipExpireAt = (level: MemberPlanLevel, value?: string | null): string => {
  if (level === '企业会员' && !value) {
    return '未设置到期，客户端将按永久不限'
  }
  if (!value) return '永久'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString()
}

export const formatDate = (value?: string | null): string => {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString()
}

export const formatBirthday = (value?: string | null): string => {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString()
}
