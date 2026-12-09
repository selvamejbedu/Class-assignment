import React from 'react';
import { Layers, Plus, Settings2, Trash2 } from 'lucide-react';
import {
  ASSIGNMENT_PLAN_SLOTS,
  type AssignmentPlan,
  type AssignmentPlanId,
} from '../types/classAssignment';

interface AssignmentPlanBarProps {
  plans: AssignmentPlan[];
  activePlanId: AssignmentPlanId;
  defaultNextClassCount: number;
  defaultMaxStudentsPerClass: number;
  onSelectPlan: (planId: AssignmentPlanId) => void;
  onRequestCreate: () => void;
  onRequestEdit: (plan: AssignmentPlan) => void;
  onRequestDelete: (plan: AssignmentPlan) => void;
  compact?: boolean;
}

export function AssignmentPlanBar({
  plans,
  activePlanId,
  defaultNextClassCount,
  defaultMaxStudentsPerClass,
  onSelectPlan,
  onRequestCreate,
  onRequestEdit,
  onRequestDelete,
  compact = false,
}: AssignmentPlanBarProps) {
  const activePlan =
    activePlanId === 'default'
      ? null
      : plans.find((p) => p.planId === activePlanId) ?? null;

  if (plans.length === 0) {
    return (
      <div
        className={`bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] ${
          compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
        } flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-text-primary)] shrink-0">
            <Layers className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            편성안
          </span>
          <span className="font-medium text-[var(--color-text-primary)] font-mono-num">
            기본안 ({defaultNextClassCount}학급 · 정원 {defaultMaxStudentsPerClass}명)
          </span>
          <span className="text-[var(--color-text-muted)] hidden md:inline" aria-hidden="true">
            ·
          </span>
          <span className="text-[var(--color-text-muted)]">
            학급 수 변동(감축·증설)에 대비해 비상 편성안(1·2·3안)을 최대 3개까지 만들 수 있습니다.
          </span>
        </div>
        <button
          type="button"
          onClick={onRequestCreate}
          className="h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[var(--color-primary-soft)] hover:bg-[#0062CC]/18 text-xs font-semibold text-[var(--color-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          비상 편성안 추가
        </button>
      </div>
    );
  }

  return (
    <div
      className={`bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] ${
        compact ? 'px-3.5 py-2.5 space-y-2' : 'px-4 py-3 space-y-2'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text-secondary)] mr-1 shrink-0">
            <Layers className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            편성안
          </span>

          <div
            className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]"
            role="tablist"
            aria-label="편성안 선택"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activePlanId === 'default'}
              onClick={() => onSelectPlan('default')}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                activePlanId === 'default'
                  ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs font-semibold'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <span>기본안</span>
              <span className="text-2xs font-mono-num text-[var(--color-text-muted)]">
                {defaultNextClassCount}학급
              </span>
            </button>

            {plans.map((plan) => {
              const slotNum = ASSIGNMENT_PLAN_SLOTS.indexOf(plan.planId) + 1;
              const isSelected = activePlanId === plan.planId;
              return (
                <button
                  key={plan.planId}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectPlan(plan.planId)}
                  title={`${plan.label} (${plan.nextClassCount}학급 · 정원 ${plan.maxStudentsPerClass}명)`}
                  className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer max-w-[240px] ${
                    isSelected
                      ? 'bg-[#0062CC] text-white shadow-xs font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span className="shrink-0">{slotNum}안</span>
                  <span className="truncate">{plan.label}</span>
                  <span
                    className={`text-2xs font-mono-num shrink-0 ${
                      isSelected ? 'text-white/85' : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    {plan.nextClassCount}학급
                  </span>
                </button>
              );
            })}
          </div>

          {plans.length < 3 && (
            <button
              type="button"
              onClick={onRequestCreate}
              className="h-8 inline-flex items-center gap-1 px-2.5 rounded-lg border border-dashed border-[var(--color-border)] hover:border-[#0062CC]/60 hover:bg-[var(--color-primary-soft)] text-xs font-medium text-[var(--color-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              비상안 추가 ({plans.length}/3)
            </button>
          )}
        </div>

        {activePlan && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onRequestEdit(activePlan)}
              className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 text-[var(--color-primary)]" />
              편성안 설정
            </button>
            <button
              type="button"
              onClick={() => onRequestDelete(activePlan)}
              className="h-8 inline-flex items-center gap-1 px-2.5 rounded-lg border border-red-500/25 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors duration-150 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              삭제
            </button>
          </div>
        )}
      </div>

      {activePlan && (
        <div className="text-2xs text-[var(--color-text-secondary)] flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 border-t border-[var(--color-border-subtle)]">
          <span className="font-semibold text-[var(--color-primary)]">
            {activePlan.label} 적용 중
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">
            {activePlan.nextClassCount}학급 · 정원 {activePlan.maxStudentsPerClass}명
          </span>
          <span aria-hidden="true">·</span>
          <span>
            학생 명부·참고사항·분리/함께배정 설정은 기본안과 공통 연동되며 배정 결과만 별도 저장됩니다.
          </span>
        </div>
      )}
    </div>
  );
}
