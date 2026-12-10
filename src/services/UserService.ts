import { FunctionsHttpError } from '@supabase/supabase-js'
import { User, UserListResponse, UserDetailResponse, UserUpdateRequest, UserCreateRequest, GenericResponse } from '../types/user'
import { supabase } from './supabase'
import { logError, logInfo } from './loggerService'
import { assertAdmin } from './adminPermission'

const camelToSnake = (str: string): string => {
  return str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)
}

const normalizeFunctionError = (message: string): string => {
  if (/requested function was not found|function not found|functions?.*not found/i.test(message)) {
    return '新增用户服务未部署，请联系管理员部署 admin-create-user 函数'
  }
  return message
}

const getFunctionErrorMessage = async (error: unknown): Promise<string> => {
  if (error instanceof FunctionsHttpError) {
    try {
      const payload = await error.context.json() as { message?: string }
      return normalizeFunctionError(payload.message || `创建用户失败（HTTP ${error.context.status}）`)
    } catch {
      return normalizeFunctionError(`创建用户失败（HTTP ${error.context.status}）`)
    }
  }
  return normalizeFunctionError(error instanceof Error ? error.message : '创建用户失败，请稍后重试')
}

const checkAndUpdateMemberStatus = async (user: User): Promise<User> => {
  try {
    if (user.vipExpireAt) {
      const expireDate = new Date(user.vipExpireAt)
      const now = new Date()
      
      if (expireDate < now && user.memberLevel !== '普通') {
        const { error } = await supabase
          .from('users')
          .update({
            member_level: '普通',
            vip_expire_at: null,
            updated_at: new Date().toISOString()
          })
          .eq('id', user.id)

        if (error) {
          logError('更新会员等级失败', 'UserService', error as Error);
        } else {
          return {
            ...user,
            memberLevel: '普通',
            vipExpireAt: '',
            updatedAt: new Date().toISOString()
          }
        }
      }
    }
    return user
  } catch (error) {
    logError('检查并更新会员状态失败', 'UserService', error as Error);
    return user
  }
}

const updateExpiredMembers = async (): Promise<void> => {
  try {
    const now = new Date().toISOString()
    await supabase
      .from('users')
      .update({
        member_level: '普通',
        vip_expire_at: null,
        updated_at: new Date().toISOString()
      })
      .lt('vip_expire_at', now)
      .neq('member_level', '普通')
  } catch (error) {
    logError('更新过期会员等级失败', 'UserService', error as Error);
  }
}

export const userService = {
  getUserList: async (
    page: number = 1,
    pageSize: number = 10,
    search: string = '',
    sortBy: string = 'created_at',
    sortOrder: 'asc' | 'desc' = 'desc',
    memberLevel: string = '',
    status: string = ''
  ): Promise<UserListResponse> => {
    try {
      await updateExpiredMembers()

      const snakeSortBy = camelToSnake(sortBy)
      
      let query = supabase
        .from('users')
        .select('*', { count: 'exact' })

      if (search) {
        query = query.or(`username.ilike.%${search}%,name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`)
      }

      if (memberLevel) {
        query = query.eq('member_level', memberLevel)
      }

      if (status) {
        if (status === 'active') {
          query = query.eq('is_banned', false)
        } else if (status === 'banned') {
          query = query.eq('is_banned', true)
        }
      }

      query = query.order(snakeSortBy, { ascending: sortOrder === 'asc' })

      const startIndex = (page - 1) * pageSize
      query = query.range(startIndex, startIndex + pageSize - 1)

      const { data, error, count } = await query

      if (error) {
        logError('获取用户列表失败', 'UserService', error as Error);
        return {
          success: false,
          data: { list: [], total: 0, page, pageSize },
          message: error.message || '获取用户列表失败'
        }
      }

      const users: User[] = (data || []).map(user => ({
        id: user.id,
        username: user.username,
        name: user.name,
        email: user.email,
        phone: user.phone,
        address: user.address || '',
        birthday: user.birthday ? user.birthday.toString() : '',
        memberLevel: user.member_level,
        vipExpireAt: user.vip_expire_at ? user.vip_expire_at.toString() : '',
        isBanned: user.is_banned || false,
        createdAt: user.created_at,
        updatedAt: user.updated_at
      }))

      return {
        success: true,
        data: { list: users, total: count || 0, page, pageSize }
      }
    } catch (error) {
      logError('获取用户列表失败', 'UserService', error as Error);
      return { success: false, data: { list: [], total: 0, page, pageSize } }
    }
  },

  getUserDetail: async (id: string): Promise<UserDetailResponse> => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', id)
        .single()

      if (error) {
        logError('获取用户详情失败', 'UserService', error as Error);
        return { success: false, data: {} as User, message: error.message || '获取用户详情失败' }
      }

      if (data) {
        const user: User = {
          id: data.id,
          username: data.username,
          name: data.name,
          email: data.email,
          phone: data.phone,
          address: data.address || '',
          birthday: data.birthday ? data.birthday.toString() : '',
          memberLevel: data.member_level,
          vipExpireAt: data.vip_expire_at ? data.vip_expire_at.toString() : '',
          isBanned: data.is_banned || false,
          createdAt: data.created_at,
          updatedAt: data.updated_at
        }

        const updatedUser = await checkAndUpdateMemberStatus(user)
        return { success: true, data: updatedUser }
      } else {
        return { success: false, data: {} as User, message: '用户不存在' }
      }
    } catch (error) {
      logError('获取用户详情失败', 'UserService', error as Error);
      return { success: false, data: {} as User, message: '网络错误，请稍后重试' }
    }
  },

  updateUser: async (id: string, data: UserUpdateRequest): Promise<GenericResponse> => {
    try {
      const { error } = await supabase
        .from('users')
        .update({
          name: data.name,
          email: data.email,
          phone: data.phone,
          address: data.address,
          birthday: data.birthday || null,
          member_level: data.memberLevel,
          vip_expire_at: data.vipExpireAt || null,
          is_banned: data.isBanned,
          updated_at: new Date().toISOString()
        })
        .eq('id', id)

      if (error) {
        logError('更新用户失败', 'UserService', error as Error);
        return { success: false, message: `更新失败: ${error.message || '未知错误'}` }
      }

      logInfo(`更新用户成功: ID=${id}`, 'UserService');

      return { success: true, message: '更新成功' }
    } catch (error) {
      logError('更新用户失败', 'UserService', error as Error);
      return { success: false, message: '网络错误，请稍后重试' }
    }
  },

  resetPassword: async (id: string): Promise<GenericResponse> => {
    try {
      const { data: userData, error: getUserError } = await supabase
        .from('users')
        .select('email')
        .eq('id', id)
        .single()

      if (getUserError) {
        logError('获取用户信息失败', 'UserService', getUserError as Error);
        return { success: false, message: '获取用户信息失败' }
      }

      if (!userData?.email) {
        return { success: false, message: '用户邮箱不存在' }
      }

      const { error } = await supabase.auth.resetPasswordForEmail(userData.email, {
        redirectTo: `${window.location.origin}/admin/users`
      })

      if (error) {
        logError('重置密码失败', 'UserService', error as Error);
        return { success: false, message: `重置失败: ${error.message || '未知错误'}` }
      }

      await supabase
        .from('users')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', id)

      logInfo(`重置用户密码成功: ID=${id}`, 'UserService');

      return { success: true, message: '密码重置邮件已发送，请检查邮箱' }
    } catch (error) {
      logError('重置密码失败', 'UserService', error as Error);
      return { success: false, message: '网络错误，请稍后重试' }
    }
  },

  createUser: async (data: UserCreateRequest): Promise<GenericResponse> => {
    try {
      await assertAdmin('无权限新增用户', 'UserService')

      const { data: result, error } = await supabase.functions.invoke('admin-create-user', { body: data })
      if (error) {
        const message = await getFunctionErrorMessage(error)
        logError(`新增用户失败: ${message}`, 'UserService')
        return { success: false, message }
      }

      const response = result as GenericResponse | null
      if (!response || typeof response.success !== 'boolean' || typeof response.message !== 'string') {
        return { success: false, message: '创建用户失败：服务端返回格式异常' }
      }
      if (!response.success) {
        logError(`新增用户失败: ${response.message}`, 'UserService')
        return response
      }

      logInfo(`新增用户成功: ${data.email}`, 'UserService')
      return response
    } catch (error) {
      const message = error instanceof Error ? error.message : '网络错误，请稍后重试'
      logError('新增用户失败', 'UserService', error instanceof Error ? error : undefined)
      return { success: false, message }
    }
  },

  checkAndUpdateMemberStatus
}