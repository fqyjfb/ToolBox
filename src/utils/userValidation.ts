import { MEMBER_PLAN_LEVELS } from '../types/memberPlanLimits'
import type { UserCreateRequest } from '../types/user'

export type UserFormErrors = Partial<Record<keyof UserCreateRequest, string>>

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^1[3-9]\d{9}$/

export const validateUserForm = (values: UserCreateRequest, mode: 'create' | 'edit'): UserFormErrors => {
  const errors: UserFormErrors = {}

  if (mode === 'create') {
    const username = values.username.trim()
    if (!username) {
      errors.username = '请输入用户名'
    } else if (username.length < 3) {
      errors.username = '用户名至少 3 个字符'
    }

    if (values.password.length < 6) {
      errors.password = '密码至少 6 位'
    }
    if (!values.name.trim()) {
      errors.name = '请输入姓名'
    }
    if (!EMAIL_PATTERN.test(values.email.trim())) {
      errors.email = '邮箱格式不正确'
    }
    if (!PHONE_PATTERN.test(values.phone.trim())) {
      errors.phone = '手机号格式不正确'
    }
    if (!MEMBER_PLAN_LEVELS.includes(values.memberLevel)) {
      errors.memberLevel = '请选择有效的会员等级'
    }

    if (values.birthday) {
      const birthday = new Date(`${values.birthday}T23:59:59`)
      if (Number.isNaN(birthday.getTime()) || birthday.getTime() > Date.now()) {
        errors.birthday = '生日不能晚于今天'
      }
    }

    if (values.memberLevel !== '普通') {
      const expireText = values.vipExpireAt.trim()
      if (values.memberLevel === '企业会员' && !expireText) {
        errors.vipExpireAt = '企业会员必须设置晚于当前时间的到期时间'
      } else if (expireText) {
        const expire = new Date(expireText)
        if (Number.isNaN(expire.getTime()) || expire.getTime() <= Date.now()) {
          errors.vipExpireAt = '到期时间必须晚于当前时间'
        }
      }
    }

    return errors
  }

  // 编辑弹窗沿用原有约束：仅企业会员必须设置未来到期时间，避免历史数据被新规则拦住。
  if (values.memberLevel === '企业会员') {
    const expire = values.vipExpireAt ? new Date(values.vipExpireAt) : null
    if (!expire || Number.isNaN(expire.getTime()) || expire.getTime() <= Date.now()) {
      errors.vipExpireAt = '企业会员必须设置晚于当前时间的到期时间'
    }
  }

  return errors
}
