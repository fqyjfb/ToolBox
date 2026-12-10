import { supabase } from './supabase'
import { logError } from './loggerService'

/**
 * 前端写操作的二次校验：路由守卫只防页面访问，敏感写操作仍需核对 profiles.role。
 * 服务端函数必须独立校验，不能只依赖此处。
 */
export const assertAdmin = async (
  deniedMessage = '无权限执行管理员操作',
  context = 'AdminPermission'
): Promise<void> => {
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('登录状态已失效，请重新登录')
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', authData.user.id)
    .single()

  if (error) {
    logError('校验管理员权限失败', context, error as Error)
    throw new Error('无法校验管理员权限，请稍后重试')
  }
  if (data?.role !== 'super' && data?.role !== 'normal') {
    throw new Error(deniedMessage)
  }
}
