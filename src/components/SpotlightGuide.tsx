import React, { useEffect, useState, useRef, useCallback } from 'react';
import { X, ChevronLeft, ChevronRight, Laptop } from 'lucide-react';
import { WorkspaceTab } from '../types/classAssignment';

export interface GuideStep {
  targetAttr: string; // e.g. 'input-class-tabs'
  tab?: WorkspaceTab; // optional tab to switch before targeting
  title: string;
  description: string;
}

export const TEACHER_GUIDE_STEPS: GuideStep[] = [
  {
    targetAttr: 'input-class-tabs',
    tab: 'input',
    title: '1. 우리 반 선택',
    description: '담당하는 반을 선택해 시작하세요.',
  },
  {
    targetAttr: 'input-import',
    tab: 'input',
    title: '2. 명부 불러오기',
    description: '엑셀·나이스 명부를 붙여넣거나 파일로 올리세요.',
  },
  {
    targetAttr: 'input-save-roster',
    tab: 'input',
    title: '3. 명부 저장 (1단계)',
    description: '먼저 명부 저장을 눌러 다른 반과 학생 명단을 공유하세요.',
  },
  {
    targetAttr: 'input-table',
    tab: 'input',
    title: '4. 참고·분리·배정반 지정',
    description: '전체 명부 준비됨이 뜨면 분리요청·함께배정·배정반을 지정하세요.',
  },
  {
    targetAttr: 'input-quick-assign',
    tab: 'input',
    title: '5. 우리 반 자동 편성',
    description: '여기서 우리 반 학생만 미리 균등 배정해 볼 수 있습니다.',
  },
  {
    targetAttr: 'input-finalize',
    tab: 'input',
    title: '6. 최종 완료 (2단계)',
    description: '최종 완료를 눌러 요약 확인 후 입력을 마무리하세요.',
  },
];

export const LEAD_GUIDE_STEPS: GuideStep[] = [
  {
    targetAttr: 'setup-invite',
    tab: 'setup',
    title: '1. 담임교사 초대',
    description: '초대 안내 복사로 링크와 4자리 입장 코드를 공유하세요.',
  },
  {
    targetAttr: 'setup-plans',
    tab: 'setup',
    title: '2. 비상 편성안 준비',
    description: '학급 수 변동에 대비해 1·2·3안을 미리 추가할 수 있습니다.',
  },
  {
    targetAttr: 'dashboard-plans',
    tab: 'dashboard',
    title: '3. 편성안 전환 (실시간 공유)',
    description: '여기서 기본안·비상안을 바꾸면 접속 중인 모든 교사 화면도 함께 바뀝니다.',
  },
  {
    targetAttr: 'dashboard-kpi',
    tab: 'dashboard',
    title: '4. 진행률 · 충돌 확인',
    description: '반별 명부/완료 현황과 충돌·동명이인·유사 이름을 바로 확인합니다.',
  },
  {
    targetAttr: 'dashboard-auto-assign',
    tab: 'dashboard',
    title: '5. 자동 편성',
    description: '기존반 총원·남여 균형을 유지하며 자동 배정합니다. 누를 때마다 새 조합이 나옵니다.',
  },
  {
    targetAttr: 'dashboard-toolbar',
    tab: 'dashboard',
    title: '6. 필터 · 보기 설정',
    description: '검색·필터와 [보기] 버튼으로 정렬·열 수·표시 항목을 조절하세요.',
  },
  {
    targetAttr: 'export-actions',
    tab: 'export',
    title: '7. 제출서류 출력',
    description: '현재 선택한 안 기준으로 양식 2·3·4와 명부를 Excel·Word·PDF로 출력합니다.',
  },
];

export const GATEWAY_GUIDE_STEPS: GuideStep[] = [
  {
    targetAttr: 'gateway-tabs',
    title: '1. 입장 · 개설 선택',
    description: '담임교사는 초대 방 입장, 학년부장은 새 학년 방 만들기를 누르세요.',
  },
  {
    targetAttr: 'gateway-form',
    title: '2. 방 입장·개설',
    description: '학교명·학년도·학년·4자리 입장 코드만 맞으면 로그인 없이 바로 입장합니다.',
  },
  {
    targetAttr: 'gateway-rooms',
    title: '3. 내 학년 방',
    description: '개설하거나 참여한 방을 클릭 한 번으로 다시 열 수 있습니다.',
  },
];

interface SpotlightGuideProps {
  open: boolean;
  role: 'teacher' | 'lead' | 'gateway';
  onClose: () => void;
  onSwitchTab?: (tab: WorkspaceTab) => void;
  onSwitchRole?: (role: 'teacher' | 'lead') => void;
}

export function SpotlightGuide({
  open,
  role,
  onClose,
  onSwitchTab,
  onSwitchRole,
}: SpotlightGuideProps) {
  const steps =
    role === 'lead' ? LEAD_GUIDE_STEPS : role === 'teacher' ? TEACHER_GUIDE_STEPS : GATEWAY_GUIDE_STEPS;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [fallbackCenter, setFallbackCenter] = useState(false);

  const currentStep = steps[currentIndex] || steps[0];

  const updateTargetRect = useCallback(() => {
    if (!open) return;
    const targetEl = document.querySelector(`[data-guide="${currentStep.targetAttr}"]`);
    if (targetEl) {
      if (currentStep.tab && onSwitchTab) {
        onSwitchTab(currentStep.tab);
      }
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      // Short delay for smooth scroll finish
      setTimeout(() => {
        const r = targetEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          setRect(r);
          setFallbackCenter(false);
        } else {
          setFallbackCenter(true);
        }
      }, 180);
    } else {
      setFallbackCenter(true);
    }
  }, [open, currentStep, onSwitchTab]);

  useEffect(() => {
    if (!open) return;
    setCurrentIndex(0);
  }, [open, role]);

  useEffect(() => {
    if (!open) return;
    updateTargetRect();
    const handleResize = () => updateTargetRect();
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleResize, true);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleResize, true);
    };
  }, [open, currentIndex, updateTargetRect]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        if (currentIndex < steps.length - 1) {
          setCurrentIndex((prev) => prev + 1);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft') {
        if (currentIndex > 0) {
          setCurrentIndex((prev) => prev - 1);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, currentIndex, steps.length, onClose]);

  if (!open) return null;

  const handleNext = () => {
    if (currentIndex < steps.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      onClose();
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
    }
  };

  // Compute popup box position relative to target rect
  const pad = 6;
  const boxTop = rect ? rect.bottom + 12 : window.innerHeight / 2 - 120;
  const boxLeft = rect ? Math.max(16, Math.min(window.innerWidth - 330, rect.left + rect.width / 2 - 155)) : window.innerWidth / 2 - 155;

  return (
    <div className="fixed inset-0 z-[80] overflow-hidden" role="dialog" aria-modal="true">
      {/* Backdrop cutout / mask */}
      <div
        className="absolute inset-0 bg-black/46 backdrop-blur-[1px] transition-opacity duration-300 cursor-pointer"
        onClick={onClose}
        style={
          rect && !fallbackCenter
            ? {
                clipPath: `polygon(0% 0%, 0% 100%, ${rect.left - pad}px 100%, ${rect.left - pad}px ${rect.top - pad}px, ${rect.right + pad}px ${rect.top - pad}px, ${rect.right + pad}px ${rect.bottom + pad}px, ${rect.left - pad}px ${rect.bottom + pad}px, ${rect.left - pad}px 100%, 100% 100%, 100% 0%)`,
              }
            : undefined
        }
      />

      {/* Animated Spotlight Ring & Glow on target element */}
      {rect && !fallbackCenter && (
        <div
          className="absolute pointer-events-none transition-all duration-300 ease-out"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            borderRadius: '16px',
          }}
        >
          <div className="absolute inset-0 guide-animated-glow rounded-2xl" />
          <div className="absolute inset-0 guide-animated-ring rounded-2xl" />
        </div>
      )}

      {/* Popup Card */}
      <div
        className={`absolute z-[90] w-[310px] max-w-[calc(100vw-24px)] bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border)] shadow-[0_24px_54px_-12px_rgba(0,0,0,0.32)] p-4 space-y-3 transition-all duration-200 ${
          fallbackCenter || !rect ? 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2' : ''
        }`}
        style={
          !fallbackCenter && rect
            ? {
                top: Math.min(window.innerHeight - 280, Math.max(16, boxTop)),
                left: boxLeft,
              }
            : undefined
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-[var(--color-primary-soft)] text-[var(--color-primary)] font-bold text-2xs">
              {currentIndex + 1} / {steps.length}
            </span>
            {role !== 'gateway' && onSwitchRole && (
              <div className="flex items-center rounded-lg bg-[var(--color-surface-subtle)] p-0.5 border border-[var(--color-border)]">
                <button
                  type="button"
                  onClick={() => onSwitchRole('teacher')}
                  className={`px-2 py-0.5 rounded text-2xs font-semibold transition-colors cursor-pointer ${
                    role === 'teacher' ? 'bg-[var(--color-surface)] shadow-xs text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  담임
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchRole('lead')}
                  className={`px-2 py-0.5 rounded text-2xs font-semibold transition-colors cursor-pointer ${
                    role === 'lead' ? 'bg-[var(--color-surface)] shadow-xs text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  학년부장
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="가이드 닫기"
            className="p-1 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Title & Description */}
        <div className="space-y-1">
          <h4 className="text-xs font-bold text-[var(--color-text-primary)]">
            {currentStep.title}
          </h4>
          <p className="text-2xs text-[var(--color-text-muted)] leading-relaxed">
            {currentStep.description}
          </p>
        </div>

        {/* Common required notice box */}
        <div className="px-2.5 py-1.5 rounded-lg bg-[var(--color-primary-soft)] border border-[#0062CC]/20 flex items-center gap-1.5 text-2xs font-semibold text-[var(--color-primary)]">
          <Laptop className="w-3.5 h-3.5 shrink-0" />
          <span>모든 선생님의 노트북이 필요합니다.</span>
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={onClose}
            className="text-2xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors cursor-pointer"
          >
            건너뛰기
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentIndex === 0}
              aria-label="이전 단계"
              className="p-1.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="h-8 px-3 rounded-lg bg-[#0062CC] hover:bg-[#004FA6] text-white text-2xs font-semibold shadow-xs flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span>{currentIndex === steps.length - 1 ? '완료' : '다음'}</span>
              {currentIndex < steps.length - 1 && <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
