import React from 'react'
import Modal from '../ui/Modal'
import LoadingSpinner from '../ui/LoadingSpinner'
import type { User } from '../../types/user'
import {
  formatBirthday,
  formatDate,
  formatVipExpireAt,
  getMemberLevelBadgeClass,
  getStatusBadgeClass,
  getStatusText,
} from '../../utils/userDisplay'

interface UserPreviewModalProps {
  isOpen: boolean
  onClose: () => void
  user: User | null
  loading?: boolean
}

const DetailField: React.FC<{ label: string; value: React.ReactNode; full?: boolean }> = ({
  label,
  value,
  full = false,
}) => (
  <div className={`py-2 ${full ? 'sm:col-span-2' : ''}`}>
    <div className="text-xs text-content-secondary mb-1">{label}</div>
    <div className="text-sm text-content-primary break-words">{value}</div>
  </div>
)

const UserPreviewModal: React.FC<UserPreviewModalProps> = ({ isOpen, onClose, user, loading = false }) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title={user?.username || '会员详情'}
    size="lg"
    showCancel={false}
    showConfirm={false}
    clickOutsideToClose
    className="max-h-[85vh] flex flex-col"
    bodyClassName="p-4 flex-1 overflow-y-auto modal-detail-scroll"
  >
    {loading ? (
      <div className="flex items-center justify-center py-8">
        <LoadingSpinner size="md" />
      </div>
    ) : user ? (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
        <DetailField label="用户 ID" value={user.id} full />
        <DetailField label="用户名" value={user.username} />
        <DetailField label="姓名" value={user.name} />
        <DetailField label="邮箱" value={user.email} />
        <DetailField label="手机号" value={user.phone} />
        <DetailField label="创建时间" value={formatDate(user.createdAt)} />
        <DetailField
          label="会员等级"
          value={(
            <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getMemberLevelBadgeClass(user.memberLevel)}`}>
              {user.memberLevel}
            </span>
          )}
        />
        <DetailField label="会员到期时间" value={formatVipExpireAt(user.memberLevel, user.vipExpireAt)} />
        <DetailField
          label="账号状态"
          value={(
            <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getStatusBadgeClass(user.isBanned)}`}>
              {getStatusText(user.isBanned)}
            </span>
          )}
        />
        <DetailField label="生日" value={formatBirthday(user.birthday)} />
        <DetailField label="地址" value={user.address || '-'} full />
        <DetailField label="更新时间" value={formatDate(user.updatedAt)} />
      </div>
    ) : null}
  </Modal>
)

export default UserPreviewModal
