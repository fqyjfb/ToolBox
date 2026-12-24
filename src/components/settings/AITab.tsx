import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles, Plus, Trash2, Edit2, Check, AlertCircle,
  ChevronDown, ChevronUp, Loader2, GripVertical, RefreshCw, Zap,
} from 'lucide-react';
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import SettingSection from './SettingSection';
import SettingCard from './SettingCard';
import ToggleSwitch from './ToggleSwitch';
import Modal from '../ui/Modal';
import ConfirmDialog from '../ui/ConfirmDialog';
import PasswordInput from '../forms/PasswordInput';
import { useToastStore } from '../../store/toastStore';
import {
  UNKNOWN_CONTEXT_OPTIONS,
  createEmptyModelInput,
  useAIConfigStore,
  type ModelQuickPatch,
} from '../../store/aiConfigStore';
import { useDndSensors } from '../../hooks/useDndSensors';
import { checkModelConnectivity } from '../../services/aiClient';
import type {
  AICapabilitySource,
  AIModel,
  AIModelInput,
  AIThinkingEffort,
  AIThinkingMode,
} from '../../types/ai';

const inputClass =
  'w-full rounded-md border border-content bg-surface px-2 py-1.5 text-xs text-content-primary placeholder-text-content-tertiary';

const THINKING_MODE_OPTIONS: Array<{ value: AIThinkingMode; label: string }> = [
  { value: 'follow', label: '跟随默认' },
  { value: 'on', label: '开启' },
  { value: 'off', label: '关闭' },
];

const EFFORT_LABELS: Record<AIThinkingEffort, string> = {
  auto: 'Auto',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

const SOURCE_LABELS: Record<AICapabilitySource, string> = {
  manual: '手动',
  'error-learning': '自动 · 服务端反馈',
  'channel-api': '自动 · 渠道接口',
  catalog: '自动 · models.dev',
  builtin: '自动 · 内置核验',
  probe: '自动 · 主动探测',
  fallback: '自动 · 保守默认',
  auto: '自动',
};

function formatTokens(value: number): string {
  if (value >= 1000000) return `${Number((value / 1000000).toFixed(1))}M`;
  return `${Math.round(value / 1000)}K`;
}

function contextStepsFor(model: AIModel): number[] {
  const steps = model.context_options.length > 0 ? [...model.context_options] : [...UNKNOWN_CONTEXT_OPTIONS];
  if (model.context_window > 0 && !steps.includes(model.context_window)) {
    steps.push(model.context_window);
    steps.sort((a, b) => a - b);
  }
  return steps;
}

function effortOptionsFor(model: AIModel): AIThinkingEffort[] {
  const options: AIThinkingEffort[] = ['auto'];
  for (const level of model.effort_options) {
    if (!options.includes(level)) options.push(level);
  }
  if (model.thinking_effort_source === 'manual' && model.thinking_effort !== 'auto' && !options.includes(model.thinking_effort)) {
    options.push(model.thinking_effort);
  }
  return options;
}

function toModelInput(model: AIModel): AIModelInput {
  return {
    api_format: model.api_format,
    base_url: model.base_url,
    use_complete_url: model.use_complete_url,
    model_id: model.model_id,
    display_name: model.display_name,
    api_key: model.api_key,
    thinking_mode: model.thinking_mode,
    thinking_effort: model.thinking_effort,
    thinking_effort_source: model.thinking_effort_source,
    context_window: model.context_window,
    context_window_source: model.context_window_source,
    context_options: model.context_options,
    effort_options: model.effort_options,
    reasoning_support: model.reasoning_support,
    thinking_format: model.thinking_format,
    effort_wire: model.effort_wire,
    capabilities_source: model.capabilities_source,
    server_rejected_effort: model.server_rejected_effort,
    max_output_tokens: model.max_output_tokens,
    capability_alias: model.capability_alias,
    temperature: model.temperature,
    top_p: model.top_p,
    top_k: model.top_k,
  };
}

/** 悬浮配置面板：按模型真实能力动态渲染上下文与思考强度档位，显示来源，手动优先 */
const ModelQuickConfig: React.FC<{
  model: AIModel;
  busy: boolean;
  onChange: (patch: ModelQuickPatch) => void;
  onRefresh: () => void;
  onProbe: () => void;
}> = ({ model, busy, onChange, onRefresh, onProbe }) => {
  const steps = contextStepsFor(model);
  const efforts = effortOptionsFor(model);
  const contextIndex = steps.reduce(
    (best, value, index) =>
      Math.abs(value - model.context_window) < Math.abs(steps[best] - model.context_window) ? index : best,
    0
  );
  const hideEffort = !model.reasoning_support
    && model.effort_options.length === 0
    && model.thinking_effort_source !== 'manual'
    && !model.server_rejected_effort;
  const sourceLabel = SOURCE_LABELS[model.capabilities_source] || SOURCE_LABELS.auto;
  const manualContext = model.context_window_source === 'manual';
  const manualEffort = model.thinking_effort_source === 'manual';

  return (
    <div
      className="pointer-events-none absolute right-[68px] top-1/2 z-30 w-52 -translate-y-1/2 rounded-lg border border-content bg-surface p-3 shadow-lg opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
      onPointerDown={(event) => event.stopPropagation()}
    >
      {!hideEffort && (
        <>
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs text-content-secondary">思考强度</span>
            <span className="truncate text-[10px] text-content-tertiary" title={sourceLabel}>
              {manualEffort ? '手动' : sourceLabel}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {efforts.map((effort) => (
              <button
                key={effort}
                type="button"
                title={effort === 'auto' ? '按消息复杂度自动判档并钳制到模型支持档位' : undefined}
                onClick={() => onChange({ thinking_effort: effort })}
                className={`rounded px-1.5 py-0.5 text-[11px] transition-colors ${
                  model.thinking_effort === effort
                    ? 'bg-primary text-button-text'
                    : 'bg-surface-secondary text-content-secondary hover:bg-menu-hover'
                }`}
              >
                {EFFORT_LABELS[effort]}
              </button>
            ))}
          </div>
          <div className="my-2 border-t border-content" />
        </>
      )}

      <div className="flex items-center justify-between gap-1">
        <span className="text-xs text-content-secondary">上下文</span>
        <span className="text-xs font-medium text-content-primary">
          {formatTokens(model.context_window)}
          <span className="ml-1 text-[10px] font-normal text-content-tertiary">
            {manualContext ? '手动' : sourceLabel}
          </span>
        </span>
      </div>
      <div className="relative mt-1.5">
        <div className="pointer-events-none absolute left-1 right-1 top-[7px] h-1 rounded-full bg-surface-secondary">
          {steps.map((step, index) => (
            <span
              key={step}
              className="absolute top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-content-tertiary"
              style={{ left: `${steps.length > 1 ? (index * 100) / (steps.length - 1) : 50}%` }}
            />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, steps.length - 1)}
          step={1}
          disabled={steps.length <= 1}
          value={contextIndex}
          onChange={(event) => onChange({ context_window: steps[Number(event.target.value)] })}
          aria-label="上下文窗口"
          className="relative w-full cursor-pointer accent-primary disabled:cursor-default"
        />
        <div className="flex justify-between text-[10px] text-content-tertiary">
          <span>{formatTokens(steps[0])}</span>
          <span>{formatTokens(steps[steps.length - 1])}</span>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-1 border-t border-content pt-2">
        <button
          type="button"
          disabled={busy}
          onClick={onRefresh}
          title="重新按模型能力检测"
          className="flex items-center gap-1 rounded bg-surface-secondary px-1.5 py-1 text-[11px] text-content-secondary transition-colors hover:bg-menu-hover disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
          重新检测
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onProbe}
          title="发送极小请求探测网关实际支持的思考档位（可能产生少量费用）"
          className="flex items-center gap-1 rounded bg-surface-secondary px-1.5 py-1 text-[11px] text-content-secondary transition-colors hover:bg-menu-hover disabled:opacity-50"
        >
          <Zap className="h-3 w-3" />
          探测能力
        </button>
      </div>
    </div>
  );
};

interface SortableModelRowProps {
  model: AIModel;
  isDefault: boolean;
  busy: boolean;
  onSetDefault: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onConfigChange: (patch: ModelQuickPatch) => void;
  onRefresh: () => void;
  onProbe: () => void;
}

const SortableModelRow: React.FC<SortableModelRowProps> = ({
  model,
  isDefault,
  busy,
  onSetDefault,
  onEdit,
  onDelete,
  onConfigChange,
  onRefresh,
  onProbe,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: model.id });
  const isManual = model.thinking_effort_source === 'manual' || model.context_window_source === 'manual';
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : undefined }}
      className={`group relative flex items-center gap-2 px-3 py-2 transition-colors hover:bg-menu-hover ${
        isDragging ? 'bg-menu-hover shadow-md' : ''
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        title="拖拽排序"
        aria-label={`拖拽排序 ${model.display_name || model.model_id}`}
        className="cursor-grab rounded p-0.5 text-content-tertiary transition-colors hover:text-content-primary active:cursor-grabbing"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onSetDefault}
        className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border transition-colors ${
          isDefault
            ? 'border-primary bg-primary text-button-text'
            : 'border-content hover:border-primary'
        }`}
        title={isDefault ? '当前默认模型' : '设为默认模型'}
      >
        {isDefault && <Check className="h-3 w-3" />}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className="truncate text-xs font-medium text-content-primary">
            {model.display_name || model.model_id}
          </span>
          {isDefault && (
            <span className="flex-shrink-0 rounded-md bg-surface-secondary px-1 py-0.5 text-xs text-content-tertiary">
              默认
            </span>
          )}
          <span className="flex-shrink-0 text-[10px] text-content-tertiary">
            {EFFORT_LABELS[model.thinking_effort]} · {formatTokens(model.context_window)}
            {isManual ? ' · 手动' : ''}
          </span>
        </div>
        <p className="truncate text-xs text-content-tertiary">{model.base_url}</p>
      </div>

      <button
        type="button"
        onClick={onEdit}
        className="rounded-md p-1 text-content-tertiary transition-colors hover:bg-surface-secondary hover:text-content-primary"
        title="编辑"
      >
        <Edit2 className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="rounded-md p-1 text-content-tertiary transition-colors hover:bg-surface-secondary hover:text-error"
        title="删除"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>

      {!isDragging && (
        <ModelQuickConfig
          model={model}
          busy={busy}
          onChange={onConfigChange}
          onRefresh={onRefresh}
          onProbe={onProbe}
        />
      )}
    </div>
  );
};

const AITab: React.FC = () => {
  const addToast = useToastStore((state) => state.addToast);
  const config = useAIConfigStore((state) => state.config);
  const addModel = useAIConfigStore((state) => state.addModel);
  const updateModel = useAIConfigStore((state) => state.updateModel);
  const updateModelConfig = useAIConfigStore((state) => state.updateModelConfig);
  const applyCapabilities = useAIConfigStore((state) => state.applyCapabilities);
  const clearReasoningRejection = useAIConfigStore((state) => state.clearReasoningRejection);
  const reorderModels = useAIConfigStore((state) => state.reorderModels);
  const deleteModel = useAIConfigStore((state) => state.deleteModel);
  const setDefaultModel = useAIConfigStore((state) => state.setDefaultModel);
  const setAutoMatchEnabled = useAIConfigStore((state) => state.setAutoMatchEnabled);
  const sensors = useDndSensors();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [form, setForm] = useState<AIModelInput>(createEmptyModelInput());
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<{ valid: boolean; message: string } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busyCapabilityId, setBusyCapabilityId] = useState<string | null>(null);

  const editingModel = useMemo(
    () => config.models.find((model) => model.id === editingModelId) ?? null,
    [config.models, editingModelId]
  );

  useEffect(() => {
    const api = window.electron?.ai;
    if (!api) return;
    const unsubscribe = api.onCapabilitiesUpdated?.((summary) => {
      applyCapabilities(summary.modelId, summary);
      if (summary.sources?.contextWindow === 'error-learning') {
        addToast({
          type: 'info',
          message: `已按服务端反馈修正上下文为 ${formatTokens(summary.contextWindow)}`,
        });
      }
    });
    for (const model of useAIConfigStore.getState().config.models) {
      void api.resolveCapabilities?.({ model }).then((summary) => {
        if (summary) applyCapabilities(model.id, summary);
      }).catch(() => { /* 离线或解析失败时沿用保守默认 */ });
    }
    return () => unsubscribe?.();
  }, [addToast, applyCapabilities]);

  const detectCapabilities = async (model: AIModel, mode: 'refresh' | 'probe') => {
    const api = window.electron?.ai;
    if (!api || busyCapabilityId) return;
    setBusyCapabilityId(model.id);
    clearReasoningRejection(model.id);
    try {
      const summary = mode === 'probe'
        ? await api.probeCapabilities({ model })
        : await api.refreshCapabilities({ model });
      if (summary) applyCapabilities(model.id, summary);
      addToast({
        type: 'success',
        message: mode === 'probe' ? '能力探测完成' : '已按模型能力重新检测',
      });
    } catch {
      addToast({ type: 'warning', message: '能力检测失败，已保留当前设置' });
    } finally {
      setBusyCapabilityId(null);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) reorderModels(String(active.id), String(over.id));
  };

  const openAdd = () => {
    setEditingModelId(null);
    setForm(createEmptyModelInput());
    setAdvancedOpen(false);
    setCheckResult(null);
    setModalOpen(true);
  };

  const openEdit = (model: AIModel) => {
    setEditingModelId(model.id);
    setForm(toModelInput(model));
    setAdvancedOpen(false);
    setCheckResult(null);
    setModalOpen(true);
  };

  const updateForm = (patch: Partial<AIModelInput>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setCheckResult(null);
  };

  const handleModelIdChange = (value: string) => {
    setForm((prev) => ({
      ...prev,
      model_id: value,
      display_name: prev.display_name.trim() ? prev.display_name : value,
    }));
    setCheckResult(null);
  };

  const handleSave = () => {
    const payload: AIModelInput = {
      ...form,
      base_url: form.base_url.trim(),
      model_id: form.model_id.trim(),
      display_name: form.display_name.trim() || form.model_id.trim(),
      capability_alias: form.capability_alias.trim(),
    };

    if (!payload.base_url || !payload.model_id) {
      addToast({ type: 'warning', message: '请填写模型 ID 与 API 地址' });
      return;
    }

    const savedId = editingModelId || addModel(payload).id;
    if (editingModelId) updateModel(editingModelId, payload);

    setModalOpen(false);
    addToast({ type: 'success', message: editingModelId ? '模型已更新' : '模型已添加' });

    // 保存后异步解析能力，不阻塞弹窗关闭与后续操作
    const saved = useAIConfigStore.getState().config.models.find((item) => item.id === savedId);
    if (saved) {
      void window.electron?.ai?.resolveCapabilities?.({ model: saved, force: true }).then((summary) => {
        if (summary) applyCapabilities(saved.id, summary);
      }).catch(() => { /* 静默降级到保守默认 */ });
    }
  };

  const handleCheck = async () => {
    if (!form.base_url.trim() || !form.model_id.trim()) {
      setCheckResult({ valid: false, message: '请填写模型 ID 与 API 地址' });
      return;
    }

    setChecking(true);
    setCheckResult(null);
    try {
      const draft: AIModel = {
        ...form,
        id: 'draft',
        is_default: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      setCheckResult(await checkModelConnectivity(draft));
    } finally {
      setChecking(false);
    }
  };

  const handleReset = () => {
    setForm(editingModel ? toModelInput(editingModel) : createEmptyModelInput());
    setCheckResult(null);
  };

  const requestDelete = (model: AIModel) => {
    if (config.models.length <= 1) {
      addToast({ type: 'warning', message: '至少保留一个模型' });
      return;
    }
    setDeleteId(model.id);
  };

  return (
    <SettingSection title="AI 设置" subtitle="模型配置对全项目页面生效" icon={<Sparkles size={14} />}>
      <div className="space-y-3 px-4 py-3">
        <SettingCard>
          <div className="flex items-center justify-between px-3 py-2">
            <h4 className="text-sm font-semibold text-content-primary">模型管理</h4>
            <button
              type="button"
              onClick={openAdd}
              className="flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs text-button-text transition-colors hover:bg-primary-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              添加模型
            </button>
          </div>

          {config.models.length === 0 ? (
            <p className="px-3 pb-3 text-xs text-content-tertiary">暂无模型，请添加第一个模型</p>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={config.models.map((model) => model.id)} strategy={verticalListSortingStrategy}>
                <div className="border-t border-content">
                  {config.models.map((model) => (
                    <SortableModelRow
                      key={model.id}
                      model={model}
                      isDefault={model.id === config.default_model_id}
                      busy={busyCapabilityId === model.id}
                      onSetDefault={() => setDefaultModel(model.id)}
                      onEdit={() => openEdit(model)}
                      onDelete={() => requestDelete(model)}
                      onConfigChange={(patch) => updateModelConfig(model.id, patch)}
                      onRefresh={() => detectCapabilities(model, 'refresh')}
                      onProbe={() => detectCapabilities(model, 'probe')}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </SettingCard>

        <SettingCard>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-sm text-content-primary">Auto</p>
              <p className="mt-1 text-xs text-content-tertiary">
                开启后按模型列表顺序请求，当前模型出错时自动轮换到下一个模型重试；关闭后仅使用标记为默认的模型
              </p>
            </div>
            <ToggleSwitch checked={config.auto_match_enabled} onChange={setAutoMatchEnabled} />
          </div>
        </SettingCard>

        <SettingCard>
          <p className="px-4 py-3 text-xs leading-relaxed text-content-secondary">
            模型配置（含 API 密钥）仅保存在本机，不会上传云端。上下文与思考强度按模型能力自动匹配，手动选择始终优先；AI 整理生成的文件会写入笔记「对话整理」目录。
          </p>
        </SettingCard>
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingModelId ? '编辑模型' : '添加模型'}
        size="lg"
        confirmText={editingModelId ? '保存修改' : '添加模型'}
        cancelText="取消"
        onConfirm={handleSave}
        confirmDisabled={!form.base_url.trim() || !form.model_id.trim()}
      >
        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1 scrollbar-hide">
          <div>
            <label className="mb-1 block text-xs font-medium text-content-secondary">API 格式</label>
            <div className="rounded-md bg-surface-secondary px-2 py-1.5 text-xs text-content-secondary">
              OpenAI Chat Completions
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-content-secondary">请求地址</label>
            <div className="flex items-center gap-2">
              <input
                value={form.base_url}
                onChange={(e) => updateForm({ base_url: e.target.value })}
                className={inputClass}
                placeholder="https://api.example.com/v1"
              />
              <label className="flex flex-shrink-0 items-center gap-1 text-xs text-content-secondary">
                <input
                  type="checkbox"
                  checked={form.use_complete_url}
                  onChange={(e) => updateForm({ use_complete_url: e.target.checked })}
                  className="h-3.5 w-3.5 accent-primary"
                />
                完整 URL
              </label>
            </div>
            <p className="mt-1 text-xs text-content-tertiary">未勾选时自动追加 /chat/completions</p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-content-secondary">
              模型 ID <span className="text-error">*</span>
            </label>
            <input
              value={form.model_id}
              onChange={(e) => handleModelIdChange(e.target.value)}
              className={inputClass}
              placeholder="例如 gpt-4o-mini"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-content-secondary">展示名称</label>
            <input
              value={form.display_name}
              maxLength={32}
              onChange={(e) => updateForm({ display_name: e.target.value })}
              className={inputClass}
              placeholder="留空则显示模型 ID"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-content-secondary">API 密钥</label>
            <PasswordInput
              value={form.api_key}
              onChange={(value) => updateForm({ api_key: value })}
              placeholder="输入 API Key"
              className={inputClass}
            />
          </div>

          <div className="border-t border-content pt-3">
            <button
              type="button"
              onClick={() => setAdvancedOpen(!advancedOpen)}
              className="flex items-center gap-1 text-xs text-content-secondary transition-colors hover:text-content-primary"
            >
              {advancedOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              高级配置
            </button>

            {advancedOpen && (
              <div className="mt-3 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-content-secondary">思考模式</label>
                  <div className="flex gap-2">
                    {THINKING_MODE_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => updateForm({ thinking_mode: option.value })}
                        className={`rounded-md px-2 py-1 text-xs transition-colors ${
                          form.thinking_mode === option.value
                            ? 'bg-primary text-button-text'
                            : 'bg-surface-secondary text-content-secondary hover:bg-menu-hover'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-content-secondary">
                    能力目录别名（代理/中转模型）
                  </label>
                  <input
                    value={form.capability_alias}
                    onChange={(e) => updateForm({ capability_alias: e.target.value })}
                    className={inputClass}
                    placeholder="留空则按模型 ID 匹配，例如 qwen-plus"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-content-secondary">
                    Temperature（0~2）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={form.temperature ?? ''}
                    onChange={(e) => updateForm({ temperature: e.target.value ? Number(e.target.value) : null })}
                    className={inputClass}
                    placeholder="留空使用服务端默认"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-content-secondary">Top P（0~1）</label>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.01}
                    value={form.top_p ?? ''}
                    onChange={(e) => updateForm({ top_p: e.target.value ? Number(e.target.value) : null })}
                    className={inputClass}
                    placeholder="留空使用服务端默认"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-content-secondary">Top K（1~100）</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={form.top_k ?? ''}
                    onChange={(e) => updateForm({ top_k: e.target.value ? Number(e.target.value) : null })}
                    className={inputClass}
                    placeholder="留空使用服务端默认"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-content pt-3">
            <button
              type="button"
              onClick={handleCheck}
              disabled={checking}
              className="flex items-center gap-1 rounded-md border border-content px-2 py-1 text-xs text-content-secondary transition-colors hover:border-primary hover:text-content-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AlertCircle className="h-3.5 w-3.5" />}
              {checking ? '测试中...' : '测试连接'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="rounded-md bg-surface-secondary px-2 py-1 text-xs text-content-secondary transition-colors hover:bg-menu-hover"
            >
              重置
            </button>
          </div>

          {checkResult && (
            <div
              className={`flex items-start gap-2 rounded-md bg-surface-secondary px-2 py-1.5 text-xs ${
                checkResult.valid ? 'text-success' : 'text-error'
              }`}
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span>{checkResult.message}</span>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={deleteId !== null}
        onClose={() => setDeleteId(null)}
        onConfirm={() => {
          if (deleteId) deleteModel(deleteId);
        }}
        title="删除模型"
        message="确定要删除这个模型吗？此操作不可撤销。"
        confirmText="删除"
        variant="danger"
      />
    </SettingSection>
  );
};

export default AITab;
