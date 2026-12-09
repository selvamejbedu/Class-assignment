import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  ASSIGNMENT_PLAN_SLOTS,
  type AssignmentPlan,
  type AssignmentPlanSlotId,
} from '../types/classAssignment';

export type PlanCreateStartMode = 'auto' | 'copy' | 'empty';

interface AssignmentPlanModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  editingPlan: AssignmentPlan | null;
  existingPlans: AssignmentPlan[];
  defaultNextClassCount: number;
  defaultMaxStudentsPerClass: number;
  sourcePlanLabel: string;
  sourceNextClassCount: number;
  sourceAssignments: Record<string, number>;
  totalActiveStudents: number;
  busy?: boolean;
  onClose: () => void;
  onSubmitCreate: (payload: {
    planId: AssignmentPlanSlotId;
    label: string;
    nextClassCount: number;
    maxStudentsPerClass: number;
    startMode: PlanCreateStartMode;
  }) => Promise<void>;
  onSubmitEdit: (payload: {
    planId: AssignmentPlanSlotId;
    label: string;
    nextClassCount: number;
    maxStudentsPerClass: number;
  }) => Promise<void>;
  onRequestDelete?: (plan: AssignmentPlan) => void;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function AssignmentPlanModal({
  open,
  mode,
  editingPlan,
  existingPlans,
  defaultNextClassCount,
  defaultMaxStudentsPerClass,
  sourcePlanLabel,
  sourceNextClassCount,
  sourceAssignments,
  totalActiveStudents,
  busy = false,
  onClose,
  onSubmitCreate,
  onSubmitEdit,
  onRequestDelete,
}: AssignmentPlanModalProps) {
  const nextAvailableSlot: AssignmentPlanSlotId | null =
    ASSIGNMENT_PLAN_SLOTS.find(
      (slot) => !existingPlans.some((p) => p.planId === slot),
    ) ?? null;

  const targetSlot: AssignmentPlanSlotId =
    mode === 'edit' && editingPlan
      ? editingPlan.planId
      : nextAvailableSlot ?? 'plan_1';
  const slotNum = ASSIGNMENT_PLAN_SLOTS.indexOf(targetSlot) + 1;

  const [label, setLabel] = useState('');
  const [hasManualLabel, setHasManualLabel] = useState(false);
  const [nextClassCountText, setNextClassCountText] = useState('4');
  const [maxStudentsText, setMaxStudentsText] = useState('25');
  const [startMode, setStartMode] = useState<PlanCreateStartMode>('auto');

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && editingPlan) {
      setLabel(editingPlan.label);
      setHasManualLabel(true);
      setNextClassCountText(String(editingPlan.nextClassCount));
      setMaxStudentsText(String(editingPlan.maxStudentsPerClass));
    } else {
      const suggestedCount = defaultNextClassCount;
      setLabel(`비상 ${slotNum}안 (${suggestedCount}학급)`);
      setHasManualLabel(false);
      setNextClassCountText(String(suggestedCount));
      setMaxStudentsText(String(defaultMaxStudentsPerClass));
      setStartMode(totalActiveStudents > 0 ? 'auto' : 'empty');
    }
  }, [
    open,
    mode,
    editingPlan,
    slotNum,
    defaultNextClassCount,
    defaultMaxStudentsPerClass,
    totalActiveStudents,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;
  if (mode === 'create' && !nextAvailableSlot) return null;
  if (mode === 'edit' && !editingPlan) return null;

  const parsedNextClassCount = clampInt(
    nextClassCountText,
    1,
    12,
    mode === 'edit' && editingPlan ? editingPlan.nextClassCount : defaultNextClassCount,
  );
  const parsedMaxStudents = clampInt(
    maxStudentsText,
    1,
    45,
    mode === 'edit' && editingPlan
      ? editingPlan.maxStudentsPerClass
      : defaultMaxStudentsPerClass,
  );

  const classDiff = parsedNextClassCount - defaultNextClassCount;
  const classDiffText =
    classDiff > 0
      ? `기본안 대비 +${classDiff}학급 증설`
      : classDiff < 0
        ? `기본안 대비 ${Math.abs(classDiff)}학급 감축`
        : '기본안과 동일 학급 수';

  const overflowCountForCopy =
    mode === 'create' && startMode === 'copy'
      ? Object.values(sourceAssignments).filter((cls) => cls > parsedNextClassCount).length
      : 0;

  const overflowCountForEdit =
    mode === 'edit' && editingPlan
      ? Object.values(editingPlan.assignments).filter(
          (cls) => cls > parsedNextClassCount,
        ).length
      : 0;

  const handleClassCountChange = (rawValue: string) => {
    const clean = rawValue.replace(/[^0-9]/g, '').slice(0, 2);
    setNextClassCountText(clean);
    if (mode === 'create' && !hasManualLabel) {
      const n = Number.parseInt(clean, 10);
      if (Number.isFinite(n) && n >= 1 && n <= 12) {
        const diff = n - defaultNextClassCount;
        const suffix =
          diff < 0
            ? `${n}학급 감축`
            : diff > 0
              ? `${n}학급 증설`
              : `${n}학급`;
        setLabel(`비상 ${slotNum}안 (${suffix})`.slice(0, 40));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel =
      label.trim().slice(0, 40) || `비상 ${slotNum}안 (${parsedNextClassCount}학급)`;
    if (mode === 'create') {
      await onSubmitCreate({
        planId: targetSlot,
        label: cleanLabel,
        nextClassCount: parsedNextClassCount,
        maxStudentsPerClass: parsedMaxStudents,
        startMode,
      });
    } else if (editingPlan) {
      await onSubmitEdit({
        planId: editingPlan.planId,
        label: cleanLabel,
        nextClassCount: parsedNextClassCount,
        maxStudentsPerClass: parsedMaxStudents,
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="plan-modal-title"
      className="fixed inset-0 z-[65] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border)] shadow-[0_20px_48px_-12px_rgba(0,0,0,0.22)] p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
          <div>
            <h2
              id="plan-modal-title"
              className="text-base font-bold text-[var(--color-text-primary)]"
            >
              {mode === 'create'
                ? `비상 편성안 ${slotNum}안 만들기`
                : `비상 ${slotNum}안 설정`}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              학생 명부·참고사항은 기본안과 공유하며 학급 수·정원·배정반만 별도 관리합니다.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="닫기"
            className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="plan-label-input"
                className="text-xs font-medium text-[var(--color-text-secondary)]"
              >
                편성안 이름
              </label>
              <span className="text-[11px] font-mono-num text-[var(--color-text-muted)]">
                {label.length}/40
              </span>
            </div>
            <input
              id="plan-label-input"
              type="text"
              maxLength={40}
              required
              value={label}
              onChange={(e) => {
                setLabel(e.target.value);
                setHasManualLabel(true);
              }}
              placeholder={`예: 비상 ${slotNum}안 (3학급 감축)`}
              className="w-full h-10 px-3 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-sm text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0062CC]/45 focus-visible:border-[#0062CC]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="plan-next-class-count"
                className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
              >
                신학년도 반 수 (1~12)
              </label>
              <div className="relative">
                <input
                  id="plan-next-class-count"
                  type="text"
                  inputMode="numeric"
                  value={nextClassCountText}
                  onChange={(e) => handleClassCountChange(e.target.value)}
                  onBlur={() => setNextClassCountText(String(parsedNextClassCount))}
                  className="w-full h-10 pl-3 pr-8 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-sm font-mono-num text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0062CC]/45 focus-visible:border-[#0062CC]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                  반
                </span>
              </div>
            </div>

            <div>
              <label
                htmlFor="plan-max-students"
                className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
              >
                학급당 최대정원 (1~45)
              </label>
              <div className="relative">
                <input
                  id="plan-max-students"
                  type="text"
                  inputMode="numeric"
                  value={maxStudentsText}
                  onChange={(e) =>
                    setMaxStudentsText(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))
                  }
                  onBlur={() => setMaxStudentsText(String(parsedMaxStudents))}
                  className="w-full h-10 pl-3 pr-8 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-sm font-mono-num text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0062CC]/45 focus-visible:border-[#0062CC]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                  명
                </span>
              </div>
            </div>
          </div>

          <div className="text-2xs text-[var(--color-text-muted)] bg-[var(--color-surface-subtle)] rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <span>{classDiffText}</span>
            {totalActiveStudents > 0 && (
              <span className="font-mono-num">
                반당 평균 약 {Math.ceil(totalActiveStudents / parsedNextClassCount)}명
              </span>
            )}
          </div>

          {mode === 'create' && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--color-text-secondary)]">
                초기 배정 방식
              </div>
              <div className="space-y-1.5">
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 hover:bg-[var(--color-surface-subtle)] cursor-pointer">
                  <input
                    type="radio"
                    name="planStartMode"
                    checked={startMode === 'auto'}
                    onChange={() => setStartMode('auto')}
                    className="mt-0.5 accent-[#0062CC]"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-[var(--color-text-primary)]">
                      생성 즉시 자동 균등 편성 (권장)
                    </div>
                    <div className="text-2xs text-[var(--color-text-muted)] mt-0.5">
                      {parsedNextClassCount}학급·정원 {parsedMaxStudents}명 기준으로 성별·동명이인·분리·함께배정을 자동 반영해 편성합니다.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 hover:bg-[var(--color-surface-subtle)] cursor-pointer">
                  <input
                    type="radio"
                    name="planStartMode"
                    checked={startMode === 'copy'}
                    onChange={() => setStartMode('copy')}
                    className="mt-0.5 accent-[#0062CC]"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-[var(--color-text-primary)]">
                      현재 안({sourcePlanLabel}) 배정 복사해서 시작
                    </div>
                    <div className="text-2xs text-[var(--color-text-muted)] mt-0.5">
                      기존 {sourceNextClassCount}학급 배정을 복사한 뒤 수정합니다.
                      {overflowCountForCopy > 0 && (
                        <span className="text-[var(--color-warning)] font-medium">
                          {' '}
                          ({parsedNextClassCount}반 초과 배정 {overflowCountForCopy}명은 미배정 처리)
                        </span>
                      )}
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/50 hover:bg-[var(--color-surface-subtle)] cursor-pointer">
                  <input
                    type="radio"
                    name="planStartMode"
                    checked={startMode === 'empty'}
                    onChange={() => setStartMode('empty')}
                    className="mt-0.5 accent-[#0062CC]"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-[var(--color-text-primary)]">
                      빈 편성(모두 미배정)으로 시작
                    </div>
                    <div className="text-2xs text-[var(--color-text-muted)] mt-0.5">
                      모든 학생을 미배정 상태로 두고 직접 수동 편성합니다.
                    </div>
                  </div>
                </label>
              </div>
            </div>
          )}

          {mode === 'edit' && overflowCountForEdit > 0 && (
            <div className="rounded-lg bg-amber-500/[0.08] border border-amber-500/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              새 반 수({parsedNextClassCount}학급)를 초과하는 반에 배정된 학생{' '}
              <strong className="font-mono-num">{overflowCountForEdit}명</strong>은 저장 시 자동으로 미배정 처리됩니다.
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
            <div>
              {mode === 'edit' && editingPlan && onRequestDelete && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRequestDelete(editingPlan)}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-red-500/30 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors duration-150 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  안 삭제
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="h-9 px-3.5 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-9 px-4 rounded-lg bg-[#0062CC] hover:bg-[#004FA6] disabled:opacity-50 text-xs font-semibold text-white transition-colors duration-150 cursor-pointer"
              >
                {busy ? '저장 중...' : mode === 'create' ? '편성안 만들기' : '설정 저장'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
