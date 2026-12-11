import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Settings,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  getClassColorTheme,
  getGradeLabel,
  getNewClassLabel,
  getNewClassRangeLabel,
  isTransferStudent,
  isTransferTag,
  type AcademicLevel,
  type AssignmentPlan,
  type AssignmentPlanId,
  type ClassSheet,
  type GradeAnalysis,
  type GradeRoom,
  type StudentRecord,
} from '../types/classAssignment';
import { autoAssignClasses, autoAssignSingleClass } from '../lib/assignmentEngine';
import { batchSaveAllClassSheets, saveClassSheet } from '../lib/roomService';
import { AssignmentPlanBar } from './AssignmentPlanBar';
import { ConfirmDialog } from './ConfirmDialog';
import { GenderBadge } from './GenderBadge';

interface GradeDashboardViewProps {
  room: GradeRoom;
  sheets: ClassSheet[];
  analysis: GradeAnalysis;
  user: User;
  plans: AssignmentPlan[];
  activePlanId: AssignmentPlanId;
  activePlan: AssignmentPlan | null;
  defaultNextClassCount: number;
  defaultMaxStudentsPerClass: number;
  onSelectPlan: (planId: AssignmentPlanId) => void;
  onRequestCreatePlan: () => void;
  onRequestEditPlan: (plan: AssignmentPlan) => void;
  onRequestDeletePlan: (plan: AssignmentPlan) => void;
  onSavePlanAssignments: (
    plan: AssignmentPlan,
    nextAssignments: Record<string, number>,
  ) => Promise<void>;
  onNotify: (msg: string) => void;
  onJumpToClass: (classNumber: number) => void;
  viewRequest?: { tab: 'board' | 'originTable'; seq: number } | null;
}

type BoardViewStyle = 'byOrigin' | 'byName' | 'byGender';
type WorkspaceTab = 'board' | 'originTable';
type BoardColumnsMode = 'auto' | 'single' | 2 | 3 | 4 | 5 | 6;
type FullscreenDisplayMode = 'tile' | 'list';
type BoardDisplayMode = 'tile' | 'list';
type GenderDisplayMode = 'icon' | 'text';
type AcademicFilter = 'all' | '상' | '중' | '하' | 'unset';

const BOARD_COLS_STORAGE_KEY = 'class_assign_board_cols';
const ORIGIN_BADGE_STORAGE_KEY = 'class_assign_show_origin_badge';
const FULLSCREEN_MODE_STORAGE_KEY = 'class_assign_fullscreen_mode';
const FULLSCREEN_SCALE_STORAGE_KEY = 'class_assign_fullscreen_scale';
const BOARD_DISPLAY_MODE_STORAGE_KEY = 'class_assign_board_display_mode';
const GENDER_DISPLAY_MODE_STORAGE_KEY = 'class_assign_gender_display_mode';
const FULLSCREEN_SCALE_LABELS = ['100%', '120%', '140%', '160%'] as const;
const CONSIDERATION_ROW_MIN_HEIGHT_CLASSES = [
  '',
  'min-h-[1.75rem]',
  'min-h-[3.75rem]',
  'min-h-[5.75rem]',
  'min-h-[7.75rem]',
  'min-h-[9.75rem]',
  'min-h-[11.75rem]',
] as const;

function loadSavedShowOriginBadge(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(ORIGIN_BADGE_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // ignore
  }
  return true;
}

function loadSavedBoardColumnsMode(): BoardColumnsMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = localStorage.getItem(BOARD_COLS_STORAGE_KEY);
    if (raw === 'auto' || raw === 'single') return raw;
    const num = Number(raw);
    if (num === 2 || num === 3 || num === 4 || num === 5 || num === 6) return num;
  } catch {
    // ignore
  }
  return 'auto';
}

function loadSavedFullscreenMode(): FullscreenDisplayMode {
  if (typeof window === 'undefined') return 'tile';
  try {
    const raw = localStorage.getItem(FULLSCREEN_MODE_STORAGE_KEY);
    if (raw === 'tile' || raw === 'list') return raw;
  } catch {
    // ignore
  }
  return 'tile';
}

function loadSavedFullscreenScale(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const num = Number(localStorage.getItem(FULLSCREEN_SCALE_STORAGE_KEY));
    if (Number.isInteger(num) && num >= 0 && num <= 3) return num;
  } catch {
    // ignore
  }
  return 0;
}

function loadSavedBoardDisplayMode(): BoardDisplayMode {
  if (typeof window === 'undefined') return 'tile';
  try {
    const raw = localStorage.getItem(BOARD_DISPLAY_MODE_STORAGE_KEY);
    if (raw === 'tile' || raw === 'list') return raw;
  } catch {
    // ignore
  }
  return 'tile';
}

function loadSavedGenderDisplayMode(): GenderDisplayMode {
  if (typeof window === 'undefined') return 'icon';
  try {
    const raw = localStorage.getItem(GENDER_DISPLAY_MODE_STORAGE_KEY);
    if (raw === 'icon' || raw === 'text') return raw;
  } catch {
    // ignore
  }
  return 'icon';
}

function resolveBoardColumns(mode: BoardColumnsMode, classCount: number): number {
  if (classCount <= 1) return 1;
  if (mode === 'single') return classCount;
  if (mode === 'auto') {
    return classCount >= 7 ? Math.ceil(classCount / 2) : classCount;
  }
  return Math.min(mode, classCount);
}

function compareStudentsForBoard(
  a: StudentRecord,
  b: StudentRecord,
  style: BoardViewStyle,
): number {
  const transferDiff = Number(isTransferStudent(a)) - Number(isTransferStudent(b));
  if (transferDiff !== 0) return transferDiff;
  if (style === 'byName') {
    return (
      a.name.localeCompare(b.name, 'ko') ||
      a.currentClass - b.currentClass ||
      a.studentNumber - b.studentNumber
    );
  }
  if (style === 'byGender') {
    return (
      (a.gender === b.gender ? 0 : a.gender === '남' ? -1 : 1) ||
      a.name.localeCompare(b.name, 'ko') ||
      a.currentClass - b.currentClass ||
      a.studentNumber - b.studentNumber
    );
  }
  return a.currentClass - b.currentClass || a.studentNumber - b.studentNumber;
}

function orderStudentsForClass(
  students: StudentRecord[],
  style: BoardViewStyle,
): StudentRecord[] {
  return [...students].sort((a, b) => compareStudentsForBoard(a, b, style));
}

function renderAcademicChip(level?: AcademicLevel, compact = false) {
  if (level !== '상' && level !== '중' && level !== '하') return null;
  const toneClass =
    level === '상'
      ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
      : level === '중'
        ? 'bg-teal-500/12 text-teal-700 dark:text-teal-300'
        : 'bg-amber-500/15 text-amber-800 dark:text-amber-300';
  return (
    <span
      title={`학업수준: ${level}`}
      className={`inline-flex items-center justify-center rounded font-semibold leading-none shrink-0 ${
        compact ? 'px-1 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-[10px]'
      } ${toneClass}`}
    >
      {level}
    </span>
  );
}

function renderAcademicStackedBar(
  counts: { high: number; mid: number; low: number; unset: number },
  compact = false,
) {
  const total = counts.high + counts.mid + counts.low + counts.unset;
  if (total === 0) return null;
  const highPct = (counts.high / total) * 100;
  const midPct = (counts.mid / total) * 100;
  const lowPct = (counts.low / total) * 100;
  const unsetPct = (counts.unset / total) * 100;
  return (
    <div className={compact ? 'mt-1.5 space-y-1' : 'mt-1.5 space-y-1'}>
      <div
        className="h-2 w-full rounded-full overflow-hidden flex bg-[var(--color-surface-subtle)]"
        title={`상 ${counts.high} · 중 ${counts.mid} · 하 ${counts.low}${counts.unset > 0 ? ` · 미입력 ${counts.unset}` : ''}`}
      >
        {counts.high > 0 && (
          <div className="h-full bg-indigo-500 transition-[width] duration-150" style={{ width: `${highPct}%` }} />
        )}
        {counts.mid > 0 && (
          <div className="h-full bg-teal-500 transition-[width] duration-150" style={{ width: `${midPct}%` }} />
        )}
        {counts.low > 0 && (
          <div className="h-full bg-amber-400 transition-[width] duration-150" style={{ width: `${lowPct}%` }} />
        )}
        {counts.unset > 0 && (
          <div className="h-full bg-zinc-300 dark:bg-zinc-600 transition-[width] duration-150" style={{ width: `${unsetPct}%` }} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 text-[10px] font-mono-num text-[var(--color-text-secondary)]">
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
          <span>상 {counts.high}</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
          <span>중 {counts.mid}</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          <span>하 {counts.low}</span>
        </span>
        {counts.unset > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-[var(--color-text-muted)]">
              <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 dark:bg-zinc-500" />
              <span>미 {counts.unset}</span>
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function GradeDashboardView({
  room,
  sheets,
  analysis,
  user,
  plans,
  activePlanId,
  activePlan,
  defaultNextClassCount,
  defaultMaxStudentsPerClass,
  onSelectPlan,
  onRequestCreatePlan,
  onRequestEditPlan,
  onRequestDeletePlan,
  onSavePlanAssignments,
  onNotify,
  onJumpToClass,
  viewRequest,
}: GradeDashboardViewProps) {
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>(
    () => viewRequest?.tab ?? (user.isAnonymous ? 'originTable' : 'board')
  );

  useEffect(() => {
    if (viewRequest?.tab) {
      setWorkspaceTab(viewRequest.tab);
    }
  }, [viewRequest?.seq]);
  const isAcademicEnabled = Boolean(room.useAcademicLevel);
  const [boardViewStyle, setBoardViewStyle] = useState<BoardViewStyle>('byOrigin');
  const [boardDisplayMode, setBoardDisplayMode] = useState<BoardDisplayMode>(() =>
    loadSavedBoardDisplayMode(),
  );
  const [genderDisplayMode, setGenderDisplayMode] = useState<GenderDisplayMode>(() =>
    loadSavedGenderDisplayMode(),
  );
  const [boardColumnsMode, setBoardColumnsMode] = useState<BoardColumnsMode>(() =>
    loadSavedBoardColumnsMode(),
  );
  const [showDetails, setShowDetails] = useState(true);
  const [showOriginBadge, setShowOriginBadge] = useState<boolean>(() =>
    loadSavedShowOriginBadge(),
  );
  const [originClassFilter, setOriginClassFilter] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [academicFilter, setAcademicFilter] = useState<AcademicFilter>('all');
  const [collapsedClasses, setCollapsedClasses] = useState<Set<number>>(() => new Set());
  const [unassignedOpen, setUnassignedOpen] = useState(true);
  const [considerationsOpen, setConsiderationsOpen] = useState(true);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [prevAssignmentSnapshot, setPrevAssignmentSnapshot] = useState<Record<string, number> | null>(null);
  const [quickAssignTarget, setQuickAssignTarget] = useState<{
    student: StudentRecord;
    top: number;
    left: number;
  } | null>(null);
  const quickAssignRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPrevAssignmentSnapshot(null);
    setQuickAssignTarget(null);
  }, [room.roomId, activePlanId]);

  useEffect(() => {
    if (!isAcademicEnabled) {
      setAcademicFilter('all');
    }
  }, [isAcademicEnabled]);

  // Fullscreen name-grid mode state
  const [isFullscreen, setIsFullscreen] = useState(false);
  const wasNativeFullscreenRef = useRef(false);
  const normalBoardRef = useRef<HTMLDivElement | null>(null);
  const fullscreenBoardRef = useRef<HTMLDivElement | null>(null);
  const [fsMenuOpen, setFsMenuOpen] = useState(false);
  const fsMenuRef = useRef<HTMLDivElement | null>(null);
  const [fullscreenUnassignedOpen, setFullscreenUnassignedOpen] = useState(true);
  const [fullscreenTagsOpen, setFullscreenTagsOpen] = useState(false);
  const [fullscreenShowAcademicLevel, setFullscreenShowAcademicLevel] = useState(true);
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenDisplayMode>(() =>
    loadSavedFullscreenMode(),
  );
  const [fullscreenScale, setFullscreenScale] = useState<number>(() =>
    loadSavedFullscreenScale(),
  );

  useEffect(() => {
    setQuickAssignTarget(null);
  }, [workspaceTab, boardDisplayMode, isFullscreen]);

  useEffect(() => {
    if (!quickAssignTarget) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (quickAssignRef.current && quickAssignRef.current.contains(target)) return;
      if (target?.closest('[data-quick-assign-trigger]')) return;
      setQuickAssignTarget(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickAssignTarget(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [quickAssignTarget]);

  const getFullscreenElement = () =>
    document.fullscreenElement ??
    (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ??
    null;

  const handleEnterFullscreen = () => {
    setIsFullscreen(true);
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (!getFullscreenElement()) {
      try {
        if (typeof docEl.requestFullscreen === 'function') {
          void Promise.resolve(docEl.requestFullscreen()).catch(() => {});
        } else if (typeof docEl.webkitRequestFullscreen === 'function') {
          docEl.webkitRequestFullscreen();
        }
      } catch {
        // Fallback to in-page fullscreen overlay if native fullscreen is blocked
      }
    }
  };

  const handleExitFullscreen = () => {
    setFsMenuOpen(false);
    setIsFullscreen(false);
    const doc = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    if (getFullscreenElement()) {
      wasNativeFullscreenRef.current = false;
      try {
        if (typeof doc.exitFullscreen === 'function') {
          void Promise.resolve(doc.exitFullscreen()).catch(() => {});
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          doc.webkitExitFullscreen();
        }
      } catch {
        // ignore
      }
    }
  };

  const handleSelectFullscreenMode = (next: FullscreenDisplayMode) => {
    setFullscreenMode(next);
    try {
      localStorage.setItem(FULLSCREEN_MODE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleSelectBoardDisplayMode = (next: BoardDisplayMode) => {
    setBoardDisplayMode(next);
    try {
      localStorage.setItem(BOARD_DISPLAY_MODE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleSelectGenderDisplayMode = (next: GenderDisplayMode) => {
    setGenderDisplayMode(next);
    try {
      localStorage.setItem(GENDER_DISPLAY_MODE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const toggleCollapseClass = (classNumber: number) => {
    setCollapsedClasses((prev) => {
      const next = new Set(prev);
      if (next.has(classNumber)) {
        next.delete(classNumber);
      } else {
        next.add(classNumber);
      }
      return next;
    });
  };

  const allClassesCollapsed =
    analysis.newClasses.length > 0 &&
    analysis.newClasses.every((nc) => collapsedClasses.has(nc.classNumber));

  const handleToggleCollapseAll = () => {
    if (allClassesCollapsed) {
      setCollapsedClasses(new Set());
    } else {
      setCollapsedClasses(new Set(analysis.newClasses.map((nc) => nc.classNumber)));
    }
  };

  const openQuickAssignForElement = (student: StudentRecord, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const popWidth = 264;
    const popEstHeight = 250;
    const margin = 12;
    const left = Math.min(
      Math.max(margin, rect.left),
      Math.max(margin, window.innerWidth - popWidth - margin),
    );
    const fitsBelow = rect.bottom + 6 + popEstHeight <= window.innerHeight - margin;
    const top = fitsBelow
      ? rect.bottom + 6
      : Math.max(margin, rect.top - popEstHeight - 6);
    setQuickAssignTarget((prev) =>
      prev?.student.id === student.id ? null : { student, top, left },
    );
  };

  const handleChangeFullscreenScale = (next: number) => {
    const clamped = Math.max(0, Math.min(3, next));
    setFullscreenScale(clamped);
    try {
      localStorage.setItem(FULLSCREEN_SCALE_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  };

  const handleSelectBoardColumnsMode = (next: BoardColumnsMode) => {
    setBoardColumnsMode(next);
    try {
      localStorage.setItem(BOARD_COLS_STORAGE_KEY, String(next));
    } catch {
      // ignore
    }
  };

  const handleToggleOriginBadge = () => {
    setShowOriginBadge((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(ORIGIN_BADGE_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const totalNewClasses = Math.max(1, analysis.newClasses.length);
  const effectiveBoardCols = resolveBoardColumns(boardColumnsMode, totalNewClasses);
  const boardRowCount = Math.ceil(totalNewClasses / effectiveBoardCols);

  const layoutOptions = useMemo(() => {
    const count = analysis.newClasses.length;
    if (count <= 2) return [] as { value: BoardColumnsMode; label: string; title: string }[];

    const opts: { value: BoardColumnsMode; label: string; title: string }[] = [];
    if (count >= 7) {
      const autoCols = Math.ceil(count / 2);
      opts.push({
        value: 'auto',
        label: '2줄',
        title: `자동 2줄 균등 배치 (한 줄에 ${autoCols}반)`,
      });
      opts.push({
        value: 'single',
        label: '1줄',
        title: `전체 ${count}개 반 가로 1줄 배치`,
      });
    } else {
      opts.push({
        value: 'auto',
        label: '1줄',
        title: `전체 ${count}개 반 가로 1줄 배치`,
      });
    }

    const candidateCols: (2 | 3 | 4 | 5 | 6)[] =
      count >= 7 ? [3, 4, 5, 6] : [2, 3, 4, 5];

    candidateCols.forEach((cols) => {
      if (cols < count) {
        opts.push({
          value: cols,
          label: `${cols}열`,
          title: `한 줄에 ${cols}개 반씩 배치`,
        });
      }
    });

    return opts;
  }, [analysis.newClasses.length]);

  const isLayoutOptionActive = (optValue: BoardColumnsMode): boolean => {
    const count = analysis.newClasses.length;
    if (optValue === 'auto') {
      if (boardColumnsMode === 'auto') return true;
      if (count <= 6 && boardColumnsMode === 'single') return true;
      if (typeof boardColumnsMode === 'number' && boardColumnsMode >= count) return true;
      return false;
    }
    return boardColumnsMode === optValue;
  };

  const normalBoardMinColWidth =
    effectiveBoardCols <= 3
      ? 'clamp(220px, 22vw, 320px)'
      : effectiveBoardCols === 4
        ? 'clamp(196px, 18vw, 260px)'
        : effectiveBoardCols === 5
          ? 'clamp(176px, 15vw, 230px)'
          : 'clamp(164px, 13vw, 215px)';

  const fullscreenTileMinWidth = [98, 118, 138, 160][fullscreenScale] ?? 98;
  const fullscreenUnassignedTileMinWidth = [104, 122, 142, 164][fullscreenScale] ?? 104;
  const fullscreenColBase =
    fullscreenMode === 'list'
      ? effectiveBoardCols <= 4
        ? 235
        : effectiveBoardCols === 5
          ? 215
          : 205
      : effectiveBoardCols <= 4
        ? 210
        : effectiveBoardCols === 5
          ? 185
          : 170;
  const fullscreenBoardMinColWidth = `${fullscreenColBase + ([0, 35, 70, 110][fullscreenScale] ?? 0)}px`;

  // Drag-and-drop state
  const [draggingStudent, setDraggingStudent] = useState<{
    studentId: string;
    originClass: number;
  } | null>(null);
  const [dragOverClass, setDragOverClass] = useState<number | null>(null);

  const draggingGroupIds = useMemo(() => {
    if (!draggingStudent) return new Set<string>();
    const partners = analysis.togetherPartnersByStudentId[draggingStudent.studentId] ?? [];
    return new Set([draggingStudent.studentId, ...partners.map((p) => p.id)]);
  }, [draggingStudent, analysis.togetherPartnersByStudentId]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = Boolean(getFullscreenElement());
      if (active) {
        wasNativeFullscreenRef.current = true;
      } else if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      if (getFullscreenElement()) {
        const doc = document as Document & {
          webkitExitFullscreen?: () => Promise<void> | void;
        };
        try {
          if (typeof doc.exitFullscreen === 'function') {
            void Promise.resolve(doc.exitFullscreen()).catch(() => {});
          } else if (typeof doc.webkitExitFullscreen === 'function') {
            doc.webkitExitFullscreen();
          }
        } catch {
          // ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!viewMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(e.target as Node)) {
        setViewMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [viewMenuOpen]);

  useEffect(() => {
    if (!fsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (fsMenuRef.current && !fsMenuRef.current.contains(e.target as Node)) {
        setFsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [fsMenuOpen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmResetOpen) return;
        if (quickAssignTarget) {
          setQuickAssignTarget(null);
          return;
        }
        if (fsMenuOpen) {
          setFsMenuOpen(false);
          return;
        }
        handleExitFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, confirmResetOpen, fsMenuOpen, quickAssignTarget]);

  const newNumberByStudentId = useMemo(() => {
    const map = new Map<string, number>();
    analysis.newClasses.forEach((nc) => {
      const ordered = orderStudentsForClass(nc.students, boardViewStyle);
      ordered.forEach((s, idx) => {
        map.set(s.id, idx + 1);
      });
    });
    return map;
  }, [analysis.newClasses, boardViewStyle]);

  const teacherByClass = useMemo(() => {
    const map = new Map<number, string>();
    for (let i = 0; i < room.classCount; i += 1) {
      const cNum = i + 1;
      const sh = sheets.find((s) => s.classNumber === cNum);
      map.set(cNum, sh?.teacherName || room.homeroomTeachers[i] || '');
    }
    return map;
  }, [room.classCount, room.homeroomTeachers, sheets]);

  const conflictStudentMap = useMemo(() => {
    const map = new Map<string, { labels: string[]; severity: 'error' | 'warning' }>();
    analysis.conflicts.forEach((c) => {
      if (c.type === 'quota') return;
      const label =
        c.type === 'homonym'
          ? '동명이인'
          : c.type === 'similarName'
            ? '유사'
            : c.type === 'twin'
              ? '쌍둥이'
              : c.type === 'together'
                ? '함께분리'
                : '분리충돌';
      c.studentIds.forEach((id) => {
        const entry = map.get(id) || { labels: [], severity: c.severity };
        if (!entry.labels.includes(label)) entry.labels.push(label);
        if (c.severity === 'error') entry.severity = 'error';
        map.set(id, entry);
      });
    });
    return map;
  }, [analysis.conflicts]);

  const similarConflictIds = useMemo(() => {
    const set = new Set<string>();
    analysis.conflicts.forEach((c) => {
      if (c.type === 'similarName') {
        c.studentIds.forEach((id) => set.add(id));
      }
    });
    return set;
  }, [analysis.conflicts]);

  const errorConflicts = useMemo(
    () => analysis.conflicts.filter((c) => c.severity === 'error'),
    [analysis.conflicts],
  );
  const warningConflicts = useMemo(
    () => analysis.conflicts.filter((c) => c.severity === 'warning'),
    [analysis.conflicts],
  );

  const extractAssignmentsMap = (sourceSheets: ClassSheet[]): Record<string, number> => {
    const map: Record<string, number> = {};
    for (const sh of sourceSheets) {
      for (const s of sh.students) {
        if (s.assignedClass >= 1 && s.assignedClass <= room.nextClassCount) {
          map[s.id] = s.assignedClass;
        }
      }
    }
    return map;
  };

  const handleAutoAssign = async () => {
    if (analysis.totalActive === 0) {
      onNotify('먼저 반별 학생 명부를 입력해 주세요.');
      return;
    }
    const beforeSnapshot = extractAssignmentsMap(sheets);
    const unsetAcademicCount = isAcademicEnabled
      ? analysis.activeStudents.filter((s) => !isTransferStudent(s) && !s.academicLevel).length
      : 0;
    const unsetNotice =
      unsetAcademicCount > 0
        ? ` (성적 미입력 학생 ${unsetAcademicCount}명은 성적 균등 계산에서 제외하고 자동편성을 진행합니다.)`
        : '';
    setBusy(true);
    try {
      const assignedSheets = autoAssignClasses(
        sheets,
        room.nextClassCount,
        room.maxStudentsPerClass,
        { useAcademicLevel: isAcademicEnabled },
      );
      if (activePlan) {
        await onSavePlanAssignments(activePlan, extractAssignmentsMap(assignedSheets));
        setPrevAssignmentSnapshot(beforeSnapshot);
        onNotify(
          `[${activePlan.label}] 총 ${analysis.totalActive}명을 ${getNewClassRangeLabel(
            room.nextClassCount,
          )}에 균등 편성했습니다.${unsetNotice}`,
        );
      } else {
        await batchSaveAllClassSheets(room.roomId, assignedSheets, user);
        setPrevAssignmentSnapshot(beforeSnapshot);
        onNotify(
          `총 ${analysis.totalActive}명을 ${getNewClassRangeLabel(
            room.nextClassCount,
          )}에 균등 편성했습니다.${unsetNotice}`,
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? `자동 편성 실패: ${err.message}` : '자동 편성에 실패했습니다.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUndoAutoAssign = async () => {
    if (!prevAssignmentSnapshot) return;
    const snapshotToRestore = prevAssignmentSnapshot;
    setBusy(true);
    try {
      if (activePlan) {
        await onSavePlanAssignments(activePlan, snapshotToRestore);
        onNotify(`[${activePlan.label}] 직전 자동 편성을 되돌렸습니다.`);
      } else {
        const restoredSheets: ClassSheet[] = sheets.map((sh) => ({
          ...sh,
          students: sh.students.map((s) => {
            const cls = snapshotToRestore[s.id] ?? 0;
            return {
              ...s,
              assignedClass: cls >= 1 && cls <= room.nextClassCount ? cls : 0,
            };
          }),
        }));
        await batchSaveAllClassSheets(room.roomId, restoredSheets, user);
        onNotify('직전 자동 편성을 되돌렸습니다.');
      }
      setPrevAssignmentSnapshot(null);
    } catch (err) {
      onNotify(
        err instanceof Error ? `되돌리기 실패: ${err.message}` : '되돌리기에 실패했습니다.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAutoAssignSingleClass = async (
    targetClassNumber: number,
    onlyUnassigned: boolean,
  ) => {
    const targetSheet = sheets.find((s) => s.classNumber === targetClassNumber);
    if (!targetSheet || targetSheet.students.length === 0) {
      onNotify(`기존 ${targetClassNumber}반에 편성할 학생이 없습니다.`);
      return;
    }

    const prevUnassignedCount = targetSheet.students.filter(
      (s) =>
        !s.assignedClass ||
        s.assignedClass < 1 ||
        s.assignedClass > room.nextClassCount,
    ).length;

    if (onlyUnassigned && prevUnassignedCount === 0) {
      onNotify(`기존 ${targetClassNumber}반에는 미배정 학생이 없습니다.`);
      return;
    }

    const targetScopeStudents = onlyUnassigned
      ? targetSheet.students.filter(
          (s) =>
            !isTransferStudent(s) &&
            (!s.assignedClass || s.assignedClass < 1 || s.assignedClass > room.nextClassCount),
        )
      : targetSheet.students.filter((s) => !isTransferStudent(s));
    const unsetAcademicCount = isAcademicEnabled
      ? targetScopeStudents.filter((s) => !s.academicLevel).length
      : 0;
    const unsetNotice =
      unsetAcademicCount > 0
        ? ` (성적 미입력 학생 ${unsetAcademicCount}명은 성적 균등 계산에서 제외하고 자동편성을 진행합니다.)`
        : '';

    setBusy(true);
    try {
      const nextSheets = autoAssignSingleClass(
        sheets,
        targetClassNumber,
        room.nextClassCount,
        room.maxStudentsPerClass,
        { onlyUnassigned, useAcademicLevel: isAcademicEnabled },
      );

      const modifiedSheets: ClassSheet[] = [];
      for (const nextSh of nextSheets) {
        const prevSh = sheets.find((s) => s.classNumber === nextSh.classNumber);
        if (!prevSh) continue;
        const changed = nextSh.students.some((ns, idx) => {
          const ps = prevSh.students[idx];
          return !ps || ps.assignedClass !== ns.assignedClass;
        });
        if (changed) {
          modifiedSheets.push(nextSh);
        }
      }

      if (modifiedSheets.length === 0) {
        onNotify(`기존 ${targetClassNumber}반에 변경된 배정이 없습니다.`);
        return;
      }

      if (activePlan) {
        await onSavePlanAssignments(activePlan, extractAssignmentsMap(nextSheets));
      } else if (modifiedSheets.length === 1) {
        await saveClassSheet(room.roomId, modifiedSheets[0], user);
      } else {
        await batchSaveAllClassSheets(room.roomId, modifiedSheets, user);
      }

      const crossClassNote =
        modifiedSheets.length > 1 ? ' (함께배정 학생 포함)' : '';
      const planPrefix = activePlan ? `[${activePlan.label}] ` : '';
      if (onlyUnassigned) {
        onNotify(
          `${planPrefix}기존 ${targetClassNumber}반 미배정 ${prevUnassignedCount}명을 균등 편성했습니다.${crossClassNote}${unsetNotice}`,
        );
      } else {
        onNotify(
          `${planPrefix}기존 ${targetClassNumber}반 전체(${targetSheet.students.length}명)를 ${getNewClassRangeLabel(
            room.nextClassCount,
          )}에 균등 편성했습니다.${crossClassNote}${unsetNotice}`,
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error
          ? `${targetClassNumber}반 자동 편성 실패: ${err.message}`
          : `${targetClassNumber}반 자동 편성에 실패했습니다.`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetAssignments = async () => {
    setConfirmResetOpen(false);
    setBusy(true);
    try {
      if (activePlan) {
        await onSavePlanAssignments(activePlan, {});
        onNotify(`[${activePlan.label}] 신학년도 반 배정을 초기화했습니다.`);
      } else {
        const resetSheets: ClassSheet[] = sheets.map((sh) => ({
          ...sh,
          students: sh.students.map((s) => ({ ...s, assignedClass: 0 })),
        }));
        await batchSaveAllClassSheets(room.roomId, resetSheets, user);
        onNotify('신학년도 반 배정을 초기화했습니다.');
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? `초기화 실패: ${err.message}` : '배정 초기화에 실패했습니다.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMoveStudent = async (
    studentId: string,
    originClass: number,
    targetNewClass: number,
  ) => {
    const sourceSheet = sheets.find((sh) => sh.classNumber === originClass);
    if (!sourceSheet) return;
    const primaryStudent = sourceSheet.students.find((s) => s.id === studentId);
    if (!primaryStudent || primaryStudent.assignedClass === targetNewClass) return;

    const partners = analysis.togetherPartnersByStudentId[studentId] ?? [];
    const groupIds = new Set<string>([studentId, ...partners.map((p) => p.id)]);

    const modifiedSheets: ClassSheet[] = [];
    const movedStudents: StudentRecord[] = [];

    for (const sh of sheets) {
      let changed = false;
      const nextStudents = sh.students.map((s) => {
        if (groupIds.has(s.id) && s.assignedClass !== targetNewClass) {
          changed = true;
          movedStudents.push({ ...s, currentClass: sh.classNumber });
          return { ...s, assignedClass: targetNewClass };
        }
        return s;
      });
      if (changed) {
        modifiedSheets.push({ ...sh, students: nextStudents });
      }
    }

    if (modifiedSheets.length === 0) return;

    try {
      if (activePlan) {
        const nextMap = extractAssignmentsMap(sheets);
        groupIds.forEach((id) => {
          if (targetNewClass >= 1 && targetNewClass <= room.nextClassCount) {
            nextMap[id] = targetNewClass;
          } else {
            delete nextMap[id];
          }
        });
        await onSavePlanAssignments(activePlan, nextMap);
      } else if (modifiedSheets.length === 1) {
        await saveClassSheet(room.roomId, modifiedSheets[0], user);
      } else {
        await batchSaveAllClassSheets(room.roomId, modifiedSheets, user);
      }

      if (movedStudents.length > 1) {
        const summary = movedStudents
          .map((s) => `${s.currentClass}-${s.studentNumber} ${s.name}`)
          .join(', ');
        onNotify(
          `${summary} → ${getNewClassLabel(targetNewClass)} 함께 이동 (${movedStudents.length}명)`,
        );
      } else {
        onNotify(
          `${originClass}반 ${primaryStudent.name} → ${getNewClassLabel(targetNewClass)} 이동`,
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? `반 이동 실패: ${err.message}` : '반 이동 저장에 실패했습니다.',
      );
    }
  };

  const getTogetherLabelsForStudent = (student: StudentRecord): string[] => {
    const partners = analysis.togetherPartnersByStudentId[student.id] ?? [];
    if (partners.length > 0) {
      return partners.map((p) => `${p.currentClass}-${p.studentNumber} ${p.name}`);
    }
    return student.togetherTargets ?? [];
  };

  const matchesFilter = (s: StudentRecord) => {
    if (originClassFilter > 0 && s.currentClass !== originClassFilter) {
      return false;
    }
    if (isAcademicEnabled && academicFilter !== 'all') {
      if (academicFilter === 'unset') {
        if (s.academicLevel === '상' || s.academicLevel === '중' || s.academicLevel === '하') {
          return false;
        }
      } else if ((s.academicLevel ?? '') !== academicFilter) {
        return false;
      }
    }
    const q = searchQuery.trim().toLowerCase();
    const isTransfer = isTransferStudent(s);
    const togetherLabels = getTogetherLabelsForStudent(s);
    const hasTogether = togetherLabels.length > 0;
    const matchText =
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.note.toLowerCase().includes(q) ||
      s.considerations.some((t) => t.toLowerCase().includes(q)) ||
      togetherLabels.some((t) => t.toLowerCase().includes(q)) ||
      (hasTogether && '함께배정'.includes(q)) ||
      (isTransfer && '전출예정'.includes(q)) ||
      `${s.currentClass}반`.includes(q) ||
      getNewClassLabel(s.assignedClass).toLowerCase().includes(q);
    const matchTag =
      tagFilter === 'all'
        ? true
        : tagFilter === 'transferred'
          ? isTransfer
          : tagFilter === 'homonym'
            ? analysis.homonymNames.has(s.name.trim())
            : tagFilter === 'similarName'
              ? analysis.similarNameIds.has(s.id) || similarConflictIds.has(s.id)
              : tagFilter === 'conflict'
                ? conflictStudentMap.has(s.id)
                : tagFilter === 'together'
                  ? hasTogether
                  : s.considerations.includes(tagFilter);
    return matchText && matchTag;
  };

  const unassignedByClass = useMemo(() => {
    return Array.from({ length: room.classCount }, (_, idx) => {
      const classNumber = idx + 1;
      const teacherName = teacherByClass.get(classNumber) || '';
      const allUnassigned = analysis.unassignedStudents
        .filter((s) => s.currentClass === classNumber)
        .sort((a, b) => a.studentNumber - b.studentNumber);
      const visible = allUnassigned.filter(matchesFilter);
      return {
        classNumber,
        teacherName,
        totalUnassigned: allUnassigned.length,
        maleCount: allUnassigned.filter((s) => s.gender === '남').length,
        femaleCount: allUnassigned.filter((s) => s.gender === '여').length,
        visibleStudents: visible,
      };
    });
  }, [
    room.classCount,
    teacherByClass,
    analysis.unassignedStudents,
    analysis.togetherPartnersByStudentId,
    originClassFilter,
    searchQuery,
    tagFilter,
    isAcademicEnabled,
    academicFilter,
    analysis.homonymNames,
    analysis.similarNameIds,
    similarConflictIds,
    conflictStudentMap,
  ]);

  const boardConsiderationSummary = useMemo(() => {
    const countForStudents = (list: StudentRecord[], tag: string) =>
      isTransferTag(tag)
        ? list.filter(isTransferStudent).length
        : list.filter((s) => s.considerations.includes(tag)).length;

    const orderedTags: string[] = [...room.considerationTags];
    analysis.activeStudents.forEach((s) => {
      s.considerations.forEach((t) => {
        if (!orderedTags.includes(t)) orderedTags.push(t);
      });
    });

    const rows = orderedTags
      .map((tag) => {
        const byClass = analysis.newClasses.map((nc) => countForStudents(nc.students, tag));
        const unassigned = countForStudents(analysis.unassignedStudents, tag);
        const total = byClass.reduce((sum, n) => sum + n, 0) + unassigned;
        return { tag, byClass, unassigned, total };
      })
      .filter((row) => row.total > 0);

    const hasUnassigned = analysis.unassignedStudents.length > 0;
    const hasUnassignedTags = rows.some((r) => r.unassigned > 0);
    const uniqueTaggedStudents = analysis.activeStudents.filter(
      (s) => s.considerations.length > 0 || isTransferStudent(s),
    ).length;

    return {
      rows,
      hasUnassignedColumn: hasUnassigned && hasUnassignedTags,
      uniqueTaggedStudents,
      orderedTags,
    };
  }, [
    room.considerationTags,
    analysis.activeStudents,
    analysis.newClasses,
    analysis.unassignedStudents,
  ]);

  const maxConsiderationRows = useMemo(() => {
    if (boardConsiderationSummary.rows.length === 0) return 0;
    let maxRows = 0;
    for (let idx = 0; idx < analysis.newClasses.length; idx += 1) {
      const activeCount = boardConsiderationSummary.rows.filter(
        (row) => (row.byClass[idx] ?? 0) > 0,
      ).length;
      const rowsNeeded = Math.ceil(activeCount / 4);
      if (rowsNeeded > maxRows) maxRows = rowsNeeded;
    }
    return maxRows;
  }, [boardConsiderationSummary.rows, analysis.newClasses.length]);

  const boardGroupPresence = useMemo(() => {
    const activeOrigins: number[] = [];
    let hasMale = false;
    let hasFemale = false;

    for (let cNum = 1; cNum <= room.classCount; cNum += 1) {
      let originHasVisible = false;
      for (const nc of analysis.newClasses) {
        for (const s of nc.students) {
          if (isTransferStudent(s)) continue;
          if (!matchesFilter(s)) continue;
          if (s.gender === '남') hasMale = true;
          else hasFemale = true;
          if (s.currentClass === cNum) originHasVisible = true;
        }
      }
      if (originHasVisible) activeOrigins.push(cNum);
    }

    return { activeOrigins, hasMale, hasFemale };
  }, [
    room.classCount,
    analysis.newClasses,
    originClassFilter,
    searchQuery,
    tagFilter,
    isAcademicEnabled,
    academicFilter,
    analysis.homonymNames,
    analysis.similarNameIds,
    similarConflictIds,
    conflictStudentMap,
    analysis.togetherPartnersByStudentId,
  ]);

  const syncBoardGroupHeights = (container: HTMLElement | null) => {
    if (!container) return;
    const elements = Array.from(
      container.querySelectorAll<HTMLElement>('[data-sync-group]'),
    );
    if (elements.length === 0) return;

    for (const el of elements) {
      el.style.minHeight = '';
    }

    const maxHeights = new Map<string, number>();
    for (const el of elements) {
      const key = el.dataset.syncGroup;
      if (!key) continue;
      const h = Math.ceil(el.getBoundingClientRect().height);
      const prev = maxHeights.get(key) ?? 0;
      if (h > prev) maxHeights.set(key, h);
    }

    for (const el of elements) {
      const key = el.dataset.syncGroup;
      if (!key) continue;
      const target = maxHeights.get(key);
      if (target && target > 0) {
        el.style.minHeight = `${target}px`;
      }
    }
  };

  useLayoutEffect(() => {
    const activeContainer = isFullscreen
      ? fullscreenBoardRef.current
      : workspaceTab === 'board'
        ? normalBoardRef.current
        : null;
    if (!activeContainer) return;

    syncBoardGroupHeights(activeContainer);

    if (typeof ResizeObserver === 'undefined') return;
    let lastWidth = Math.round(activeContainer.getBoundingClientRect().width);
    let rafId: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      if (nextWidth !== lastWidth) {
        lastWidth = nextWidth;
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
        }
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          syncBoardGroupHeights(activeContainer);
        });
      }
    });
    observer.observe(activeContainer);
    return () => {
      observer.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    isFullscreen,
    workspaceTab,
    fullscreenMode,
    fullscreenScale,
    boardViewStyle,
    boardDisplayMode,
    genderDisplayMode,
    boardColumnsMode,
    showDetails,
    showOriginBadge,
    originClassFilter,
    searchQuery,
    tagFilter,
    isAcademicEnabled,
    academicFilter,
    collapsedClasses,
    fullscreenShowAcademicLevel,
    analysis.newClasses,
    room.classCount,
    room.nextClassCount,
    maxConsiderationRows,
  ]);

  const assignedCount = analysis.totalActive - analysis.unassignedStudents.length;
  const assignRate =
    analysis.totalActive > 0 ? Math.round((assignedCount / analysis.totalActive) * 100) : 0;
  const rosterReadyCount = useMemo(
    () => sheets.filter((sh) => sh.students.length > 0).length,
    [sheets],
  );
  const gradeAcademicSummary = useMemo(() => {
    let high = 0;
    let mid = 0;
    let low = 0;
    let unset = 0;
    for (const s of analysis.activeStudents) {
      if (isTransferStudent(s)) continue;
      if (s.academicLevel === '상') high++;
      else if (s.academicLevel === '중') mid++;
      else if (s.academicLevel === '하') low++;
      else unset++;
    }
    let maxSpread = 0;
    if (analysis.newClasses.length > 1) {
      const highs = analysis.newClasses.map((nc) => nc.academicCounts.high);
      const mids = analysis.newClasses.map((nc) => nc.academicCounts.mid);
      const lows = analysis.newClasses.map((nc) => nc.academicCounts.low);
      maxSpread = Math.max(
        Math.max(...highs) - Math.min(...highs),
        Math.max(...mids) - Math.min(...mids),
        Math.max(...lows) - Math.min(...lows),
      );
    }
    return { high, mid, low, unset, maxSpread };
  }, [analysis.activeStudents, analysis.newClasses]);
  const newClassRangeText = getNewClassRangeLabel(room.nextClassCount);
  const hasActiveFilters =
    originClassFilter > 0 ||
    tagFilter !== 'all' ||
    (isAcademicEnabled && academicFilter !== 'all') ||
    searchQuery.trim().length > 0;
  const hasCustomViewSettings =
    boardViewStyle !== 'byOrigin' ||
    boardDisplayMode !== 'tile' ||
    genderDisplayMode !== 'icon' ||
    boardColumnsMode !== 'auto' ||
    !showOriginBadge ||
    !showDetails ||
    (isFullscreen && isAcademicEnabled && !fullscreenShowAcademicLevel);
  const handleResetFilters = () => {
    setSearchQuery('');
    setOriginClassFilter(0);
    setTagFilter('all');
    setAcademicFilter('all');
  };

  const renderStudentSubInfo = (
    student: StudentRecord,
    compactOnlyAlerts = false,
    scale = 0,
  ) => {
    const conflict = conflictStudentMap.get(student.id);
    const hasConflict = Boolean(conflict);
    const isTransfer = isTransferStudent(student);
    const isHomonym = analysis.homonymNames.has(student.name.trim());
    const otherConsiderations = student.considerations.filter((tag) => !isTransferTag(tag));
    const hasOtherConsiderations = otherConsiderations.length > 0;
    const hasSeparation = student.separationTargets.length > 0;
    const togetherLabels = getTogetherLabelsForStudent(student);
    const hasTogether = togetherLabels.length > 0;

    const subTextSizeClass =
      scale >= 3
        ? 'text-[13px]'
        : scale === 2
          ? 'text-xs'
          : scale === 1
            ? 'text-xs'
            : 'text-2xs';

    const conflictTextClass =
      conflict?.severity === 'warning'
        ? 'font-semibold text-amber-700 dark:text-amber-300'
        : 'font-semibold text-red-600 dark:text-red-400';

    if (compactOnlyAlerts) {
      if (!hasConflict && !isTransfer && !hasTogether) return null;
      return (
        <div className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 ${subTextSizeClass} leading-snug`}>
          {conflict && <span className={conflictTextClass}>[{conflict.labels.join('/')}]</span>}
          {hasTogether && (
            <span className="font-medium text-teal-700 dark:text-teal-300">
              함께:{togetherLabels.join(',')}
            </span>
          )}
          {isTransfer && (
            <span className="font-medium text-amber-700 dark:text-amber-300">전출예정</span>
          )}
        </div>
      );
    }

    if (
      !hasConflict &&
      !isTransfer &&
      !isHomonym &&
      !hasOtherConsiderations &&
      !hasSeparation &&
      !hasTogether
    ) {
      return null;
    }

    return (
      <div className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${subTextSizeClass} leading-snug text-[#5A5A60] dark:text-[#B0B0B8]`}>
        {conflict && <span className={conflictTextClass}>[{conflict.labels.join('/')}]</span>}
        {isTransfer && (
          <span className="font-semibold text-amber-700 dark:text-amber-300">전출예정</span>
        )}
        {!hasConflict && isHomonym && (
          <span className="font-medium text-amber-700 dark:text-amber-400">동명이인</span>
        )}
        {hasOtherConsiderations && <span>{otherConsiderations.join(' · ')}</span>}
        {hasTogether && (
          <span className="font-medium text-teal-700 dark:text-teal-300">
            함께:{togetherLabels.join(', ')}
          </span>
        )}
        {hasSeparation && (
          <span className="text-[#424245] dark:text-[#D1D1D6]">
            분리:{student.separationTargets.join(',')}
          </span>
        )}
      </div>
    );
  };

  const renderFlatStudentRow = (
    student: StudentRecord,
    scale = 0,
    hideAcademicBadge = false,
  ) => {
    const conflict = conflictStudentMap.get(student.id);
    const originTheme = getClassColorTheme(student.currentClass);
    const subInfo = renderStudentSubInfo(student, !showDetails, scale);
    const newNum = newNumberByStudentId.get(student.id);
    const isTransfer = isTransferStudent(student);
    const isLinkedDragHighlight =
      Boolean(draggingStudent) &&
      draggingStudent?.studentId !== student.id &&
      draggingGroupIds.has(student.id);

    const rowPadClass =
      scale >= 3
        ? 'px-3.5 py-2.5'
        : scale === 2
          ? 'px-3.5 py-2'
          : scale === 1
            ? 'px-3 py-2'
            : 'px-3 py-1.5';
    const nameTextClass =
      scale >= 3
        ? 'text-[17px] font-semibold'
        : scale === 2
          ? 'text-[15px] font-semibold'
          : scale === 1
            ? 'text-sm font-medium'
            : 'text-xs font-medium';
    const metaTextClass =
      scale >= 3
        ? 'text-[13px]'
        : scale === 2
          ? 'text-xs'
          : scale === 1
            ? 'text-xs'
            : 'text-2xs';
    const genderIconSize: 'md' | 'lg' | 'xl' =
      scale >= 3 ? 'xl' : scale === 2 ? 'lg' : 'md';
    const subIndentClass = showOriginBadge
      ? scale >= 3
        ? 'pl-[4.725rem]'
        : scale >= 2
          ? 'pl-[4.725rem]'
          : scale === 1
            ? 'pl-[4.325rem]'
            : 'pl-[4.075rem]'
      : scale >= 1
        ? 'pl-[1.875rem]'
        : 'pl-[1.625rem]';
    const newNumWidthClass = scale >= 1 ? 'w-6' : 'w-5';
    const originBadgeWidthClass = scale >= 2 ? 'w-[2.85rem]' : 'w-[2.45rem]';

    return (
      <div
        key={student.id}
        draggable
        title={student.assignedClass > 0 ? '드래그하여 반 이동' : '드래그하여 반 배정'}
        onDragStart={() =>
          setDraggingStudent({
            studentId: student.id,
            originClass: student.currentClass,
          })
        }
        onDragEnd={() => {
          setDraggingStudent(null);
          setDragOverClass(null);
        }}
        className={`group ${rowPadClass} transition-colors duration-150 cursor-grab active:cursor-grabbing select-none ${
          isLinkedDragHighlight
            ? 'bg-teal-500/15 ring-1 ring-inset ring-teal-500/60'
            : conflict?.severity === 'error'
              ? 'bg-red-500/[0.06] dark:bg-red-500/[0.12]'
              : conflict?.severity === 'warning'
                ? 'bg-amber-500/[0.08] dark:bg-amber-500/[0.14]'
                : isTransfer
                  ? 'bg-amber-500/[0.05] dark:bg-amber-500/[0.1] hover:bg-amber-500/[0.09]'
                  : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {newNum !== undefined && (
              <span
                className={`font-mono-num ${metaTextClass} ${newNumWidthClass} text-right shrink-0 ${
                  isTransfer
                    ? 'font-bold text-amber-700 dark:text-amber-300'
                    : 'text-[var(--color-text-muted)]'
                }`}
                title={isTransfer ? `편성반 ${newNum}번 (전출예정 맨 끝번호)` : `편성반 ${newNum}번`}
              >
                {newNum}
              </span>
            )}
            {showOriginBadge && (
              <span
                className={`inline-flex items-center justify-center ${originBadgeWidthClass} px-1 py-0.5 rounded font-mono-num ${metaTextClass} font-bold leading-none shrink-0 ${originTheme.headerBg} ${originTheme.titleText}`}
                title={`기존 ${student.currentClass}반 ${student.studentNumber}번`}
              >
                {student.currentClass}-{student.studentNumber}
              </span>
            )}
            <GenderBadge gender={student.gender} size={genderIconSize} variant={genderDisplayMode} />
            <span className={`${nameTextClass} text-[var(--color-text-primary)] truncate`}>
              {student.name}
            </span>
            {isAcademicEnabled && !hideAcademicBadge && renderAcademicChip(student.academicLevel, true)}
          </div>

          <select
            aria-label={`${student.name} 반 이동`}
            value=""
            onChange={(e) => {
              if (e.target.value === '') return;
              void handleMoveStudent(
                student.id,
                student.currentClass,
                Number(e.target.value),
              );
            }}
            className="h-7 pointer-coarse:h-9 px-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-subtle)]/70 hover:bg-[var(--color-surface-subtle)] focus:bg-[var(--color-surface)] text-2xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 opacity-80 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-150 cursor-pointer shrink-0"
          >
            <option value="" disabled hidden>
              이동
            </option>
            {Array.from({ length: room.nextClassCount }, (_, i) => i + 1)
              .filter((cNum) => cNum !== student.assignedClass)
              .map((cNum) => (
                <option key={cNum} value={cNum}>
                  {getNewClassLabel(cNum)}
                </option>
              ))}
            <option value={0}>미배정</option>
          </select>
        </div>

        {subInfo && <div className={subIndentClass}>{subInfo}</div>}
      </div>
    );
  };

  const renderBoardStudentTile = (student: StudentRecord) => {
    const conflict = conflictStudentMap.get(student.id);
    const originTheme = getClassColorTheme(student.currentClass);
    const isTransfer = isTransferStudent(student);
    const isHomonym = analysis.homonymNames.has(student.name.trim());
    const newNum = newNumberByStudentId.get(student.id);
    const otherTags = student.considerations.filter((t) => !isTransferTag(t));
    const togetherLabels = getTogetherLabelsForStudent(student);
    const hasTogether = togetherLabels.length > 0;
    const isLinkedDragHighlight =
      Boolean(draggingStudent) &&
      draggingStudent?.studentId !== student.id &&
      draggingGroupIds.has(student.id);
    const isQuickOpen = quickAssignTarget?.student.id === student.id;

    const statusTag = conflict ? (
      <span
        className={`truncate font-semibold ${
          conflict.severity === 'warning'
            ? 'text-amber-700 dark:text-amber-300'
            : 'text-red-600 dark:text-red-400'
        }`}
      >
        {conflict.labels[0]}
      </span>
    ) : isTransfer ? (
      <span className="truncate font-semibold text-amber-700 dark:text-amber-300">전출</span>
    ) : hasTogether ? (
      <span className="truncate font-semibold text-teal-700 dark:text-teal-300">함께</span>
    ) : isHomonym ? (
      <span className="truncate font-medium text-amber-700 dark:text-amber-400">동명</span>
    ) : showDetails && otherTags.length > 0 ? (
      <span className="truncate text-[var(--color-text-secondary)]">{otherTags[0]}</span>
    ) : showDetails && student.separationTargets.length > 0 ? (
      <span className="truncate text-[var(--color-text-secondary)]">분리</span>
    ) : null;

    const tooltipParts = [
      `기존 ${student.currentClass}반 ${student.studentNumber}번 ${student.name} (${student.gender})`,
      newNum ? `신배정 ${getNewClassLabel(student.assignedClass)} ${newNum}번` : '미배정',
      isAcademicEnabled && student.academicLevel ? `학업수준: ${student.academicLevel}` : '',
      isTransfer ? '전출예정(맨 뒷번호)' : '',
      conflict ? `주의/충돌: ${conflict.labels.join(', ')}` : '',
      otherTags.length > 0 ? `참고: ${otherTags.join(', ')}` : '',
      hasTogether ? `함께배정: ${togetherLabels.join(', ')}` : '',
      student.separationTargets.length > 0 ? `분리: ${student.separationTargets.join(', ')}` : '',
      student.note ? `비고: ${student.note}` : '',
    ].filter(Boolean);

    return (
      <button
        key={student.id}
        type="button"
        data-quick-assign-trigger="true"
        draggable
        title={`${tooltipParts.join(' · ')} (클릭하여 반 이동)`}
        onClick={(e) => {
          e.stopPropagation();
          openQuickAssignForElement(student, e.currentTarget);
        }}
        onDragStart={() => {
          setQuickAssignTarget(null);
          setDraggingStudent({
            studentId: student.id,
            originClass: student.currentClass,
          });
        }}
        onDragEnd={() => {
          setDraggingStudent(null);
          setDragOverClass(null);
        }}
        className={`group w-full flex flex-col justify-between text-left rounded-lg border px-2 py-1.5 transition-colors duration-150 cursor-pointer select-none ${
          isQuickOpen
            ? 'ring-2 ring-[var(--color-primary)] border-[var(--color-primary)] bg-[var(--color-primary-soft)]/50'
            : isLinkedDragHighlight
              ? 'bg-teal-500/15 border-teal-500 ring-1 ring-teal-500/60'
              : conflict?.severity === 'error'
                ? 'bg-red-500/[0.08] dark:bg-red-500/[0.15] border-red-400/60 hover:border-red-500'
                : conflict?.severity === 'warning'
                  ? 'bg-amber-500/[0.09] dark:bg-amber-500/[0.16] border-amber-400/60 hover:border-amber-500'
                  : isTransfer
                    ? 'bg-amber-50 dark:bg-amber-500/[0.14] border-amber-400/50 hover:border-amber-500'
                    : 'bg-[var(--color-surface-subtle)]/70 hover:bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] hover:border-[var(--color-border)]'
        }`}
      >
        <div className="flex items-center justify-between gap-1 min-w-0 w-full">
          <div className="flex items-center gap-1 min-w-0">
            {newNum !== undefined && (
              <span
                className={`font-mono-num text-[10px] w-4 text-right shrink-0 ${
                  isTransfer
                    ? 'font-bold text-amber-700 dark:text-amber-300'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                {newNum}
              </span>
            )}
            <span className="text-xs font-semibold leading-tight text-[var(--color-text-primary)] truncate">
              {student.name}
            </span>
          </div>
          <GenderBadge gender={student.gender} size="sm" variant={genderDisplayMode} />
        </div>

        {(showOriginBadge || statusTag || (isAcademicEnabled && student.academicLevel)) && (
          <div className="mt-1 flex items-center justify-between gap-1 text-[10px] leading-none min-w-0 w-full">
            <div className="flex items-center gap-1 min-w-0">
              {showOriginBadge && (
                <span
                  className={`inline-flex items-center justify-center min-w-[2.15rem] px-1 py-0.5 rounded font-mono-num font-bold shrink-0 ${originTheme.headerBg} ${originTheme.titleText}`}
                >
                  {student.currentClass}-{student.studentNumber}
                </span>
              )}
              {statusTag}
            </div>
            {isAcademicEnabled && renderAcademicChip(student.academicLevel, true)}
          </div>
        )}
      </button>
    );
  };

  const getOrderedStudentsForClass = (students: StudentRecord[]): StudentRecord[] =>
    orderStudentsForClass(students, boardViewStyle);

  const renderNewClassStudentList = (
    orderedVisible: StudentRecord[],
    scale = 0,
    hideAcademicBadge = false,
    displayMode: BoardDisplayMode = 'list',
  ) => {
    const headerTextClass =
      scale >= 3 ? 'text-[13px]' : scale >= 1 ? 'text-xs' : 'text-2xs';
    const headerPadClass = scale >= 2 ? 'px-3.5 py-1.5' : 'px-3 py-1';
    const useTiles = displayMode === 'tile';

    const regularStudents = orderedVisible.filter((s) => !isTransferStudent(s));
    const transferStudents = orderedVisible.filter(isTransferStudent);
    const maleList = regularStudents.filter((s) => s.gender === '남');
    const femaleList = regularStudents.filter((s) => s.gender === '여');

    const renderGroupStudents = (list: StudentRecord[]) =>
      useTiles ? (
        <div className="p-2 grid grid-cols-2 xl:grid-cols-3 gap-1.5 content-start">
          {list.map((student) => renderBoardStudentTile(student))}
        </div>
      ) : (
        <div className="divide-y divide-[var(--color-border-subtle)]">
          {list.map((student) => renderFlatStudentRow(student, scale, hideAcademicBadge))}
        </div>
      );

    if (boardViewStyle === 'byOrigin') {
      if (boardGroupPresence.activeOrigins.length === 0 && transferStudents.length === 0) {
        return (
          <div className="py-12 px-3 text-center text-2xs text-[var(--color-text-muted)]">
            배정된 학생 없음
          </div>
        );
      }

      return (
        <div>
          {boardGroupPresence.activeOrigins.map((cNum, gIdx) => {
            const groupStudents = regularStudents.filter((s) => s.currentClass === cNum);
            const gTheme = getClassColorTheme(cNum);
            const gMale = groupStudents.filter((s) => s.gender === '남').length;
            const gFemale = groupStudents.filter((s) => s.gender === '여').length;
            return (
              <div key={cNum} data-sync-group={`origin-${cNum}`}>
                <div
                  className={`${headerPadClass} bg-[var(--color-surface-subtle)] ${
                    gIdx === 0 ? 'border-b' : 'border-y'
                  } border-[var(--color-border-subtle)] flex items-center justify-between gap-2`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-2 h-2 rounded-xs shrink-0 ${gTheme.swatchBg}`} />
                    <span className={`${headerTextClass} font-bold ${gTheme.titleText}`}>
                      {cNum}반
                    </span>
                  </div>
                  <div className={`flex items-center gap-1.5 ${headerTextClass} font-mono-num shrink-0`}>
                    <span className="text-sky-700 dark:text-sky-400 font-medium">
                      남{gMale}
                    </span>
                    <span className="text-rose-700 dark:text-rose-400 font-medium">
                      여{gFemale}
                    </span>
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {groupStudents.length}명
                    </span>
                  </div>
                </div>
                {groupStudents.length > 0 ? (
                  renderGroupStudents(groupStudents)
                ) : (
                  <div className="py-2 px-3 text-center text-2xs text-[var(--color-text-muted)]">
                    없음
                  </div>
                )}
              </div>
            );
          })}
          {transferStudents.length > 0 && (
            <div>
              <div className={`${headerPadClass} bg-amber-500/[0.08] dark:bg-amber-500/[0.14] border-y border-amber-500/20 flex items-center justify-between ${headerTextClass}`}>
                <span className="font-semibold text-[var(--color-warning)]">
                  전출예정 (뒷번호)
                </span>
                <span className="font-mono-num text-[var(--color-warning)]">
                  {transferStudents.length}명
                </span>
              </div>
              {renderGroupStudents(transferStudents)}
            </div>
          )}
        </div>
      );
    }

    if (boardViewStyle === 'byGender') {
      if (
        !boardGroupPresence.hasMale &&
        !boardGroupPresence.hasFemale &&
        transferStudents.length === 0
      ) {
        return (
          <div className="py-12 px-3 text-center text-2xs text-[var(--color-text-muted)]">
            배정된 학생 없음
          </div>
        );
      }

      return (
        <div>
          {boardGroupPresence.hasMale && (
            <div data-sync-group="gender-male">
              <div className={`${headerPadClass} bg-[var(--color-surface-subtle)] border-b border-[var(--color-border-subtle)] flex items-center justify-between ${headerTextClass}`}>
                <span className="inline-flex items-center gap-1.5 font-semibold text-sky-700 dark:text-sky-300">
                  <GenderBadge gender="남" size="xs" variant={genderDisplayMode} />
                  남학생
                </span>
                <span className="font-mono-num text-[var(--color-text-secondary)]">
                  {maleList.length}명
                </span>
              </div>
              {maleList.length > 0 ? (
                renderGroupStudents(maleList)
              ) : (
                <div className="py-2 px-3 text-center text-2xs text-[var(--color-text-muted)]">
                  없음
                </div>
              )}
            </div>
          )}
          {boardGroupPresence.hasFemale && (
            <div data-sync-group="gender-female">
              <div
                className={`${headerPadClass} bg-[var(--color-surface-subtle)] ${
                  boardGroupPresence.hasMale ? 'border-y' : 'border-b'
                } border-[var(--color-border-subtle)] flex items-center justify-between ${headerTextClass}`}
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
                  <GenderBadge gender="여" size="xs" variant={genderDisplayMode} />
                  여학생
                </span>
                <span className="font-mono-num text-[var(--color-text-secondary)]">
                  {femaleList.length}명
                </span>
              </div>
              {femaleList.length > 0 ? (
                renderGroupStudents(femaleList)
              ) : (
                <div className="py-2 px-3 text-center text-2xs text-[var(--color-text-muted)]">
                  없음
                </div>
              )}
            </div>
          )}
          {transferStudents.length > 0 && (
            <div>
              <div className={`${headerPadClass} bg-amber-500/[0.08] dark:bg-amber-500/[0.14] border-y border-amber-500/20 flex items-center justify-between ${headerTextClass}`}>
                <span className="font-semibold text-[var(--color-warning)]">
                  전출예정 (뒷번호)
                </span>
                <span className="font-mono-num text-[var(--color-warning)]">
                  {transferStudents.length}명
                </span>
              </div>
              {renderGroupStudents(transferStudents)}
            </div>
          )}
        </div>
      );
    }

    if (orderedVisible.length === 0) {
      return (
        <div className="py-12 px-3 text-center text-2xs text-[var(--color-text-muted)]">
          배정된 학생 없음
        </div>
      );
    }

    return (
      <div>
        <div data-sync-group="name-regular">
          {renderGroupStudents(regularStudents)}
        </div>
        {transferStudents.length > 0 && (
          <div>
            <div className={`${headerPadClass} bg-amber-500/[0.08] dark:bg-amber-500/[0.14] border-y border-amber-500/20 flex items-center justify-between ${headerTextClass}`}>
              <span className="font-semibold text-[var(--color-warning)]">
                전출예정 (뒷번호)
              </span>
              <span className="font-mono-num text-[var(--color-warning)]">
                {transferStudents.length}명
              </span>
            </div>
            {renderGroupStudents(transferStudents)}
          </div>
        )}
      </div>
    );
  };

  const renderClassConsiderationsFooter = (
    nc: (typeof analysis.newClasses)[number],
    ncIndex: number,
  ) => {
    if (maxConsiderationRows === 0) return null;

    const activeClassTags = boardConsiderationSummary.rows
      .map((row) => ({
        tag: row.tag,
        count: row.byClass[ncIndex] ?? 0,
      }))
      .filter((item) => item.count > 0);

    const taggedClassStudentCount = nc.students.filter(
      (s) => s.considerations.length > 0 || isTransferStudent(s),
    ).length;

    const rowHeightClass =
      CONSIDERATION_ROW_MIN_HEIGHT_CLASSES[
        Math.min(maxConsiderationRows, CONSIDERATION_ROW_MIN_HEIGHT_CLASSES.length - 1)
      ] ?? 'min-h-[1.75rem]';

    return (
      <div
        data-sync-group="consideration-footer"
        className="shrink-0 px-2.5 py-2 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/55"
      >
        <div className="flex items-center justify-between gap-1 mb-1.5">
          <span className="text-[11px] font-semibold text-[var(--color-text-secondary)]">
            배정참고사항
          </span>
          <span className="text-[11px] font-mono-num text-[var(--color-text-muted)]">
            {taggedClassStudentCount}명
          </span>
        </div>
        {activeClassTags.length === 0 ? (
          <div
            className={`${rowHeightClass} flex items-center justify-center text-[11px] text-[var(--color-text-muted)]`}
          >
            없음
          </div>
        ) : (
          <div
            className={`grid grid-cols-4 auto-rows-[1.75rem] gap-1 content-start ${rowHeightClass}`}
          >
            {activeClassTags.map(({ tag, count }) => {
              const filterKey = isTransferTag(tag) ? 'transferred' : tag;
              const isFilterActive = tagFilter === filterKey;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setTagFilter(isFilterActive ? 'all' : filterKey)}
                  title={`${tag} 학생만 보기 (${count}명)`}
                  className={`h-7 px-1.5 rounded text-[10px] leading-none font-medium flex items-center justify-between gap-0.5 min-w-0 transition-colors duration-150 cursor-pointer ${
                    isFilterActive
                      ? 'bg-[var(--color-primary-solid)] text-white'
                      : 'bg-[var(--color-surface)] border border-[var(--color-border-subtle)] text-[var(--color-text-primary)] hover:border-[var(--color-primary)]/40'
                  }`}
                >
                  <span className="truncate min-w-0">{tag}</span>
                  <span
                    className={`font-mono-num font-bold shrink-0 ${
                      isFilterActive ? 'text-white/90' : 'text-[var(--color-primary)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderConsiderationSummaryTable = () => (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed min-w-[540px] text-left border-collapse text-xs">
        <colgroup>
          <col className="w-[152px]" />
          {analysis.newClasses.map((nc) => (
            <col key={nc.classNumber} />
          ))}
          {boardConsiderationSummary.hasUnassignedColumn && <col />}
          <col className="w-[68px]" />
        </colgroup>
        <thead>
          <tr className="border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/35 text-2xs font-semibold text-[var(--color-text-secondary)]">
            <th className="py-2 px-3.5 whitespace-nowrap">배정참고사항</th>
            {analysis.newClasses.map((nc) => (
              <th
                key={nc.classNumber}
                className="py-2 px-2.5 text-center whitespace-nowrap"
              >
                {getNewClassLabel(nc.classNumber)}
              </th>
            ))}
            {boardConsiderationSummary.hasUnassignedColumn && (
              <th className="py-2 px-2.5 text-center whitespace-nowrap text-[var(--color-warning)]">
                미배정
              </th>
            )}
            <th className="py-2 px-3 text-center whitespace-nowrap bg-[var(--color-surface-subtle)]/60">
              합계
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-border-subtle)]">
          {boardConsiderationSummary.rows.map((row) => {
            const filterKey = isTransferTag(row.tag) ? 'transferred' : row.tag;
            const isRowActive = tagFilter === filterKey;
            return (
              <tr
                key={row.tag}
                onClick={() => setTagFilter(isRowActive ? 'all' : filterKey)}
                className={`transition-colors duration-150 cursor-pointer ${
                  isRowActive
                    ? 'bg-[var(--color-primary-soft)]'
                    : 'hover:bg-[var(--color-surface-subtle)]/55'
                }`}
              >
                <td className="py-2 px-3.5 font-medium text-[var(--color-text-primary)] whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5">
                    {row.tag}
                    {isRowActive && (
                      <span className="text-[10px] font-semibold text-[var(--color-primary)]">
                        필터중
                      </span>
                    )}
                  </span>
                </td>
                {row.byClass.map((count, cIdx) => (
                  <td
                    key={analysis.newClasses[cIdx].classNumber}
                    className={`py-2 px-2.5 text-center font-mono-num whitespace-nowrap ${
                      count > 0
                        ? 'font-semibold text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    {count}
                  </td>
                ))}
                {boardConsiderationSummary.hasUnassignedColumn && (
                  <td
                    className={`py-2 px-2.5 text-center font-mono-num whitespace-nowrap ${
                      row.unassigned > 0
                        ? 'font-semibold text-[var(--color-warning)]'
                        : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    {row.unassigned}
                  </td>
                )}
                <td className="py-2 px-3 text-center font-mono-num font-bold text-[var(--color-primary)] bg-[var(--color-surface-subtle)]/40 whitespace-nowrap">
                  {row.total}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const renderFullscreenStudentTile = (
    student: StudentRecord,
    showNewNum = true,
    scale = 0,
  ) => {
    const conflict = conflictStudentMap.get(student.id);
    const originTheme = getClassColorTheme(student.currentClass);
    const isTransfer = isTransferStudent(student);
    const isHomonym = analysis.homonymNames.has(student.name.trim());
    const newNum = showNewNum ? newNumberByStudentId.get(student.id) : undefined;
    const otherTags = student.considerations.filter((t) => !isTransferTag(t));
    const togetherLabels = getTogetherLabelsForStudent(student);
    const hasTogether = togetherLabels.length > 0;
    const isLinkedDragHighlight =
      Boolean(draggingStudent) &&
      draggingStudent?.studentId !== student.id &&
      draggingGroupIds.has(student.id);

    const tilePadClass =
      scale >= 3
        ? 'px-3 py-2.5'
        : scale === 2
          ? 'px-2.5 py-2'
          : scale === 1
            ? 'px-2.5 py-2'
            : 'px-2 py-1.5';
    const tileNameClass =
      scale >= 3
        ? 'text-[19px]'
        : scale === 2
          ? 'text-[17px]'
          : scale === 1
            ? 'text-[15px]'
            : 'text-[13px]';
    const tileMetaClass =
      scale >= 3
        ? 'text-[13px]'
        : scale === 2
          ? 'text-xs'
          : scale === 1
            ? 'text-[11px]'
            : 'text-[10px]';
    const tileIconSize: 'md' | 'lg' | 'xl' =
      scale >= 3 ? 'xl' : scale === 2 ? 'lg' : 'md';

    const tooltipParts = [
      `기존 ${student.currentClass}반 ${student.studentNumber}번 ${student.name} (${student.gender})`,
      newNum ? `신배정 ${getNewClassLabel(student.assignedClass)} ${newNum}번` : '미배정',
      isTransfer ? '전출예정(맨 뒷번호)' : '',
      conflict ? `주의/충돌: ${conflict.labels.join(', ')}` : '',
      otherTags.length > 0 ? `참고: ${otherTags.join(', ')}` : '',
      hasTogether ? `함께배정: ${togetherLabels.join(', ')} (이동 시 동반 이동)` : '',
      student.separationTargets.length > 0 ? `분리: ${student.separationTargets.join(', ')}` : '',
      student.note ? `비고: ${student.note}` : '',
    ].filter(Boolean);

    const statusTag = conflict ? (
      <span
        className={`truncate font-semibold ${
          conflict.severity === 'warning'
            ? 'text-amber-700 dark:text-amber-300'
            : 'text-red-600 dark:text-red-400'
        }`}
      >
        {conflict.labels[0]}
      </span>
    ) : isTransfer ? (
      <span className="truncate font-semibold text-amber-700 dark:text-amber-300">전출</span>
    ) : hasTogether ? (
      <span className="truncate font-semibold text-teal-700 dark:text-teal-300">함께</span>
    ) : isHomonym ? (
      <span className="truncate font-medium text-amber-700 dark:text-amber-400">동명</span>
    ) : showDetails && otherTags.length > 0 ? (
      <span className="truncate text-[var(--color-text-secondary)]">{otherTags[0]}</span>
    ) : showDetails && student.separationTargets.length > 0 ? (
      <span className="truncate text-[var(--color-text-secondary)]">분리</span>
    ) : null;

    const showFsAcademic = isAcademicEnabled && fullscreenShowAcademicLevel && Boolean(student.academicLevel);

    return (
      <div
        key={student.id}
        data-quick-assign-trigger="true"
        draggable
        title={tooltipParts.join(' · ')}
        onClick={(e) => {
          e.stopPropagation();
          openQuickAssignForElement(student, e.currentTarget);
        }}
        onDragStart={() => {
          setQuickAssignTarget(null);
          setDraggingStudent({
            studentId: student.id,
            originClass: student.currentClass,
          });
        }}
        onDragEnd={() => {
          setDraggingStudent(null);
          setDragOverClass(null);
        }}
        className={`group h-full flex flex-col justify-between text-left rounded-lg border ${tilePadClass} transition-colors duration-150 cursor-pointer select-none ${
          quickAssignTarget?.student.id === student.id
            ? 'ring-2 ring-[var(--color-primary)] border-[var(--color-primary)] bg-[var(--color-primary-soft)]/50'
            : isLinkedDragHighlight
              ? 'bg-teal-500/15 border-teal-500 ring-1 ring-teal-500/60'
              : conflict?.severity === 'error'
                ? 'bg-red-500/[0.08] dark:bg-red-500/[0.15] border-red-400/60 hover:border-red-500'
                : conflict?.severity === 'warning'
                  ? 'bg-amber-500/[0.09] dark:bg-amber-500/[0.16] border-amber-400/60 hover:border-amber-500'
                  : isTransfer
                    ? 'bg-amber-50 dark:bg-amber-500/[0.14] border-amber-400/50 hover:border-amber-500'
                    : 'bg-[var(--color-surface-subtle)]/70 hover:bg-[var(--color-surface-subtle)] border-[var(--color-border-subtle)] hover:border-[var(--color-border)]'
        }`}
      >
        <div className="flex items-center justify-between gap-1 min-w-0">
          <div className="flex items-center gap-1 min-w-0">
            {newNum !== undefined && (
              <span
                className={`font-mono-num ${tileMetaClass} ${
                  scale >= 1 ? 'w-5' : 'w-4'
                } text-right shrink-0 ${
                  isTransfer
                    ? 'font-bold text-amber-700 dark:text-amber-300'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                {newNum}
              </span>
            )}
            <span className={`${tileNameClass} font-semibold leading-tight text-[var(--color-text-primary)] truncate`}>
              {student.name}
            </span>
          </div>
          <GenderBadge gender={student.gender} size={tileIconSize} variant={genderDisplayMode} />
        </div>

        {(showOriginBadge || statusTag || showFsAcademic) && (
          <div
            className={`mt-1.5 flex items-center ${
              showOriginBadge || showFsAcademic ? 'justify-between' : 'justify-start'
            } gap-1 ${tileMetaClass} leading-none min-w-0`}
          >
            <div className="flex items-center gap-1 min-w-0">
              {showOriginBadge && (
                <span
                  className={`inline-flex items-center justify-center min-w-[2.25rem] px-1 py-0.5 rounded font-mono-num font-bold shrink-0 ${originTheme.headerBg} ${originTheme.titleText}`}
                >
                  {student.currentClass}-{student.studentNumber}
                </span>
              )}
              {statusTag}
            </div>
            {showFsAcademic && renderAcademicChip(student.academicLevel, true)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="w-full space-y-5">
      {/* 1. Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)]">
          학년현황판 · {newClassRangeText}
        </h1>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={analysis.totalActive === 0}
            onClick={handleEnterFullscreen}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-40 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            전체 화면
          </button>
          <button
            type="button"
            disabled={busy || assignedCount === 0}
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-40 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            초기화
          </button>
          {prevAssignmentSnapshot !== null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUndoAutoAssign()}
              title="방금 실행한 자동 편성을 이전 배정 상태로 되돌리기"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-40 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              되돌리기
            </button>
          )}
          <button
            type="button"
            disabled={busy || analysis.totalActive === 0}
            onClick={() => void handleAutoAssign()}
            title="전체 학생을 신학년도 반에 균등 자동 편성"
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 text-white text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {busy ? '편성 중...' : '자동 편성'}
          </button>
        </div>
      </div>

      <AssignmentPlanBar
        plans={plans}
        activePlanId={activePlanId}
        defaultNextClassCount={defaultNextClassCount}
        defaultMaxStudentsPerClass={defaultMaxStudentsPerClass}
        onSelectPlan={onSelectPlan}
        onRequestCreate={onRequestCreatePlan}
        onRequestEdit={onRequestEditPlan}
        onRequestDelete={onRequestDeletePlan}
      />

      {/* 1.5 KPI Summary Strip (Flat 4-column bar) */}
      <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        <div className="px-4 py-3 flex flex-col justify-center border-r border-b lg:border-b-0 border-[var(--color-border-subtle)]">
          <div className="text-2xs font-medium text-[var(--color-text-secondary)]">편성 대상 인원</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-lg font-bold font-mono-num text-[var(--color-text-primary)]">
              {analysis.totalActive}명
            </span>
            <span className="inline-flex items-center gap-1.5 text-2xs font-mono-num text-[var(--color-text-secondary)]">
              <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-medium">
                <GenderBadge gender="남" size="xs" variant={genderDisplayMode} />
                {analysis.totalMale}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                <GenderBadge gender="여" size="xs" variant={genderDisplayMode} />
                {analysis.totalFemale}
              </span>
            </span>
            {analysis.transferredStudents.length > 0 && (
              <span className="text-2xs font-mono-num text-[var(--color-warning)]">
                · 전출 {analysis.transferredStudents.length}
              </span>
            )}
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-center border-b lg:border-b-0 lg:border-r border-[var(--color-border-subtle)]">
          <div className="flex items-center justify-between text-2xs font-medium text-[var(--color-text-secondary)]">
            <span>편성 진행률</span>
            <span className="font-mono-num">
              {assignedCount}/{analysis.totalActive}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-2.5">
            <span className="text-lg font-bold font-mono-num text-[var(--color-text-primary)]">
              {assignRate}%
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-[var(--color-surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--color-primary-solid)] transition-[width] duration-150"
                style={{ width: `${assignRate}%` }}
              />
            </div>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-center border-r border-[var(--color-border-subtle)]">
          <div className="text-2xs font-medium text-[var(--color-text-secondary)]">충돌 · 주의 현황</div>
          <div className="mt-1 flex items-baseline gap-2">
            {analysis.conflicts.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  setTagFilter((prev) => (prev === 'conflict' ? 'all' : 'conflict'))
                }
                title="클릭하여 충돌·주의 학생 필터 전환"
                className={`inline-flex items-baseline gap-2 text-left rounded-md px-1 -mx-1 py-0.5 transition-colors cursor-pointer ${
                  tagFilter === 'conflict'
                    ? 'bg-red-500/10 ring-1 ring-red-500/35'
                    : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                <span
                  className={`text-lg font-bold font-mono-num ${
                    errorConflicts.length > 0
                      ? 'text-[var(--color-danger)]'
                      : 'text-[var(--color-warning)]'
                  }`}
                >
                  {errorConflicts.length > 0
                    ? `충돌 ${errorConflicts.length}건`
                    : `주의 ${warningConflicts.length}건`}
                </span>
                {errorConflicts.length > 0 && warningConflicts.length > 0 && (
                  <span className="text-2xs font-mono-num text-[var(--color-warning)]">
                    주의 {warningConflicts.length}건
                  </span>
                )}
              </button>
            ) : (
              <span className="text-lg font-bold font-mono-num text-[var(--color-success)]">
                충돌 없음
              </span>
            )}
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col justify-center">
          <div className="flex items-center justify-between gap-2 text-2xs font-medium text-[var(--color-text-secondary)]">
            <span className="whitespace-nowrap">반별 입력 현황</span>
            <button
              type="button"
              disabled={analysis.homonymNames.size === 0}
              onClick={() =>
                setTagFilter((prev) => (prev === 'homonym' ? 'all' : 'homonym'))
              }
              title={
                analysis.homonymNames.size > 0
                  ? '클릭하여 동명이인 학생 필터 전환'
                  : '동명이인 없음'
              }
              className={`font-mono-num rounded px-1 -mr-1 py-0.5 whitespace-nowrap transition-colors ${
                analysis.homonymNames.size === 0
                  ? 'text-[var(--color-text-muted)] cursor-default'
                  : tagFilter === 'homonym'
                    ? 'bg-amber-500/15 text-[var(--color-warning)] font-semibold ring-1 ring-amber-500/40 cursor-pointer'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer'
              }`}
            >
              동명이인 {analysis.homonymNames.size}건
            </button>
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono-num">
            <span className="text-base xl:text-lg font-bold text-[var(--color-text-primary)] whitespace-nowrap">
              명부 {rosterReadyCount}/{room.classCount}
              <span className="mx-1.5 font-normal text-[var(--color-text-muted)]">·</span>
              완료 {analysis.completedClassCount}/{room.classCount}
            </span>
          </div>
        </div>
      </div>

      {/* Conflict / Warning Banner */}
      {analysis.conflicts.length > 0 && (
        <div
          className={`rounded-xl px-4 py-2.5 flex flex-col gap-1.5 border ${
            errorConflicts.length > 0
              ? 'bg-red-500/[0.06] dark:bg-red-500/[0.12] border-red-500/20'
              : 'bg-amber-500/[0.08] dark:bg-amber-500/[0.14] border-amber-500/25'
          }`}
        >
          <div
            className={`flex items-center gap-2 text-xs font-semibold ${
              errorConflicts.length > 0
                ? 'text-red-700 dark:text-red-300'
                : 'text-amber-800 dark:text-amber-300'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>확인 필요 {analysis.conflicts.length}건</span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#424245] dark:text-[#D1D1D6]">
            {analysis.conflicts.map((c) => (
              <span key={c.id}>
                <strong
                  className={
                    c.severity === 'warning'
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-red-700 dark:text-red-300'
                  }
                >
                  {c.title}
                </strong>{' '}
                · {c.detail}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Grade-Level Academic Distribution Summary Bar */}
      {isAcademicEnabled && analysis.totalActive > 0 && (
        <div className="rounded-xl px-4 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold text-[var(--color-text-primary)]">학업수준 분포</span>
            <span className="inline-flex items-center gap-1.5 font-mono-num">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px]">
                상 {gradeAcademicSummary.high}
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-500/12 text-teal-700 dark:text-teal-300 font-semibold text-[11px]">
                중 {gradeAcademicSummary.mid}
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold text-[11px]">
                하 {gradeAcademicSummary.low}
              </span>
              {gradeAcademicSummary.unset > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)] font-medium text-[11px]">
                  미입력 {gradeAcademicSummary.unset}
                </span>
              )}
            </span>
          </div>
          {assignedCount > 0 && analysis.newClasses.length > 1 && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono-num font-semibold ${
                gradeAcademicSummary.maxSpread >= 2
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'bg-teal-500/12 text-teal-700 dark:text-teal-300'
              }`}
            >
              반별 최대 편차 ±{gradeAcademicSummary.maxSpread}명
              {gradeAcademicSummary.maxSpread >= 2 ? ' (재배치 권장)' : ''}
            </span>
          )}
        </div>
      )}

      {/* 2. Single-Row Control Bar + View Settings Popover */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--color-border-subtle)]">
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="h-8 inline-flex items-center p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={() => {
                setWorkspaceTab('board');
                setViewMenuOpen(false);
              }}
              className={`h-7 px-3 inline-flex items-center rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                workspaceTab === 'board'
                  ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              편성반 보드
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkspaceTab('originTable');
                setViewMenuOpen(false);
              }}
              className={`h-7 px-3 inline-flex items-center rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                workspaceTab === 'originTable'
                  ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              기존 반별 표
            </button>
          </div>

          {workspaceTab === 'board' && analysis.totalActive > 0 && (
            <>
              <div
                className="h-8 inline-flex items-center p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] shrink-0"
                role="group"
                aria-label="편성반 보드 보기 형태"
              >
                <button
                  type="button"
                  onClick={() => handleSelectBoardDisplayMode('tile')}
                  title="타일형: 한눈에 보기 및 클릭으로 빠른 반 배정"
                  className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                    boardDisplayMode === 'tile'
                      ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>타일형</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectBoardDisplayMode('list')}
                  title="명단형: 학생별 상세 정보와 반 이동 선택 보기"
                  className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                    boardDisplayMode === 'list'
                      ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>명단형</span>
                </button>
              </div>

              {analysis.newClasses.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleCollapseAll}
                  title={allClassesCollapsed ? '모든 편성반 명단 펼치기' : '모든 편성반 명단 접기 (헤더 요약만 비교)'}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ChevronsUpDown className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                  <span>{allClassesCollapsed ? '전체 펼치기' : '전체 접기'}</span>
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="학생·참고사항 검색"
              className="h-8 pl-8 pr-7 w-40 sm:w-44 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="검색어 지우기"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="기존 반 필터"
            value={originClassFilter}
            onChange={(e) => setOriginClassFilter(Number(e.target.value))}
            className="h-8 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 cursor-pointer"
          >
            <option value={0}>기존반: 전체</option>
            {Array.from({ length: room.classCount }, (_, i) => {
              const cNum = i + 1;
              const teacher = teacherByClass.get(cNum);
              return (
                <option key={cNum} value={cNum}>
                  ● {cNum}반{teacher ? ` (${teacher})` : ''}
                </option>
              );
            })}
          </select>

          <select
            aria-label="참고사항 필터"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 cursor-pointer"
          >
            <option value="all">조건: 전체</option>
            <option value="together">함께배정</option>
            <option value="transferred">전출예정</option>
            <option value="homonym">동명이인</option>
            <option value="similarName">유사 이름</option>
            <option value="conflict">배정 충돌</option>
            {room.considerationTags
              .filter((t) => t !== '전출예정')
              .map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
          </select>

          {isAcademicEnabled && (
            <select
              aria-label="학업수준 필터"
              value={academicFilter}
              onChange={(e) => setAcademicFilter(e.target.value as AcademicFilter)}
              className="h-8 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 cursor-pointer"
            >
              <option value="all">학업: 전체</option>
              <option value="상">상</option>
              <option value="중">중</option>
              <option value="하">하</option>
              <option value="unset">미입력</option>
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[var(--color-primary-soft)] hover:bg-[var(--color-primary)]/20 text-xs font-medium text-[var(--color-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              초기화
              <X className="w-3 h-3" />
            </button>
          )}

          {workspaceTab === 'board' && (
            <div ref={viewMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={viewMenuOpen}
                onClick={() => setViewMenuOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMenuOpen
                    ? 'bg-[var(--color-surface-subtle)] border-[var(--color-primary)]/50 text-[var(--color-text-primary)]'
                    : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]'
                }`}
              >
                <Settings className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                <span>보기</span>
                {hasCustomViewSettings && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--color-primary)]"
                    aria-hidden="true"
                  />
                )}
                <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
              </button>

              {viewMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-64 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-[0_14px_34px_-8px_rgba(0,0,0,0.22)] p-3 space-y-3 z-40"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-1.5">
                      정렬
                    </div>
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
                      {(
                        [
                          ['byOrigin', '기존반순'],
                          ['byName', '이름순'],
                          ['byGender', '성별순'],
                        ] as [BoardViewStyle, string][]
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setBoardViewStyle(val)}
                          className={`h-7 px-2 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                            boardViewStyle === val
                              ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {layoutOptions.length > 0 && (
                    <div>
                      <div className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-1.5">
                        한 줄 열 수
                      </div>
                      <div className="flex flex-wrap gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
                        {layoutOptions.map((opt) => (
                          <button
                            key={String(opt.value)}
                            type="button"
                            onClick={() => handleSelectBoardColumnsMode(opt.value)}
                            title={opt.title}
                            className={`h-7 px-2.5 flex-1 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                              isLayoutOptionActive(opt.value)
                                ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-1.5">
                      성별 표시
                    </div>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
                      {(
                        [
                          ['icon', '아이콘'],
                          ['text', '한글(남·여)'],
                        ] as [GenderDisplayMode, string][]
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => handleSelectGenderDisplayMode(val)}
                          className={`h-7 px-2 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                            genderDisplayMode === val
                              ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--color-border-subtle)] space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--color-text-secondary)]">
                      표시 항목
                    </div>
                    <label className="flex items-center gap-2 py-1 text-xs text-[var(--color-text-primary)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showOriginBadge}
                        onChange={handleToggleOriginBadge}
                        className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                      />
                      <span>기존반·번호 표시</span>
                    </label>
                    <label className="flex items-center gap-2 py-1 text-xs text-[var(--color-text-primary)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showDetails}
                        onChange={() => setShowDetails((prev) => !prev)}
                        className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                      />
                      <span>참고사항 표시</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3. PRIMARY WORKSPACE */}
      {analysis.totalActive === 0 ? (
        <section className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] py-16 px-6 text-center">
          <Users className="w-9 h-9 mx-auto text-[var(--color-text-muted)] mb-3" />
          <h2 className="text-base font-bold text-[var(--color-text-primary)]">
            아직 등록된 학생 명부가 없습니다
          </h2>
          <p className="mt-1.5 text-xs text-[var(--color-text-secondary)] max-w-md mx-auto">
            먼저 반별 자료 입력에서 학생 명부를 등록하면 자동 균등 편성과 충돌 검사를 바로 실행할 수 있습니다.
          </p>
          <button
            type="button"
            onClick={() => onJumpToClass(1)}
            className="mt-5 inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
          >
            1반 명부 입력하러 가기
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>
      ) : workspaceTab === 'board' ? (
        <>
          <section className="space-y-2.5">

            {/* New Classes Board */}
            <div className="overflow-x-auto pb-1">
              <div
                ref={normalBoardRef}
                className="grid gap-[clamp(0.5rem,0.35rem+0.4vw,0.85rem)] items-start"
                style={{
                  gridTemplateColumns: `repeat(${effectiveBoardCols}, minmax(${normalBoardMinColWidth}, 1fr))`,
                }}
              >
                {analysis.newClasses.map((nc, ncIdx) => {
                  const visibleStudents = nc.students.filter(matchesFilter);
                  const isOver = dragOverClass === nc.classNumber;
                  const isCollapsed = collapsedClasses.has(nc.classNumber);
                  const newClassName = getNewClassLabel(nc.classNumber);

                  const originCounts = Array.from({ length: room.classCount }, (_, i) => {
                    const cNum = i + 1;
                    const members = nc.students.filter((s) => s.currentClass === cNum);
                    return {
                      classNumber: cNum,
                      count: members.length,
                      male: members.filter((s) => s.gender === '남').length,
                      female: members.filter((s) => s.gender === '여').length,
                    };
                  }).filter((x) => x.count > 0);

                  const orderedVisible = getOrderedStudentsForClass(visibleStudents);

                  return (
                    <div
                      key={nc.classNumber}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverClass(nc.classNumber);
                      }}
                      onDragLeave={() => setDragOverClass(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverClass(null);
                        if (draggingStudent) {
                          void handleMoveStudent(
                            draggingStudent.studentId,
                            draggingStudent.originClass,
                            nc.classNumber,
                          );
                          setDraggingStudent(null);
                        }
                      }}
                      className={`bg-[var(--color-surface)] rounded-xl border overflow-hidden transition-colors duration-150 flex flex-col min-w-0 ${
                        isOver
                          ? 'ring-2 ring-[var(--color-primary)]/40 border-[var(--color-primary)]'
                          : nc.isOverQuota
                            ? 'border-red-500/50'
                            : 'border-[var(--color-border)]'
                      }`}
                    >
                      <div
                        data-sync-group="card-header"
                        className={`px-3.5 py-3 shrink-0 ${
                          !isCollapsed ? 'border-b border-[var(--color-border-subtle)]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-base font-bold text-[var(--color-text-primary)]">
                            {newClassName}
                          </h2>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`text-sm font-mono-num font-bold ${
                                nc.isOverQuota
                                  ? 'text-[var(--color-danger)]'
                                  : 'text-[var(--color-text-primary)]'
                              }`}
                            >
                              {nc.activeCount}
                              <span className="text-2xs font-normal text-[var(--color-text-secondary)]">
                                /{room.maxStudentsPerClass}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleCollapseClass(nc.classNumber)}
                              aria-expanded={!isCollapsed}
                              title={isCollapsed ? `${newClassName} 명단 펼치기` : `${newClassName} 명단 접기`}
                              className="w-6 h-6 inline-flex items-center justify-center rounded-md text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                            >
                              {isCollapsed ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronUp className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-2xs font-mono-num text-[var(--color-text-secondary)]">
                          <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-medium">
                            <GenderBadge gender="남" size="xs" variant={genderDisplayMode} />
                            {nc.male}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                            <GenderBadge gender="여" size="xs" variant={genderDisplayMode} />
                            {nc.female}
                          </span>
                          {nc.specialEd > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>특수 {nc.specialEd}</span>
                            </>
                          )}
                          {nc.transferredOut > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--color-warning)] font-medium">
                                전출 {nc.transferredOut}
                              </span>
                            </>
                          )}
                        </div>

                        {originCounts.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs font-mono-num text-[var(--color-text-secondary)]">
                            {originCounts.map((item) => (
                              <span
                                key={item.classNumber}
                                title={`기존 ${item.classNumber}반 ${item.count}명 (남 ${item.male} / 여 ${item.female})`}
                                className="inline-flex items-center gap-0.5"
                              >
                                <span>{item.classNumber}반</span>
                                <span className="font-semibold text-[var(--color-text-primary)]">
                                  {item.count}
                                </span>
                                <span className="text-[10px]">
                                  (<span className="text-sky-700 dark:text-sky-400">{item.male}</span>/
                                  <span className="text-rose-700 dark:text-rose-400">{item.female}</span>)
                                </span>
                              </span>
                            ))}
                          </div>
                        )}

                        {isAcademicEnabled && renderAcademicStackedBar(nc.academicCounts)}
                      </div>

                      {!isCollapsed && (
                        <>
                          <div className="flex-1 max-h-[clamp(22rem,56vh,42rem)] overflow-y-auto min-h-[10rem]">
                            {renderNewClassStudentList(orderedVisible, 0, false, boardDisplayMode)}
                          </div>

                          {renderClassConsiderationsFooter(nc, ncIdx)}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Active Consideration Tag Counts Summary at Bottom of Board */}
            {boardConsiderationSummary.rows.length > 0 && (
              <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] overflow-hidden">
                <div
                  className={`px-4 py-2.5 bg-[var(--color-surface-subtle)]/60 flex flex-wrap items-center justify-between gap-2 ${
                    considerationsOpen ? 'border-b border-[var(--color-border-subtle)]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setConsiderationsOpen((prev) => !prev)}
                    aria-expanded={considerationsOpen}
                    className="flex-1 min-w-0 flex flex-wrap items-center gap-2 text-left cursor-pointer"
                  >
                    <h3 className="text-xs font-bold text-[var(--color-text-primary)]">
                      배정참고사항 반별 집계
                    </h3>
                    <span className="text-2xs text-[var(--color-text-secondary)]">
                      {boardConsiderationSummary.rows.length}개 항목 ·{' '}
                      <span className="font-mono-num">
                        {boardConsiderationSummary.uniqueTaggedStudents}명
                      </span>
                    </span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    {tagFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setTagFilter('all')}
                        className="text-2xs font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                      >
                        필터 해제
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConsiderationsOpen((prev) => !prev)}
                      aria-expanded={considerationsOpen}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-2xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer"
                    >
                      <span>{considerationsOpen ? '접기' : '펼치기'}</span>
                      {considerationsOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {considerationsOpen && renderConsiderationSummaryTable()}
              </div>
            )}
          </section>

          {/* Collapsible Unassigned Students Section (Flattened columns, no nested cards) */}
          {analysis.unassignedStudents.length > 0 && (
            <section
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverClass(0);
              }}
              onDragLeave={() => setDragOverClass(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverClass(null);
                if (draggingStudent) {
                  void handleMoveStudent(draggingStudent.studentId, draggingStudent.originClass, 0);
                  setDraggingStudent(null);
                }
              }}
              className={`rounded-xl border overflow-hidden transition-colors duration-150 ${
                dragOverClass === 0
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]'
                  : 'bg-[var(--color-surface)] border-[var(--color-border)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setUnassignedOpen((prev) => !prev)}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--color-surface-subtle)]/50 transition-colors duration-150"
              >
                <span className="text-sm font-bold text-[var(--color-text-primary)]">
                  미배정 ({analysis.unassignedStudents.length}명)
                </span>
                {unassignedOpen ? (
                  <ChevronUp className="w-4 h-4 text-[var(--color-text-secondary)]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[var(--color-text-secondary)]" />
                )}
              </button>

              {unassignedOpen && (
                <div className="border-t border-[var(--color-border-subtle)] overflow-hidden">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 -mr-px -mb-px">
                    {unassignedByClass.map((group) => {
                      const theme = getClassColorTheme(group.classNumber);
                      return (
                        <div
                          key={group.classNumber}
                          className="min-w-0 flex flex-col border-r border-b border-[var(--color-border-subtle)]"
                        >
                          <div className="px-3 py-2 bg-[var(--color-surface-subtle)] border-b border-[var(--color-border-subtle)] flex items-center justify-between gap-1 shrink-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`w-2 h-2 rounded-xs shrink-0 ${theme.swatchBg}`} />
                              <span className={`text-xs font-bold ${theme.titleText} shrink-0`}>
                                {group.classNumber}반
                              </span>
                              {group.teacherName && (
                                <span className="text-2xs text-[var(--color-text-secondary)] truncate">
                                  {group.teacherName}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="inline-flex items-center gap-1 text-2xs font-mono-num text-[var(--color-text-secondary)]">
                                {group.totalUnassigned > 0 && (
                                  <>
                                    <span className="text-sky-700 dark:text-sky-400">
                                      남{group.maleCount}
                                    </span>
                                    <span className="text-rose-700 dark:text-rose-400">
                                      여{group.femaleCount}
                                    </span>
                                  </>
                                )}
                                <span className="font-semibold text-[var(--color-text-primary)]">
                                  {group.totalUnassigned}명
                                </span>
                              </span>
                              {group.totalUnassigned > 0 && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleAutoAssignSingleClass(group.classNumber, true)
                                  }
                                  title={`기존 ${group.classNumber}반 미배정 ${group.totalUnassigned}명 자동 균등 편성`}
                                  className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[var(--color-primary-soft)] hover:bg-[var(--color-primary)]/18 disabled:opacity-40 text-2xs font-semibold text-[var(--color-primary)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
                                >
                                  <Wand2 className="w-3 h-3" />
                                  편성
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex-1 max-h-[clamp(12rem,28vh,20rem)] overflow-y-auto divide-y divide-[var(--color-border-subtle)]">
                            {group.visibleStudents.length === 0 ? (
                              <div className="py-5 text-center text-2xs text-[var(--color-text-muted)]">
                                {group.totalUnassigned === 0 ? '배정 완료' : '일치 없음'}
                              </div>
                            ) : (
                              group.visibleStudents.map((student) => (
                                <div
                                  key={student.id}
                                  draggable
                                  onDragStart={() =>
                                    setDraggingStudent({
                                      studentId: student.id,
                                      originClass: student.currentClass,
                                    })
                                  }
                                  onDragEnd={() => {
                                    setDraggingStudent(null);
                                    setDragOverClass(null);
                                  }}
                                  className="px-3 py-1.5 hover:bg-black/[0.025] dark:hover:bg-white/[0.04] cursor-grab active:cursor-grabbing"
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="font-mono-num text-2xs text-[var(--color-text-secondary)] w-5 text-right shrink-0">
                                        {student.studentNumber}
                                      </span>
                                      <GenderBadge gender={student.gender} size="sm" variant={genderDisplayMode} />
                                      <span className="text-xs font-medium text-[var(--color-text-primary)] truncate">
                                        {student.name}
                                      </span>
                                      {isAcademicEnabled && renderAcademicChip(student.academicLevel, true)}
                                    </div>

                                    <select
                                      aria-label={`${student.name} 새 편성반 배정`}
                                      value={0}
                                      onChange={(e) =>
                                        void handleMoveStudent(
                                          student.id,
                                          student.currentClass,
                                          Number(e.target.value),
                                        )
                                      }
                                      className="h-7 pointer-coarse:h-9 px-1.5 rounded-md border border-[var(--color-primary)]/25 bg-[var(--color-primary-soft)] hover:bg-[var(--color-primary)]/15 text-2xs font-semibold text-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 cursor-pointer shrink-0"
                                    >
                                      <option value={0}>배정</option>
                                      {Array.from({ length: room.nextClassCount }, (_, i) => (
                                        <option key={i + 1} value={i + 1}>
                                          {getNewClassLabel(i + 1)}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="pl-[1.625rem]">{renderStudentSubInfo(student)}</div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        /* TAB 2: Responsive Multi-Column Grid (Eliminates nested X+Y scrolling) */
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 items-stretch">
          {sheets.map((sheet) => {
            const theme = getClassColorTheme(sheet.classNumber);
            const studentsInSheet = sheet.students
              .map((s) => ({ ...s, currentClass: sheet.classNumber }))
              .filter(matchesFilter)
              .sort((a, b) => a.studentNumber - b.studentNumber);

            const unassignedInSheet = sheet.students.filter(
              (s) =>
                !s.assignedClass ||
                s.assignedClass < 1 ||
                s.assignedClass > room.nextClassCount,
            ).length;
            const maleInSheet = studentsInSheet.filter((s) => s.gender === '남').length;
            const femaleInSheet = studentsInSheet.filter((s) => s.gender === '여').length;

            return (
              <div
                key={sheet.classNumber}
                className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] overflow-hidden min-w-0 flex flex-col"
              >
                <div className="px-3.5 py-2.5 border-b border-[var(--color-border-subtle)] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-2 h-2 rounded-xs shrink-0 ${theme.swatchBg}`} />
                    <h3 className="text-sm font-bold text-[var(--color-text-primary)] shrink-0">
                      기존 {sheet.classNumber}반
                    </h3>
                    <span className="text-2xs text-[var(--color-text-secondary)] truncate">
                      {sheet.teacherName || ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="inline-flex items-center gap-1 text-2xs font-mono-num text-[var(--color-text-secondary)]">
                      <span>{studentsInSheet.length}명</span>
                      <span className="text-sky-700 dark:text-sky-400">남{maleInSheet}</span>
                      <span className="text-rose-700 dark:text-rose-400">여{femaleInSheet}</span>
                      {unassignedInSheet > 0 ? ` · 미배정 ${unassignedInSheet}` : ''}
                    </span>
                    {sheet.students.length > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleAutoAssignSingleClass(
                            sheet.classNumber,
                            unassignedInSheet > 0 && unassignedInSheet < sheet.students.length,
                          )
                        }
                        title={
                          unassignedInSheet > 0 && unassignedInSheet < sheet.students.length
                            ? `기존 ${sheet.classNumber}반 미배정 ${unassignedInSheet}명만 균등 편성 (기존 배정 유지)`
                            : unassignedInSheet === sheet.students.length
                              ? `기존 ${sheet.classNumber}반 전체(${sheet.students.length}명) 자동 균등 편성`
                              : `기존 ${sheet.classNumber}반 학생만 다시 균등 편성 (다른 반 배정 유지)`
                        }
                        className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[var(--color-primary-soft)] hover:bg-[var(--color-primary)]/18 disabled:opacity-40 text-2xs font-semibold text-[var(--color-primary)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
                      >
                        <Wand2 className="w-3 h-3" />
                        {unassignedInSheet > 0 && unassignedInSheet < sheet.students.length
                          ? '미배정 편성'
                          : unassignedInSheet === 0
                            ? '재편성'
                            : '자동편성'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 divide-y divide-[var(--color-border-subtle)] max-h-[clamp(22rem,56vh,42rem)] overflow-y-auto">
                  {studentsInSheet.length === 0 ? (
                    <div className="py-10 text-center text-2xs text-[var(--color-text-muted)]">
                      표시할 학생 없음
                    </div>
                  ) : (
                    studentsInSheet.map((student) => {
                      const conflict = conflictStudentMap.get(student.id);
                      const assignedNewNum =
                        student.assignedClass > 0
                          ? newNumberByStudentId.get(student.id)
                          : undefined;
                      return (
                        <div
                          key={student.id}
                          className={`px-3 py-1.5 hover:bg-black/[0.025] dark:hover:bg-white/[0.04] transition-colors duration-150 select-none ${
                            conflict?.severity === 'error'
                              ? 'bg-red-500/[0.06] dark:bg-red-500/[0.12]'
                              : conflict?.severity === 'warning'
                                ? 'bg-amber-500/[0.08] dark:bg-amber-500/[0.14]'
                                : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono-num text-2xs text-[var(--color-text-secondary)] w-5 text-right shrink-0">
                                {student.studentNumber}
                              </span>
                              <GenderBadge gender={student.gender} size="md" variant={genderDisplayMode} />
                              <span className="text-xs font-medium text-[var(--color-text-primary)] truncate">
                                {student.name}
                              </span>
                              {isAcademicEnabled && renderAcademicChip(student.academicLevel, true)}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <select
                                aria-label={`${student.name} 편성반 변경`}
                                value={student.assignedClass}
                                onChange={(e) =>
                                  void handleMoveStudent(
                                    student.id,
                                    student.currentClass,
                                    Number(e.target.value),
                                  )
                                }
                                className={`w-[4.75rem] h-7 pointer-coarse:h-9 px-1.5 rounded-md text-2xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 ${
                                  student.assignedClass > 0
                                    ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-secondary)]'
                                }`}
                              >
                                <option value={0}>미배정</option>
                                {Array.from({ length: room.nextClassCount }, (_, i) => (
                                  <option key={i + 1} value={i + 1}>
                                    {getNewClassLabel(i + 1)}
                                  </option>
                                ))}
                              </select>
                              <span
                                className={`w-7 text-right font-mono-num text-2xs shrink-0 ${
                                  assignedNewNum !== undefined
                                    ? isTransferStudent(student)
                                      ? 'font-bold text-amber-700 dark:text-amber-300'
                                      : 'text-[var(--color-text-secondary)]'
                                    : 'text-[var(--color-text-muted)]'
                                }`}
                                title={
                                  assignedNewNum !== undefined
                                    ? isTransferStudent(student)
                                      ? `편성반 ${assignedNewNum}번 (전출예정 맨 끝번호)`
                                      : `편성반 ${assignedNewNum}번`
                                    : '미배정'
                                }
                              >
                                {assignedNewNum !== undefined ? `${assignedNewNum}번` : '—'}
                              </span>
                              <span className="w-7 flex items-center justify-center shrink-0">
                                {conflict ? (
                                  <span
                                    className={`text-2xs font-semibold ${
                                      conflict.severity === 'warning'
                                        ? 'text-[var(--color-warning)]'
                                        : 'text-[var(--color-danger)]'
                                    }`}
                                  >
                                    {conflict.severity === 'warning' ? '주의' : '충돌'}
                                  </span>
                                ) : student.assignedClass > 0 ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-success)]" />
                                ) : (
                                  <span className="text-2xs text-[var(--color-text-muted)]">—</span>
                                )}
                              </span>
                            </div>
                          </div>
                          <div className="pl-[1.625rem]">{renderStudentSubInfo(student)}</div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Fullscreen All-Students Name-Grid Overlay (Uses 100% viewport, multi-column tile matrix) */}
      {isFullscreen && analysis.totalActive > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="학년현황판 전체 화면"
          className="fixed inset-0 z-50 h-dvh w-screen bg-[var(--color-bg-canvas)] flex flex-col overflow-hidden"
        >
          {/* Single-Row Compact Fullscreen Top Bar */}
          <div className="shrink-0 px-3 py-2 bg-[var(--color-surface)] border-b border-[var(--color-border)] flex items-center justify-between gap-2 relative z-30">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-display text-sm font-bold text-[var(--color-text-primary)] truncate">
                {getGradeLabel(room.grade)} 편성 현황 · {newClassRangeText}
              </h2>

              {plans.length > 0 && (
                <div className="inline-flex items-center gap-1 bg-[var(--color-bg-canvas)] p-0.5 rounded-lg border border-[var(--color-border)] shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectPlan('default')}
                    className={`h-6 px-2 rounded text-2xs font-medium transition-colors cursor-pointer ${
                      activePlanId === 'default'
                        ? 'bg-[var(--color-primary-solid)] text-white font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    기본안 ({defaultNextClassCount}학급)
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

              <div className="hidden xl:flex items-center gap-2 text-2xs font-mono-num text-[var(--color-text-secondary)] whitespace-nowrap shrink-0">
                <span>대상 {analysis.totalActive}명</span>
                <span aria-hidden="true">·</span>
                <span>편성 {assignRate}%</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    errorConflicts.length > 0
                      ? 'text-[var(--color-danger)] font-semibold'
                      : warningConflicts.length > 0
                        ? 'text-[var(--color-warning)] font-semibold'
                        : 'text-[var(--color-success)]'
                  }
                >
                  {errorConflicts.length > 0
                    ? `충돌 ${errorConflicts.length}건`
                    : warningConflicts.length > 0
                      ? `주의 ${warningConflicts.length}건`
                      : '충돌 없음'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Fullscreen Display Mode: Tile Grid vs Detailed List */}
              <div
                className="h-7 inline-flex items-center p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]"
                role="group"
                aria-label="전체 화면 보기 방식"
              >
                <button
                  type="button"
                  onClick={() => handleSelectFullscreenMode('tile')}
                  title="학생별 이름 타일 격자 보기"
                  className={`h-6 px-2 inline-flex items-center rounded-md text-2xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                    fullscreenMode === 'tile'
                      ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  타일형
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectFullscreenMode('list')}
                  title="학생별 상세 명단·반 이동 선택 보기"
                  className={`h-6 px-2 inline-flex items-center rounded-md text-2xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                    fullscreenMode === 'list'
                      ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  명단형
                </button>
              </div>

              {/* Font & Tile Size Stepper */}
              <div
                className="h-7 inline-flex items-center p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]"
                role="group"
                aria-label="학생 이름 및 칸 크기 조절"
              >
                <button
                  type="button"
                  disabled={fullscreenScale === 0}
                  onClick={() => handleChangeFullscreenScale(fullscreenScale - 1)}
                  title="글자·칸 작게"
                  className="h-6 px-1.5 inline-flex items-center rounded-md text-2xs font-bold text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] disabled:opacity-35 disabled:pointer-events-none transition-colors duration-150 cursor-pointer"
                >
                  가-
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeFullscreenScale(0)}
                  title="기본 크기(100%)로 되돌리기"
                  className="h-6 w-10 inline-flex items-center justify-center rounded-md font-mono-num text-[11px] font-semibold text-center text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] transition-colors duration-150 whitespace-nowrap cursor-pointer"
                >
                  {FULLSCREEN_SCALE_LABELS[fullscreenScale]}
                </button>
                <button
                  type="button"
                  disabled={fullscreenScale === 3}
                  onClick={() => handleChangeFullscreenScale(fullscreenScale + 1)}
                  title="글자·칸 크게"
                  className="h-6 px-1.5 inline-flex items-center rounded-md text-2xs font-bold text-[var(--color-text-primary)] hover:bg-[var(--color-surface)] disabled:opacity-35 disabled:pointer-events-none transition-colors duration-150 cursor-pointer"
                >
                  가+
                </button>
              </div>

              {/* Combined View & Filter Popover */}
              <div ref={fsMenuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={fsMenuOpen}
                  onClick={() => setFsMenuOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border text-2xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    fsMenuOpen
                      ? 'bg-[var(--color-surface-subtle)] border-[var(--color-primary)]/50 text-[var(--color-text-primary)]'
                      : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)]'
                  }`}
                >
                  <Settings className="w-3 h-3 text-[var(--color-text-secondary)]" />
                  <span>보기·필터</span>
                  {(hasCustomViewSettings || hasActiveFilters) && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[var(--color-primary)]"
                      aria-hidden="true"
                    />
                  )}
                  <ChevronDown className="w-3 h-3 text-[var(--color-text-secondary)]" />
                </button>

                {fsMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-72 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-[0_14px_34px_-8px_rgba(0,0,0,0.28)] p-3 space-y-3 z-50"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--color-text-secondary)]">
                          필터
                        </span>
                        {hasActiveFilters && (
                          <button
                            type="button"
                            onClick={handleResetFilters}
                            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                          >
                            초기화
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] pointer-events-none" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="학생·참고사항 검색"
                          className="w-full h-8 pl-8 pr-7 rounded-lg bg-[var(--color-bg-canvas)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                        />
                        {searchQuery && (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            aria-label="검색어 지우기"
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          aria-label="전체 화면 기존반 필터"
                          value={originClassFilter}
                          onChange={(e) => setOriginClassFilter(Number(e.target.value))}
                          className="h-8 px-2 rounded-lg bg-[var(--color-bg-canvas)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 cursor-pointer"
                        >
                          <option value={0}>기존반: 전체</option>
                          {Array.from({ length: room.classCount }, (_, i) => (
                            <option key={i + 1} value={i + 1}>
                              ● {i + 1}반
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="전체 화면 조건 필터"
                          value={tagFilter}
                          onChange={(e) => setTagFilter(e.target.value)}
                          className="h-8 px-2 rounded-lg bg-[var(--color-bg-canvas)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 cursor-pointer"
                        >
                          <option value="all">조건: 전체</option>
                          <option value="together">함께배정</option>
                          <option value="transferred">전출예정</option>
                          <option value="homonym">동명이인</option>
                          <option value="similarName">유사 이름</option>
                          <option value="conflict">배정 충돌</option>
                          {room.considerationTags
                            .filter((t) => t !== '전출예정')
                            .map((tag) => (
                              <option key={tag} value={tag}>
                                {tag}
                              </option>
                            ))}
                        </select>
                      </div>
                      {isAcademicEnabled && (
                        <select
                          aria-label="전체 화면 학업수준 필터"
                          value={academicFilter}
                          onChange={(e) => setAcademicFilter(e.target.value as AcademicFilter)}
                          className="w-full h-8 px-2 rounded-lg bg-[var(--color-bg-canvas)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40 cursor-pointer"
                        >
                          <option value="all">학업수준: 전체</option>
                          <option value="상">상</option>
                          <option value="중">중</option>
                          <option value="하">하</option>
                          <option value="unset">미입력</option>
                        </select>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[var(--color-border-subtle)] space-y-2.5">
                      <div>
                        <div className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-1.5">
                          정렬
                        </div>
                        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
                          {(
                            [
                              ['byOrigin', '기존반순'],
                              ['byName', '이름순'],
                              ['byGender', '성별순'],
                            ] as [BoardViewStyle, string][]
                          ).map(([val, label]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setBoardViewStyle(val)}
                              className={`h-7 px-2 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                                boardViewStyle === val
                                  ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {layoutOptions.length > 0 && (
                        <div>
                          <div className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-1.5">
                            한 줄 열 수
                          </div>
                          <div className="flex flex-wrap gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
                            {layoutOptions.map((opt) => (
                              <button
                                key={String(opt.value)}
                                type="button"
                                onClick={() => handleSelectBoardColumnsMode(opt.value)}
                                title={opt.title}
                                className={`h-7 px-2 flex-1 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                                  isLayoutOptionActive(opt.value)
                                    ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-1.5">
                          성별 표시
                        </div>
                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
                          {(
                            [
                              ['icon', '아이콘'],
                              ['text', '한글(남·여)'],
                            ] as [GenderDisplayMode, string][]
                          ).map(([val, label]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => handleSelectGenderDisplayMode(val)}
                              className={`h-7 px-2 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                                genderDisplayMode === val
                                  ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="flex items-center gap-2 py-0.5 text-xs text-[var(--color-text-primary)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={showOriginBadge}
                            onChange={handleToggleOriginBadge}
                            className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                          />
                          <span>기존반·번호 표시</span>
                        </label>
                        <label className="flex items-center gap-2 py-0.5 text-xs text-[var(--color-text-primary)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={showDetails}
                            onChange={() => setShowDetails((prev) => !prev)}
                            className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                          />
                          <span>참고사항 표시</span>
                        </label>
                        {isAcademicEnabled && (
                          <label className="flex items-center gap-2 py-0.5 text-xs text-[var(--color-text-primary)] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={fullscreenShowAcademicLevel}
                              onChange={() => setFullscreenShowAcademicLevel((prev) => !prev)}
                              className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                            />
                            <span>개별 학업수준 배지 표시</span>
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busy || assignedCount === 0}
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-40 text-2xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                title="신학년도 반 배정 초기화"
              >
                <RotateCcw className="w-3 h-3" />
                초기화
              </button>

              {prevAssignmentSnapshot !== null && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUndoAutoAssign()}
                  title="방금 실행한 자동 편성을 이전 배정 상태로 되돌리기"
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-40 text-2xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  되돌리기
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAutoAssign()}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 text-white text-2xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Wand2 className="w-3 h-3" />
                {busy ? '편성 중...' : '자동 편성'}
              </button>

              <button
                type="button"
                onClick={handleExitFullscreen}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] border border-[var(--color-border)] text-2xs font-semibold text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Minimize2 className="w-3 h-3" />
                닫기 (ESC)
              </button>
            </div>
          </div>

          {/* Slim Conflict Bar (if any) */}
          {analysis.conflicts.length > 0 && (
            <div
              className={`shrink-0 px-3 py-1.5 border-b flex flex-wrap items-center gap-x-3 gap-y-0.5 text-2xs ${
                errorConflicts.length > 0
                  ? 'bg-red-500/[0.08] dark:bg-red-500/[0.14] border-red-500/20 text-red-700 dark:text-red-300'
                  : 'bg-amber-500/[0.09] dark:bg-amber-500/[0.15] border-amber-500/25 text-amber-800 dark:text-amber-300'
              }`}
            >
              <span className="inline-flex items-center gap-1 font-bold shrink-0">
                <AlertTriangle className="w-3 h-3" />
                확인 {analysis.conflicts.length}건
              </span>
              {analysis.conflicts.map((c) => (
                <span key={c.id} className="text-[var(--color-text-primary)]">
                  <strong
                    className={
                      c.severity === 'warning'
                        ? 'text-amber-800 dark:text-amber-300'
                        : 'text-red-700 dark:text-red-300'
                    }
                  >
                    {c.title}
                  </strong>{' '}
                  ({c.detail})
                </span>
              ))}
            </div>
          )}

          {/* Main Fullscreen Multi-Class Name-Tile Matrix */}
          <div className="flex-1 min-h-0 overflow-auto p-2.5">
            <div
              ref={fullscreenBoardRef}
              className="grid gap-2.5 min-h-full items-stretch"
              style={{
                gridTemplateColumns: `repeat(${effectiveBoardCols}, minmax(${fullscreenBoardMinColWidth}, 1fr))`,
                gridAutoRows:
                  boardRowCount === 1
                    ? undefined
                    : boardRowCount === 2
                      ? 'minmax(250px, 1fr)'
                      : 'minmax(230px, auto)',
              }}
            >
              {analysis.newClasses.map((nc, ncIdx) => {
                const orderedVisible = getOrderedStudentsForClass(
                  nc.students.filter(matchesFilter),
                );
                const isOver = dragOverClass === nc.classNumber;
                const newClassName = getNewClassLabel(nc.classNumber);

                const originCounts = Array.from({ length: room.classCount }, (_, i) => {
                  const cNum = i + 1;
                  const members = nc.students.filter((s) => s.currentClass === cNum);
                  return {
                    classNumber: cNum,
                    count: members.length,
                    male: members.filter((s) => s.gender === '남').length,
                    female: members.filter((s) => s.gender === '여').length,
                  };
                }).filter((x) => x.count > 0);

                const regularStudents = orderedVisible.filter((s) => !isTransferStudent(s));
                const transferStudents = orderedVisible.filter(isTransferStudent);

                return (
                  <div
                    key={nc.classNumber}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverClass(nc.classNumber);
                    }}
                    onDragLeave={() => setDragOverClass(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverClass(null);
                      if (draggingStudent) {
                        void handleMoveStudent(
                          draggingStudent.studentId,
                          draggingStudent.originClass,
                          nc.classNumber,
                        );
                        setDraggingStudent(null);
                      }
                    }}
                    className={`bg-[var(--color-surface)] rounded-xl border flex flex-col min-w-0 min-h-0 overflow-hidden transition-colors duration-150 ${
                      isOver
                        ? 'ring-2 ring-[var(--color-primary)]/50 border-[var(--color-primary)]'
                        : nc.isOverQuota
                          ? 'border-red-500/60'
                          : 'border-[var(--color-border)]'
                    }`}
                  >
                    {/* Compact Class Header */}
                    <div
                      data-sync-group="card-header"
                      className="shrink-0 px-3 py-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)]/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h3
                            className={`font-bold text-[var(--color-text-primary)] whitespace-nowrap ${
                              fullscreenScale >= 3
                                ? 'text-lg'
                                : fullscreenScale >= 1
                                  ? 'text-base'
                                  : 'text-sm'
                            }`}
                          >
                            {newClassName}
                          </h3>
                          <span className="inline-flex items-center gap-1 text-2xs font-mono-num text-[var(--color-text-secondary)] whitespace-nowrap">
                            <span className="inline-flex items-center gap-0.5 text-sky-700 dark:text-sky-400 font-medium">
                              <GenderBadge gender="남" size="xs" variant={genderDisplayMode} />
                              {nc.male}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-rose-700 dark:text-rose-400 font-medium">
                              <GenderBadge gender="여" size="xs" variant={genderDisplayMode} />
                              {nc.female}
                            </span>
                            {nc.transferredOut > 0 && (
                              <>
                                {' · '}
                                <span className="text-[var(--color-warning)] font-medium">
                                  전출 {nc.transferredOut}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-mono-num font-bold shrink-0 ${
                            nc.isOverQuota
                              ? 'text-[var(--color-danger)]'
                              : 'text-[var(--color-text-primary)]'
                          }`}
                        >
                          {nc.activeCount}
                          <span className="text-2xs font-normal text-[var(--color-text-secondary)]">
                            /{room.maxStudentsPerClass}
                          </span>
                        </span>
                      </div>

                      {originCounts.length > 0 && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono-num text-[var(--color-text-secondary)]">
                          {originCounts.map((item) => (
                            <span
                              key={item.classNumber}
                              title={`기존 ${item.classNumber}반 ${item.count}명 (남 ${item.male} / 여 ${item.female})`}
                              className="inline-flex items-center gap-0.5"
                            >
                              <span>{item.classNumber}반</span>
                              <span className="font-semibold text-[var(--color-text-primary)]">
                                {item.count}
                              </span>
                              <span className="opacity-90">
                                (<span className="text-sky-700 dark:text-sky-400">{item.male}</span>/
                                <span className="text-rose-700 dark:text-rose-400">{item.female}</span>)
                              </span>
                            </span>
                          ))}
                        </div>
                      )}

                      {isAcademicEnabled && renderAcademicStackedBar(nc.academicCounts, true)}
                    </div>

                    {/* Fullscreen Body: Switchable Tile Matrix Mode vs Detailed List Mode */}
                    {fullscreenMode === 'list' ? (
                      <div className="flex-1 min-h-0 overflow-y-auto">
                        {renderNewClassStudentList(
                          orderedVisible,
                          fullscreenScale,
                          !fullscreenShowAcademicLevel,
                          'list',
                        )}
                      </div>
                    ) : (
                      <div className="flex-1 min-h-0 overflow-y-auto p-2">
                        {boardViewStyle === 'byOrigin' ? (
                          boardGroupPresence.activeOrigins.length === 0 &&
                          transferStudents.length === 0 ? (
                            <div className="py-10 text-center text-2xs text-[var(--color-text-muted)]">
                              배정된 학생 없음
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {boardGroupPresence.activeOrigins.map((cNum) => {
                                const groupStudents = regularStudents.filter(
                                  (s) => s.currentClass === cNum,
                                );
                                const gTheme = getClassColorTheme(cNum);
                                const gMale = groupStudents.filter((s) => s.gender === '남').length;
                                const gFemale = groupStudents.filter((s) => s.gender === '여').length;
                                const groupHeaderTextClass =
                                  fullscreenScale >= 2 ? 'text-xs' : 'text-[11px]';
                                return (
                                  <div key={cNum} data-sync-group={`fs-origin-${cNum}`}>
                                    <div className="mb-1 px-2 py-0.5 rounded bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] flex items-center justify-between gap-1.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className={`w-2 h-2 rounded-xs shrink-0 ${gTheme.swatchBg}`} />
                                        <span className={`${groupHeaderTextClass} font-bold ${gTheme.titleText}`}>
                                          {cNum}반
                                        </span>
                                      </div>
                                      <div className={`flex items-center gap-1.5 ${groupHeaderTextClass} font-mono-num shrink-0`}>
                                        <span className="text-sky-700 dark:text-sky-400 font-medium">
                                          남{gMale}
                                        </span>
                                        <span className="text-rose-700 dark:text-rose-400 font-medium">
                                          여{gFemale}
                                        </span>
                                        <span className="font-semibold text-[var(--color-text-primary)]">
                                          {groupStudents.length}명
                                        </span>
                                      </div>
                                    </div>
                                    {groupStudents.length > 0 ? (
                                      <div
                                        className="grid gap-1.5 content-start"
                                        style={{
                                          gridTemplateColumns: `repeat(auto-fill, minmax(${fullscreenTileMinWidth}px, 1fr))`,
                                        }}
                                      >
                                        {groupStudents.map((student) =>
                                          renderFullscreenStudentTile(student, true, fullscreenScale),
                                        )}
                                      </div>
                                    ) : (
                                      <div className="py-1.5 text-center text-[11px] text-[var(--color-text-muted)]">
                                        없음
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              {transferStudents.length > 0 && (
                                <div>
                                  <div className="mb-1 px-2 py-0.5 rounded bg-amber-500/[0.08] dark:bg-amber-500/[0.14] border border-amber-500/20 flex items-center justify-between gap-1.5">
                                    <span
                                      className={`${
                                        fullscreenScale >= 2 ? 'text-xs' : 'text-[11px]'
                                      } font-semibold text-[var(--color-warning)]`}
                                    >
                                      전출예정 (뒷번호)
                                    </span>
                                    <span
                                      className={`${
                                        fullscreenScale >= 2 ? 'text-xs' : 'text-[10px]'
                                      } font-mono-num text-[var(--color-warning)] shrink-0`}
                                    >
                                      {transferStudents.length}명
                                    </span>
                                  </div>
                                  <div
                                    className="grid gap-1.5 content-start"
                                    style={{
                                      gridTemplateColumns: `repeat(auto-fill, minmax(${fullscreenTileMinWidth}px, 1fr))`,
                                    }}
                                  >
                                    {transferStudents.map((student) =>
                                      renderFullscreenStudentTile(student, true, fullscreenScale),
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        ) : orderedVisible.length === 0 ? (
                          <div className="py-10 text-center text-2xs text-[var(--color-text-muted)]">
                            배정된 학생 없음
                          </div>
                        ) : (
                          <div
                            data-sync-group="fs-flat-grid"
                            className="grid gap-1.5 content-start"
                            style={{
                              gridTemplateColumns: `repeat(auto-fill, minmax(${fullscreenTileMinWidth}px, 1fr))`,
                            }}
                          >
                            {orderedVisible.map((student) =>
                              renderFullscreenStudentTile(student, true, fullscreenScale),
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Per-Class Active Consideration Tag Counts */}
                    {renderClassConsiderationsFooter(nc, ncIdx)}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Slim Consideration Tag Summary Bar + Expandable Table inside Fullscreen */}
          {boardConsiderationSummary.rows.length > 0 && (
            <div className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-surface)]">
              <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="font-bold text-[var(--color-text-primary)] whitespace-nowrap">
                    배정참고사항
                  </span>
                  <span className="text-2xs font-mono-num text-[var(--color-text-secondary)] whitespace-nowrap">
                    {boardConsiderationSummary.rows.length}항목 · {boardConsiderationSummary.uniqueTaggedStudents}명
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {boardConsiderationSummary.rows.map((row) => {
                      const filterKey = isTransferTag(row.tag) ? 'transferred' : row.tag;
                      const isActive = tagFilter === filterKey;
                      return (
                        <button
                          key={row.tag}
                          type="button"
                          onClick={() => setTagFilter(isActive ? 'all' : filterKey)}
                          title={`${row.tag} 학생만 보기`}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                            isActive
                              ? 'bg-[var(--color-primary-solid)] text-white'
                              : 'bg-[var(--color-surface-subtle)] border border-[var(--color-border-subtle)] text-[var(--color-text-primary)] hover:border-[var(--color-primary)]/40'
                          }`}
                        >
                          <span>{row.tag}</span>
                          <span
                            className={`font-mono-num font-bold ${
                              isActive ? 'text-white/90' : 'text-[var(--color-primary)]'
                            }`}
                          >
                            {row.total}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {tagFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setTagFilter('all')}
                      className="text-2xs font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                    >
                      필터 해제
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setFullscreenTagsOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-2xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer whitespace-nowrap"
                  >
                    <span>{fullscreenTagsOpen ? '반별 표 접기' : '반별 집계 표'}</span>
                    {fullscreenTagsOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                    )}
                  </button>
                </div>
              </div>

              {fullscreenTagsOpen && (
                <div className="border-t border-[var(--color-border-subtle)] max-h-[26vh] overflow-y-auto">
                  {renderConsiderationSummaryTable()}
                </div>
              )}
            </div>
          )}

          {/* Slim Unassigned Students Tray inside Fullscreen */}
          {analysis.unassignedStudents.length > 0 && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverClass(0);
              }}
              onDragLeave={() => setDragOverClass(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverClass(null);
                if (draggingStudent) {
                  void handleMoveStudent(
                    draggingStudent.studentId,
                    draggingStudent.originClass,
                    0,
                  );
                  setDraggingStudent(null);
                }
              }}
              className={`shrink-0 border-t transition-colors duration-150 ${
                dragOverClass === 0
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setFullscreenUnassignedOpen((prev) => !prev)}
                className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--color-surface-subtle)]/60"
              >
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold text-[var(--color-text-primary)]">
                    미배정 학생 ({analysis.unassignedStudents.length}명)
                  </span>
                  <span className="text-2xs text-[var(--color-text-secondary)]">
                    드래그하여 반 배정
                  </span>
                </div>
                {fullscreenUnassignedOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
                )}
              </button>

              {fullscreenUnassignedOpen && (
                <div
                  className="px-3 pb-2.5 max-h-[22vh] overflow-y-auto grid gap-1.5 content-start"
                  style={{
                    gridTemplateColumns: `repeat(auto-fill, minmax(${fullscreenUnassignedTileMinWidth}px, 1fr))`,
                  }}
                >
                  {analysis.unassignedStudents
                    .filter(matchesFilter)
                    .sort(
                      (a, b) =>
                        Number(isTransferStudent(a)) - Number(isTransferStudent(b)) ||
                        a.currentClass - b.currentClass ||
                        a.studentNumber - b.studentNumber,
                    )
                    .map((student) => renderFullscreenStudentTile(student, false, fullscreenScale))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Quick Class-Assignment Popover (Tile Click) */}
      {quickAssignTarget && (
        <div
          ref={quickAssignRef}
          role="dialog"
          aria-label={`${quickAssignTarget.student.name} 빠른 반 배정`}
          style={{
            position: 'fixed',
            top: quickAssignTarget.top,
            left: quickAssignTarget.left,
            width: 264,
          }}
          className="z-[70] rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-[0_18px_40px_-8px_rgba(0,0,0,0.3)] p-3 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-mono-num text-2xs font-bold text-[var(--color-text-secondary)]">
                  {quickAssignTarget.student.currentClass}-{quickAssignTarget.student.studentNumber}
                </span>
                <GenderBadge
                  gender={quickAssignTarget.student.gender}
                  size="sm"
                  variant={genderDisplayMode}
                />
                <span className="text-sm font-bold text-[var(--color-text-primary)] truncate">
                  {quickAssignTarget.student.name}
                </span>
                {isAcademicEnabled &&
                  (!isFullscreen || fullscreenShowAcademicLevel) &&
                  renderAcademicChip(quickAssignTarget.student.academicLevel, true)}
              </div>
              <div className="mt-1 space-y-0.5 text-[11px] text-[var(--color-text-secondary)] leading-snug">
                {quickAssignTarget.student.considerations.length > 0 && (
                  <p>참고: {quickAssignTarget.student.considerations.join(', ')}</p>
                )}
                {getTogetherLabelsForStudent(quickAssignTarget.student).length > 0 && (
                  <p className="text-teal-700 dark:text-teal-300 font-medium">
                    함께: {getTogetherLabelsForStudent(quickAssignTarget.student).join(', ')}
                  </p>
                )}
                {quickAssignTarget.student.separationTargets.length > 0 && (
                  <p>분리: {quickAssignTarget.student.separationTargets.join(', ')}</p>
                )}
                {quickAssignTarget.student.note && (
                  <p className="truncate">비고: {quickAssignTarget.student.note}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setQuickAssignTarget(null)}
              aria-label="닫기"
              className="p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div>
            <div className="text-[11px] font-semibold text-[var(--color-text-secondary)] mb-1.5">
              이동할 편성반 선택
            </div>
            <div className="grid grid-cols-3 gap-1">
              {Array.from({ length: room.nextClassCount }, (_, idx) => {
                const cNum = idx + 1;
                const isCurrent = quickAssignTarget.student.assignedClass === cNum;
                return (
                  <button
                    key={cNum}
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      const targetStudent = quickAssignTarget.student;
                      setQuickAssignTarget(null);
                      void handleMoveStudent(
                        targetStudent.id,
                        targetStudent.currentClass,
                        cNum,
                      );
                    }}
                    className={`h-7 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[var(--color-primary-solid)] text-white font-semibold cursor-default'
                        : 'bg-[var(--color-surface-subtle)] hover:bg-[var(--color-primary-soft)] text-[var(--color-text-primary)] hover:text-[var(--color-primary)]'
                    }`}
                  >
                    {getNewClassLabel(cNum)}
                  </button>
                );
              })}
              <button
                type="button"
                disabled={quickAssignTarget.student.assignedClass === 0}
                onClick={() => {
                  const targetStudent = quickAssignTarget.student;
                  setQuickAssignTarget(null);
                  void handleMoveStudent(
                    targetStudent.id,
                    targetStudent.currentClass,
                    0,
                  );
                }}
                className={`h-7 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  quickAssignTarget.student.assignedClass === 0
                    ? 'bg-zinc-600 text-white font-semibold cursor-default'
                    : 'bg-[var(--color-surface-subtle)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-[var(--color-text-secondary)]'
                }`}
              >
                미배정
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmResetOpen}
        tone="danger"
        title="반 배정 초기화"
        description={
          activePlan
            ? `현재 선택된 '${activePlan.label}'의 모든 신학년도 반 배정이 미배정으로 초기화됩니다. (기본안 및 다른 비상안은 유지됩니다.)`
            : '모든 학생의 신학년도 반 배정이 미배정으로 초기화됩니다.'
        }
        confirmLabel="초기화"
        onConfirm={() => void handleResetAssignments()}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}
