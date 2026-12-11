import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  ChevronDown,
  HelpCircle,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Plus,
  School,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_CONSIDERATION_TAGS,
  GRADE_OPTIONS,
  getGradeLabel,
  type UserRoomRef,
  type WorkspaceTab,
} from '../types/classAssignment';
import {
  buildLegacyRoomId,
  buildRoomId,
  createGradeRoom,
  deleteGradeRoom,
  joinGradeRoom,
  normalizeSchoolName,
  removeUserRoomShortcut,
  RoomAlreadyExistsError,
} from '../lib/roomService';
import {
  formatAuthError,
  signInAsGuest,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import { ConfirmDialog } from './ConfirmDialog';
import {
  ONBOARDING_DISMISSED_STORAGE_KEY,
  ONBOARDING_HERO_IMAGE_SRC,
  OnboardingGuideModal,
} from './OnboardingGuideModal';

export interface InviteRoomTarget {
  year: number;
  grade: number;
  school?: string;
}

interface RoomGatewayProps {
  user: User | null;
  authLoading: boolean;
  userRooms: UserRoomRef[];
  roomsLoading?: boolean;
  inviteTarget?: InviteRoomTarget | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onEnterRoom: (roomId: string, initialTab?: WorkspaceTab) => void;
  onNotify?: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface DraftInitialPlan {
  id: string;
  label: string;
  labelEdited: boolean;
  nextClassCountText: string;
  maxStudentsText: string;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function RoomGateway({
  user,
  authLoading,
  userRooms,
  roomsLoading = false,
  inviteTarget,
  darkMode,
  onToggleDarkMode,
  onEnterRoom,
  onNotify,
}: RoomGatewayProps) {
  const currentYear = new Date().getFullYear();
  const isGoogleUser = Boolean(user && !user.isAnonymous);

  // Invite link opens straight to passcode join; root URL without login defaults to room-owner tab
  const [mode, setMode] = useState<'join' | 'create'>(() =>
    inviteTarget || user ? 'join' : 'create',
  );

  // Join state (pre-filled from invite link when present)
  const [joinSchoolName, setJoinSchoolName] = useState<string>(
    inviteTarget?.school ?? '',
  );
  const [joinYearText, setJoinYearText] = useState<string>(
    String(inviteTarget?.year ?? currentYear),
  );
  const [joinGrade, setJoinGrade] = useState<number>(inviteTarget?.grade ?? 5);
  const [joinPasscode, setJoinPasscode] = useState<string>('');
  const [guestName, setGuestName] = useState<string>('');

  // Create state (defaults to currentYear)
  const [createSchoolName, setCreateSchoolName] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem('class_assign_last_school_name') || '';
    } catch {
      return '';
    }
  });
  const [createYearText, setCreateYearText] = useState<string>(String(currentYear));
  const [createGrade, setCreateGrade] = useState<number>(5);
  const [createPasscode, setCreatePasscode] = useState<string>(String(currentYear));
  const [maxStudentsText, setMaxStudentsText] = useState<string>('25');
  const [classCountText, setClassCountText] = useState<string>('4');
  const [nextClassCountText, setNextClassCountText] = useState<string>('4');
  const [teachers, setTeachers] = useState<string[]>(['', '', '', '', '', '']);
  const [createUseAcademicLevel, setCreateUseAcademicLevel] = useState(false);
  const [initialPlans, setInitialPlans] = useState<DraftInitialPlan[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [guestAuthDisabled, setGuestAuthDisabled] = useState(false);
  const [existingRoomConflict, setExistingRoomConflict] = useState<{
    roomId: string;
    isExistingMember: boolean;
    schoolName: string;
    year: number;
    grade: number;
    passcode: string;
  } | null>(null);
  const [pendingRoomAction, setPendingRoomAction] = useState<{
    room: UserRoomRef;
    action: 'delete' | 'hide';
  } | null>(null);
  const [deletingRoomId, setDeletingRoomId] = useState<string | null>(null);
  const [previewImgFailed, setPreviewImgFailed] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    if (inviteTarget) return false;
    try {
      return localStorage.getItem(ONBOARDING_DISMISSED_STORAGE_KEY) !== 'true';
    } catch {
      return false;
    }
  });

  const joinSchoolInputRef = useRef<HTMLInputElement | null>(null);
  const joinPasscodeInputRef = useRef<HTMLInputElement | null>(null);
  const hasEditedSchoolRef = useRef(false);
  const hasEditedPasscodeRef = useRef(false);

  useEffect(() => {
    if (!hasEditedSchoolRef.current && !createSchoolName && userRooms[0]?.schoolName) {
      setCreateSchoolName(userRooms[0].schoolName);
    }
  }, [userRooms, createSchoolName]);

  useEffect(() => {
    if (!inviteTarget) return;
    setMode('join');
    setJoinSchoolName(inviteTarget.school ?? '');
    setJoinYearText(String(inviteTarget.year));
    setJoinGrade(inviteTarget.grade);
    setJoinPasscode('');
  }, [inviteTarget]);

  useEffect(() => {
    if (inviteTarget && mode === 'join' && !authLoading) {
      if (inviteTarget.school) {
        joinPasscodeInputRef.current?.focus();
      } else {
        joinSchoolInputRef.current?.focus();
      }
    }
  }, [inviteTarget, mode, authLoading]);

  const displaySchoolName =
    (mode === 'create' ? createSchoolName.trim() : joinSchoolName.trim()) ||
    inviteTarget?.school?.trim() ||
    userRooms[0]?.schoolName?.trim() ||
    createSchoolName.trim() ||
    '';

  const parsedClassCount = clampInt(classCountText, 1, 12, 4);
  const parsedNextClassCount = clampInt(nextClassCountText, 1, 12, parsedClassCount);
  const parsedMaxStudents = clampInt(maxStudentsText, 1, 45, 25);
  const parsedCreateYear = clampInt(createYearText, 2020, 2099, currentYear);
  const normalizedCreateSchool = normalizeSchoolName(createSchoolName);
  const candidateRoomId =
    createPasscode.length === 4 && normalizedCreateSchool
      ? buildRoomId(parsedCreateYear, createGrade, createPasscode, normalizedCreateSchool)
      : '';
  const matchedOwnRoom = candidateRoomId
    ? userRooms.find(
        (r) =>
          r.roomId === candidateRoomId ||
          (r.academicYear === parsedCreateYear &&
            r.grade === createGrade &&
            r.passcode === createPasscode &&
            normalizeSchoolName(r.schoolName) === normalizedCreateSchool),
      ) ?? null
    : null;

  const generateFreshPasscode = () => {
    const existingIds = new Set(userRooms.map((r) => r.roomId));
    for (let attempt = 0; attempt < 25; attempt++) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      if (
        code !== createPasscode &&
        !existingIds.has(
          buildRoomId(parsedCreateYear, createGrade, code, normalizedCreateSchool),
        ) &&
        !existingIds.has(buildLegacyRoomId(parsedCreateYear, createGrade, code))
      ) {
        hasEditedPasscodeRef.current = true;
        setCreatePasscode(code);
        setExistingRoomConflict(null);
        setErrorMsg(null);
        return;
      }
    }
    const fallback = String(Math.floor(1000 + Math.random() * 9000));
    hasEditedPasscodeRef.current = true;
    setCreatePasscode(fallback);
    setExistingRoomConflict(null);
    setErrorMsg(null);
  };

  const handleEnterConflictingRoom = async () => {
    if (!user || !existingRoomConflict) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await joinGradeRoom(
        existingRoomConflict.schoolName,
        existingRoomConflict.year,
        existingRoomConflict.grade,
        existingRoomConflict.passcode,
        user,
      );
      if (res.ok) {
        setExistingRoomConflict(null);
        onEnterRoom(
          res.roomId,
          existingRoomConflict.isExistingMember ? 'dashboard' : 'input',
        );
      } else {
        setErrorMsg(res.message || '기존 방 입장에 실패했습니다.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '기존 방 입장 중 오류가 발생했습니다.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setGuestAuthDisabled(false);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setGuestAuthDisabled(false);

    const cleanedJoinSchool = normalizeSchoolName(joinSchoolName);
    if (!cleanedJoinSchool) {
      setErrorMsg('학교명을 입력해 주세요.');
      joinSchoolInputRef.current?.focus();
      return;
    }

    const joinYear = clampInt(joinYearText, 2020, 2099, currentYear);
    setJoinSchoolName(cleanedJoinSchool);
    setJoinYearText(String(joinYear));

    setSubmitting(true);
    try {
      let activeUser = user;
      if (!activeUser) {
        try {
          activeUser = await signInAsGuest(guestName);
        } catch (authErr) {
          const code =
            typeof authErr === 'object' && authErr !== null && 'code' in authErr
              ? String((authErr as { code?: unknown }).code ?? '')
              : '';
          if (
            code === 'auth/admin-restricted-operation' ||
            code === 'auth/operation-not-allowed'
          ) {
            setGuestAuthDisabled(true);
          }
          setErrorMsg(formatAuthError(authErr));
          return;
        }
      }

      const res = await joinGradeRoom(
        cleanedJoinSchool,
        joinYear,
        joinGrade,
        joinPasscode,
        activeUser,
        guestName.trim() || undefined,
      );
      if (!res.ok) {
        setErrorMsg(res.message || '방 입장에 실패했습니다.');
      } else {
        onEnterRoom(res.roomId, 'input');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '방 입장 중 오류가 발생했습니다.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || user.isAnonymous) return;
    setErrorMsg(null);
    setExistingRoomConflict(null);
    const cleanedSchoolName = createSchoolName.trim();
    if (!cleanedSchoolName) {
      setErrorMsg('학교명을 입력해 주세요.');
      return;
    }
    if (!/^[0-9]{4}$/.test(createPasscode)) {
      setErrorMsg('4자리 숫자 입장 코드를 입력해 주세요.');
      return;
    }

    const createYear = clampInt(createYearText, 2020, 2099, currentYear);
    const maxStudents = clampInt(maxStudentsText, 1, 45, 25);
    const classCount = clampInt(classCountText, 1, 12, 4);
    const nextClassCount = clampInt(nextClassCountText, 1, 12, classCount);

    setCreateSchoolName(cleanedSchoolName);
    setCreateYearText(String(createYear));
    setMaxStudentsText(String(maxStudents));
    setClassCountText(String(classCount));
    setNextClassCountText(String(nextClassCount));

    setSubmitting(true);
    try {
      const activeTeachers = Array.from(
        { length: classCount },
        (_, idx) => teachers[idx]?.trim() || '',
      );
      const preparedInitialPlans = initialPlans.map((p, idx) => {
        const planNextCount = clampInt(p.nextClassCountText, 1, 12, nextClassCount);
        const planMaxStudents = clampInt(p.maxStudentsText, 1, 45, maxStudents);
        return {
          label: p.label.trim().slice(0, 40) || `${idx + 1}안 (${planNextCount}학급)`,
          nextClassCount: planNextCount,
          maxStudentsPerClass: planMaxStudents,
        };
      });
      const roomId = await createGradeRoom(
        {
          schoolName: cleanedSchoolName,
          academicYear: createYear,
          grade: createGrade,
          passcode: createPasscode,
          maxStudentsPerClass: maxStudents,
          classCount,
          nextClassCount,
          homeroomTeachers: activeTeachers,
          considerationTags: DEFAULT_CONSIDERATION_TAGS,
          useAcademicLevel: createUseAcademicLevel,
          initialPlans: preparedInitialPlans.length > 0 ? preparedInitialPlans : undefined,
        },
        user,
      );
      try {
        localStorage.setItem('class_assign_last_school_name', cleanedSchoolName);
      } catch {
        // ignore
      }
      onEnterRoom(roomId, 'setup');
    } catch (err) {
      if (err instanceof RoomAlreadyExistsError) {
        setExistingRoomConflict({
          roomId: err.roomId,
          isExistingMember: err.isExistingMember,
          schoolName: cleanedSchoolName,
          year: createYear,
          grade: createGrade,
          passcode: createPasscode,
        });
        setErrorMsg(
          err.isExistingMember
            ? `이미 개설(참여)하신 ${cleanedSchoolName} ${createYear}학년도 ${getGradeLabel(createGrade)} 방(코드 ${createPasscode})이 있습니다. 기존 방으로 바로 입장하거나 다른 4자리 코드를 사용해 주세요.`
            : `${cleanedSchoolName}의 동일한 학년도·학년·코드(${createPasscode})로 이미 개설된 방이 있습니다. 해당 방으로 입장하거나 다른 4자리 코드를 사용해 주세요.`,
        );
      } else {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('Missing or insufficient permissions') ||
          msg.includes('permission-denied') ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('already-exists')
        ) {
          setExistingRoomConflict({
            roomId: buildRoomId(createYear, createGrade, createPasscode, cleanedSchoolName),
            isExistingMember: false,
            schoolName: cleanedSchoolName,
            year: createYear,
            grade: createGrade,
            passcode: createPasscode,
          });
          setErrorMsg(
            `${cleanedSchoolName}의 동일한 학년도·학년·코드(${createPasscode}) 방이 이미 존재합니다. 기존 방으로 입장하거나 다른 4자리 코드를 사용해 주세요.`,
          );
        } else {
          setErrorMsg(msg || '학년 방 생성 중 오류가 발생했습니다.');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const syncTeachersCount = (count: number) => {
    setTeachers((prev) => {
      const next = [...prev];
      while (next.length < count) next.push('');
      return next;
    });
  };

  const handleAddInitialPlan = () => {
    setInitialPlans((prev) => {
      if (prev.length >= 3) return prev;
      const nextIndex = prev.length;
      const suggestedCount =
        nextIndex === 0
          ? parsedNextClassCount === 1
            ? 2
            : Math.max(1, parsedNextClassCount - 1)
          : nextIndex === 1
            ? Math.min(12, parsedNextClassCount + 1)
            : parsedNextClassCount;
      return [
        ...prev,
        {
          id: `draft_plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label: `${nextIndex + 1}안 (${suggestedCount}학급)`,
          labelEdited: false,
          nextClassCountText: String(suggestedCount),
          maxStudentsText: String(parsedMaxStudents),
        },
      ];
    });
  };

  const handleRemoveInitialPlan = (planId: string) => {
    setInitialPlans((prev) =>
      prev
        .filter((p) => p.id !== planId)
        .map((p, idx) => {
          if (p.labelEdited) return p;
          const cnt = clampInt(p.nextClassCountText, 1, 12, parsedNextClassCount);
          return { ...p, label: `${idx + 1}안 (${cnt}학급)` };
        }),
    );
  };

  const handleConfirmRoomAction = async () => {
    if (!user || !pendingRoomAction) return;
    const { room: target, action } = pendingRoomAction;
    setPendingRoomAction(null);
    setErrorMsg(null);

    if (action === 'delete') {
      setDeletingRoomId(target.roomId);
      try {
        await deleteGradeRoom(target.roomId, user);
        setExistingRoomConflict((prev) =>
          prev?.roomId === target.roomId ? null : prev,
        );
        onNotify?.(
          `${target.academicYear}학년도 ${getGradeLabel(target.grade)} 방을 영구 삭제했습니다.`,
          'success',
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : '방 영구 삭제에 실패했습니다.';
        setErrorMsg(message);
        onNotify?.(`방 삭제 실패: ${message}`, 'error');
      } finally {
        setDeletingRoomId(null);
      }
      return;
    }

    try {
      await removeUserRoomShortcut(user.uid, target.roomId);
      onNotify?.(
        `${target.academicYear}학년도 ${getGradeLabel(target.grade)} 방을 목록에서 숨겼습니다.`,
        'info',
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '목록에서 숨기기에 실패했습니다.';
      setErrorMsg(message);
      onNotify?.(`목록 숨기기 실패: ${message}`, 'error');
    }
  };

  const inputClass =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-sm text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/45 focus-visible:border-[var(--color-primary)] transition-colors duration-150';

  return (
    <div className="min-h-screen bg-[var(--color-bg-canvas)] flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-[1000px] bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border)] shadow-[0_20px_48px_-12px_rgba(0,0,0,0.12)] overflow-hidden">
        {/* Clean Top Header Bar */}
        <div className="h-12 px-5 flex items-center justify-between border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-sidebar)]">
          <div className="flex items-center gap-2 min-w-0">
            <School className="w-4 h-4 text-[var(--color-primary)] shrink-0" />
            <span className="font-display text-xs font-bold text-[var(--color-text-primary)] truncate">
              {displaySchoolName ? `${displaySchoolName} 학급편성 자동화` : '학급편성 자동화'}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              title="사용 안내 보기"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
              <span>사용 안내</span>
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer"
              title={darkMode ? '라이트 모드로 전환' : '다크 모드로 전환'}
              aria-label={darkMode ? '라이트 모드로 전환' : '다크 모드로 전환'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user && (
              <>
                <span className="truncate max-w-[180px] hidden sm:inline">
                  {user.isAnonymous
                    ? `${user.displayName || '담임교사'} (초대 참여)`
                    : user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg hover:bg-black/[0.05] dark:hover:bg-white/[0.08] text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {user.isAnonymous ? '나가기' : '로그아웃'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
          {/* Left Panel: Brand & Joined Rooms */}
          <div className="lg:col-span-5 bg-[var(--color-bg-sidebar)] p-6 sm:p-8 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[var(--color-border-subtle)]">
            <div>
              <div className="w-11 h-11 rounded-xl bg-[var(--color-primary-solid)] text-white flex items-center justify-center mb-5">
                <School className="w-5 h-5" />
              </div>

              <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] leading-snug [text-wrap:balance]">
                {displaySchoolName ? (
                  <>
                    {displaySchoolName}
                    <br />
                    학급편성 자동화
                  </>
                ) : (
                  <>
                    초등학교
                    <br />
                    학급편성 자동화
                  </>
                )}
              </h1>
              <p className="mt-2.5 text-sm text-[var(--color-text-muted)] leading-relaxed">
                학년별 실시간 명부 입력 · 균등 편성 · 서류 출력
              </p>

              {/* Compact Onboarding Preview Card + Trigger */}
              <div className="mt-4 space-y-2">
                <button
                  type="button"
                  onClick={() => setOnboardingOpen(true)}
                  className="group relative block w-full aspect-video rounded-xl overflow-hidden border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-primary)]/55 transition-colors duration-150 cursor-pointer text-left"
                  title="협업 사용 안내 보기"
                >
                  {!previewImgFailed ? (
                    <img
                      src={ONBOARDING_HERO_IMAGE_SRC}
                      alt="큰 화면 학년현황판과 각자 노트북으로 함께 논의하는 학급편성 협업 안내"
                      referrerPolicy="no-referrer"
                      onError={() => setPreviewImgFailed(true)}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-4 text-center bg-[var(--color-surface-subtle)]">
                      <Monitor className="w-5 h-5 text-[var(--color-primary)]" />
                      <span className="text-xs font-medium text-[var(--color-text-secondary)]">
                        대형 화면 · 노트북 실시간 협업
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/35 transition-colors duration-150 flex items-center justify-center">
                    <span className="opacity-0 group-hover:opacity-100 transition-opacity duration-150 px-3 py-1.5 rounded-lg bg-[var(--color-surface)]/95 text-[var(--color-text-primary)] text-xs font-semibold shadow-sm border border-[var(--color-border)]">
                      사용 안내 보기
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setOnboardingOpen(true)}
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)] text-xs font-semibold text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
                  <span>처음 사용 안내 보기</span>
                </button>
              </div>
            </div>

            {/* Owned & Joined Rooms list */}
            {user && (
              <div className="mt-5 pt-4 border-t border-[var(--color-border-subtle)]">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                    {isGoogleUser ? '내 학년 방' : '참여한 학년 방'}
                  </span>
                  <span className="text-xs font-mono-num text-[var(--color-text-muted)]">
                    {roomsLoading && userRooms.length === 0 ? '불러오는 중...' : `${userRooms.length}개`}
                  </span>
                </div>

                {roomsLoading && userRooms.length === 0 ? (
                  <div className="space-y-2">
                    <div className="h-14 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] animate-pulse" />
                    <div className="h-14 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-subtle)] animate-pulse" />
                  </div>
                ) : userRooms.length === 0 ? (
                  <p className="text-xs text-[var(--color-text-muted)]">
                    4자리 코드로 입장하거나 새 방을 만들어 주세요.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                    {userRooms.map((rm) => (
                      <div
                        key={rm.roomId}
                        className="group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] hover:border-[var(--color-primary)]/45 transition-colors duration-150"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onEnterRoom(rm.roomId, rm.role === 'owner' ? 'dashboard' : 'input')
                          }
                          className="flex-1 text-left min-w-0 cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-semibold text-[var(--color-text-primary)] font-mono-num truncate">
                              {rm.academicYear}학년도 {getGradeLabel(rm.grade)}
                            </span>
                            {rm.passcode && (
                              <>
                                <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
                                <span className="text-xs font-code text-[var(--color-text-secondary)] shrink-0">
                                  코드 {rm.passcode}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="text-xs text-[var(--color-text-muted)] truncate mt-0.5">
                            {rm.schoolName} · {rm.role === 'owner' ? '개설자' : '담임교사'}
                            {typeof rm.classCount === 'number'
                              ? rm.nextClassCount && rm.nextClassCount !== rm.classCount
                                ? ` · ${rm.classCount}→${rm.nextClassCount}학급`
                                : ` · ${rm.classCount}학급`
                              : ''}
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onEnterRoom(rm.roomId, rm.role === 'owner' ? 'dashboard' : 'input')
                            }
                            className="p-1.5 rounded-lg text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] transition-colors duration-150 cursor-pointer"
                            title="방 입장"
                          >
                            <ArrowRight className="w-4 h-4" />
                          </button>
                          {(() => {
                            const canDelete = rm.role === 'owner' && isGoogleUser;
                            const isDeleting = deletingRoomId === rm.roomId;
                            return (
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() =>
                                  setPendingRoomAction({
                                    room: rm,
                                    action: canDelete ? 'delete' : 'hide',
                                  })
                                }
                                className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 pointer-coarse:opacity-100 transition-opacity duration-150 cursor-pointer"
                                title={canDelete ? '방 영구 삭제' : '목록에서 숨기기'}
                                aria-label={
                                  canDelete
                                    ? `${rm.academicYear}학년도 ${getGradeLabel(rm.grade)} 방 영구 삭제`
                                    : `${rm.academicYear}학년도 ${getGradeLabel(rm.grade)} 방 목록에서 숨기기`
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Panel: Passcode Join (No Google Login Needed) & Room Creation (Google Login) */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
            {authLoading ? (
              <div className="space-y-4">
                <div className="h-7 w-48 bg-[var(--color-surface-subtle)] rounded-lg" />
                <div className="h-10 w-full bg-[var(--color-surface-subtle)] rounded-lg" />
                <div className="h-10 w-full bg-[var(--color-surface-subtle)] rounded-lg" />
              </div>
            ) : (
              <div className="max-w-lg mx-auto w-full">
                {/* Segmented Control */}
                <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('join');
                      setErrorMsg(null);
                      setExistingRoomConflict(null);
                    }}
                    className={`h-9 px-4 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                      mode === 'join'
                        ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs font-semibold'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    초대 방 입장
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('create');
                      setErrorMsg(null);
                      setExistingRoomConflict(null);
                    }}
                    className={`h-9 px-4 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                      mode === 'create'
                        ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs font-semibold'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    새 학년 방 만들기
                  </button>
                </div>

                {errorMsg && (
                  <div className="mb-4 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-700 dark:text-red-300 space-y-2.5">
                    <p className="leading-relaxed">{errorMsg}</p>
                    {guestAuthDisabled && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleGoogleSignIn()}
                        className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
                      >
                        Google 계정으로 로그인하기
                      </button>
                    )}
                    {existingRoomConflict && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleEnterConflictingRoom()}
                          className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                          기존 방 바로 입장
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={generateFreshPasscode}
                          className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-[var(--color-text-primary)] text-xs font-medium transition-colors duration-150 cursor-pointer"
                        >
                          다른 입장 코드 생성
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {mode === 'join' ? (
                  <form onSubmit={handleJoinSubmit} className="space-y-4">
                    <h2 className="text-lg font-bold text-[var(--color-text-primary)]">
                      {inviteTarget
                        ? `${inviteTarget.year}학년도 ${getGradeLabel(inviteTarget.grade)} 입장`
                        : '학년 작업방 입장'}
                    </h2>

                    <div>
                      <label
                        htmlFor="join-school-name"
                        className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                      >
                        학교명
                      </label>
                      <input
                        id="join-school-name"
                        ref={joinSchoolInputRef}
                        type="text"
                        maxLength={60}
                        value={joinSchoolName}
                        onChange={(e) => {
                          setJoinSchoolName(e.target.value);
                          setErrorMsg(null);
                        }}
                        placeholder="예: 한국초등학교"
                        className={inputClass}
                        required
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3.5">
                      <div>
                        <label
                          htmlFor="join-academic-year"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          학년도
                        </label>
                        <input
                          id="join-academic-year"
                          type="text"
                          inputMode="numeric"
                          value={joinYearText}
                          onChange={(e) => {
                            setJoinYearText(e.target.value.replace(/[^0-9]/g, '').slice(0, 4));
                            setErrorMsg(null);
                          }}
                          onBlur={() =>
                            setJoinYearText(
                              String(clampInt(joinYearText, 2020, 2099, currentYear)),
                            )
                          }
                          className={`${inputClass} font-mono-num`}
                          required
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="join-grade"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          학년
                        </label>
                        <div className="relative">
                          <select
                            id="join-grade"
                            value={joinGrade}
                            onChange={(e) => {
                              setJoinGrade(Number(e.target.value));
                              setErrorMsg(null);
                            }}
                            className={`${inputClass} appearance-none pr-8 cursor-pointer`}
                          >
                            {GRADE_OPTIONS.map((g) => (
                              <option
                                key={g}
                                value={g}
                                className="bg-[var(--color-surface)] text-[var(--color-text-primary)]"
                              >
                                {getGradeLabel(g)}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 text-[var(--color-text-muted)] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="join-passcode"
                        className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                      >
                        4자리 입장 코드
                      </label>
                      <input
                        id="join-passcode"
                        ref={joinPasscodeInputRef}
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={joinPasscode}
                        onChange={(e) => {
                          setJoinPasscode(e.target.value.replace(/[^0-9]/g, '').slice(0, 4));
                          setErrorMsg(null);
                        }}
                        placeholder="4자리 숫자 입력"
                        className="w-full h-12 px-4 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-lg font-code tracking-[0.35em] text-center text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/45 focus-visible:border-[var(--color-primary)] transition-colors duration-150"
                        required
                      />
                    </div>

                    {!isGoogleUser && (
                      <div>
                        <label
                          htmlFor="join-guest-name"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          선생님 성함 (선택)
                        </label>
                        <input
                          id="join-guest-name"
                          type="text"
                          maxLength={30}
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="예: 홍길동 (1반 담임)"
                          className={inputClass}
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting || !joinSchoolName.trim() || joinPasscode.length !== 4}
                      className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors duration-150 cursor-pointer"
                    >
                      {submitting ? '일치 여부 확인 중...' : '초대 방 입장하기'}
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    {!isGoogleUser && (
                      <div className="pt-1 text-center">
                        <button
                          type="button"
                          onClick={() => void handleGoogleSignIn()}
                          disabled={submitting}
                          className="text-xs text-[var(--color-text-muted)] hover:text-[var(--color-primary)] disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer"
                        >
                          방 개설자이신가요? Google 계정으로 로그인
                        </button>
                      </div>
                    )}
                  </form>
                ) : !isGoogleUser ? (
                  <div className="max-w-sm mx-auto w-full text-center py-4">
                    <div className="w-12 h-12 mx-auto rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-text-primary)] mb-4">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <h2 className="text-xl font-bold text-[var(--color-text-primary)]">
                      방 개설자 로그인
                    </h2>
                    <p className="mt-2 text-sm text-[var(--color-text-muted)] leading-relaxed">
                      새 학년 방을 개설할 선생님(학년부장)만 Google 로그인을 합니다. 초대받은 선생님은 로그인 없이 바로 입장할 수 있습니다.
                    </p>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleGoogleSignIn()}
                      className="mt-6 w-full h-11 inline-flex items-center justify-center gap-2.5 px-5 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors duration-150 cursor-pointer"
                    >
                      {submitting ? '로그인 확인 중...' : 'Google 계정으로 로그인'}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleCreateSubmit} className="space-y-4">
                    <h2 className="text-lg font-bold text-[var(--color-text-primary)]">
                      새 학년 방 개설
                    </h2>

                    <div>
                      <label
                        htmlFor="create-school-name"
                        className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                      >
                        학교명
                      </label>
                      <input
                        id="create-school-name"
                        type="text"
                        maxLength={60}
                        value={createSchoolName}
                        onChange={(e) => {
                          hasEditedSchoolRef.current = true;
                          setCreateSchoolName(e.target.value);
                        }}
                        placeholder="예: 한국초등학교"
                        className={inputClass}
                        required
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor="create-academic-year"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          학년도
                        </label>
                        <input
                          id="create-academic-year"
                          type="text"
                          inputMode="numeric"
                          value={createYearText}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
                            setCreateYearText(raw);
                            if (raw.length === 4 && !hasEditedPasscodeRef.current) {
                              setCreatePasscode(raw);
                            }
                          }}
                          onBlur={() =>
                            setCreateYearText(
                              String(clampInt(createYearText, 2020, 2099, currentYear)),
                            )
                          }
                          className={`${inputClass} font-mono-num`}
                          required
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="create-grade"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          학년
                        </label>
                        <div className="relative">
                          <select
                            id="create-grade"
                            value={createGrade}
                            onChange={(e) => setCreateGrade(Number(e.target.value))}
                            className={`${inputClass} appearance-none pr-8 cursor-pointer`}
                          >
                            {GRADE_OPTIONS.map((g) => (
                              <option
                                key={g}
                                value={g}
                                className="bg-[var(--color-surface)] text-[var(--color-text-primary)]"
                              >
                                {getGradeLabel(g)}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 text-[var(--color-text-muted)] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="create-passcode"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          4자리 입장 코드
                        </label>
                        <input
                          id="create-passcode"
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={createPasscode}
                          onChange={(e) => {
                            hasEditedPasscodeRef.current = true;
                            setCreatePasscode(
                              e.target.value.replace(/[^0-9]/g, '').slice(0, 4),
                            );
                            setExistingRoomConflict(null);
                          }}
                          placeholder={String(currentYear)}
                          className={`${inputClass} font-code tracking-widest text-center`}
                          required
                        />
                      </div>
                    </div>

                    {matchedOwnRoom && !existingRoomConflict && (
                      <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
                        <span>
                          이미 참여 중인{' '}
                          <strong className="font-semibold">
                            {matchedOwnRoom.academicYear}학년도 {getGradeLabel(matchedOwnRoom.grade)}
                          </strong>{' '}
                          방과 같은 입장 코드입니다.
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onEnterRoom(
                                matchedOwnRoom.roomId,
                                matchedOwnRoom.role === 'owner' ? 'dashboard' : 'input',
                              )
                            }
                            className="px-2.5 h-7 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold transition-colors cursor-pointer"
                          >
                            기존 방 입장
                          </button>
                          <button
                            type="button"
                            onClick={generateFreshPasscode}
                            className="px-2.5 h-7 rounded-lg bg-[var(--color-surface)] border border-amber-500/30 text-amber-900 dark:text-amber-100 hover:bg-amber-500/10 font-medium transition-colors cursor-pointer"
                          >
                            다른 입장 코드 생성
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor="create-max-students"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          최대정원
                        </label>
                        <div className="relative">
                          <input
                            id="create-max-students"
                            type="text"
                            inputMode="numeric"
                            value={maxStudentsText}
                            onChange={(e) =>
                              setMaxStudentsText(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))
                            }
                            onBlur={() =>
                              setMaxStudentsText(String(clampInt(maxStudentsText, 1, 45, 25)))
                            }
                            className={`${inputClass} pl-3 pr-8 font-mono-num`}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                            명
                          </span>
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="create-class-count"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          기존 학급 수
                        </label>
                        <div className="relative">
                          <input
                            id="create-class-count"
                            type="text"
                            inputMode="numeric"
                            value={classCountText}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
                              setClassCountText(raw);
                              const n = Number.parseInt(raw, 10);
                              if (Number.isFinite(n) && n >= 1 && n <= 12) {
                                setNextClassCountText(String(n));
                                syncTeachersCount(n);
                              }
                            }}
                            onBlur={() => {
                              const clamped = clampInt(classCountText, 1, 12, 4);
                              setClassCountText(String(clamped));
                              syncTeachersCount(clamped);
                            }}
                            className={`${inputClass} pl-3 pr-11 font-mono-num`}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                            학급
                          </span>
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="create-next-class-count"
                          className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5"
                        >
                          신학년도 학급 수
                        </label>
                        <div className="relative">
                          <input
                            id="create-next-class-count"
                            type="text"
                            inputMode="numeric"
                            value={nextClassCountText}
                            onChange={(e) =>
                              setNextClassCountText(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))
                            }
                            onBlur={() =>
                              setNextClassCountText(
                                String(clampInt(nextClassCountText, 1, 12, parsedClassCount)),
                              )
                            }
                            className={`${inputClass} pl-3 pr-11 font-mono-num`}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                            학급
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="px-3.5 py-3 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border)] flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--color-text-primary)]">
                          학생 성적(학업수준 상/중/하) 사용
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                          활성화하면 우리 반 자료 입력에 상/중/하 열이 열리고, 학년현황판 반별 그래프 및 자동 균등 편성 기준에 반영됩니다.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={createUseAcademicLevel}
                        aria-label="학생 성적(학업수준 상/중/하) 사용"
                        onClick={() => setCreateUseAcademicLevel((v) => !v)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer mt-0.5 ${
                          createUseAcademicLevel
                            ? 'bg-[var(--color-primary-solid)]'
                            : 'bg-zinc-300 dark:bg-zinc-600'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
                            createUseAcademicLevel ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                          담임교사 (선택)
                        </label>
                        <span className="text-2xs text-[var(--color-text-muted)] flex items-center gap-1 font-mono-num">
                          <Users className="w-3 h-3" />
                          {parsedClassCount}학급
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {Array.from({ length: parsedClassCount }, (_, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] focus-within:ring-2 focus-within:ring-[var(--color-primary)]/45 focus-within:border-[var(--color-primary)] transition-colors duration-150"
                          >
                            <span className="w-8 text-2xs font-mono-num text-[var(--color-text-muted)] whitespace-nowrap shrink-0">
                              {idx + 1}반
                            </span>
                            <input
                              type="text"
                              value={teachers[idx] || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTeachers((prev) => {
                                  const next = [...prev];
                                  next[idx] = val;
                                  return next;
                                });
                              }}
                              placeholder="성명"
                              className="w-full min-w-0 bg-transparent text-xs text-[var(--color-text-primary)] focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                          비상 편성안 (선택)
                        </label>
                        {initialPlans.length < 3 && (
                          <button
                            type="button"
                            onClick={handleAddInitialPlan}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs font-semibold text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] transition-colors duration-150 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            추가
                          </button>
                        )}
                      </div>

                      {initialPlans.length > 0 && (
                        <div className="mt-2 space-y-2">
                          {initialPlans.map((plan, idx) => (
                            <div key={plan.id} className="flex items-center gap-2">
                              <input
                                type="text"
                                maxLength={40}
                                value={plan.label}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setInitialPlans((prev) =>
                                    prev.map((item) =>
                                      item.id === plan.id
                                        ? { ...item, label: val, labelEdited: true }
                                        : item,
                                    ),
                                  );
                                }}
                                onBlur={() => {
                                  const cnt = clampInt(
                                    plan.nextClassCountText,
                                    1,
                                    12,
                                    parsedNextClassCount,
                                  );
                                  if (!plan.label.trim()) {
                                    setInitialPlans((prev) =>
                                      prev.map((item, i) =>
                                        item.id === plan.id
                                          ? {
                                              ...item,
                                              label: `${i + 1}안 (${cnt}학급)`,
                                              labelEdited: false,
                                            }
                                          : item,
                                      ),
                                    );
                                  }
                                }}
                                aria-label={`비상 편성안 ${idx + 1} 이름`}
                                placeholder={`${idx + 1}안`}
                                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/45 focus-visible:border-[var(--color-primary)] transition-colors duration-150"
                              />

                              <div className="relative w-[4.75rem] shrink-0">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={plan.nextClassCountText}
                                  onChange={(e) => {
                                    const raw = e.target.value
                                      .replace(/[^0-9]/g, '')
                                      .slice(0, 2);
                                    const parsed = Number.parseInt(raw, 10);
                                    setInitialPlans((prev) =>
                                      prev.map((item, i) => {
                                        if (item.id !== plan.id) return item;
                                        const nextLabel =
                                          !item.labelEdited &&
                                          Number.isFinite(parsed) &&
                                          parsed >= 1 &&
                                          parsed <= 12
                                            ? `${i + 1}안 (${parsed}학급)`
                                            : item.label;
                                        return {
                                          ...item,
                                          nextClassCountText: raw,
                                          label: nextLabel,
                                        };
                                      }),
                                    );
                                  }}
                                  onBlur={() => {
                                    const clamped = clampInt(
                                      plan.nextClassCountText,
                                      1,
                                      12,
                                      parsedNextClassCount,
                                    );
                                    setInitialPlans((prev) =>
                                      prev.map((item, i) =>
                                        item.id === plan.id
                                          ? {
                                              ...item,
                                              nextClassCountText: String(clamped),
                                              label: item.labelEdited
                                                ? item.label
                                                : `${i + 1}안 (${clamped}학급)`,
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  aria-label={`비상 편성안 ${idx + 1} 학급 수`}
                                  className="w-full h-9 pl-2.5 pr-8 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs font-mono-num text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/45 focus-visible:border-[var(--color-primary)] transition-colors duration-150"
                                />
                                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[var(--color-text-muted)] pointer-events-none">
                                  학급
                                </span>
                              </div>

                              <div className="relative w-16 shrink-0">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={plan.maxStudentsText}
                                  onChange={(e) => {
                                    const raw = e.target.value
                                      .replace(/[^0-9]/g, '')
                                      .slice(0, 2);
                                    setInitialPlans((prev) =>
                                      prev.map((item) =>
                                        item.id === plan.id
                                          ? { ...item, maxStudentsText: raw }
                                          : item,
                                      ),
                                    );
                                  }}
                                  onBlur={() => {
                                    const clamped = clampInt(
                                      plan.maxStudentsText,
                                      1,
                                      45,
                                      parsedMaxStudents,
                                    );
                                    setInitialPlans((prev) =>
                                      prev.map((item) =>
                                        item.id === plan.id
                                          ? { ...item, maxStudentsText: String(clamped) }
                                          : item,
                                      ),
                                    );
                                  }}
                                  aria-label={`비상 편성안 ${idx + 1} 최대정원`}
                                  className="w-full h-9 pl-2.5 pr-6 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs font-mono-num text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/45 focus-visible:border-[var(--color-primary)] transition-colors duration-150"
                                />
                                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[var(--color-text-muted)] pointer-events-none">
                                  명
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleRemoveInitialPlan(plan.id)}
                                title="비상 편성안 삭제"
                                aria-label={`비상 편성안 ${idx + 1} 삭제`}
                                className="w-8 h-9 inline-flex items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors duration-150 shrink-0 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || !createSchoolName.trim() || createPasscode.length !== 4}
                      className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors duration-150 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      {submitting
                        ? '학년 방 개설 중...'
                        : `${parsedCreateYear}학년도 ${getGradeLabel(createGrade)} 방 개설`}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={pendingRoomAction !== null}
        tone="danger"
        title={
          pendingRoomAction?.action === 'delete'
            ? '학년 방 영구 삭제'
            : '방 목록에서 숨기기'
        }
        description={
          pendingRoomAction
            ? pendingRoomAction.action === 'delete'
              ? `${pendingRoomAction.room.academicYear}학년도 ${getGradeLabel(pendingRoomAction.room.grade)} 방과 모든 반 학생 명부·배정 데이터가 서버에서 완전히 삭제되며 복구할 수 없습니다. 정말 영구 삭제할까요?`
              : `${pendingRoomAction.room.academicYear}학년도 ${getGradeLabel(pendingRoomAction.room.grade)} 방을 내 목록에서 숨길까요? (방 데이터는 유지됩니다)`
            : ''
        }
        confirmLabel={
          pendingRoomAction?.action === 'delete' ? '영구 삭제' : '숨기기'
        }
        onConfirm={() => void handleConfirmRoomAction()}
        onCancel={() => setPendingRoomAction(null)}
      />

      <OnboardingGuideModal
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        showDontShowAgain
      />
    </div>
  );
}
