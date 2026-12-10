/* global Deno, Request, Response */
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MEMBER_LEVELS = ['普通', 'VIP', 'SVIP', '企业会员'] as const
type MemberLevel = typeof MEMBER_LEVELS[number]

interface CreateUserPayload {
  username: string
  password: string
  name: string
  email: string
  phone: string
  address: string
  birthday: string
  memberLevel: MemberLevel
  vipExpireAt: string
  isBanned: boolean
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^1[3-9]\d{9}$/

const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), {
  status,
  headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
})

const errorResponse = (message: string, status: number): Response =>
  jsonResponse({ success: false, message }, status)

const readText = (value: unknown): string => typeof value === 'string' ? value.trim() : ''

type ValidationResult =
  | { ok: true; payload: CreateUserPayload }
  | { ok: false; message: string }

const validatePayload = (input: Partial<CreateUserPayload> | null): ValidationResult => {
  if (!input || typeof input !== 'object') {
    return { ok: false, message: '请求格式不正确' }
  }

  const username = readText(input.username)
  if (!username) return { ok: false, message: '请输入用户名' }
  if (username.length < 3) return { ok: false, message: '用户名至少 3 个字符' }

  const password = typeof input.password === 'string' ? input.password : ''
  if (password.length < 6) return { ok: false, message: '密码至少 6 位' }

  const name = readText(input.name)
  if (!name) return { ok: false, message: '请输入姓名' }

  const email = readText(input.email).toLowerCase()
  if (!EMAIL_PATTERN.test(email)) return { ok: false, message: '邮箱格式不正确' }

  const phone = readText(input.phone)
  if (!PHONE_PATTERN.test(phone)) return { ok: false, message: '手机号格式不正确' }

  const rawLevel = readText(input.memberLevel) || '普通'
  if (!(MEMBER_LEVELS as readonly string[]).includes(rawLevel)) {
    return { ok: false, message: '不支持的会员等级' }
  }
  const memberLevel = rawLevel as MemberLevel

  const birthday = readText(input.birthday)
  if (birthday) {
    const birthdayDate = new Date(`${birthday}T23:59:59`)
    if (Number.isNaN(birthdayDate.getTime()) || birthdayDate.getTime() > Date.now()) {
      return { ok: false, message: '生日不能晚于今天' }
    }
  }

  let vipExpireAt = ''
  if (memberLevel !== '普通') {
    const expireText = readText(input.vipExpireAt)
    if (memberLevel === '企业会员' && !expireText) {
      return { ok: false, message: '企业会员必须设置晚于当前时间的到期时间' }
    }
    if (expireText) {
      const expire = new Date(expireText)
      if (Number.isNaN(expire.getTime()) || expire.getTime() <= Date.now()) {
        return { ok: false, message: '到期时间必须晚于当前时间' }
      }
      vipExpireAt = expire.toISOString()
    }
  }

  const isBanned = input.isBanned === undefined ? false : input.isBanned
  if (typeof isBanned !== 'boolean') {
    return { ok: false, message: '封禁状态格式不正确' }
  }

  return {
    ok: true,
    payload: {
      username,
      password,
      name,
      email,
      phone,
      address: readText(input.address),
      birthday,
      memberLevel,
      vipExpireAt,
      isBanned,
    },
  }
}

const getBearerToken = (request: Request): string | null => {
  const header = request.headers.get('Authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match?.[1]?.trim() ?? null
}

type CallerResult = { ok: true; id: string } | { ok: false; response: Response }

const verifyCaller = async (
  userClient: ReturnType<typeof createClient>,
  token: string
): Promise<CallerResult> => {
  const { data, error } = await userClient.auth.getUser(token)
  if (error || !data.user) {
    return { ok: false, response: errorResponse('登录状态已失效，请重新登录', 401) }
  }

  const { data: profile, error: profileError } = await userClient
    .from('profiles')
    .select('role')
    .eq('id', data.user.id)
    .single()

  if (profileError && profileError.code !== 'PGRST116') {
    console.error('[admin-create-user] 校验管理员角色失败:', profileError.message)
    return { ok: false, response: errorResponse('无法校验管理员权限，请稍后重试', 500) }
  }
  if (!profile || (profile.role !== 'super' && profile.role !== 'normal')) {
    return { ok: false, response: errorResponse('无权限新增用户', 403) }
  }

  return { ok: true, id: data.user.id }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }
  if (request.method !== 'POST') {
    return errorResponse('仅支持 POST 请求', 405)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error('[admin-create-user] Supabase 环境变量缺失')
      return errorResponse('服务端配置缺失，请稍后重试', 500)
    }

    const token = getBearerToken(request)
    if (!token) {
      return errorResponse('登录状态已失效，请重新登录', 401)
    }
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
    const caller = await verifyCaller(userClient, token)
    if (!caller.ok) return caller.response

    let body: Partial<CreateUserPayload> | null
    try {
      body = await request.json() as Partial<CreateUserPayload> | null
    } catch {
      return errorResponse('请求格式不正确', 400)
    }

    const validation = validatePayload(body)
    if (!validation.ok) return errorResponse(validation.message, 422)
    const payload = validation.payload

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: existingUsername, error: usernameError } = await adminClient
      .from('users')
      .select('id')
      .eq('username', payload.username)
      .maybeSingle()
    if (usernameError) {
      console.error('[admin-create-user] 用户名查重失败:', usernameError.message)
      return errorResponse('校验用户名失败，请稍后重试', 500)
    }
    if (existingUsername) return errorResponse('用户名已存在', 409)

    const { data: existingEmail, error: emailError } = await adminClient
      .from('users')
      .select('id')
      .eq('email', payload.email)
      .maybeSingle()
    if (emailError) {
      console.error('[admin-create-user] 邮箱查重失败:', emailError.message)
      return errorResponse('校验邮箱失败，请稍后重试', 500)
    }
    if (existingEmail) return errorResponse('邮箱已存在', 409)

    const { data: created, error: authError } = await adminClient.auth.admin.createUser({
      email: payload.email,
      password: payload.password,
      email_confirm: true,
      user_metadata: {
        username: payload.username,
        name: payload.name,
        phone: payload.phone,
        created_by: caller.id,
      },
    })
    if (authError || !created?.user) {
      const detail = authError?.message ?? '未知错误'
      console.error('[admin-create-user] 创建登录账号失败:', detail)
      if (/already|registered/i.test(detail)) {
        return errorResponse('邮箱已存在', 409)
      }
      if (/password/i.test(detail)) {
        return errorResponse('密码强度不足', 422)
      }
      return errorResponse(`创建登录账号失败: ${detail}`, 500)
    }

    const now = new Date().toISOString()
    const { error: insertError } = await adminClient.from('users').insert({
      id: created.user.id,
      username: payload.username,
      name: payload.name,
      email: payload.email,
      phone: payload.phone,
      address: payload.address || null,
      birthday: payload.birthday || null,
      member_level: payload.memberLevel,
      vip_expire_at: payload.vipExpireAt || null,
      is_banned: payload.isBanned,
      created_at: created.user.created_at || now,
      updated_at: now,
    })

    if (insertError) {
      await adminClient.auth.admin.deleteUser(created.user.id)
      console.error('[admin-create-user] 写入用户资料失败:', insertError.message)
      if (insertError.code === '23505') {
        return errorResponse('用户名或邮箱已存在', 409)
      }
      return errorResponse(`创建用户资料失败: ${insertError.message}`, 500)
    }

    return jsonResponse({
      success: true,
      message: '用户创建成功',
      data: { id: created.user.id },
    })
  } catch (error) {
    console.error(
      '[admin-create-user] 未捕获错误:',
      error instanceof Error ? error.message : '未知错误'
    )
    return errorResponse('创建用户失败，请稍后重试', 500)
  }
})
