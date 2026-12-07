/** member_plan_limits 中受支持的会员等级（永久会员不落表，走客户端独立不限配置） */
export const MEMBER_PLAN_LEVELS = ['普通', 'VIP', 'SVIP'] as const

export type MemberPlanLevel = typeof MEMBER_PLAN_LEVELS[number]

/** 单等级权益配置（camelCase，null = 不限） */
export interface MemberPlanLimit {
  keywordGenTimes: number | null
  keywordGenCount: number | null
  crawlResults: number | null
  aiScoreItems: number | null
  waAccounts: number | null
  emailAccounts: number | null
  allowFullAuto: boolean
  allowQuick: boolean
  allowTemplateAi: boolean
  allowProfileAi: boolean
  allowWebsiteEnrich: boolean
}

export type NumericPlanLimitField =
  | 'keywordGenTimes'
  | 'keywordGenCount'
  | 'crawlResults'
  | 'aiScoreItems'
  | 'waAccounts'
  | 'emailAccounts'

export type BooleanPlanLimitField =
  | 'allowFullAuto'
  | 'allowQuick'
  | 'allowTemplateAi'
  | 'allowProfileAi'
  | 'allowWebsiteEnrich'

export type MemberPlanLimitPatch = Partial<MemberPlanLimit>

/** Supabase member_plan_limits 行（snake_case，与远端表字段一致） */
export interface MemberPlanLimitRow {
  level: string
  keyword_gen_times: number | null
  keyword_gen_count: number | null
  crawl_results: number | null
  ai_score_items: number | null
  wa_accounts: number | null
  email_accounts: number | null
  allow_full_auto: boolean
  allow_quick: boolean
  allow_template_ai: boolean
  allow_profile_ai: boolean
  allow_website_enrich: boolean
  version: number
  updated_at: string
}

export interface MemberPlanLimitRecord extends MemberPlanLimit {
  level: MemberPlanLevel
  version: number
  updatedAt: string
}

/** 按等级索引的全量权益配置 */
export type MemberPlanLimits = Record<MemberPlanLevel, MemberPlanLimitRecord>
