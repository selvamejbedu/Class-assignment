import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  ListOrdered,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  getGradeLabel,
  getNewClassLabel,
  getNewClassRangeLabel,
  getStudentRosterFields,
  hasTransferNote,
  isTransferStudent,
  isTransferTag,
  type AcademicLevel,
  type AssignmentPlan,
  type AssignmentPlanId,
  type ClassSheet,
  type ClassStatus,
  type GradeAnalysis,
  type GradeRoom,
  type StudentRecord,
} from '../types/classAssignment';
import {
  autoAssignSingleClass,
  cleanCellText,
  matchesSeparationTarget,
  parsePastedStudents,
  parseUploadedExcelFile,
} from '../lib/assignmentEngine';
import { batchSaveAllClassSheets, saveClassSheet } from '../lib/roomService';
import { ConfirmDialog } from './ConfirmDialog';
import { GenderBadge } from './GenderBadge';

interface ClassInputViewProps {
  room: GradeRoom;
  sheets: ClassSheet[];
  analysis: GradeAnalysis;
  selectedClass: number;
  onSelectClass: (classNumber: number) => void;
  user: User;
  plans: AssignmentPlan[];
  activePlanId: AssignmentPlanId;
  activePlan: AssignmentPlan | null;
  onSelectPlan: (planId: AssignmentPlanId) => void;
  onRequestCreatePlan?: () => void;
  onRequestEditPlan?: (plan: AssignmentPlan) => void;
  onRequestDeletePlan?: (plan: AssignmentPlan) => void;
  onSavePlanAssignments: (
    plan: AssignmentPlan,
    nextAssignments: Record<string, number>,
  ) => Promise<void>;
  onNotify: (msg: string) => void;
  onGoToDashboard: (targetSubTab?: 'board' | 'originTable') => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const STATUS_LABEL: Record<ClassStatus, string> = {
  not_started: '미입력',
  in_progress: '명부 저장',
  completed: '최종 완료',
};

const MAX_CLASS_STUDENTS = 45;

function hydrateStudent(s: StudentRecord): StudentRecord {
  const f = getStudentRosterFields(s);
  return {
    ...s,
    addressApt: f.addressApt,
    addressDetail: f.addressDetail,
    cohabitingStudent: f.cohabitingStudent,
    guardian1: f.guardian1,
    guardian1Phone: f.guardian1Phone,
    guardian2: f.guardian2,
    guardian2Phone: f.guardian2Phone,
    parentPhone: f.guardian1Phone || f.guardian2Phone,
    address: [f.addressApt, f.addressDetail].filter(Boolean).join(' '),
    togetherTargets: Array.isArray(s.togetherTargets) ? s.togetherTargets : [],
    isTransferredOut: isTransferStudent(s),
  };
}

const MAX_SEPARATION_TARGETS = 10;

function formatSeparationToken(student: StudentRecord): string {
  return `${student.currentClass}-${student.studentNumber} ${student.name.trim()}`;
}

function parseSeparationText(raw: string): string[] {
  return raw
    .split(/[,/]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function buildSheetSignature(sheet: ClassSheet | undefined, fallbackTeacher: string): string {
  if (!sheet) return '';
  return JSON.stringify({
    updatedAt: sheet.updatedAt,
    status: sheet.status,
    teacher: sheet.teacherName || fallbackTeacher,
    count: sheet.students.length,
    students: sheet.students,
  });
}

export function ClassInputView({
  room,
  sheets,
  analysis,
  selectedClass,
  onSelectClass,
  user,
  plans,
  activePlanId,
  activePlan,
  onSelectPlan,
  onSavePlanAssignments,
  onNotify,
  onGoToDashboard,
  onDirtyChange,
}: ClassInputViewProps) {
  const activeSheet = useMemo(
    () => sheets.find((s) => s.classNumber === selectedClass),
    [sheets, selectedClass],
  );

  const isAcademicEnabled = Boolean(room.useAcademicLevel);
  const effectiveNextClassCount = activePlan?.nextClassCount ?? room.nextClassCount;
  const effectiveMaxStudentsPerClass =
    activePlan?.maxStudentsPerClass ?? room.maxStudentsPerClass;

  const [draftStudents, setDraftStudents] = useState<StudentRecord[]>([]);
  const [draftTeacher, setDraftTeacher] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [planDraftAssignments, setPlanDraftAssignments] = useState<Record<string, number>>({});
  const [partnerDraftAssignments, setPartnerDraftAssignments] = useState<Record<string, number>>({});
  const [isPlanDirty, setIsPlanDirty] = useState(false);
  const [hasRemoteUpdate, setHasRemoteUpdate] = useState(false);
  const [saving, setSaving] = useState(false);

  const hasPartnerUpdates = Object.keys(partnerDraftAssignments).length > 0;
  const effectiveIsDirty = isDirty || hasPartnerUpdates || (Boolean(activePlan) && isPlanDirty);

  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyChangeRef.current?.(effectiveIsDirty);
  }, [effectiveIsDirty]);

  useEffect(() => {
    return () => {
      onDirtyChangeRef.current?.(false);
    };
  }, []);

  // Raw draft text map so clearing digits doesn't fight the cursor
  const [numTextById, setNumTextById] = useState<Record<string, string>>({});
  const [highlightedEmptyIds, setHighlightedEmptyIds] = useState<Set<string>>(new Set());

  const [assignmentFilterClass, setAssignmentFilterClass] = useState<number | 'all' | 'unassigned'>('all');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // Modals & confirmations
  const [editingTagStudentId, setEditingTagStudentId] = useState<string | null>(null);
  const [editingRelation, setEditingRelation] = useState<{
    studentId: string;
    kind: 'separation' | 'together';
  } | null>(null);
  const [sepPickerClassTab, setSepPickerClassTab] = useState<number>(selectedClass);
  const [sepPickerSearch, setSepPickerSearch] = useState('');
  const [sepManualInput, setSepManualInput] = useState('');
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteMode, setPasteMode] = useState<'append' | 'replace'>('replace');

  const [pendingClassSwitch, setPendingClassSwitch] = useState<number | null>(null);
  const [pendingDeleteStudent, setPendingDeleteStudent] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [pendingSaveStatus, setPendingSaveStatus] = useState<ClassStatus | null>(null);
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);
  const [confirmNavOpen, setConfirmNavOpen] = useState(false);
  const [rememberNavPref, setRememberNavPref] = useState(false);
  const [pendingExcelImport, setPendingExcelImport] = useState<{
    fileName: string;
    students: StudentRecord[];
  } | null>(null);
  const [confirmResetClassOpen, setConfirmResetClassOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const loadedClassKeyRef = useRef<string>('');
  const loadedSigRef = useRef<string>('');
  const loadedPlanKeyRef = useRef<string>('');
  const loadedPlanSigRef = useRef<string>('');

  const fallbackTeacher = room.homeroomTeachers[selectedClass - 1] || '';
  const remoteSig = useMemo(
    () => buildSheetSignature(activeSheet, fallbackTeacher),
    [activeSheet, fallbackTeacher],
  );

  const activePlanSig = useMemo(() => {
    if (!activePlan) return '';
    return JSON.stringify({
      planId: activePlan.planId,
      ncc: activePlan.nextClassCount,
      max: activePlan.maxStudentsPerClass,
      assignments: activePlan.assignments,
    });
  }, [activePlan]);

  const syncPlanFromActive = (studentsSource: StudentRecord[], plan: AssignmentPlan | null) => {
    setPartnerDraftAssignments({});
    if (!plan) {
      setPlanDraftAssignments({});
      setIsPlanDirty(false);
      loadedPlanKeyRef.current = `${room.roomId}:${selectedClass}:default`;
      loadedPlanSigRef.current = '';
      return;
    }
    const nextMap: Record<string, number> = {};
    for (const s of studentsSource) {
      const cls = plan.assignments[s.id] ?? 0;
      if (cls >= 1 && cls <= plan.nextClassCount) {
        nextMap[s.id] = cls;
      }
    }
    setPlanDraftAssignments(nextMap);
    setIsPlanDirty(false);
    loadedPlanKeyRef.current = `${room.roomId}:${selectedClass}:${plan.planId}`;
    loadedPlanSigRef.current = activePlanSig;
  };

  const syncFromActiveSheet = () => {
    if (!activeSheet) return;
    setDraftStudents(activeSheet.students.map(hydrateStudent));
    setDraftTeacher(activeSheet.teacherName || fallbackTeacher);
    setNumTextById({});
    setHighlightedEmptyIds(new Set());
    setIsDirty(false);
    setPartnerDraftAssignments({});
    setHasRemoteUpdate(false);
    setEditingTagStudentId(null);
    setEditingRelation(null);
    setConfirmResetClassOpen(false);
    setConfirmCompleteOpen(false);
    setMoreMenuOpen(false);
    setAssignmentFilterClass('all');
    loadedClassKeyRef.current = `${room.roomId}:${selectedClass}`;
    loadedSigRef.current = remoteSig;
    syncPlanFromActive(activeSheet.students, activePlan);
  };

  useEffect(() => {
    if (!activeSheet) return;
    const classKey = `${room.roomId}:${selectedClass}`;
    if (loadedClassKeyRef.current !== classKey) {
      syncFromActiveSheet();
      return;
    }
    if (remoteSig === loadedSigRef.current) return;

    if (isDirty) {
      setHasRemoteUpdate(true);
    } else {
      syncFromActiveSheet();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet, room.roomId, selectedClass, remoteSig, isDirty]);

  useEffect(() => {
    const targetPlanKey = `${room.roomId}:${selectedClass}:${activePlan?.planId ?? 'default'}`;
    if (loadedPlanKeyRef.current !== targetPlanKey) {
      const prevParts = loadedPlanKeyRef.current.split(':');
      const sameRoomAndClass =
        prevParts.length >= 3 &&
        prevParts[0] === room.roomId &&
        prevParts[1] === String(selectedClass);
      if (sameRoomAndClass && isPlanDirty) {
        onNotify('다른 편성안으로 전환되어 저장되지 않은 배정반 변경사항이 초기화되었습니다.');
      }
      syncPlanFromActive(draftStudents.length > 0 ? draftStudents : activeSheet?.students ?? [], activePlan);
      return;
    }
    if (activePlanSig === loadedPlanSigRef.current) return;
    if (!isPlanDirty) {
      syncPlanFromActive(draftStudents, activePlan);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.roomId, selectedClass, activePlan, activePlanSig, activeSheet, isPlanDirty]);

  // Close open modals with Escape key
  useEffect(() => {
    if (!editingTagStudentId && !editingRelation && !pasteModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingRelation) setEditingRelation(null);
        else if (editingTagStudentId) setEditingTagStudentId(null);
        else if (pasteModalOpen) setPasteModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingTagStudentId, editingRelation, pasteModalOpen]);

  // Close overflow menu on outside click or Escape
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  const pastePreview = useMemo(() => {
    if (!pasteText.trim()) {
      return { students: [], cleanedLineBreaks: 0, hasGenderColumn: false };
    }
    return parsePastedStudents(
      pasteText,
      selectedClass,
      room.considerationTags,
      pasteMode === 'append' ? draftStudents.length + 1 : 1,
    );
  }, [pasteText, selectedClass, room.considerationTags, pasteMode, draftStudents.length]);

  const pasteOverflowCount = useMemo(() => {
    const totalAfter =
      pasteMode === 'replace'
        ? pastePreview.students.length
        : draftStudents.length + pastePreview.students.length;
    return Math.max(0, totalAfter - MAX_CLASS_STUDENTS);
  }, [pasteMode, pastePreview.students.length, draftStudents.length]);

  const handleRequestClassTab = (targetClass: number) => {
    if (targetClass === selectedClass) return;
    if (effectiveIsDirty) {
      setPendingClassSwitch(targetClass);
      return;
    }
    onSelectClass(targetClass);
  };

  const handleAddStudent = () => {
    if (draftStudents.length >= MAX_CLASS_STUDENTS) {
      onNotify(`학급당 최대 인원(${MAX_CLASS_STUDENTS}명)에 도달했습니다.`);
      return;
    }
    const nextNum =
      draftStudents.length > 0
        ? Math.max(...draftStudents.map((s) => s.studentNumber)) + 1
        : 1;
    const newStudent: StudentRecord = {
      id: `c${selectedClass}_n${nextNum}_${Date.now()}`,
      studentNumber: nextNum,
      currentClass: selectedClass,
      name: '',
      gender: '남',
      assignedClass: 0,
      addressApt: '',
      addressDetail: '',
      cohabitingStudent: '',
      guardian1: '',
      guardian1Phone: '',
      guardian2: '',
      guardian2Phone: '',
      considerations: [],
      separationTargets: [],
      togetherTargets: [],
      parentPhone: '',
      address: '',
      note: '',
      isTransferredOut: false,
      isOutOfQuota: false,
      academicLevel: '',
    };
    setDraftStudents([...draftStudents, newStudent]);
    setIsDirty(true);
  };

  const updateStudent = (id: string, patch: Partial<StudentRecord>) => {
    setDraftStudents((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const next = { ...s, ...patch };
        const apt = (next.addressApt ?? '').trim();
        const detail = (next.addressDetail ?? '').trim();
        next.address = [apt, detail].filter(Boolean).join(' ');
        next.parentPhone = (next.guardian1Phone ?? '').trim() || (next.guardian2Phone ?? '').trim();
        if (patch.note !== undefined) {
          const prevHadTransferNote = hasTransferNote(s.note);
          const nextHasTransferNote = hasTransferNote(next.note);
          if (nextHasTransferNote) {
            next.isTransferredOut = true;
          } else if (prevHadTransferNote) {
            next.isTransferredOut = next.considerations.some(isTransferTag);
          }
        }
        return next;
      }),
    );
    if (patch.name !== undefined && patch.name.trim().length > 0) {
      setHighlightedEmptyIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
    setIsDirty(true);
  };

  const commitStudentNumber = (student: StudentRecord) => {
    const raw = numTextById[student.id];
    if (raw === undefined) return;
    const parsed = Number.parseInt(raw, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.min(99, Math.max(1, parsed))
      : student.studentNumber || 1;
    updateStudent(student.id, { studentNumber: clamped });
    setNumTextById((prev) => {
      const next = { ...prev };
      delete next[student.id];
      return next;
    });
  };

  const buildNormalizedDrafts = (): StudentRecord[] => {
    return draftStudents.map((s) => {
      let studentNumber = s.studentNumber;
      if (numTextById[s.id] !== undefined) {
        const parsed = Number.parseInt(numTextById[s.id], 10);
        if (Number.isFinite(parsed)) {
          studentNumber = Math.min(99, Math.max(1, parsed));
        }
      }
      return {
        ...s,
        studentNumber,
      };
    });
  };

  const openRelationPicker = (studentId: string, kind: 'separation' | 'together') => {
    setEditingRelation({ studentId, kind });
    setSepPickerClassTab(selectedClass);
    setSepPickerSearch('');
    setSepManualInput('');
  };

  const toggleRelationStudent = (
    sourceId: string,
    candidate: StudentRecord,
    kind: 'separation' | 'together',
  ) => {
    if (sourceId === candidate.id) return;
    const targetField = kind === 'separation' ? 'separationTargets' : 'togetherTargets';
    const oppositeField = kind === 'separation' ? 'togetherTargets' : 'separationTargets';
    const label = kind === 'separation' ? '분리요청' : '함께배정';
    const oppositeLabel = kind === 'separation' ? '함께배정' : '분리요청';
    let limitReached = false;
    let conflictOpposite = false;

    setDraftStudents((prev) =>
      prev.map((s) => {
        if (s.id !== sourceId) return s;
        const currentTargets = s[targetField] ?? [];
        const oppositeTargets = s[oppositeField] ?? [];
        const alreadyMatches = currentTargets.some((t) =>
          matchesSeparationTarget(candidate, t, allGradePickerStudents),
        );
        if (alreadyMatches) {
          return {
            ...s,
            [targetField]: currentTargets.filter(
              (t) => !matchesSeparationTarget(candidate, t, allGradePickerStudents),
            ),
          };
        }
        if (oppositeTargets.some((t) => matchesSeparationTarget(candidate, t, allGradePickerStudents))) {
          conflictOpposite = true;
          return s;
        }
        if (currentTargets.length >= MAX_SEPARATION_TARGETS) {
          limitReached = true;
          return s;
        }
        const token = formatSeparationToken(candidate);
        return {
          ...s,
          [targetField]: [...currentTargets, token],
        };
      }),
    );
    if (conflictOpposite) {
      onNotify(`${candidate.name} 학생은 이미 ${oppositeLabel} 대상으로 지정되어 있습니다.`);
    } else if (limitReached) {
      onNotify(`${label} 학생은 최대 ${MAX_SEPARATION_TARGETS}명까지 지정할 수 있습니다.`);
    } else {
      setIsDirty(true);
    }
  };

  const removeRelationTarget = (
    sourceId: string,
    targetToRemove: string,
    kind: 'separation' | 'together',
  ) => {
    const targetField = kind === 'separation' ? 'separationTargets' : 'togetherTargets';
    setDraftStudents((prev) =>
      prev.map((s) =>
        s.id === sourceId
          ? {
              ...s,
              [targetField]: (s[targetField] ?? []).filter((t) => t !== targetToRemove),
            }
          : s,
      ),
    );
    setIsDirty(true);
  };

  const clearRelationTargets = (sourceId: string, kind: 'separation' | 'together') => {
    const targetField = kind === 'separation' ? 'separationTargets' : 'togetherTargets';
    setDraftStudents((prev) =>
      prev.map((s) => (s.id === sourceId ? { ...s, [targetField]: [] } : s)),
    );
    setIsDirty(true);
  };

  const addManualRelationTargets = (sourceId: string, kind: 'separation' | 'together') => {
    const tokens = parseSeparationText(sepManualInput);
    if (tokens.length === 0) return;
    const targetField = kind === 'separation' ? 'separationTargets' : 'togetherTargets';
    const label = kind === 'separation' ? '분리요청' : '함께배정';
    let limitReached = false;
    setDraftStudents((prev) =>
      prev.map((s) => {
        if (s.id !== sourceId) return s;
        const next = [...(s[targetField] ?? [])];
        for (const token of tokens) {
          if (next.includes(token)) continue;
          if (next.length >= MAX_SEPARATION_TARGETS) {
            limitReached = true;
            break;
          }
          next.push(token);
        }
        return { ...s, [targetField]: next };
      }),
    );
    setSepManualInput('');
    setIsDirty(true);
    if (limitReached) {
      onNotify(`${label} 학생은 최대 ${MAX_SEPARATION_TARGETS}명까지 지정할 수 있습니다.`);
    }
  };

  const toggleStudentTag = (id: string, tag: string) => {
    setDraftStudents((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const exists = s.considerations.includes(tag);
        const nextTags = exists
          ? s.considerations.filter((t) => t !== tag)
          : [...s.considerations, tag];
        const nextHasTransferTag = nextTags.some(isTransferTag);
        const nextHasTransferNote = hasTransferNote(s.note);
        const nextIsTransferredOut =
          exists && isTransferTag(tag)
            ? nextHasTransferTag || nextHasTransferNote
            : Boolean(s.isTransferredOut || nextHasTransferTag || nextHasTransferNote);
        return {
          ...s,
          considerations: nextTags,
          isTransferredOut: nextIsTransferredOut,
          isOutOfQuota: nextTags.includes('정원외관리'),
        };
      }),
    );
    setIsDirty(true);
  };

  const confirmRemoveStudent = () => {
    if (!pendingDeleteStudent) return;
    const targetId = pendingDeleteStudent.id;
    setDraftStudents((prev) => prev.filter((s) => s.id !== targetId));
    setNumTextById((prev) => {
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
    if (editingRelation?.studentId === targetId) setEditingRelation(null);
    if (editingTagStudentId === targetId) setEditingTagStudentId(null);
    setIsDirty(true);
    setPendingDeleteStudent(null);
  };

  const handleResetClassStudents = async () => {
    setConfirmResetClassOpen(false);
    if (!activeSheet) {
      setDraftStudents([]);
      setPlanDraftAssignments({});
      setPartnerDraftAssignments({});
      setNumTextById({});
      setHighlightedEmptyIds(new Set());
      setEditingTagStudentId(null);
      setEditingRelation(null);
      setIsDirty(true);
      setIsPlanDirty(false);
      onNotify(`${selectedClass}반 학생 명부를 초기화했습니다.`);
      return;
    }

    const removedIds = new Set(activeSheet.students.map((s) => s.id));
    setSaving(true);
    try {
      await saveClassSheet(
        room.roomId,
        {
          ...activeSheet,
          teacherName: draftTeacher.trim(),
          status: 'not_started',
          students: [],
        },
        user,
      );
      if (removedIds.size > 0 && plans.length > 0) {
        for (const p of plans) {
          const hasRemoved = Object.keys(p.assignments).some((id) => removedIds.has(id));
          if (hasRemoved) {
            const nextAssignments: Record<string, number> = {};
            for (const [id, cls] of Object.entries(p.assignments)) {
              if (!removedIds.has(id)) nextAssignments[id] = cls;
            }
            await onSavePlanAssignments(p, nextAssignments);
          }
        }
      }
      setDraftStudents([]);
      setPlanDraftAssignments({});
      setPartnerDraftAssignments({});
      setNumTextById({});
      setHighlightedEmptyIds(new Set());
      setEditingTagStudentId(null);
      setEditingRelation(null);
      setIsDirty(false);
      setIsPlanDirty(false);
      setHasRemoteUpdate(false);
      onNotify(`${selectedClass}반 학생 명부를 초기화했습니다.`);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? `${selectedClass}반 초기화 실패: ${err.message}`
          : `${selectedClass}반 초기화에 실패했습니다.`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAutoCleanup = () => {
    const normalized = buildNormalizedDrafts();
    const renumEntries = normalized.map((s, idx) => ({
      oldNum: s.studentNumber,
      newNum: idx + 1,
      cleanName: cleanCellText(s.name),
    }));
    const remapLocalTargets = (targets: string[]): string[] =>
      targets.map((raw) => {
        const t = raw.trim();
        const dashMatch = t.match(/^(\d+)-(\d+)\s+(.+)$/);
        if (dashMatch && Number(dashMatch[1]) === selectedClass) {
          const oldNum = Number(dashMatch[2]);
          const targetName = cleanCellText(dashMatch[3]);
          const exactMatch = renumEntries.find(
            (m) => m.oldNum === oldNum && m.cleanName === targetName,
          );
          const sameNameMatches = renumEntries.filter((m) => m.cleanName === targetName);
          const resolved = exactMatch ?? (sameNameMatches.length === 1 ? sameNameMatches[0] : undefined);
          return resolved
            ? `${selectedClass}-${resolved.newNum} ${resolved.cleanName}`
            : t;
        }
        const korMatch = t.match(/^(\d+)반\s+(\d+)번\s+(.+)$/);
        if (korMatch && Number(korMatch[1]) === selectedClass) {
          const oldNum = Number(korMatch[2]);
          const targetName = cleanCellText(korMatch[3]);
          const exactMatch = renumEntries.find(
            (m) => m.oldNum === oldNum && m.cleanName === targetName,
          );
          const sameNameMatches = renumEntries.filter((m) => m.cleanName === targetName);
          const resolved = exactMatch ?? (sameNameMatches.length === 1 ? sameNameMatches[0] : undefined);
          return resolved
            ? `${selectedClass}반 ${resolved.newNum}번 ${resolved.cleanName}`
            : t;
        }
        return t;
      });

    let cleanedCount = 0;
    const next = normalized.map((s, idx) => {
      const cleanName = cleanCellText(s.name);
      const cleanApt = cleanCellText(s.addressApt ?? '');
      const cleanDetail = cleanCellText(s.addressDetail ?? '');
      const cleanCohab = cleanCellText(s.cohabitingStudent ?? '');
      const cleanG1 = cleanCellText(s.guardian1 ?? '');
      const cleanG1Phone = cleanCellText(s.guardian1Phone ?? '');
      const cleanG2 = cleanCellText(s.guardian2 ?? '');
      const cleanG2Phone = cleanCellText(s.guardian2Phone ?? '');
      const cleanNote = cleanCellText(s.note);

      if (
        cleanName !== s.name ||
        cleanApt !== (s.addressApt ?? '') ||
        cleanDetail !== (s.addressDetail ?? '') ||
        cleanCohab !== (s.cohabitingStudent ?? '') ||
        cleanG1 !== (s.guardian1 ?? '') ||
        cleanG1Phone !== (s.guardian1Phone ?? '') ||
        cleanG2 !== (s.guardian2 ?? '') ||
        cleanG2Phone !== (s.guardian2Phone ?? '') ||
        cleanNote !== s.note
      ) {
        cleanedCount++;
      }

      return {
        ...s,
        studentNumber: idx + 1,
        name: cleanName,
        addressApt: cleanApt,
        addressDetail: cleanDetail,
        cohabitingStudent: cleanCohab,
        guardian1: cleanG1,
        guardian1Phone: cleanG1Phone,
        guardian2: cleanG2,
        guardian2Phone: cleanG2Phone,
        parentPhone: cleanG1Phone || cleanG2Phone,
        address: [cleanApt, cleanDetail].filter(Boolean).join(' '),
        note: cleanNote,
        separationTargets: remapLocalTargets(s.separationTargets),
        togetherTargets: remapLocalTargets(s.togetherTargets ?? []),
      };
    });
    setDraftStudents(next);
    setNumTextById({});
    setIsDirty(true);
    onNotify(
      cleanedCount > 0
        ? `번호 재정렬 및 ${cleanedCount}건의 줄바꿈·공백을 정리했습니다.`
        : '학생 번호(1번~)를 순서대로 정리했습니다.',
    );
  };

  const handleLocalAssignStudent = (studentId: string, targetNewClass: number) => {
    // Collect transitive 함께배정 partners inside current draftStudents
    const normalized = draftStudents.map((s) => ({ ...s, currentClass: selectedClass }));
    const byId = new Map(normalized.map((s) => [s.id, s]));
    const adj = new Map<string, Set<string>>();
    normalized.forEach((s) => adj.set(s.id, new Set()));

    for (const s of normalized) {
      for (const t of s.togetherTargets ?? []) {
        const match = normalized.find((o) => o.id !== s.id && matchesSeparationTarget(o, t, normalized));
        if (match) {
          adj.get(s.id)?.add(match.id);
          adj.get(match.id)?.add(s.id);
        }
      }
      for (const p of analysis.togetherPartnersByStudentId[s.id] ?? []) {
        if (byId.has(p.id)) {
          adj.get(s.id)?.add(p.id);
          adj.get(p.id)?.add(s.id);
        }
      }
    }

    const groupIds = new Set<string>([studentId]);
    const queue = [studentId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const nxt of adj.get(curr) ?? []) {
        if (!groupIds.has(nxt)) {
          groupIds.add(nxt);
          queue.push(nxt);
        }
      }
    }

    if (activePlan) {
      setPlanDraftAssignments((prev) => {
        const next = { ...prev };
        groupIds.forEach((id) => {
          if (targetNewClass >= 1 && targetNewClass <= effectiveNextClassCount) {
            next[id] = targetNewClass;
          } else {
            delete next[id];
          }
        });
        return next;
      });
      setIsPlanDirty(true);
    } else {
      setDraftStudents((prev) =>
        prev.map((s) => (groupIds.has(s.id) ? { ...s, assignedClass: targetNewClass } : s)),
      );
      setIsDirty(true);
    }

    if (groupIds.size > 1) {
      const names = Array.from(groupIds)
        .map((id) => byId.get(id)?.name.trim())
        .filter(Boolean)
        .join(', ');
      onNotify(
        `${names || `${groupIds.size}명`} → ${getNewClassLabel(targetNewClass)} 함께배정 지정 (저장 시 반영)`,
      );
    }
  };

  const handleLocalClassAutoAssign = (onlyUnassigned: boolean) => {
    const normalizedDrafts = buildNormalizedDrafts().map((s) => {
      const assigned = activePlan ? (planDraftAssignments[s.id] ?? 0) : s.assignedClass;
      return {
        ...s,
        currentClass: selectedClass,
        assignedClass: assigned >= 1 && assigned <= effectiveNextClassCount ? assigned : 0,
      };
    });

    if (normalizedDrafts.length === 0) {
      onNotify('먼저 학생 명부를 입력해 주세요.');
      return;
    }

    const unassignedCount = normalizedDrafts.filter(
      (s) =>
        !s.assignedClass ||
        s.assignedClass < 1 ||
        s.assignedClass > effectiveNextClassCount,
    ).length;

    if (onlyUnassigned && unassignedCount === 0) {
      onNotify('모든 학생의 배정반이 이미 지정되어 있습니다. 전체 재편성을 이용해 주세요.');
      return;
    }

    const syntheticSheets: ClassSheet[] = sheets.map((sh) => {
      if (sh.classNumber === selectedClass) {
        return {
          ...sh,
          teacherName: draftTeacher.trim(),
          students: normalizedDrafts,
        };
      }
      if (activePlan) {
        return {
          ...sh,
          students: sh.students.map((s) => {
            const raw = activePlan.assignments[s.id] ?? 0;
            return {
              ...s,
              assignedClass: raw >= 1 && raw <= effectiveNextClassCount ? raw : 0,
            };
          }),
        };
      }
      return sh;
    });

    const assignedSheets = autoAssignSingleClass(
      syntheticSheets,
      selectedClass,
      effectiveNextClassCount,
      effectiveMaxStudentsPerClass,
      { onlyUnassigned, useAcademicLevel: isAcademicEnabled },
    );

    const updatedSheet = assignedSheets.find((sh) => sh.classNumber === selectedClass);
    if (!updatedSheet) return;

    const partnerUpdates: Record<string, number> = {};
    for (const nextSh of assignedSheets) {
      if (nextSh.classNumber === selectedClass) continue;
      const prevSh = syntheticSheets.find((s) => s.classNumber === nextSh.classNumber);
      if (!prevSh) continue;
      nextSh.students.forEach((ns, idx) => {
        const ps = prevSh.students[idx];
        if (!ps || ps.assignedClass !== ns.assignedClass) {
          partnerUpdates[ns.id] = ns.assignedClass;
        }
      });
    }
    setPartnerDraftAssignments(partnerUpdates);
    const hasCrossPartners = Object.keys(partnerUpdates).length > 0;

    if (activePlan) {
      const nextMap: Record<string, number> = {};
      for (const s of updatedSheet.students) {
        if (s.assignedClass >= 1 && s.assignedClass <= effectiveNextClassCount) {
          nextMap[s.id] = s.assignedClass;
        }
      }
      setPlanDraftAssignments(nextMap);
      setIsPlanDirty(true);
    } else {
      setDraftStudents(updatedSheet.students.map(hydrateStudent));
      setIsDirty(true);
    }
    setAssignmentFilterClass('all');

    const planPrefix = activePlan ? `[${activePlan.label}] ` : '';
    const partnerSuffix = hasCrossPartners ? ' (다른 반 함께배정 학생 포함)' : '';
    if (onlyUnassigned) {
      onNotify(
        `${planPrefix}${selectedClass}반 미배정 ${unassignedCount}명을 균등 가배정했습니다.${partnerSuffix} 저장 시 현황판에 반영됩니다.`,
      );
    } else {
      onNotify(
        `${planPrefix}${selectedClass}반 전체(${normalizedDrafts.length}명)를 ${getNewClassRangeLabel(
          effectiveNextClassCount,
        )}에 균등 가배정했습니다.${partnerSuffix} 저장 시 현황판에 반영됩니다.`,
      );
    }
  };

  const handleClearLocalAssignments = () => {
    setPartnerDraftAssignments({});
    if (activePlan) {
      setPlanDraftAssignments({});
      setIsPlanDirty(true);
    } else {
      setDraftStudents((prev) => prev.map((s) => ({ ...s, assignedClass: 0 })));
      setIsDirty(true);
    }
    setAssignmentFilterClass('all');
    onNotify(
      `${activePlan ? `[${activePlan.label}] ` : ''}${selectedClass}반 가배정 내역을 비웠습니다. (저장 시 반영)`,
    );
  };

  const handleApplyPaste = () => {
    if (pastePreview.students.length === 0) {
      onNotify('붙여넣기 데이터에서 학생 정보를 인식하지 못했습니다.');
      return;
    }
    const base = pasteMode === 'replace' ? [] : buildNormalizedDrafts();
    const availableSlots = Math.max(0, MAX_CLASS_STUDENTS - base.length);
    const toAdd = pastePreview.students.slice(0, availableSlots);
    const dropped = pastePreview.students.length - toAdd.length;
    const merged = [...base, ...toAdd].map(hydrateStudent);

    setDraftStudents(merged);
    setNumTextById({});
    setIsDirty(true);
    setPasteModalOpen(false);
    setPasteText('');

    if (dropped > 0) {
      onNotify(
        `최대 ${MAX_CLASS_STUDENTS}명 제한으로 ${toAdd.length}명 반영 (${dropped}명 제외).`,
      );
    } else {
      onNotify(
        `${toAdd.length}명을 반영했습니다${
          pastePreview.cleanedLineBreaks > 0
            ? ` (줄바꿈 ${pastePreview.cleanedLineBreaks}건 정제)`
            : ''
        }.`,
      );
    }
  };

  const applyImportedExcel = (
    fileName: string,
    imported: StudentRecord[],
    mode: 'replace' | 'append',
  ) => {
    const base = mode === 'replace' ? [] : buildNormalizedDrafts();
    const availableSlots = Math.max(0, MAX_CLASS_STUDENTS - base.length);
    const toAdd = imported.slice(0, availableSlots).map((s, idx) =>
      hydrateStudent({
        ...s,
        studentNumber: mode === 'append' ? base.length + idx + 1 : s.studentNumber,
      }),
    );
    const dropped = imported.length - toAdd.length;
    setDraftStudents([...base, ...toAdd]);
    setNumTextById({});
    setIsDirty(true);
    setPendingExcelImport(null);

    if (dropped > 0) {
      onNotify(
        `${fileName}: 최대 ${MAX_CLASS_STUDENTS}명 제한으로 ${toAdd.length}명 반영 (${dropped}명 제외).`,
      );
    } else {
      onNotify(`${fileName}에서 ${toAdd.length}명을 불러왔습니다.`);
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = await parseUploadedExcelFile(
        file,
        selectedClass,
        room.considerationTags,
      );
      if (imported.length === 0) {
        onNotify('엑셀 파일에서 학생 행을 찾지 못했습니다.');
      } else if (draftStudents.length > 0) {
        setPendingExcelImport({ fileName: file.name, students: imported });
      } else {
        applyImportedExcel(file.name, imported, 'replace');
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : '엑셀 파일 파싱 중 오류가 발생했습니다.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const executePersistSheet = async (
    targetStatus: ClassStatus,
    normalizedStudents: StudentRecord[],
    options?: { skipPostCompleteNav?: boolean },
  ): Promise<boolean> => {
    if (!activeSheet) return false;
    const validStudents = normalizedStudents.filter((s) => s.name.trim().length > 0);
    const validIds = new Set(validStudents.map((s) => s.id));
    const removedIds = new Set(
      activeSheet.students.map((s) => s.id).filter((id) => !validIds.has(id)),
    );

    const updatedActiveSheet: ClassSheet = {
      ...activeSheet,
      teacherName: draftTeacher.trim(),
      status: targetStatus,
      students: validStudents,
    };

    const modifiedOtherSheets: ClassSheet[] = [];
    if (!activePlan && hasPartnerUpdates) {
      for (const sh of sheets) {
        if (sh.classNumber === selectedClass) continue;
        let changed = false;
        const nextStudents = sh.students.map((st) => {
          const nextCls = partnerDraftAssignments[st.id];
          if (nextCls !== undefined && st.assignedClass !== nextCls) {
            changed = true;
            return { ...st, assignedClass: nextCls };
          }
          return st;
        });
        if (changed) {
          modifiedOtherSheets.push({ ...sh, students: nextStudents });
        }
      }
    }

    setSaving(true);
    try {
      if (modifiedOtherSheets.length > 0) {
        await batchSaveAllClassSheets(
          room.roomId,
          [updatedActiveSheet, ...modifiedOtherSheets],
          user,
        );
      } else {
        await saveClassSheet(room.roomId, updatedActiveSheet, user);
      }

      if (activePlan && (isPlanDirty || removedIds.size > 0 || hasPartnerUpdates)) {
        const nextAssignments: Record<string, number> = {};
        for (const [id, cls] of Object.entries(activePlan.assignments)) {
          if (!removedIds.has(id) && cls >= 1 && cls <= activePlan.nextClassCount) {
            nextAssignments[id] = cls;
          }
        }
        for (const s of validStudents) {
          const draftCls = planDraftAssignments[s.id] ?? 0;
          if (draftCls >= 1 && draftCls <= activePlan.nextClassCount) {
            nextAssignments[s.id] = draftCls;
          } else {
            delete nextAssignments[s.id];
          }
        }
        for (const [partnerId, cls] of Object.entries(partnerDraftAssignments)) {
          if (!removedIds.has(partnerId)) {
            if (cls >= 1 && cls <= activePlan.nextClassCount) {
              nextAssignments[partnerId] = cls;
            } else {
              delete nextAssignments[partnerId];
            }
          }
        }
        await onSavePlanAssignments(activePlan, nextAssignments);
      }

      if (removedIds.size > 0) {
        for (const p of plans) {
          if (activePlan && p.planId === activePlan.planId) continue;
          const hasRemoved = Object.keys(p.assignments).some((id) => removedIds.has(id));
          if (hasRemoved) {
            const pruned: Record<string, number> = {};
            for (const [id, cls] of Object.entries(p.assignments)) {
              if (!removedIds.has(id)) pruned[id] = cls;
            }
            await onSavePlanAssignments(p, pruned);
          }
        }
      }

      setDraftStudents(validStudents);
      setNumTextById({});
      setHighlightedEmptyIds(new Set());
      setIsDirty(false);
      setPartnerDraftAssignments({});
      setIsPlanDirty(false);
      setHasRemoteUpdate(false);
      if (targetStatus === 'completed') {
        onNotify(`${selectedClass}반(${validStudents.length}명) 최종 완료했습니다.`);
        if (!options?.skipPostCompleteNav) {
          let pref = 'ask';
          try {
            pref = localStorage.getItem('class_assign_post_complete_nav_v1') || 'ask';
          } catch {
            // ignore
          }
          if (pref === 'move') {
            onGoToDashboard('originTable');
          } else if (pref === 'stay') {
            // stay
          } else {
            setRememberNavPref(false);
            setConfirmNavOpen(true);
          }
        }
      } else {
        onNotify(`${selectedClass}반(${validStudents.length}명) 명부를 저장했습니다.`);
      }
      return true;
    } catch (err) {
      onNotify(err instanceof Error ? `저장 실패: ${err.message}` : '저장에 실패했습니다.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const requestPersistSheet = (targetStatus: ClassStatus) => {
    const normalized = buildNormalizedDrafts();
    const emptyIds = normalized.filter((s) => !s.name.trim()).map((s) => s.id);
    if (emptyIds.length > 0) {
      setHighlightedEmptyIds(new Set(emptyIds));
      setPendingSaveStatus(targetStatus);
      return;
    }
    if (targetStatus === 'completed') {
      setConfirmCompleteOpen(true);
      return;
    }
    void executePersistSheet(targetStatus, normalized);
  };

  const editingTagStudent = useMemo(
    () => draftStudents.find((s) => s.id === editingTagStudentId) || null,
    [draftStudents, editingTagStudentId],
  );

  const editingRelationStudent = useMemo(
    () =>
      editingRelation
        ? draftStudents.find((s) => s.id === editingRelation.studentId) || null
        : null,
    [draftStudents, editingRelation],
  );

  // Live student lists per class for the click-to-select separation picker (uses unsaved drafts for active class)
  const gradeStudentsByClass = useMemo(() => {
    return Array.from({ length: room.classCount }, (_, idx) => {
      const classNumber = idx + 1;
      const sh = sheets.find((s) => s.classNumber === classNumber);
      const teacherName =
        classNumber === selectedClass
          ? draftTeacher || room.homeroomTeachers[idx] || ''
          : sh?.teacherName || room.homeroomTeachers[idx] || '';
      const rawList =
        classNumber === selectedClass
          ? draftStudents.map((s) => {
              const rawNum = numTextById[s.id];
              const parsed = rawNum !== undefined ? Number.parseInt(rawNum, 10) : NaN;
              return {
                ...s,
                currentClass: classNumber,
                studentNumber: Number.isFinite(parsed)
                  ? Math.min(99, Math.max(1, parsed))
                  : s.studentNumber,
              };
            })
          : (sh?.students ?? []).map((s) => ({ ...s, currentClass: classNumber }));
      const students = rawList
        .filter((s) => s.name.trim().length > 0)
        .sort((a, b) => a.studentNumber - b.studentNumber);
      return { classNumber, teacherName, students };
    });
  }, [room.classCount, room.homeroomTeachers, sheets, selectedClass, draftTeacher, draftStudents, numTextById]);

  const allGradePickerStudents = useMemo(
    () => gradeStudentsByClass.flatMap((g) => g.students),
    [gradeStudentsByClass],
  );

  const visibleSepPickerStudents = useMemo(() => {
    const q = sepPickerSearch.trim().toLowerCase();
    if (q) {
      return allGradePickerStudents.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          `${s.currentClass}-${s.studentNumber}`.includes(q) ||
          `${s.currentClass}반`.includes(q) ||
          `${s.studentNumber}번`.includes(q),
      );
    }
    return gradeStudentsByClass.find((g) => g.classNumber === sepPickerClassTab)?.students ?? [];
  }, [sepPickerSearch, allGradePickerStudents, gradeStudentsByClass, sepPickerClassTab]);

  const classHomonyms = useMemo(() => {
    return draftStudents.filter((s) => analysis.homonymNames.has(s.name.trim()));
  }, [draftStudents, analysis.homonymNames]);

  const maleCount = draftStudents.filter((s) => s.gender === '남').length;
  const femaleCount = draftStudents.filter((s) => s.gender === '여').length;
  const transferCount = draftStudents.filter(isTransferStudent).length;

  const academicSummary = useMemo(() => {
    const total = draftStudents.length;
    let high = 0;
    let mid = 0;
    let low = 0;
    let unset = 0;
    for (const s of draftStudents) {
      if (s.academicLevel === '상') high++;
      else if (s.academicLevel === '중') mid++;
      else if (s.academicLevel === '하') low++;
      else unset++;
    }
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
    return {
      total,
      high,
      mid,
      low,
      unset,
      highPct: pct(high),
      midPct: pct(mid),
      lowPct: pct(low),
    };
  }, [draftStudents]);

  const displayStudents = useMemo<StudentRecord[]>(() => {
    if (!activePlan) return draftStudents;
    return draftStudents.map((s) => {
      const cls = planDraftAssignments[s.id] ?? 0;
      return {
        ...s,
        assignedClass: cls >= 1 && cls <= effectiveNextClassCount ? cls : 0,
      };
    });
  }, [activePlan, draftStudents, planDraftAssignments, effectiveNextClassCount]);

  const localAssignmentSummary = useMemo(() => {
    const perClass = Array.from({ length: effectiveNextClassCount }, (_, idx) => {
      const classNum = idx + 1;
      const members = displayStudents.filter((s) => s.assignedClass === classNum);
      return {
        classNum,
        label: getNewClassLabel(classNum),
        total: members.length,
        male: members.filter((s) => s.gender === '남').length,
        female: members.filter((s) => s.gender === '여').length,
      };
    });
    const unassignedCount = displayStudents.filter(
      (s) =>
        !s.assignedClass ||
        s.assignedClass < 1 ||
        s.assignedClass > effectiveNextClassCount,
    ).length;
    return {
      perClass,
      unassignedCount,
      assignedCount: displayStudents.length - unassignedCount,
    };
  }, [displayStudents, effectiveNextClassCount]);

  const visibleDraftStudents = useMemo(() => {
    if (assignmentFilterClass === 'all') return displayStudents;
    if (assignmentFilterClass === 'unassigned') {
      return displayStudents.filter(
        (s) =>
          !s.assignedClass ||
          s.assignedClass < 1 ||
          s.assignedClass > effectiveNextClassCount,
      );
    }
    return displayStudents.filter((s) => s.assignedClass === assignmentFilterClass);
  }, [displayStudents, assignmentFilterClass, effectiveNextClassCount]);

  const rosterReadyStats = useMemo(() => {
    let readyCount = 0;
    const emptyOtherClasses: number[] = [];
    for (let c = 1; c <= room.classCount; c++) {
      const count =
        c === selectedClass
          ? draftStudents.length
          : (sheets.find((s) => s.classNumber === c)?.students.length ?? 0);
      if (count > 0) {
        readyCount++;
      } else if (c !== selectedClass) {
        emptyOtherClasses.push(c);
      }
    }
    return { readyCount, emptyOtherClasses };
  }, [room.classCount, selectedClass, draftStudents.length, sheets]);

  const completeSummaryDescription = useMemo(() => {
    const valid = displayStudents.filter((s) => s.name.trim().length > 0);
    const validCount = valid.length;
    const male = valid.filter((s) => s.gender === '남').length;
    const female = valid.filter((s) => s.gender === '여').length;
    const transfer = valid.filter(isTransferStudent).length;
    const taggedCount = valid.filter((s) => s.considerations.length > 0).length;
    const sepCount = valid.reduce((sum, s) => sum + s.separationTargets.length, 0);
    const togetherCount = valid.reduce((sum, s) => sum + (s.togetherTargets?.length ?? 0), 0);
    const assignedCount = valid.filter(
      (s) => s.assignedClass >= 1 && s.assignedClass <= effectiveNextClassCount,
    ).length;

    const lines = [
      `재적 ${validCount}명 (남 ${male} / 여 ${female}${transfer > 0 ? ` · 전출 ${transfer}명` : ''})`,
      `배정참고사항 ${taggedCount}명 · 분리요청 ${sepCount}건 · 함께배정 ${togetherCount}건 · 배정 ${assignedCount}/${validCount}명`,
    ];
    if (rosterReadyStats.emptyOtherClasses.length > 0) {
      lines.push(
        `※ 아직 ${rosterReadyStats.emptyOtherClasses.map((c) => `${c}반`).join(', ')} 명부가 입력되지 않았습니다. 나중에 다시 수정할 수 있습니다.`,
      );
    }
    return lines.join('\n');
  }, [displayStudents, effectiveNextClassCount, rosterReadyStats.emptyOtherClasses]);

  const cellInputClass =
    'w-full h-[var(--control-h)] px-[var(--cell-px)] rounded-lg bg-transparent hover:bg-black/[0.04] dark:hover:bg-white/[0.06] focus:bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)]/55 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 transition-colors duration-150';

  return (
    <div className="w-full space-y-5">
      {/* Header & Save Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)]">
            우리 반 자료 입력 · {getGradeLabel(room.grade)} {selectedClass}반
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-secondary)] mt-1">
            <span>담임 {draftTeacher || '미지정'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              재적 {maleCount + femaleCount}명 (남 {maleCount} / 여 {femaleCount})
            </span>
            {transferCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num text-[var(--color-warning)] font-medium">
                  전출예정 {transferCount}명
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={
                activeSheet?.status === 'completed'
                  ? 'text-[var(--color-success)] font-medium'
                  : 'text-[var(--color-text-secondary)]'
              }
            >
              {activeSheet ? STATUS_LABEL[activeSheet.status] : '로딩중'}
            </span>
            <span aria-hidden="true">·</span>
            {rosterReadyStats.readyCount >= room.classCount ? (
              <span className="text-[var(--color-success)] font-semibold">
                전체 명부 준비됨
              </span>
            ) : (
              <span className="font-mono-num text-[var(--color-text-secondary)]">
                전체 명부 {rosterReadyStats.readyCount}/{room.classCount}반
              </span>
            )}
            {effectiveIsDirty && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--color-warning)] font-semibold">
                  미저장
                </span>
              </>
            )}
            {hasRemoteUpdate && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={syncFromActiveSheet}
                  className="inline-flex items-center gap-1 text-[var(--color-primary)] font-semibold hover:underline cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  외부 변경됨 · 불러오기
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => requestPersistSheet('in_progress')}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            명부 저장
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => requestPersistSheet('completed')}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 text-white text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {saving ? '반영 중...' : '최종 완료'}
          </button>
        </div>
      </div>

      {/* Class Tabs & Utility Tools */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[var(--color-surface)] p-2 rounded-xl border border-[var(--color-border)]">
        <div className="flex flex-wrap items-center gap-1">
          {Array.from({ length: room.classCount }, (_, idx) => {
            const cNum = idx + 1;
            const sh = sheets.find((s) => s.classNumber === cNum);
            const isSelected = selectedClass === cNum;
            const teacher = sh?.teacherName || room.homeroomTeachers[idx] || '';
            const count = sh?.students.length ?? 0;
            const status = sh?.status ?? 'not_started';

            return (
              <button
                key={cNum}
                type="button"
                onClick={() => handleRequestClassTab(cNum)}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[var(--color-primary-solid)] text-white'
                    : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--color-text-primary)]'
                }`}
              >
                <span className="font-semibold">{cNum}반</span>
                {teacher && (
                  <span className={isSelected ? 'text-white/90' : 'text-[var(--color-text-secondary)]'}>
                    {teacher}
                  </span>
                )}
                <span
                  className={`font-mono-num text-2xs ${
                    isSelected ? 'text-white/85' : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  ({count})
                </span>
                {status === 'completed' ? (
                  <span
                    className={`text-2xs font-semibold ${
                      isSelected ? 'text-white' : 'text-[var(--color-success)]'
                    }`}
                  >
                    완료
                  </span>
                ) : status === 'in_progress' && count > 0 ? (
                  <span
                    className={`text-2xs font-medium ${
                      isSelected ? 'text-white/80' : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    명부
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPasteModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            붙여넣기
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            엑셀/CSV
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.csv,.tsv,.txt"
            onChange={(e) => void handleExcelUpload(e)}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleAddStudent}
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            학생 추가
          </button>

          <div ref={moreMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              aria-label="추가 작업"
              title="추가 작업"
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {moreMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-44 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.2)] py-1 z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleAutoCleanup();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ListOrdered className="w-3.5 h-3.5 text-[var(--color-text-secondary)] shrink-0" />
                  번호·공백 정리
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={saving || draftStudents.length === 0}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setConfirmResetClassOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--color-danger)] hover:bg-red-500/[0.08] disabled:opacity-40 disabled:pointer-events-none flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  {selectedClass}반 초기화
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Homonym Notice Banner */}
      {classHomonyms.length > 0 && (
        <div className="bg-amber-500/[0.08] dark:bg-amber-500/[0.14] border border-amber-500/25 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>동명이인:</strong>{' '}
              {Array.from(new Set(classHomonyms.map((s) => s.name))).join(', ')} (자동 배정 시 분리)
            </span>
          </div>
          <button
            type="button"
            onClick={() => onGoToDashboard(user.isAnonymous ? 'originTable' : 'board')}
            className="text-amber-800 dark:text-amber-200 font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            현황판 확인 →
          </button>
        </div>
      )}

      {/* Editable Roster Table with Always-Visible Sticky 배정반 */}
      <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] overflow-hidden">
        {draftStudents.length > 0 && (
          <div className="px-4 py-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-2xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {plans.length > 0 && (
                <div className="inline-flex items-center gap-1 bg-[var(--color-surface)] p-0.5 rounded-lg border border-[var(--color-border)] mr-1">
                  <button
                    type="button"
                    onClick={() => onSelectPlan('default')}
                    className={`h-6 px-2 rounded text-2xs font-medium transition-colors cursor-pointer ${
                      activePlanId === 'default'
                        ? 'bg-[var(--color-primary-solid)] text-white font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    기본안 ({room.nextClassCount}학급)
                  </button>
                  {plans.map((p) => {
                    const isSelected = activePlanId === p.planId;
                    return (
                      <button
                        key={p.planId}
                        type="button"
                        onClick={() => onSelectPlan(p.planId)}
                        className={`h-6 px-2 rounded text-2xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--color-primary-solid)] text-white font-semibold'
                            : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                        }`}
                      >
                        {!p.label.includes('학급') ? `${p.label} (${p.nextClassCount}학급)` : p.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={() => setAssignmentFilterClass('all')}
                className={`inline-flex items-center h-7 px-2.5 rounded-md font-mono-num font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                  assignmentFilterClass === 'all'
                    ? 'bg-[var(--color-primary-solid)] text-white'
                    : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] border border-[var(--color-border-subtle)]'
                }`}
              >
                전체 {draftStudents.length}
              </button>
              {localAssignmentSummary.perClass.map((cls) => (
                <button
                  key={cls.classNum}
                  type="button"
                  onClick={() =>
                    setAssignmentFilterClass((prev) =>
                      prev === cls.classNum ? 'all' : cls.classNum,
                    )
                  }
                  className={`inline-flex items-center h-7 px-2.5 rounded-md font-mono-num font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                    assignmentFilterClass === cls.classNum
                      ? 'bg-[var(--color-primary-solid)] text-white'
                      : cls.total > 0
                        ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] hover:bg-[var(--color-primary)]/18'
                        : 'bg-[var(--color-surface)] text-[var(--color-text-muted)] border border-[var(--color-border-subtle)]'
                  }`}
                >
                  {cls.label} {cls.total}
                  {cls.total > 0 && (
                    <span className="opacity-80 ml-1">
                      ({cls.male}/{cls.female})
                    </span>
                  )}
                </button>
              ))}
              {localAssignmentSummary.unassignedCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setAssignmentFilterClass((prev) =>
                      prev === 'unassigned' ? 'all' : 'unassigned',
                    )
                  }
                  className={`inline-flex items-center h-7 px-2.5 rounded-md font-mono-num font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                    assignmentFilterClass === 'unassigned'
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-500/12 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20'
                  }`}
                >
                  미배정 {localAssignmentSummary.unassignedCount}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {localAssignmentSummary.unassignedCount > 0 &&
                localAssignmentSummary.unassignedCount < draftStudents.length && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleLocalClassAutoAssign(true)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[var(--color-primary-soft)] hover:bg-[var(--color-primary)]/18 text-2xs font-semibold text-[var(--color-primary)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    미배정 편성
                  </button>
                )}
              <button
                type="button"
                disabled={saving}
                onClick={() => handleLocalClassAutoAssign(false)}
                title={`${selectedClass}반 학생을 ${getNewClassRangeLabel(effectiveNextClassCount)}에 균등 가배정`}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-2xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
              >
                <Wand2 className="w-3 h-3 text-[var(--color-primary)]" />
                {localAssignmentSummary.assignedCount === 0
                  ? '우리 반 자동 편성'
                  : '우리 반 재편성'}
              </button>
              {localAssignmentSummary.assignedCount > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleClearLocalAssignments}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--color-border)] hover:border-red-500/40 hover:text-[var(--color-danger)] text-2xs font-medium text-[var(--color-text-secondary)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
                >
                  배정 비우기
                </button>
              )}
            </div>
          </div>
        )}

        {isAcademicEnabled && draftStudents.length > 0 && (
          <div className="px-4 py-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface)] flex flex-wrap items-center justify-between gap-2 text-2xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-num">
              <span className="font-semibold text-[var(--color-text-secondary)]">
                학업수준 현황:
              </span>
              <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-semibold">
                상 {academicSummary.high}명({academicSummary.highPct}%)
              </span>
              <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-300 font-semibold">
                중 {academicSummary.mid}명({academicSummary.midPct}%)
              </span>
              <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-200 font-semibold">
                하 {academicSummary.low}명({academicSummary.lowPct}%)
              </span>
              {academicSummary.unset > 0 && (
                <>
                  <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
                  <span className="text-[var(--color-text-muted)]">
                    미입력 {academicSummary.unset}명
                  </span>
                </>
              )}
            </div>
            <span className="text-[11px] text-[var(--color-text-muted)]">
              권장 기준 예시: 상 25% · 중 50% · 하 25%
            </span>
          </div>
        )}

        <div className="overflow-x-auto max-h-[clamp(24rem,68vh,48rem)] overflow-y-auto">
          <table
            className={`w-full table-fixed text-left border-collapse ${
              isAcademicEnabled
                ? 'min-w-[1816px] md:min-w-[1848px]'
                : 'min-w-[1712px] md:min-w-[1744px]'
            }`}
          >
            <colgroup>
              <col className="w-[52px]" />
              <col className="w-[144px] md:w-[176px]" />
              {isAcademicEnabled && <col className="w-[104px]" />}
              <col className="w-[92px]" />
              <col className="w-[148px]" />
              <col className="w-[104px]" />
              <col className="w-[108px]" />
              <col className="w-[88px]" />
              <col className="w-[122px]" />
              <col className="w-[88px]" />
              <col className="w-[122px]" />
              <col className="w-[132px]" />
              <col className="w-[136px]" />
              <col className="w-[164px]" />
              <col className="w-[164px]" />
              <col className="w-[48px]" />
            </colgroup>
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-2xs font-semibold text-[var(--color-text-secondary)]">
                <th className="md:sticky md:left-0 md:z-30 bg-[var(--color-surface-subtle)] py-[var(--cell-py)] px-1 text-center whitespace-nowrap">
                  번호
                </th>
                <th className="sticky left-0 md:left-[52px] z-30 bg-[var(--color-surface-subtle)] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.08)] md:shadow-none py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">
                  학생명
                </th>
                {isAcademicEnabled && (
                  <th className="md:sticky md:left-[228px] md:z-30 bg-[var(--color-surface-subtle)] py-[var(--cell-py)] px-1 text-center whitespace-nowrap">
                    학업수준
                  </th>
                )}
                <th
                  className={`md:sticky ${
                    isAcademicEnabled ? 'md:left-[332px]' : 'md:left-[228px]'
                  } md:z-30 bg-[var(--color-surface-subtle)] md:shadow-[2px_0_6px_-2px_rgba(0,0,0,0.08)] md:dark:shadow-[2px_0_6px_-2px_rgba(0,0,0,0.35)] py-[var(--cell-py)] px-1 text-center whitespace-nowrap`}
                >
                  배정반
                </th>
                <th className="py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">주소(아파트)</th>
                <th className="py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">번지(동/호)</th>
                <th className="py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">동거학생</th>
                <th className="py-[var(--cell-py)] px-1 text-center whitespace-nowrap">보호자1</th>
                <th className="py-[var(--cell-py)] px-1 text-center whitespace-nowrap">전화번호</th>
                <th className="py-[var(--cell-py)] px-1 text-center whitespace-nowrap">보호자2</th>
                <th className="py-[var(--cell-py)] px-1 text-center whitespace-nowrap">전화번호</th>
                <th className="py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">비고</th>
                <th className="py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">배정참고사항</th>
                <th className="py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">분리요청</th>
                <th className="py-[var(--cell-py)] px-[calc(0.25rem+var(--cell-px))] text-left whitespace-nowrap">함께배정</th>
                <th className="py-[var(--cell-py)] px-1 text-center whitespace-nowrap">삭제</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border-subtle)] text-xs">
              {draftStudents.length === 0 ? (
                <tr>
                  <td colSpan={isAcademicEnabled ? 16 : 15} className="py-14 px-4 text-center">
                    <FileSpreadsheet className="w-8 h-8 mx-auto text-[var(--color-text-muted)] mb-2.5" />
                    <p className="text-sm font-semibold text-[var(--color-text-primary)]">
                      {selectedClass}반 학생 명부가 비어 있습니다
                    </p>
                    <p className="text-xs text-[var(--color-text-secondary)] mt-1">
                      나이스·엑셀 명부를 붙여넣거나 파일을 올려 바로 입력을 시작하세요.
                    </p>
                    <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPasteModalOpen(true)}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        붙여넣기
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] text-xs font-medium transition-colors duration-150 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                        엑셀/CSV 불러오기
                      </button>
                      <button
                        type="button"
                        onClick={handleAddStudent}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-[var(--color-text-primary)] text-xs font-medium transition-colors duration-150 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        학생 추가
                      </button>
                    </div>
                  </td>
                </tr>
              ) : visibleDraftStudents.length === 0 ? (
                <tr>
                  <td colSpan={isAcademicEnabled ? 16 : 15} className="py-10 px-4 text-center">
                    <p className="text-xs text-[var(--color-text-secondary)]">
                      선택한 배정반 조건에 해당하는 학생이 없습니다.
                    </p>
                    <button
                      type="button"
                      onClick={() => setAssignmentFilterClass('all')}
                      className="mt-2 inline-flex items-center h-7 px-3 rounded-md bg-[var(--color-primary-soft)] text-2xs font-semibold text-[var(--color-primary)] cursor-pointer"
                    >
                      전체 학생 보기
                    </button>
                  </td>
                </tr>
              ) : (
                visibleDraftStudents.map((student) => {
                  const isHomonym =
                    student.name.trim().length > 0 &&
                    analysis.homonymNames.has(student.name.trim());
                  const isMissingName = highlightedEmptyIds.has(student.id);

                  const isTransfer = isTransferStudent(student);
                  const rowBg = isMissingName
                    ? 'bg-red-50 dark:bg-[#3A2224]'
                    : isTransfer
                      ? 'bg-amber-50 dark:bg-[#332B1D]'
                      : 'bg-[var(--color-surface)]';

                  const stickyCellBg = isMissingName
                    ? 'bg-red-50 dark:bg-[#3A2224]'
                    : isTransfer
                      ? 'bg-amber-50 dark:bg-[#332B1D]'
                      : 'bg-[var(--color-surface)] group-hover:bg-[var(--color-surface-subtle)]';

                  return (
                    <tr
                      key={student.id}
                      className={`group align-middle ${rowBg} hover:bg-[var(--color-surface-subtle)] transition-colors duration-150`}
                    >
                      {/* 1. 번호 (Sticky on md+) */}
                      <td className={`md:sticky md:left-0 md:z-10 ${stickyCellBg} py-[var(--cell-py)] px-1 text-center transition-colors duration-150`}>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label="번호"
                          value={numTextById[student.id] ?? String(student.studentNumber)}
                          onChange={(e) => {
                            const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
                            setNumTextById((prev) => ({ ...prev, [student.id]: digits }));
                            setIsDirty(true);
                          }}
                          onBlur={() => commitStudentNumber(student)}
                          className="w-full h-[var(--control-h)] text-center rounded-lg bg-transparent hover:bg-black/[0.04] dark:hover:bg-white/[0.06] focus:bg-[var(--color-surface-subtle)] font-mono-num text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                        />
                      </td>

                      {/* 2. 학생명 (Sticky) */}
                      <td
                        className={`sticky left-0 md:left-[52px] z-10 ${stickyCellBg} shadow-[2px_0_6px_-2px_rgba(0,0,0,0.08)] md:shadow-none py-[var(--cell-py)] px-1 transition-colors duration-150`}
                      >
                        <div className="flex items-center gap-1 min-w-0">
                          <input
                            type="text"
                            aria-label="학생명"
                            value={student.name}
                            onChange={(e) =>
                              updateStudent(student.id, { name: e.target.value })
                            }
                            placeholder="학생명"
                            className={`flex-1 min-w-0 h-[var(--control-h)] px-[var(--cell-px)] rounded-lg bg-transparent hover:bg-black/[0.04] dark:hover:bg-white/[0.06] focus:bg-[var(--color-surface-subtle)] font-medium text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)]/55 focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 ${
                              isMissingName ? 'ring-1 ring-red-500 bg-white/80 dark:bg-black/20' : ''
                            }`}
                          />
                          {isHomonym && (
                            <span
                              title="학년 내 동명이인"
                              className="text-2xs font-semibold text-[var(--color-warning)] whitespace-nowrap shrink-0"
                            >
                              동명
                            </span>
                          )}
                          <button
                            type="button"
                            title="클릭하여 남/여 성별 변경"
                            aria-label={`${student.name || '학생'} 성별 변경 (현재 ${student.gender})`}
                            onClick={() =>
                              updateStudent(student.id, {
                                gender: student.gender === '남' ? '여' : '남',
                              })
                            }
                            className={`inline-flex items-center justify-center w-7 h-7 pointer-coarse:h-9 rounded-md shrink-0 transition-colors duration-150 cursor-pointer ${
                              student.gender === '남'
                                ? 'hover:bg-sky-500/15'
                                : 'hover:bg-rose-500/15'
                            }`}
                          >
                            <GenderBadge gender={student.gender} size="md" />
                          </button>
                        </div>
                      </td>

                      {/* 2-a. 학업수준 (Conditional Sticky Column when useAcademicLevel === true) */}
                      {isAcademicEnabled && (
                        <td
                          className={`md:sticky md:left-[228px] md:z-10 ${stickyCellBg} py-[var(--cell-py)] px-1 text-center transition-colors duration-150`}
                        >
                          <div
                            role="group"
                            aria-label={`${student.name || '학생'} 학업수준 선택`}
                            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)]"
                          >
                            {(['상', '중', '하'] as const).map((lvl) => {
                              const current = student.academicLevel ?? '';
                              const active = current === lvl;
                              const activeClass =
                                lvl === '상'
                                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35 font-bold'
                                  : lvl === '중'
                                    ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/35 font-bold'
                                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/35 font-bold';
                              return (
                                <button
                                  key={lvl}
                                  type="button"
                                  aria-pressed={active}
                                  title={active ? `${lvl} 해제` : `학업수준 ${lvl} 선택`}
                                  onClick={() =>
                                    updateStudent(student.id, {
                                      academicLevel: (active ? '' : lvl) as AcademicLevel,
                                    })
                                  }
                                  className={`w-7 h-6 pointer-coarse:h-8 rounded-md text-[11px] leading-none border transition-colors duration-150 cursor-pointer ${
                                    active
                                      ? activeClass
                                      : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                                  }`}
                                >
                                  {lvl}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      )}

                      {/* 2-b. 배정반 (Always-Visible Sticky Pre-Assignment Column) */}
                      <td
                        className={`md:sticky ${
                          isAcademicEnabled ? 'md:left-[332px]' : 'md:left-[228px]'
                        } md:z-10 ${stickyCellBg} md:shadow-[2px_0_6px_-2px_rgba(0,0,0,0.08)] md:dark:shadow-[2px_0_6px_-2px_rgba(0,0,0,0.35)] py-[var(--cell-py)] px-1 text-center transition-colors duration-150`}
                      >
                        <select
                          aria-label={`${student.name || '학생'} 배정반 선택`}
                          value={
                            student.assignedClass >= 1 &&
                            student.assignedClass <= effectiveNextClassCount
                              ? student.assignedClass
                              : 0
                          }
                          onChange={(e) =>
                            handleLocalAssignStudent(student.id, Number(e.target.value))
                          }
                          className={`w-full h-[var(--control-h)] pointer-coarse:h-9 px-1.5 rounded-md text-2xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 ${
                            student.assignedClass >= 1 &&
                            student.assignedClass <= effectiveNextClassCount
                              ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] border border-[var(--color-primary)]/25'
                              : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] border border-transparent'
                          }`}
                        >
                          <option value={0}>미배정</option>
                          {Array.from({ length: effectiveNextClassCount }, (_, i) => (
                            <option key={i + 1} value={i + 1}>
                              {getNewClassLabel(i + 1)}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* 3. 주소(아파트) */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.addressApt ?? ''}
                          onChange={(e) =>
                            updateStudent(student.id, { addressApt: e.target.value })
                          }
                          placeholder="아파트/도로명"
                          className={cellInputClass}
                        />
                      </td>

                      {/* 4. 번지(동/호) */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.addressDetail ?? ''}
                          onChange={(e) =>
                            updateStudent(student.id, { addressDetail: e.target.value })
                          }
                          placeholder="101동 502호"
                          className={cellInputClass}
                        />
                      </td>

                      {/* 5. 동거학생 */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.cohabitingStudent ?? ''}
                          onChange={(e) =>
                            updateStudent(student.id, { cohabitingStudent: e.target.value })
                          }
                          placeholder="형제·쌍둥이"
                          className={cellInputClass}
                        />
                      </td>

                      {/* 6. 보호자1 */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.guardian1 ?? ''}
                          onChange={(e) =>
                            updateStudent(student.id, { guardian1: e.target.value })
                          }
                          placeholder="보호자1"
                          className={`${cellInputClass} text-center`}
                        />
                      </td>

                      {/* 7. 전화번호 1 */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.guardian1Phone ?? ''}
                          onChange={(e) =>
                            updateStudent(student.id, { guardian1Phone: e.target.value })
                          }
                          placeholder="010-0000-0000"
                          className={`${cellInputClass} font-mono-num text-center`}
                        />
                      </td>

                      {/* 8. 보호자2 */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.guardian2 ?? ''}
                          onChange={(e) =>
                            updateStudent(student.id, { guardian2: e.target.value })
                          }
                          placeholder="보호자2"
                          className={`${cellInputClass} text-center`}
                        />
                      </td>

                      {/* 9. 전화번호 2 */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.guardian2Phone ?? ''}
                          onChange={(e) =>
                            updateStudent(student.id, { guardian2Phone: e.target.value })
                          }
                          placeholder="010-0000-0000"
                          className={`${cellInputClass} font-mono-num text-center`}
                        />
                      </td>

                      {/* 10. 비고 */}
                      <td className="py-[var(--cell-py)] px-1">
                        <input
                          type="text"
                          value={student.note}
                          onChange={(e) =>
                            updateStudent(student.id, { note: e.target.value })
                          }
                          placeholder="비고"
                          className={cellInputClass}
                        />
                      </td>

                      {/* 11. 배정참고사항 */}
                      <td className="py-[var(--cell-py)] px-1">
                        <button
                          type="button"
                          onClick={() => setEditingTagStudentId(student.id)}
                          aria-label={`${student.name || '학생'} 배정참고사항 선택`}
                          className="w-full min-h-[var(--control-h)] flex items-center px-[var(--cell-px)] py-1 rounded-lg text-left bg-[var(--color-surface-subtle)] hover:bg-[var(--color-primary-soft)] border border-transparent hover:border-[var(--color-primary)]/30 transition-colors duration-150 cursor-pointer"
                        >
                          {student.considerations.length === 0 ? (
                            <span className="text-[var(--color-text-muted)]/60 truncate block">
                              선택...
                            </span>
                          ) : (
                            <span className="text-[var(--color-text-primary)] font-medium leading-snug line-clamp-2">
                              {student.considerations.join(' · ')}
                            </span>
                          )}
                        </button>
                      </td>

                      {/* 12. 분리요청 학생 (반별·번호별 클릭 선택) */}
                      <td className="py-[var(--cell-py)] px-1">
                        {student.separationTargets.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => openRelationPicker(student.id, 'separation')}
                            aria-label={`${student.name || '학생'} 분리요청 학생 선택`}
                            className="w-full min-h-[var(--control-h)] flex items-center px-[var(--cell-px)] py-1 rounded-lg text-left bg-[var(--color-surface-subtle)] hover:bg-[var(--color-primary-soft)] border border-transparent hover:border-[var(--color-primary)]/30 transition-colors duration-150 cursor-pointer"
                          >
                            <span className="text-[var(--color-text-muted)]/60 truncate block">
                              학생 선택...
                            </span>
                          </button>
                        ) : (
                          <div className="min-h-[var(--control-h)] flex flex-wrap items-center gap-1 py-0.5">
                            {student.separationTargets.map((target) => (
                              <span
                                key={target}
                                className="inline-flex items-center gap-0.5 max-w-full pl-1.5 pr-1 h-6 rounded-md bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[11px] font-medium text-[var(--color-text-primary)]"
                              >
                                <span className="truncate">{target}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    removeRelationTarget(student.id, target, 'separation')
                                  }
                                  aria-label={`${target} 분리요청 해제`}
                                  className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/15 text-[var(--color-text-muted)] hover:text-[var(--color-danger)] cursor-pointer shrink-0"
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            ))}
                            <button
                              type="button"
                              onClick={() => openRelationPicker(student.id, 'separation')}
                              aria-label={`${student.name || '학생'} 분리요청 학생 추가`}
                              title="분리요청 학생 선택"
                              className="inline-flex items-center gap-0.5 px-1.5 h-6 rounded-md bg-[var(--color-primary-soft)] hover:bg-[var(--color-primary)]/18 text-[11px] font-semibold text-[var(--color-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              선택
                            </button>
                          </div>
                        )}
                      </td>

                      {/* 13. 함께배정 학생 (반별·번호별 클릭 선택) */}
                      <td className="py-[var(--cell-py)] px-1">
                        {(() => {
                          const togetherTargets = student.togetherTargets ?? [];
                          const incomingLinked = (
                            analysis.togetherPartnersByStudentId[student.id] ?? []
                          ).filter(
                            (p) => !togetherTargets.some((t) => matchesSeparationTarget(p, t)),
                          );

                          if (togetherTargets.length === 0 && incomingLinked.length === 0) {
                            return (
                              <button
                                type="button"
                                onClick={() => openRelationPicker(student.id, 'together')}
                                aria-label={`${student.name || '학생'} 함께배정 학생 선택`}
                                className="w-full min-h-[var(--control-h)] flex items-center px-[var(--cell-px)] py-1 rounded-lg text-left bg-[var(--color-surface-subtle)] hover:bg-teal-500/10 border border-transparent hover:border-teal-600/35 transition-colors duration-150 cursor-pointer"
                              >
                                <span className="text-[var(--color-text-muted)]/60 truncate block">
                                  함께 선택...
                                </span>
                              </button>
                            );
                          }

                          return (
                            <div className="min-h-[var(--control-h)] flex flex-wrap items-center gap-1 py-0.5">
                              {togetherTargets.map((target) => (
                                <span
                                  key={target}
                                  className="inline-flex items-center gap-0.5 max-w-full pl-1.5 pr-1 h-6 rounded-md bg-teal-500/12 border border-teal-600/30 text-[11px] font-medium text-teal-800 dark:text-teal-200"
                                >
                                  <span className="truncate">{target}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      removeRelationTarget(student.id, target, 'together')
                                    }
                                    aria-label={`${target} 함께배정 해제`}
                                    className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/15 text-teal-700/70 dark:text-teal-300/70 hover:text-[var(--color-danger)] cursor-pointer shrink-0"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </span>
                              ))}
                              {incomingLinked.map((p) => (
                                <span
                                  key={p.id}
                                  title={`${p.currentClass}반 ${p.name} 학생 측에서 함께배정으로 연결됨`}
                                  className="inline-flex items-center px-1.5 h-6 rounded-md bg-teal-500/8 border border-dashed border-teal-600/35 text-[11px] font-medium text-teal-700 dark:text-teal-300"
                                >
                                  ↔ {p.currentClass}-{p.studentNumber} {p.name}
                                </span>
                              ))}
                              <button
                                type="button"
                                onClick={() => openRelationPicker(student.id, 'together')}
                                aria-label={`${student.name || '학생'} 함께배정 학생 추가`}
                                title="함께배정 학생 선택"
                                className="inline-flex items-center gap-0.5 px-1.5 h-6 rounded-md bg-teal-500/15 hover:bg-teal-500/25 text-[11px] font-semibold text-teal-700 dark:text-teal-300 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                선택
                              </button>
                            </div>
                          );
                        })()}
                      </td>

                      {/* 14. 삭제 */}
                      <td className="py-[var(--cell-py)] px-1 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDeleteStudent({ id: student.id, name: student.name.trim() })
                          }
                          className="p-1.5 pointer-coarse:p-2.5 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-danger)] hover:bg-red-500/10 transition-colors duration-150 cursor-pointer"
                          aria-label={`${student.name || '학생'} 삭제`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Consideration Tag Selector Modal */}
      {editingTagStudent && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingTagStudentId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tag-modal-title"
            className="w-full max-w-md bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border)] shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border-subtle)]">
              <h3
                id="tag-modal-title"
                className="text-sm font-bold text-[var(--color-text-primary)]"
              >
                배정참고사항 · {editingTagStudent.studentNumber}번{' '}
                {editingTagStudent.name || '이름 미입력'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTagStudentId(null)}
                aria-label="닫기"
                className="p-1.5 rounded-lg hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-[var(--color-text-secondary)] transition-colors duration-150 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {room.considerationTags.map((tag) => {
                const active = editingTagStudent.considerations.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    title={tag}
                    onClick={() => toggleStudentTag(editingTagStudent.id, tag)}
                    className={`h-10 px-2.5 flex items-center justify-center rounded-lg text-xs font-medium transition-colors duration-150 border text-center cursor-pointer min-w-0 ${
                      active
                        ? 'bg-[var(--color-primary-solid)] text-white border-[var(--color-primary-solid)]'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] border-[var(--color-border-subtle)] hover:border-[var(--color-primary)]/40'
                    }`}
                  >
                    <span className="truncate">{tag}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setEditingTagStudentId(null)}
                className="h-9 px-4 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
              >
                완료
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Separation / Together Target Picker Modal (By Class & Student Number) */}
      {editingRelation && editingRelationStudent && (() => {
        const isTogether = editingRelation.kind === 'together';
        const activeTargets = isTogether
          ? (editingRelationStudent.togetherTargets ?? [])
          : editingRelationStudent.separationTargets;
        const oppositeTargets = isTogether
          ? editingRelationStudent.separationTargets
          : (editingRelationStudent.togetherTargets ?? []);

        return (
          <div
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setEditingRelation(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="relation-modal-title"
              className="w-full max-w-2xl max-h-[86vh] bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border)] shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="shrink-0 px-5 py-3.5 border-b border-[var(--color-border-subtle)] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3
                    id="relation-modal-title"
                    className="text-sm font-bold text-[var(--color-text-primary)] truncate"
                  >
                    {isTogether ? '함께배정 학생 선택' : '분리요청 학생 선택'} · {selectedClass}반{' '}
                    {editingRelationStudent.studentNumber}번{' '}
                    {editingRelationStudent.name || '이름 미입력'}
                  </h3>
                  <p className="mt-0.5 text-2xs text-[var(--color-text-secondary)]">
                    {isTogether
                      ? '반과 번호로 클릭해 지정하세요 · 연결된 학생 중 한 명을 배정·이동하면 같이 이동합니다'
                      : '반과 번호로 클릭해 지정하세요 · 자동편성과 충돌 검사에 양방향 반영됩니다'}{' '}
                    (
                    <span className="font-mono-num font-semibold text-[var(--color-text-primary)]">
                      {activeTargets.length}/{MAX_SEPARATION_TARGETS}명
                    </span>
                    )
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingRelation(null)}
                  aria-label="닫기"
                  className="p-1.5 rounded-lg hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-[var(--color-text-secondary)] transition-colors duration-150 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Selected Targets Strip */}
              {activeTargets.length > 0 && (
                <div className="shrink-0 px-5 py-2.5 bg-[var(--color-surface-subtle)] border-b border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeTargets.map((target) => (
                      <button
                        key={target}
                        type="button"
                        onClick={() =>
                          removeRelationTarget(
                            editingRelationStudent.id,
                            target,
                            editingRelation.kind,
                          )
                        }
                        title="클릭하여 해제"
                          className={`inline-flex items-center gap-1 h-7 px-2 rounded-md bg-[var(--color-surface)] border text-xs font-medium text-[var(--color-text-primary)] hover:border-red-500/50 hover:text-[var(--color-danger)] transition-colors duration-150 cursor-pointer ${
                          isTogether ? 'border-teal-600/45' : 'border-[var(--color-primary)]/35'
                        }`}
                      >
                        <span>{target}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      clearRelationTargets(editingRelationStudent.id, editingRelation.kind)
                    }
                    className="text-2xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-danger)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    모두 해제
                  </button>
                </div>
              )}

              {/* Search & Class Tabs */}
              <div className="shrink-0 px-5 pt-3.5 pb-2.5 space-y-2.5 border-b border-[var(--color-border-subtle)]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
                  <input
                    type="text"
                    value={sepPickerSearch}
                    onChange={(e) => setSepPickerSearch(e.target.value)}
                    placeholder="전체 반에서 이름·번호 검색 (예: 김서준, 2-5)"
                    className="w-full h-9 pl-9 pr-8 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                  />
                  {sepPickerSearch && (
                    <button
                      type="button"
                      onClick={() => setSepPickerSearch('')}
                      aria-label="검색어 지우기"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {!sepPickerSearch.trim() && (
                  <div className="flex flex-wrap items-center gap-1">
                    {gradeStudentsByClass.map((grp) => {
                      const active = sepPickerClassTab === grp.classNumber;
                      const isMine = grp.classNumber === selectedClass;
                      const selectedInClass = grp.students.filter(
                        (cand) =>
                          cand.id !== editingRelationStudent.id &&
                          activeTargets.some((t) => matchesSeparationTarget(cand, t)),
                      ).length;

                      return (
                        <button
                          key={grp.classNumber}
                          type="button"
                          onClick={() => setSepPickerClassTab(grp.classNumber)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
                            active
                              ? isTogether
                                ? 'bg-teal-600 text-white font-semibold'
                                : 'bg-[var(--color-primary-solid)] text-white font-semibold'
                              : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
                          }`}
                        >
                          <span>
                            {grp.classNumber}반{isMine ? ' (우리반)' : ''}
                          </span>
                          <span
                            className={`font-mono-num text-2xs ${
                              active ? 'text-white/85' : 'text-[var(--color-text-muted)]'
                            }`}
                          >
                            {grp.students.length === 0 ? '(미입력)' : grp.students.length}
                          </span>
                          {selectedInClass > 0 && (
                            <span
                              className={`font-mono-num text-2xs font-bold ${
                                active
                                  ? 'text-amber-200'
                                  : isTogether
                                    ? 'text-teal-600 dark:text-teal-400'
                                    : 'text-[var(--color-primary)]'
                              }`}
                            >
                              · {selectedInClass}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Numbered Student Grid */}
              <div className="flex-1 min-h-[200px] overflow-y-auto px-5 py-3.5">
                {visibleSepPickerStudents.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[var(--color-text-muted)] space-y-1">
                    <p className="font-medium text-[var(--color-text-secondary)]">
                      {sepPickerSearch.trim()
                        ? `'${sepPickerSearch}'와 일치하는 학생이 없습니다.`
                        : `${sepPickerClassTab}반에 아직 등록된 학생이 없습니다.`}
                    </p>
                    <p className="text-2xs">
                      다른 반 명부가 아직 입력되지 않았다면 아래 직접 추가 칸으로 먼저 등록할 수 있습니다.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {visibleSepPickerStudents.map((cand) => {
                      const isSelf = cand.id === editingRelationStudent.id;
                      const isSelected =
                        !isSelf &&
                        activeTargets.some((t) => matchesSeparationTarget(cand, t));
                      const isOpposite =
                        !isSelf &&
                        oppositeTargets.some((t) => matchesSeparationTarget(cand, t));
                      const isHomonym = analysis.homonymNames.has(cand.name.trim());
                      const showClassPrefix = Boolean(sepPickerSearch.trim());

                      return (
                        <button
                          key={cand.id}
                          type="button"
                          disabled={isSelf}
                          onClick={() =>
                            toggleRelationStudent(
                              editingRelationStudent.id,
                              cand,
                              editingRelation.kind,
                            )
                          }
                          className={`h-10 px-2.5 rounded-lg border text-left transition-colors duration-150 flex items-center justify-between gap-1.5 min-w-0 ${
                            isSelf
                              ? 'opacity-45 cursor-not-allowed bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)]'
                              : isSelected
                                ? isTogether
                                  ? 'bg-teal-600 text-white border-teal-600 cursor-pointer'
                                  : 'bg-[var(--color-primary-solid)] text-white border-[var(--color-primary-solid)] cursor-pointer'
                                : isOpposite
                                  ? 'opacity-65 bg-[var(--color-surface-subtle)] border-dashed border-[var(--color-border)] text-[var(--color-text-secondary)] cursor-pointer'
                                  : 'bg-[var(--color-surface-subtle)]/70 hover:bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] hover:border-[var(--color-primary)]/50 text-[var(--color-text-primary)] cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`font-mono-num text-2xs font-bold text-right shrink-0 ${
                                showClassPrefix ? 'w-7' : 'w-5'
                              } ${
                                isSelected ? 'text-white/85' : 'text-[var(--color-text-muted)]'
                              }`}
                            >
                              {showClassPrefix
                                ? `${cand.currentClass}-${cand.studentNumber}`
                                : `${cand.studentNumber}`}
                            </span>
                            <span className="text-xs font-semibold truncate">{cand.name}</span>
                            <span
                              className={`inline-flex items-center shrink-0 ${
                                isSelected ? 'bg-white/90 rounded px-0.5' : ''
                              }`}
                            >
                              <GenderBadge gender={cand.gender} size="xs" />
                            </span>
                          </div>
                          {isSelf ? (
                            <span className="text-2xs text-[var(--color-text-muted)] shrink-0">
                              본인
                            </span>
                          ) : isSelected ? (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          ) : isOpposite ? (
                            <span className="text-2xs font-semibold text-[var(--color-warning)] shrink-0">
                              {isTogether ? '분리됨' : '함께됨'}
                            </span>
                          ) : isHomonym ? (
                            <span className="text-2xs font-semibold text-[var(--color-warning)] shrink-0">
                              동명
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer: Manual Fallback for Unentered Classes + Done */}
              <div className="shrink-0 px-5 py-3 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <input
                    type="text"
                    value={sepManualInput}
                    onChange={(e) => setSepManualInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addManualRelationTargets(
                          editingRelationStudent.id,
                          editingRelation.kind,
                        );
                      }
                    }}
                    placeholder="미입력 반 학생 직접 추가 (예: 2반 홍길동)"
                    className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                  />
                  <button
                    type="button"
                    disabled={!sepManualInput.trim()}
                    onClick={() =>
                      addManualRelationTargets(
                        editingRelationStudent.id,
                        editingRelation.kind,
                      )
                    }
                    className="h-9 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-45 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    추가
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingRelation(null)}
                  className={`h-9 px-5 rounded-lg text-white text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    isTogether
                      ? 'bg-teal-600 hover:bg-teal-700'
                      : 'bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)]'
                  }`}
                >
                  완료
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Excel / Sheets Paste Modal */}
      {pasteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPasteModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="paste-modal-title"
            className="w-full max-w-3xl bg-[var(--color-surface)] rounded-2xl border border-[var(--color-border)] shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border-subtle)]">
              <h3
                id="paste-modal-title"
                className="text-base font-bold text-[var(--color-text-primary)]"
              >
                엑셀 · 시트 붙여넣기 ({selectedClass}반)
              </h3>
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                aria-label="닫기"
                className="p-1.5 rounded-lg hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-[var(--color-text-secondary)] transition-colors duration-150 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPasteMode('replace')}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer ${
                  pasteMode === 'replace'
                    ? 'bg-[var(--color-primary-solid)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                현재 반 덮어쓰기
              </button>
              <button
                type="button"
                onClick={() => setPasteMode('append')}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer ${
                  pasteMode === 'append'
                    ? 'bg-[var(--color-primary-solid)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                아래에 추가
              </button>
            </div>

            <textarea
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`번호\t학생명\t주소(아파트)\t번지(동/호)\t동거학생\t보호자1\t전화번호\t보호자2\t전화번호\t비고\t배정참고사항\t분리요청\t함께배정\n1\t김서준\t푸른마을 포스코더샵\t102동 804호\t3학년 김서윤\t김민수(부)\t010-2345-6789\t이지영(모)\t010-3456-7890\t\t교우관계\t이도윤\t2-6 오서연`}
              className="w-full p-3.5 rounded-xl bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs font-code text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-secondary)]">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  인식{' '}
                  <strong className="font-mono-num text-[var(--color-text-primary)]">
                    {pastePreview.students.length}명
                  </strong>
                </span>
                {pastePreview.cleanedLineBreaks > 0 && (
                  <span className="text-[var(--color-success)]">
                    · 줄바꿈 정제 {pastePreview.cleanedLineBreaks}건
                  </span>
                )}
                {pastePreview.students.length > 0 && !pastePreview.hasGenderColumn && (
                  <span className="text-[var(--color-text-muted)]">
                    · 성별 열 없음 · 기본 &apos;남&apos; 적용
                  </span>
                )}
                {pasteOverflowCount > 0 && (
                  <span className="text-[var(--color-warning)] font-semibold">
                    · 최대 {MAX_CLASS_STUDENTS}명 제한 ({pasteOverflowCount}명 초과 제외)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPasteModalOpen(false)}
                  className="h-9 px-3.5 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-[var(--color-text-primary)] font-medium transition-colors duration-150 cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={pastePreview.students.length === 0}
                  onClick={handleApplyPaste}
                  className="h-9 px-4 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 text-white font-semibold transition-colors duration-150 cursor-pointer"
                >
                  반영
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Class Switch Confirm */}
      <ConfirmDialog
        open={pendingClassSwitch !== null}
        title="저장하지 않은 변경사항"
        description={`${selectedClass}반에 저장되지 않은 내용이 있습니다.`}
        confirmLabel="저장 후 이동"
        secondaryLabel="저장 안 함"
        secondaryTone="danger"
        cancelLabel="취소"
        onConfirm={() => {
          const target = pendingClassSwitch;
          setPendingClassSwitch(null);
          if (target === null) return;
          const normalized = buildNormalizedDrafts();
          const targetStatus: ClassStatus =
            activeSheet?.status === 'completed' ? 'completed' : 'in_progress';
          void executePersistSheet(targetStatus, normalized, {
            skipPostCompleteNav: true,
          }).then((ok) => {
            if (ok) onSelectClass(target);
          });
        }}
        onSecondary={() => {
          const target = pendingClassSwitch;
          setPendingClassSwitch(null);
          if (target !== null) {
            setIsDirty(false);
            setPartnerDraftAssignments({});
            setIsPlanDirty(false);
            onSelectClass(target);
          }
        }}
        onCancel={() => setPendingClassSwitch(null)}
      />

      {/* Delete Student Confirm */}
      <ConfirmDialog
        open={pendingDeleteStudent !== null}
        tone="danger"
        title="학생 삭제"
        description={`${pendingDeleteStudent?.name || '이름 미입력'} 학생을 명부에서 삭제할까요?`}
        confirmLabel="삭제"
        onConfirm={confirmRemoveStudent}
        onCancel={() => setPendingDeleteStudent(null)}
      />

      {/* Empty Name Rows Confirm */}
      <ConfirmDialog
        open={pendingSaveStatus !== null}
        tone="danger"
        title={`이름 미입력 ${highlightedEmptyIds.size}명`}
        description="이름이 비어 있는 행은 제외하고 저장됩니다. 계속할까요?"
        confirmLabel="제외하고 저장"
        cancelLabel="이름 입력하기"
        onConfirm={() => {
          const status = pendingSaveStatus;
          setPendingSaveStatus(null);
          if (status === 'completed') {
            setConfirmCompleteOpen(true);
          } else if (status) {
            void executePersistSheet(status, buildNormalizedDrafts());
          }
        }}
        onCancel={() => setPendingSaveStatus(null)}
      />

      {/* Final Complete Summary Confirm */}
      <ConfirmDialog
        open={confirmCompleteOpen}
        title={`${selectedClass}반 최종 완료 확인`}
        description={completeSummaryDescription}
        confirmLabel="최종 완료"
        onConfirm={() => {
          setConfirmCompleteOpen(false);
          void executePersistSheet('completed', buildNormalizedDrafts());
        }}
        onCancel={() => setConfirmCompleteOpen(false)}
      />

      {/* Excel Import Replace vs Append Confirm */}
      <ConfirmDialog
        open={pendingExcelImport !== null}
        title="엑셀 명부 불러오기"
        description={
          pendingExcelImport
            ? `${pendingExcelImport.fileName} (${pendingExcelImport.students.length}명)을 어떻게 반영할까요?`
            : ''
        }
        confirmLabel="덮어쓰기"
        secondaryLabel="아래에 추가"
        cancelLabel="취소"
        onConfirm={() => {
          if (pendingExcelImport) {
            applyImportedExcel(
              pendingExcelImport.fileName,
              pendingExcelImport.students,
              'replace',
            );
          }
        }}
        onSecondary={() => {
          if (pendingExcelImport) {
            applyImportedExcel(
              pendingExcelImport.fileName,
              pendingExcelImport.students,
              'append',
            );
          }
        }}
        onCancel={() => setPendingExcelImport(null)}
      />

      {/* Per-Class Reset Confirm */}
      <ConfirmDialog
        open={confirmResetClassOpen}
        tone="danger"
        title={`${selectedClass}반 학생 명부 초기화`}
        description={`${selectedClass}반에 입력된 학생 ${draftStudents.length}명의 자료를 모두 삭제하고 초기화할까요? 다른 반 자료는 유지되며, 초기화 후 즉시 저장됩니다.`}
        confirmLabel={`${selectedClass}반 초기화`}
        onConfirm={() => void handleResetClassStudents()}
        onCancel={() => setConfirmResetClassOpen(false)}
      />

      {/* Post-Complete Navigation Confirm */}
      <ConfirmDialog
        open={confirmNavOpen}
        title="최종 완료되었습니다"
        description="학년현황판 - 기존 반별 표로 이동하겠습니까?"
        checkboxLabel="다음부터 묻지 않고 이 선택 기억"
        checkboxChecked={rememberNavPref}
        onCheckboxChange={setRememberNavPref}
        cancelLabel="머무르기"
        confirmLabel="이동하기"
        onConfirm={() => {
          if (rememberNavPref) {
            try {
              localStorage.setItem('class_assign_post_complete_nav_v1', 'move');
            } catch {}
          }
          setConfirmNavOpen(false);
          onGoToDashboard('originTable');
        }}
        onCancel={() => {
          if (rememberNavPref) {
            try {
              localStorage.setItem('class_assign_post_complete_nav_v1', 'stay');
            } catch {}
          }
          setConfirmNavOpen(false);
        }}
      />
    </div>
  );
}
