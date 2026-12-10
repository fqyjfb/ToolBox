import React from 'react'
import PasswordInput from '../forms/PasswordInput'
import Select from '../ui/Select'
import { MEMBER_LEVEL_OPTIONS } from '../../types/memberPlanLimits'
import type { UserCreateRequest } from '../../types/user'
import type { UserFormErrors } from '../../utils/userValidation'

interface UserFormFieldsProps {
  mode: 'create' | 'edit'
  values: UserCreateRequest
  errors: UserFormErrors
  onChange: <K extends keyof UserCreateRequest>(field: K, value: UserCreateRequest[K]) => void
  disabled?: boolean
}

const FieldError: React.FC<{ message?: string }> = ({ message }) =>
  message ? <p className="mt-1 text-xs text-red-500">{message}</p> : null

const UserFormFields: React.FC<UserFormFieldsProps> = ({ mode, values, errors, onChange, disabled = false }) => {
  const fieldClass = (field: keyof UserCreateRequest) =>
    `w-full px-2 py-1 border rounded-md focus:outline-none focus:border-content bg-surface text-content-primary text-sm ${
      errors[field] ? 'border-red-500' : 'border-content'
    }`

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-content-secondary mb-1">用户名</label>
          <input
            type="text"
            value={values.username}
            onChange={(e) => onChange('username', e.target.value)}
            disabled={mode === 'edit' || disabled}
            className={`${fieldClass('username')} disabled:bg-gray-100 disabled:opacity-70`}
          />
          <FieldError message={errors.username} />
        </div>

        {mode === 'create' && (
          <div>
            <label className="block text-xs font-medium text-content-secondary mb-1">初始密码</label>
            <PasswordInput
              value={values.password}
              onChange={(value) => onChange('password', value)}
              placeholder="至少 6 位"
              disabled={disabled}
              className={fieldClass('password')}
            />
            <FieldError message={errors.password} />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-content-secondary mb-1">姓名</label>
          <input
            type="text"
            value={values.name}
            onChange={(e) => onChange('name', e.target.value)}
            disabled={disabled}
            className={fieldClass('name')}
          />
          <FieldError message={errors.name} />
        </div>

        <div>
          <label className="block text-xs font-medium text-content-secondary mb-1">邮箱</label>
          <input
            type="email"
            value={values.email}
            onChange={(e) => onChange('email', e.target.value)}
            disabled={disabled}
            className={fieldClass('email')}
          />
          <FieldError message={errors.email} />
        </div>

        <div>
          <label className="block text-xs font-medium text-content-secondary mb-1">手机号</label>
          <input
            type="tel"
            value={values.phone}
            onChange={(e) => onChange('phone', e.target.value)}
            disabled={disabled}
            className={fieldClass('phone')}
          />
          <FieldError message={errors.phone} />
        </div>

        <div>
          <label className="block text-xs font-medium text-content-secondary mb-1">会员等级</label>
          <Select
            value={values.memberLevel}
            onChange={(value) => onChange('memberLevel', value as UserCreateRequest['memberLevel'])}
            options={MEMBER_LEVEL_OPTIONS}
            disabled={disabled}
            className={fieldClass('memberLevel')}
          />
          <FieldError message={errors.memberLevel} />
        </div>

        <div>
          <label className="block text-xs font-medium text-content-secondary mb-1">会员到期时间</label>
          <input
            type="date"
            value={values.vipExpireAt ? values.vipExpireAt.split('T')[0] : ''}
            onChange={(e) => onChange('vipExpireAt', e.target.value)}
            disabled={disabled || values.memberLevel === '普通'}
            className={fieldClass('vipExpireAt')}
          />
          <FieldError message={errors.vipExpireAt} />
        </div>

        <div>
          <label className="block text-xs font-medium text-content-secondary mb-1">生日</label>
          <input
            type="date"
            value={values.birthday ? values.birthday.split('T')[0] : ''}
            onChange={(e) => onChange('birthday', e.target.value)}
            disabled={disabled}
            className={fieldClass('birthday')}
          />
          <FieldError message={errors.birthday} />
        </div>

        <div className="flex items-center justify-center">
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={values.isBanned}
              onChange={(e) => onChange('isBanned', e.target.checked)}
              disabled={disabled}
              className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
            />
            <label className="text-sm text-content-secondary">封禁用户</label>
          </div>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-content-secondary mb-1">地址</label>
        <textarea
          value={values.address}
          onChange={(e) => onChange('address', e.target.value)}
          disabled={disabled}
          rows={3}
          className={`${fieldClass('address')} resize-none`}
        />
        <FieldError message={errors.address} />
      </div>
    </div>
  )
}

export default UserFormFields
