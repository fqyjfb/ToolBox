import { supabase } from './supabase'
import { logError, logInfo } from './loggerService'
import {
  MEMBER_PLAN_LEVELS,
  type BooleanPlanLimitField,
  type MemberPlanLevel,
  type MemberPlanLimitPatch,
  type MemberPlanLimitRecord,
  type MemberPlanLimitRow,
  type MemberPlanLimits,
  type NumericPlanLimitField,
} from '../types/memberPlanLimits'

const NUMERIC_COLUMNS: Record<NumericPlanLimitField, string> = {
  keywordGenTimes: 'keyword_gen_times',
  keywordGenCount: 'keyword_gen_count',
  crawlResults: 'crawl_results',
  aiScoreItems: 'ai_score_items',
  waAccounts: 'wa_accounts',
  emailAccounts: 'email_accounts',
}

const BOOLEAN_COLUMNS: Record<BooleanPlanLimitField, string> = {
  allowFullAuto: 'allow_full_auto',
  allowQuick: 'allow_quick',
  allowTemplateAi: 'allow_template_ai',
  allowProfileAi: 'allow_profile_ai',
  allowWebsiteEnrich: 'allow_website_enrich',
}

const intOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined) return null
  const num = Number(value)
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : null
}

const rowToRecord = (row: MemberPlanLimitRow): MemberPlanLimitRecord => ({
  level: row.level as MemberPlanLevel,
  keywordGenTimes: intOrNull(row.keyword_gen_times),
  keywordGenCount: intOrNull(row.keyword_gen_count),
  crawlResults: intOrNull(row.crawl_results),
  aiScoreItems: intOrNull(row.ai_score_items),
  waAccounts: intOrNull(row.wa_accounts),
  emailAccounts: intOrNull(row.email_accounts),
  allowFullAuto: row.allow_full_auto !== false,
  allowQuick: row.allow_quick !== false,
  allowTemplateAi: row.allow_template_ai !== false,
  allowProfileAi: row.allow_profile_ai !== false,
  allowWebsiteEnrich: row.allow_website_enrich === true,
  version: Number(row.version) || 1,
  updatedAt: row.updated_at,
})

/** 二次校验：前端路由守卫只防页面访问，写操作必须查 profiles.role */
const assertAdmin = async (): Promise<void> => {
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
    logError('校验管理员权限失败', 'MemberPlanLimitService', error as Error)
    throw new Error('无法校验管理员权限，请稍后重试')
  }
  if (data?.role !== 'super' && data?.role !== 'normal') {
    throw new Error('无权限修改会员权益')
  }
}

const patchToColumns = (patch: MemberPlanLimitPatch): Record<string, number | boolean | null> => {
  const payload: Record<string, number | boolean | null> = {}

  for (const field of Object.keys(NUMERIC_COLUMNS) as NumericPlanLimitField[]) {
    if (patch[field] !== undefined) {
      payload[NUMERIC_COLUMNS[field]] = patch[field] ?? null
    }
  }
  for (const field of Object.keys(BOOLEAN_COLUMNS) as BooleanPlanLimitField[]) {
    if (patch[field] !== undefined) {
      payload[BOOLEAN_COLUMNS[field]] = patch[field] as boolean
    }
  }

  return payload
}

export const memberPlanLimitService = {
  /** 全量拉取三个固定等级配置；任一行缺失时报错，避免弹窗展示不完整数据 */
  getAllPlanLimits: async (): Promise<MemberPlanLimits> => {
    const { data, error } = await supabase
      .from('member_plan_limits')
      .select('*')

    if (error) {
      logError('获取会员权益配置失败', 'MemberPlanLimitService', error as Error)
      throw new Error(`获取会员权益配置失败: ${error.message || '未知错误'}`)
    }
    if (!Array.isArray(data)) {
      throw new Error('获取会员权益配置失败: 返回数据格式异常')
    }

    const rows = new Map((data as MemberPlanLimitRow[]).map(row => [row.level, row]))
    const result = {} as MemberPlanLimits
    for (const level of MEMBER_PLAN_LEVELS) {
      const row = rows.get(level)
      if (!row) {
        throw new Error(`会员权益配置缺少 ${level} 等级，请联系维护人员`)
      }
      result[level] = rowToRecord(row)
    }
    return result
  },

  /** 仅管理员可更新；版本号自增供 google获客 缓存失效判断 */
  updatePlanLimit: async (level: MemberPlanLevel, patch: MemberPlanLimitPatch): Promise<void> => {
    if (!MEMBER_PLAN_LEVELS.includes(level)) {
      throw new Error(`不支持的会员等级: ${level}`)
    }

    await assertAdmin()

    const { data: current, error: fetchError } = await supabase
      .from('member_plan_limits')
      .select('version')
      .eq('level', level)
      .single()

    if (fetchError || !current) {
      logError('读取会员权益版本号失败', 'MemberPlanLimitService', fetchError as Error)
      throw new Error('未找到该等级的权益配置')
    }

    const { error } = await supabase
      .from('member_plan_limits')
      .update({
        ...patchToColumns(patch),
        version: (Number(current.version) || 1) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('level', level)

    if (error) {
      logError('保存会员权益配置失败', 'MemberPlanLimitService', error as Error)
      throw new Error(`保存会员权益配置失败: ${error.message || '未知错误'}`)
    }

    logInfo(`更新会员权益配置成功: ${level}`, 'MemberPlanLimitService')
  },
}
