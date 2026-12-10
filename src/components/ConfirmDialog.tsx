import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryLabel?: string;
  secondaryTone?: 'default' | 'danger';
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
  onSecondary?: () => void;
  onCancel: () => void;
  checkboxLabel?: string;
  checkboxChecked?: boolean;
  onCheckboxChange?: (checked: boolean) => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '확인',
  cancelLabel = '취소',
  secondaryLabel,
  secondaryTone = 'default',
  tone = 'primary',
  onConfirm,
  onSecondary,
  onCancel,
  checkboxLabel,
  checkboxChecked = false,
  onCheckboxChange,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border)] shadow-[0_20px_48px_-12px_rgba(0,0,0,0.22)] p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            {tone === 'danger' && (
              <div className="w-8 h-8 rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4" />
              </div>
            )}
            <div>
              <h3
                id="confirm-dialog-title"
                className="text-base font-bold text-[var(--color-text-primary)]"
              >
                {title}
              </h3>
              <p className="mt-1 text-xs text-[var(--color-text-muted)] leading-relaxed whitespace-pre-line">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="닫기"
            className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {checkboxLabel && (
          <label className="flex items-center gap-2 cursor-pointer pt-1 select-none">
            <input
              type="checkbox"
              checked={checkboxChecked}
              onChange={(e) => onCheckboxChange?.(e.target.checked)}
              className="w-4 h-4 rounded text-[var(--color-primary)] focus:ring-[var(--color-primary)] border-[var(--color-border)] cursor-pointer"
            />
            <span className="text-xs text-[var(--color-text-secondary)] font-medium">
              {checkboxLabel}
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 px-3.5 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer"
          >
            {cancelLabel}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              className={`h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border transition-colors duration-150 text-xs font-semibold cursor-pointer ${
                secondaryTone === 'danger'
                  ? 'border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10'
                  : 'border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08]'
              }`}
            >
              {secondaryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={`h-9 px-4 rounded-lg text-xs font-semibold text-white transition-colors duration-150 cursor-pointer ${
              tone === 'danger'
                ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                : 'bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
