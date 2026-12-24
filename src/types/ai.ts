export type AIThinkingMode = 'follow' | 'on' | 'off';
/** auto：按消息复杂度本地判档并钳制到模型真实档位；manual 值不会被自动解析覆盖 */
export type AIThinkingEffort = 'low' | 'medium' | 'high' | 'auto';
export type AIConfigValueSource = 'auto' | 'manual';
export type AIThinkingFormat =
  | 'reasoning_effort'
  | 'chat_template_kwargs'
  | 'thinking.type'
  | 'reasoning.effort'
  | 'none';
export type AICapabilitySource =
  | 'manual'
  | 'error-learning'
  | 'channel-api'
  | 'catalog'
  | 'builtin'
  | 'probe'
  | 'fallback'
  | 'auto';

export interface AIModel {
  id: string;
  api_format: 'openai_chat_completions';
  base_url: string;
  use_complete_url: boolean;
  model_id: string;
  display_name: string;
  api_key: string;
  thinking_mode: AIThinkingMode;
  /** 思考强度：auto 自适应或手动指定档位 */
  thinking_effort: AIThinkingEffort;
  /** 是否由用户手动指定（manual 永不被自动解析覆盖） */
  thinking_effort_source: AIConfigValueSource;
  /** 上下文窗口上限（token）：用于裁剪发送消息 */
  context_window: number;
  context_window_source: AIConfigValueSource;
  /** 主进程能力解析后回写的动态档位与请求方言投影 */
  context_options: number[];
  effort_options: Exclude<AIThinkingEffort, 'auto'>[];
  reasoning_support: boolean;
  thinking_format: AIThinkingFormat;
  effort_wire: Record<string, string>;
  capabilities_source: AICapabilitySource;
  server_rejected_effort: boolean;
  max_output_tokens: number | null;
  /** 代理/中转模型名映射到能力目录的别名 */
  capability_alias: string;
  temperature: number | null;
  top_p: number | null;
  top_k: number | null;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

/** 新增 / 编辑时的输入，id 与时间戳由 store 生成 */
export type AIModelInput = Omit<AIModel, 'id' | 'is_default' | 'created_at' | 'updated_at'>;

/** 主进程能力解析结果（只读，不含 api_key） */
export interface AIModelCapabilities {
  key: string;
  modelId: string;
  contextWindow: number;
  maxOutputTokens: number | null;
  contextOptions: number[];
  reasoningSupport: boolean;
  effortOptions: Exclude<AIThinkingEffort, 'auto'>[];
  thinkingFormat: AIThinkingFormat;
  effortWire: Record<string, string>;
  sources: Record<string, AICapabilitySource>;
  serverRejectedEffort: boolean;
  channelVerified: boolean;
  updatedAt: string | null;
}

export interface AIConfig {
  models: AIModel[];
  default_model_id: string | null;
  auto_match_enabled: boolean;
  auto_archive_enabled: boolean;
  updated_at: string;
}

export interface AIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIChatOptions {
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number | null;
  /** 指定模型 id；不传则走 Auto（开启时按模型列表轮换） */
  modelId?: string;
  timeoutMs?: number;
}

/** 对外只读模型信息，不含 api_key */
export interface AIModelPublic {
  id: string;
  display_name: string;
  model_id: string;
  base_url: string;
  is_default: boolean;
}
