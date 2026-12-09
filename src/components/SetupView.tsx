import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Database,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_CONSIDERATION_TAGS,
  SHEET_USAGE_GUIDELINES,
  getGradeLabel,
  type AssignmentPlan,
  type AssignmentPlanId,
  type ClassSheet,
  type GradeRoom,
} from '../types/classAssignment';
import { batchSaveAllClassSheets, updateRoomConfig } from '../lib/roomService';
import { generateSampleGradeSheets } from '../lib/assignmentEngine';
import { AssignmentPlanBar } from './AssignmentPlanBar';
import { ConfirmDialog } from './ConfirmDialog';

interface SetupViewProps {
  room: GradeRoom;
  sheets: ClassSheet[];
  user: User;
  plans: AssignmentPlan[];
  activePlanId: AssignmentPlanId;
  activePlan?: AssignmentPlan | null;
  deletingRoom?: boolean;
  onSelectPlan: (planId: AssignmentPlanId) => void;
  onRequestCreatePlan: () => void;
  onRequestEditPlan: (plan: AssignmentPlan) => void;
  onRequestDeletePlan: (plan: AssignmentPlan) => void;
  onNotify: (msg: string) => void;
  onGoToInput: () => void;
  onDeleteRoom: () => Promise<void>;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function SetupView({
  room,
  sheets,
  user,
  plans,
  activePlanId,
  activePlan = null,
  deletingRoom = false,
  onSelectPlan,
  onRequestCreatePlan,
  onRequestEditPlan,
  onRequestDeletePlan,
  onNotify,
  onGoToInput,
  onDeleteRoom,
}: SetupViewProps) {
  const isOwner = room.ownerId === user.uid && !user.isAnonymous;

  const [schoolNameText, setSchoolNameText] = useState(room.schoolName);
  const [maxStudentsText, setMaxStudentsText] = useState(String(room.maxStudentsPerClass));
  const [classCountText, setClassCountText] = useState(String(room.classCount));
  const [nextClassCountText, setNextClassCountText] = useState(String(room.nextClassCount));
  const [teachers, setTeachers] = useState<string[]>([...room.homeroomTeachers]);
  const [tags, setTags] = useState<string[]>([...room.considerationTags]);
  const [newTagInput, setNewTagInput] = useState('');

  const [isDirty, setIsDirty] = useState(false);
  const [hasRemoteUpdate, setHasRemoteUpdate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [copied, setCopied] = useState<'none' | 'link' | 'guide'>('none');
  const [confirmSeedOpen, setConfirmSeedOpen] = useState(false);
  const [confirmDeleteRoomOpen, setConfirmDeleteRoomOpen] = useState(false);

  const loadedRoomIdRef = useRef<string>(room.roomId);
  const roomSig = useMemo(
    () =>
      JSON.stringify({
        school: room.schoolName,
        max: room.maxStudentsPerClass,
        cc: room.classCount,
        ncc: room.nextClassCount,
        teachers: room.homeroomTeachers,
        tags: room.considerationTags,
      }),
    [room],
  );
  const loadedSigRef = useRef<string>(roomSig);

  const syncFromRoom = () => {
    setSchoolNameText(room.schoolName);
    setMaxStudentsText(String(room.maxStudentsPerClass));
    setClassCountText(String(room.classCount));
    setNextClassCountText(String(room.nextClassCount));
    setTeachers([...room.homeroomTeachers]);
    setTags([...room.considerationTags]);
    setIsDirty(false);
    setHasRemoteUpdate(false);
    loadedRoomIdRef.current = room.roomId;
    loadedSigRef.current = roomSig;
  };

  useEffect(() => {
    if (loadedRoomIdRef.current !== room.roomId) {
      syncFromRoom();
      return;
    }
    if (roomSig === loadedSigRef.current) return;
    if (isDirty) {
      setHasRemoteUpdate(true);
    } else {
      syncFromRoom();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.roomId, roomSig, isDirty]);

  const parsedClassCount = clampInt(classCountText, 1, 12, room.classCount);

  const syncTeachersLength = (count: number) => {
    setTeachers((prev) => {
      const next = [...prev];
      while (next.length < count) next.push('');
      return next.slice(0, count);
    });
  };

  const handleClassCountBlur = () => {
    const clamped = clampInt(classCountText, 1, 12, room.classCount);
    setClassCountText(String(clamped));
    syncTeachersLength(clamped);
  };

  const handleAddTag = () => {
    const cleaned = newTagInput.trim();
    if (!cleaned) return;
    if (tags.includes(cleaned)) {
      onNotify('이미 등록된 항목입니다.');
      return;
    }
    if (tags.length >= 30) {
      onNotify('최대 30개까지 등록할 수 있습니다.');
      return;
    }
    setTags([...tags, cleaned]);
    setNewTagInput('');
    setIsDirty(true);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    if (tags.length <= 1) {
      onNotify('최소 1개 이상의 항목이 필요합니다.');
      return;
    }
    setTags(tags.filter((t) => t !== tagToRemove));
    setIsDirty(true);
  };

  const isSchoolScopedRoom = room.roomId.includes('_s');

  const handleSave = async () => {
    const cleanedSchoolName =
      isOwner && !isSchoolScopedRoom
        ? schoolNameText.trim().slice(0, 60) || room.schoolName
        : room.schoolName;
    const maxStudents = clampInt(maxStudentsText, 1, 45, room.maxStudentsPerClass);
    const classCount = isOwner
      ? clampInt(classCountText, 1, 12, room.classCount)
      : room.classCount;
    const nextClassCount = clampInt(nextClassCountText, 1, 12, room.nextClassCount);

    setSchoolNameText(cleanedSchoolName);
    setMaxStudentsText(String(maxStudents));
    setClassCountText(String(classCount));
    setNextClassCountText(String(nextClassCount));

    const trimmedTeachers = Array.from({ length: classCount }, (_, idx) => teachers[idx] || '');

    setSaving(true);
    try {
      await updateRoomConfig(
        room,
        {
          schoolName: cleanedSchoolName,
          maxStudentsPerClass: maxStudents,
          classCount,
          nextClassCount,
          homeroomTeachers: trimmedTeachers,
          considerationTags: tags,
        },
        user,
        sheets,
      );
      if (isOwner) {
        try {
          localStorage.setItem('class_assign_last_school_name', cleanedSchoolName);
        } catch {
          // ignore
        }
      }
      setIsDirty(false);
      setHasRemoteUpdate(false);
      onNotify('학년 환경설정이 저장되었습니다.');
    } catch (err) {
      onNotify(
        err instanceof Error ? `저장 실패: ${err.message}` : '환경설정 저장에 실패했습니다.',
      );
    } finally {
      setSaving(false);
    }
  };

  const buildInviteUrl = () => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('year', String(room.academicYear));
    url.searchParams.set('grade', String(room.grade));
    if (room.schoolName) {
      url.searchParams.set('school', room.schoolName);
    }
    return url.toString();
  };

  const handleCopyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(buildInviteUrl());
      setCopied('link');
      onNotify('초대 링크가 복사되었습니다. (학년도·학년 자동 입력)');
      setTimeout(() => setCopied('none'), 2000);
    } catch {
      onNotify('링크 복사에 실패했습니다.');
    }
  };

  const handleCopyInvite = async () => {
    const inviteUrl = buildInviteUrl();
    const text = `[${room.schoolName} ${room.academicYear}학년도 ${getGradeLabel(room.grade)} 학급편성]\n초대 링크: ${inviteUrl}\n초등학교 이름: ${room.schoolName}\n학년도/학년: ${room.academicYear}학년도 ${getGradeLabel(room.grade)}\n입장 코드: ${room.passcode}\n(초등학교 이름·연도·학년·코드가 모두 일치해야 입장 가능)`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied('guide');
      onNotify('초대 링크와 입장 안내가 복사되었습니다.');
      setTimeout(() => setCopied('none'), 2000);
    } catch {
      onNotify('복사에 실패했습니다. 링크와 비밀번호를 직접 공유해 주세요.');
    }
  };

  const handleLoadSampleData = async () => {
    setConfirmSeedOpen(false);
    setSeeding(true);
    try {
      const sampleSheets = generateSampleGradeSheets(
        room.roomId,
        room.classCount,
        teachers,
        user.uid,
        user.displayName || user.email?.split('@')[0] || '선생님',
      );
      await batchSaveAllClassSheets(room.roomId, sampleSheets, user);
      onNotify(`${room.classCount}개 학급 샘플 명부를 입력했습니다.`);
      onGoToInput();
    } catch (err) {
      onNotify(
        err instanceof Error ? `샘플 데이터 입력 실패: ${err.message}` : '샘플 데이터 입력 실패',
      );
    } finally {
      setSeeding(false);
    }
  };

  const existingStudentCount = sheets.reduce((sum, sh) => sum + sh.students.length, 0);

  const formInputClass =
    'w-full h-10 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-sm text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0062CC]/45 focus-visible:border-[#0062CC] transition-colors duration-150';

  return (
    <div className="w-full max-w-none space-y-5">
      {/* Top Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)]">
            학년 환경설정
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)] mt-1">
            <span>변경 후 저장하면 모든 담임 화면에 반영됩니다.</span>
            {isDirty && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--color-warning)] font-semibold">미저장</span>
              </>
            )}
            {hasRemoteUpdate && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={syncFromRoom}
                  className="inline-flex items-center gap-1 text-[var(--color-primary)] font-semibold hover:underline cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  외부 변경됨 · 불러오기
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#0062CC] hover:bg-[#004FA6] disabled:opacity-50 text-white text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '저장 중...' : '환경설정 저장'}
          </button>
        </div>
      </div>

      {/* Room Passcode Sharing Strip */}
      <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-sm text-[var(--color-text-primary)]">
          <span className="font-semibold">{room.schoolName}</span>
          <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
          <span className="font-mono-num">{room.academicYear}학년도 {getGradeLabel(room.grade)}</span>
          <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
          <span>
            입장 코드{' '}
            <strong className="font-code text-base tracking-[0.2em] text-[var(--color-primary)] ml-1">
              {room.passcode}
            </strong>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyInviteLink()}
            className="h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[var(--color-primary-soft)] hover:opacity-90 text-xs font-semibold text-[var(--color-primary)] transition-opacity duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied === 'link' ? <Check className="w-3.5 h-3.5 text-[var(--color-success)]" /> : <Link2 className="w-3.5 h-3.5" />}
            {copied === 'link' ? '링크 복사됨' : '초대 링크 복사'}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied === 'guide' ? <Check className="w-3.5 h-3.5 text-[var(--color-success)]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied === 'guide' ? '안내 복사됨' : '안내 문구 복사'}
          </button>
        </div>
      </div>

      {/* Multi-Plan Bar (Create / Switch / Edit / Delete Emergency Plans) */}
      <AssignmentPlanBar
        plans={plans}
        activePlanId={activePlanId}
        defaultNextClassCount={room.nextClassCount}
        defaultMaxStudentsPerClass={room.maxStudentsPerClass}
        onSelectPlan={onSelectPlan}
        onRequestCreate={onRequestCreatePlan}
        onRequestEdit={onRequestEditPlan}
        onRequestDelete={onRequestDeletePlan}
      />

      {/* Active Emergency Plan Clarification */}
      {activePlan && (
        <div className="bg-[var(--color-primary-soft)] rounded-xl border border-[#0062CC]/25 px-4 py-2.5 text-xs text-[var(--color-text-primary)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-semibold text-[var(--color-primary)]">
            현재 비상안({activePlan.label}) 선택 중
          </span>
          <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
          <span className="text-[var(--color-text-secondary)]">
            아래 <strong>학급 기본 설정</strong>의 신학년도 반 수·최대정원은 <strong>기본안</strong> 기준이며, 비상안의 반 수({activePlan.nextClassCount}학급)·정원({activePlan.maxStudentsPerClass}명)은 위 <strong>편성안 설정</strong> 버튼에서 바로 수정할 수 있습니다.
          </span>
        </div>
      )}

      {/* Main Two-Column Settings Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Grade Environment & Homeroom Teachers */}
        <div className="lg:col-span-6 bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5 space-y-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border-subtle)]">
            <h2 className="text-base font-bold text-[var(--color-text-primary)]">
              학급 기본 설정
            </h2>
            {!isOwner && (
              <span className="text-2xs text-[var(--color-text-muted)]">
                학교명·기존 학급 수는 개설자만 변경
              </span>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                학교명
              </label>
              {isSchoolScopedRoom && (
                <span className="text-[11px] text-[var(--color-text-muted)]">
                  초대 방 입장 검증 기준 (개설 시 고정)
                </span>
              )}
            </div>
            <input
              type="text"
              maxLength={60}
              disabled={!isOwner || isSchoolScopedRoom}
              value={schoolNameText}
              onChange={(e) => {
                setSchoolNameText(e.target.value);
                setIsDirty(true);
              }}
              onBlur={() => {
                if (!schoolNameText.trim()) setSchoolNameText(room.schoolName);
              }}
              placeholder="예: 한국초등학교"
              className={`${formInputClass} px-3 disabled:opacity-60`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
                학급당 최대정원
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={maxStudentsText}
                  onChange={(e) => {
                    setMaxStudentsText(e.target.value.replace(/[^0-9]/g, '').slice(0, 2));
                    setIsDirty(true);
                  }}
                  onBlur={() =>
                    setMaxStudentsText(
                      String(clampInt(maxStudentsText, 1, 45, room.maxStudentsPerClass)),
                    )
                  }
                  className={`${formInputClass} pl-3 pr-8 font-mono-num`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                  명
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
                기존 학급 수
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={!isOwner}
                  value={classCountText}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
                    setClassCountText(raw);
                    const n = Number.parseInt(raw, 10);
                    if (Number.isFinite(n) && n >= 1 && n <= 12) {
                      syncTeachersLength(n);
                    }
                    setIsDirty(true);
                  }}
                  onBlur={handleClassCountBlur}
                  className={`${formInputClass} pl-3 pr-8 font-mono-num disabled:opacity-60`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                  반
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
                신학년도 반 수
              </label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={nextClassCountText}
                  onChange={(e) => {
                    setNextClassCountText(e.target.value.replace(/[^0-9]/g, '').slice(0, 2));
                    setIsDirty(true);
                  }}
                  onBlur={() =>
                    setNextClassCountText(
                      String(clampInt(nextClassCountText, 1, 12, room.nextClassCount)),
                    )
                  }
                  className={`${formInputClass} pl-3 pr-8 font-mono-num`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--color-text-muted)]">
                  반
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                기존 반별 담임교사
              </label>
              <span className="text-xs text-[var(--color-text-muted)] font-mono-num">
                1반 ~ {parsedClassCount}반
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {Array.from({ length: parsedClassCount }, (_, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-16 whitespace-nowrap text-xs font-mono-num font-medium text-[var(--color-text-muted)] shrink-0">
                    {idx + 1}반 담임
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
                      setIsDirty(true);
                    }}
                    placeholder="성명"
                    className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-sm text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0062CC]/45 focus-visible:border-[#0062CC] transition-colors duration-150"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Customizable Consideration Tags */}
        <div className="lg:col-span-6 bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border-subtle)] mb-4">
              <h2 className="text-base font-bold text-[var(--color-text-primary)]">
                배정참고사항 항목 ({tags.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setTags([...DEFAULT_CONSIDERATION_TAGS]);
                  setIsDirty(true);
                }}
                className="inline-flex items-center gap-1 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                기본값 복원
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
              {tags.map((tag) => (
                <div
                  key={tag}
                  className="h-9 flex items-center justify-between gap-2 pl-3 pr-2 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-text-primary)] min-w-0"
                >
                  <span className="truncate" title={tag}>{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="p-1 rounded hover:bg-black/[0.08] dark:hover:bg-white/[0.1] text-[var(--color-text-muted)] hover:text-red-600 dark:hover:text-red-400 transition-colors duration-150 cursor-pointer shrink-0"
                    aria-label={`${tag} 삭제`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-3 border-t border-[var(--color-border-subtle)]">
            <input
              type="text"
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTag();
                }
              }}
              placeholder="새 항목 입력 (예: 알레르기, 통학버스)"
              className="flex-1 h-9 px-3 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0062CC]/45 focus-visible:border-[#0062CC] transition-colors duration-150"
            />
            <button
              type="button"
              onClick={handleAddTag}
              className="h-9 inline-flex items-center gap-1 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-xs font-semibold text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--color-primary)]" />
              추가
            </button>
          </div>
        </div>
      </div>

      {/* Compact Usage Steps */}
      <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {SHEET_USAGE_GUIDELINES.map((item) => (
            <div key={item.step} className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono-num font-semibold text-[var(--color-primary)]">
                  {item.step}.
                </span>
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                  {item.title}
                </h3>
              </div>
              <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Owner-Only Testing / Sample Data Utility Strip */}
      {isOwner && (
        <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--color-text-primary)]">
              테스트용 샘플 명부 입력 (개설자 전용)
            </div>
            <p className="text-2xs text-[var(--color-text-muted)] mt-0.5">
              시스템 사전 점검용 가상 학생 데이터를 {room.classCount}개 학급에 일괄 생성합니다. 기존 입력 데이터는 덮어씌워집니다.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => setConfirmSeedOpen(true)}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-50 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            {seeding ? '입력 중...' : '샘플 명부 채우기'}
          </button>
        </div>
      )}

      {/* Owner-Only Danger Zone: Permanent Room Deletion */}
      {isOwner && (
        <div className="bg-[var(--color-surface)] rounded-xl border border-red-500/30 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--color-danger)]">
              학년 방 영구 삭제 (개설자 전용)
            </div>
            <p className="text-2xs text-[var(--color-text-muted)] mt-0.5">
              {room.academicYear}학년도 {getGradeLabel(room.grade)} 방과 모든 반 학생 명부·배정 결과를 서버에서 완전히 삭제합니다. 삭제 후에는 복구할 수 없으며, 모든 참여자의 접근이 즉시 종료됩니다.
            </p>
          </div>
          <button
            type="button"
            disabled={deletingRoom || saving || seeding}
            onClick={() => setConfirmDeleteRoomOpen(true)}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {deletingRoom ? '삭제 중...' : '방 영구 삭제'}
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmSeedOpen}
        tone={existingStudentCount > 0 ? 'danger' : 'primary'}
        title="샘플 학생 명부 채우기"
        description={
          existingStudentCount > 0
            ? `현재 입력된 학생 ${existingStudentCount}명의 데이터가 모두 덮어씌워집니다. 계속할까요?`
            : `${room.classCount}개 학급에 테스트용 샘플 학생 명부를 채울까요?`
        }
        confirmLabel="채우기"
        onConfirm={() => void handleLoadSampleData()}
        onCancel={() => setConfirmSeedOpen(false)}
      />

      <ConfirmDialog
        open={confirmDeleteRoomOpen}
        tone="danger"
        title="학년 방 영구 삭제"
        description={`${room.academicYear}학년도 ${getGradeLabel(room.grade)} 방과 입력된 학생 ${existingStudentCount}명의 모든 자료가 서버에서 영구 삭제되며 복구할 수 없습니다. 정말 삭제할까요?`}
        confirmLabel="영구 삭제"
        onConfirm={() => {
          setConfirmDeleteRoomOpen(false);
          void onDeleteRoom();
        }}
        onCancel={() => setConfirmDeleteRoomOpen(false)}
      />
    </div>
  );
}
