import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardEdit,
  FileSpreadsheet,
  KeyRound,
  Monitor,
  Scale,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

export const ONBOARDING_DISMISSED_STORAGE_KEY = 'class_assign_onboarding_dismissed_v1';
export const ONBOARDING_HERO_IMAGE_SRC = '/assets/aistudio/collab_onboarding_hero_v2_1796948348402_94fa83f9.jpg';

type RoleFilter = 'all' | 'owner' | 'teacher';

interface OnboardingGuideModalProps {
  open: boolean;
  onClose: () => void;
  showDontShowAgain?: boolean;
}

const CORE_FEATURES = [
  {
    icon: KeyRound,
    title: '4자리 코드 간편 협업',
    description: '초대 링크와 4자리 코드만으로 별도 회원가입 없이 담임교사 즉시 참여',
  },
  {
    icon: AlertTriangle,
    title: '실시간 충돌 자동 감지',
    description: '동명이인·유사발음·분리/함께배정·정원 초과를 배정 즉시 자동 경고',
  },
  {
    icon: Scale,
    title: '자동 균등 편성 & 비상안',
    description: '성별·기존반·참고사항·(개설자 선택 시)성적 균등 배정 + 비상 편성안 1~3안 대비',
  },
  {
    icon: FileSpreadsheet,
    title: '공문서 7종 원클릭 출력',
    description: '배정참고자료·집계표·신학년도 명단·학생명부·제출용 서식 Excel/Word/PDF 출력',
  },
] as const;

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({
  open,
  onClose,
  showDontShowAgain = false,
}) => {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [imgFailed, setImgFailed] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    if (!open) return;
    try {
      setDontShowAgain(localStorage.getItem(ONBOARDING_DISMISSED_STORAGE_KEY) === 'true');
    } catch {
      setDontShowAgain(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleToggleDontShowAgain = (checked: boolean) => {
    setDontShowAgain(checked);
    try {
      if (checked) {
        localStorage.setItem(ONBOARDING_DISMISSED_STORAGE_KEY, 'true');
      } else {
        localStorage.removeItem(ONBOARDING_DISMISSED_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures in restricted browser environments
    }
  };

  const showOwner = roleFilter === 'all' || roleFilter === 'owner';
  const showTeacher = roleFilter === 'all' || roleFilter === 'teacher';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-guide-title"
    >
      <div
        className="w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--color-border)] bg-[var(--color-surface)] shrink-0">
          <div className="min-w-0">
            <h2
              id="onboarding-guide-title"
              className="text-base sm:text-lg font-bold tracking-tight text-[var(--color-text-primary)]"
            >
              학급편성 협업 사용 안내
            </h2>
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
              역할별 준비 과정부터 학년 전체 실시간 조정까지 4단계로 살펴보세요.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="사용 안내 닫기"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-7">
          {/* Section 1: Hero Illustration + 1-Line Concept */}
          <section aria-label="협업 컨셉 소개">
            <div className="rounded-xl overflow-hidden border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
              <div className="aspect-video w-full bg-[var(--color-surface-subtle)] relative overflow-hidden">
                {!imgFailed ? (
                  <img
                    src={ONBOARDING_HERO_IMAGE_SRC}
                    alt="대형 화면으로 학년현황판을 함께 보며 선생님들이 각자 노트북으로 실시간 학급편성을 논의하는 협업 일러스트"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 text-center bg-gradient-to-br from-sky-500/10 via-transparent to-emerald-500/10">
                    <div className="w-12 h-12 rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary)] flex items-center justify-center">
                      <Monitor className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                      대형 화면 학년현황판 · 각자 노트북 실시간 동기화
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      교무실·학년 협의회에서 함께 보며 바로 조정하는 학급편성 워크스페이스
                    </p>
                  </div>
                )}
              </div>

              <div className="px-4 py-3.5 border-t border-[var(--color-border)] bg-[var(--color-surface)]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-[var(--color-primary)]">
                  <span>대형 화면 학년현황판</span>
                  <span aria-hidden="true" className="text-[var(--color-text-muted)]">·</span>
                  <span>각자 노트북 실시간 동기화</span>
                  <span aria-hidden="true" className="text-[var(--color-text-muted)]">·</span>
                  <span>함께 보며 즉시 조정</span>
                </div>
                <p className="mt-1 text-sm sm:text-[15px] font-semibold text-[var(--color-text-primary)] leading-snug">
                  큰 화면으로 학년현황판을 함께 보며, 각자 노트북으로 실시간 논의하고 학급편성을 조정하세요.
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Common Key Features (4 Cards) */}
          <section aria-label="주요 기능 요약" className="space-y-3">
            <h3 className="text-sm font-bold text-[var(--color-text-primary)]">
              핵심 기능 한눈에 보기
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {CORE_FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <div
                    key={feature.title}
                    className="flex items-start gap-3 p-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)]"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold text-[var(--color-text-primary)]">
                        {feature.title}
                      </div>
                      <p className="text-xs text-[var(--color-text-secondary)] mt-0.5 leading-relaxed">
                        {feature.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 3: Role-Based 4-Step Converging Timeline */}
          <section aria-label="역할별 사용 순서" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--color-text-primary)]">
                  역할별 진행 순서 (4단계)
                </h3>
                <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                  역할을 선택하면 내가 진행할 단계만 빠르게 확인할 수 있습니다.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="역할별 필터"
                className="inline-flex items-center p-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] self-start sm:self-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={roleFilter === 'all'}
                  onClick={() => setRoleFilter('all')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    roleFilter === 'all'
                      ? 'bg-[var(--color-primary-solid)] text-white shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  전체 흐름 보기
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={roleFilter === 'owner'}
                  onClick={() => setRoleFilter('owner')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    roleFilter === 'owner'
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  부장교사 (방 개설)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={roleFilter === 'teacher'}
                  onClick={() => setRoleFilter('teacher')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    roleFilter === 'teacher'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  일반·담임교사 (참여)
                </button>
              </div>
            </div>

            <div className="space-y-3.5">
              {/* STEP 1 */}
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[11px] font-bold text-[var(--color-text-primary)] whitespace-nowrap">
                      STEP 1
                    </span>
                    <span className="text-sm font-bold text-[var(--color-text-primary)]">
                      방 준비 및 입장
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--color-text-muted)]">
                    역할 구분
                  </span>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    showOwner && showTeacher ? 'md:grid-cols-2' : ''
                  } gap-3`}
                >
                  {showOwner && (
                    <div className="rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30 p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>부장교사 (개설자)</span>
                      </div>
                      <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                        Google 로그인 → 학년 방 개설(학급 수·최대정원·성적 사용 여부 설정) → 초대 링크와 4자리 코드를 학년 선생님들께 공유
                      </p>
                    </div>
                  )}

                  {showTeacher && (
                    <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        <UserCheck className="w-4 h-4 shrink-0" />
                        <span>일반·담임교사 (참여자)</span>
                      </div>
                      <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                        초대 링크 클릭(또는 학교명·학년·4자리 코드 입력) → Google 로그인 또는 이름만 입력해 간편 입장
                      </p>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed pt-0.5">
                  * 방 삭제·학교명·기존 학급 수·성적 사용 여부는 방 개설자만 변경할 수 있으며, 학생 자료 입력과 반 배정 조정은 모든 참여 교사가 함께할 수 있습니다.
                </p>
              </div>

              {/* STEP 2 */}
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[11px] font-bold text-[var(--color-text-primary)] whitespace-nowrap">
                      STEP 2
                    </span>
                    <span className="text-sm font-bold text-[var(--color-text-primary)]">
                      우리 반 자료 입력
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--color-text-muted)]">
                    각자 노트북
                  </span>
                </div>

                <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3.5 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-secondary)] flex items-center justify-center shrink-0 mt-0.5">
                    <ClipboardEdit className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-bold text-[var(--color-text-primary)]">
                      부장교사 + 담임교사 (각 반 담당)
                    </div>
                    <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                      <span className="font-medium text-[var(--color-text-primary)]">우리 반 자료 입력</span> 탭에서 엑셀 복사·붙여넣기 또는 파일 업로드 → 배정참고사항·분리/함께배정·(활성 시)학업수준 입력 → 저장 및 &apos;입력 완료&apos; 표시
                    </p>
                  </div>
                </div>
              </div>

              {/* STEP 3 (Converged Focal Card) */}
              <div className="rounded-xl border border-[var(--color-primary)]/40 bg-[var(--color-primary-soft)]/50 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--color-primary-solid)] text-white text-[11px] font-bold whitespace-nowrap">
                      STEP 3
                    </span>
                    <span className="text-sm font-bold text-[var(--color-text-primary)]">
                      함께 논의 &amp; 실시간 조정
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-primary)]">
                    <Users className="w-3.5 h-3.5" />
                    <span>학년 전체 협업</span>
                  </span>
                </div>

                <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)] flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-bold text-[var(--color-text-primary)]">
                      학년 전체 함께
                    </div>
                    <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                      대형 화면/프로젝터에 <span className="font-medium text-[var(--color-text-primary)]">학년현황판(타일형 또는 전체화면)</span> 띄우기 → 부장교사가 <span className="font-medium text-[var(--color-text-primary)]">자동 균등 편성</span> 실행 → 각자 노트북으로 충돌 확인 및 드래그·클릭으로 실시간 이동 → 필요 시 <span className="font-medium text-[var(--color-text-primary)]">비상 편성안(1~3안)</span> 전환·비교
                    </p>
                  </div>
                </div>
              </div>

              {/* STEP 4 */}
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[11px] font-bold text-[var(--color-text-primary)] whitespace-nowrap">
                      STEP 4
                    </span>
                    <span className="text-sm font-bold text-[var(--color-text-primary)]">
                      최종 확정 &amp; 공문서 출력
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--color-text-muted)]">
                    마무리
                  </span>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    showOwner && showTeacher ? 'md:grid-cols-2' : ''
                  } gap-3`}
                >
                  {showOwner && (
                    <div className="rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30 p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
                        <FileSpreadsheet className="w-4 h-4 shrink-0" />
                        <span>부장교사</span>
                      </div>
                      <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                        <span className="font-medium text-[var(--color-text-primary)]">출력센터</span>에서 양식 2·3·4·학생명부·제출용 서식을 Excel / Word / PDF로 일괄 다운로드 및 제출
                      </p>
                    </div>
                  )}

                  {showTeacher && (
                    <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>일반·담임교사</span>
                      </div>
                      <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                        우리 반 학생 최종 배정 결과 및 신학년도 명부 확인
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] shrink-0">
          {showDontShowAgain ? (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--color-text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShowAgain}
                onChange={(e) => handleToggleDontShowAgain(e.target.checked)}
                className="w-4 h-4 rounded border-[var(--color-border)] text-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary)]"
              />
              <span>다시 보지 않기</span>
            </label>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <span>확인 / 시작하기</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
