import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileOutput,
  HelpCircle,
  Info,
  LayoutGrid,
  Link2,
  LogOut,
  Menu,
  Moon,
  School,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { auth, signOutUser } from './lib/firebase';
import {
  deleteAssignmentPlan,
  deleteGradeRoom,
  removeUserRoomShortcut,
  saveAssignmentPlan,
  subscribeAssignmentPlans,
  subscribeClassSheets,
  subscribeGradeRoom,
  subscribeUserRooms,
  updateRoomActivePlan,
} from './lib/roomService';
import { analyzeGrade, autoAssignClasses } from './lib/assignmentEngine';
import {
  ASSIGNMENT_PLAN_SLOTS,
  getGradeLabel,
  type AssignmentPlan,
  type AssignmentPlanId,
  type AssignmentPlanSlotId,
  type ClassSheet,
  type GradeRoom,
  type UserRoomRef,
  type WorkspaceTab,
} from './types/classAssignment';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RoomGateway, type InviteRoomTarget } from './components/RoomGateway';
import { SetupView } from './components/SetupView';
import { ClassInputView } from './components/ClassInputView';
import { GradeDashboardView } from './components/GradeDashboardView';
const ExportCenterView = React.lazy(() =>
  import('./components/ExportCenterView').then((m) => ({
    default: m.ExportCenterView,
  })),
);
import {
  AssignmentPlanModal,
  type PlanCreateStartMode,
} from './components/AssignmentPlanModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { OnboardingGuideModal } from './components/OnboardingGuideModal';

function parseInviteFromUrl(): InviteRoomTarget | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const year = Number.parseInt(params.get('year') ?? '', 10);
  const grade = Number.parseInt(params.get('grade') ?? '', 10);
  const school = params.get('school')?.trim().slice(0, 60) || undefined;
  if (
    Number.isFinite(year) &&
    year >= 2020 &&
    year <= 2099 &&
    Number.isFinite(grade) &&
    grade >= 0 &&
    grade <= 5
  ) {
    return { year, grade, school };
  }
  return null;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'setup', label: '학년 환경설정', shortLabel: '환경설정', icon: SlidersHorizontal },
  { id: 'input', label: '우리 반 자료 입력', shortLabel: '자료입력', icon: ClipboardList },
  { id: 'dashboard', label: '학년현황판', shortLabel: '현황판', icon: LayoutGrid },
  { id: 'export', label: '출력센터', shortLabel: '출력센터', icon: FileOutput },
];

function AppShell() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [inviteTarget, setInviteTarget] = useState<InviteRoomTarget | null>(() =>
    parseInviteFromUrl(),
  );
  const [userRooms, setUserRooms] = useState<UserRoomRef[]>([]);
  const [userRoomsLoading, setUserRoomsLoading] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(() => {
    const invite = parseInviteFromUrl();
    try {
      const saved = sessionStorage.getItem('sindong_active_room_id');
      if (invite && saved && !saved.startsWith(`y${invite.year}_g${invite.grade}_p`)) {
        return null;
      }
      if (invite && !saved) return null;
      return saved;
    } catch {
      return null;
    }
  });

  const [room, setRoom] = useState<GradeRoom | null>(null);
  const [sheets, setSheets] = useState<ClassSheet[]>([]);
  const [plans, setPlans] = useState<AssignmentPlan[]>([]);
  const [activePlanId, setActivePlanId] = useState<AssignmentPlanId>('default');
  const [planModalState, setPlanModalState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    editingPlan: AssignmentPlan | null;
  }>({
    open: false,
    mode: 'create',
    editingPlan: null,
  });
  const [planBusy, setPlanBusy] = useState(false);
  const [pendingDeletePlan, setPendingDeletePlan] = useState<AssignmentPlan | null>(null);
  const prevExistedPlanIdRef = useRef<AssignmentPlanId | null>(null);
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomDeleting, setRoomDeleting] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<(() => void) | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [selectedClass, setSelectedClass] = useState<number>(1);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sindong_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const saved = localStorage.getItem('sindong_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [hasManualTheme, setHasManualTheme] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const saved = localStorage.getItem('sindong_theme');
      return saved === 'dark' || saved === 'light';
    } catch {
      return false;
    }
  });
  const [toast, setToast] = useState<{
    message: string;
    tone: 'info' | 'success' | 'warning' | 'error';
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const [dashboardViewRequest, setDashboardViewRequest] = useState<{
    tab: 'board' | 'originTable';
    seq: number;
  } | null>(null);

  const isRoomOwner = Boolean(user && room && !user.isAnonymous && room.ownerId === user.uid);
  const serverActivePlanIdRef = useRef<AssignmentPlanId>('default');
  const syncedRoomIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!room) {
      syncedRoomIdRef.current = null;
      serverActivePlanIdRef.current = 'default';
      return;
    }
    const serverPlanId = room.activePlanId ?? 'default';
    if (syncedRoomIdRef.current !== room.roomId) {
      syncedRoomIdRef.current = room.roomId;
      serverActivePlanIdRef.current = serverPlanId;
      setActivePlanId(serverPlanId);
      return;
    }
    if (serverPlanId !== serverActivePlanIdRef.current) {
      serverActivePlanIdRef.current = serverPlanId;
      if (!isRoomOwner) {
        setActivePlanId(serverPlanId);
        let muted = false;
        try {
          muted = localStorage.getItem('class_assign_mute_plan_sync_toast_v1') === 'true';
        } catch {
          // ignore
        }
        if (!muted) {
          const fallbackLabelMap: Record<AssignmentPlanSlotId, string> = {
            plan_1: '1안',
            plan_2: '2안',
            plan_3: '3안',
          };
          const planLabel =
            serverPlanId === 'default'
              ? '기본안'
              : (plans.find((p) => p.planId === serverPlanId)?.label ??
                fallbackLabelMap[serverPlanId]);
          setToast({
            message: `학년부장이 [${planLabel}]으로 편성안을 전환했습니다.`,
            tone: 'info',
            actionLabel: '알림 끄기',
            onAction: () => {
              try {
                localStorage.setItem('class_assign_mute_plan_sync_toast_v1', 'true');
              } catch {
                // ignore
              }
              setToast(null);
            },
          });
        }
      }
    }
  }, [room?.roomId, room?.activePlanId, isRoomOwner, plans]);

  const handleSelectPlan = (nextPlanId: AssignmentPlanId) => {
    setActivePlanId(nextPlanId);
    if (room && isRoomOwner) {
      void updateRoomActivePlan(room.roomId, nextPlanId).catch(() => {});
    }
  };

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const requestWithUnsavedGuard = (action: () => void) => {
    if (hasUnsavedChanges) {
      setPendingLeaveAction(() => action);
      return;
    }
    action();
  };

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sindong_sidebar_collapsed', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleDarkMode = () => {
    setHasManualTheme(true);
    setDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sindong_theme', next ? 'dark' : 'light');
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (room) {
      document.title = `${room.schoolName} · ${room.academicYear}학년도 ${getGradeLabel(room.grade)} 학급편성`;
    } else if (inviteTarget?.school) {
      document.title = `${inviteTarget.school} 학급편성 자동화`;
    } else if (userRooms[0]?.schoolName) {
      document.title = `${userRooms[0].schoolName} 학급편성 자동화`;
    } else {
      document.title = '학급편성 자동화';
    }
  }, [room, inviteTarget?.school, userRooms]);

  useEffect(() => {
    if (typeof window === 'undefined' || hasManualTheme) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setDarkMode(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [hasManualTheme]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthLoading(false);
      if (!u) {
        setActiveRoomId(null);
        setRoom(null);
        setSheets([]);
        setPlans([]);
        setActivePlanId('default');
        setPendingDeletePlan(null);
        setPlanModalState({ open: false, mode: 'create', editingPlan: null });
        setHasUnsavedChanges(false);
        setPendingLeaveAction(null);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to all rooms owned by Google account on server + joined rooms
  useEffect(() => {
    if (!user) {
      setUserRooms([]);
      setUserRoomsLoading(false);
      return;
    }
    setUserRoomsLoading(true);
    return subscribeUserRooms(
      user,
      (list) => setUserRooms(list),
      undefined,
      () => setUserRoomsLoading(false),
    );
  }, [user]);

  // Subscribe to active GradeRoom metadata
  useEffect(() => {
    if (!user || !activeRoomId || roomDeleting) {
      if (!activeRoomId) {
        setRoom(null);
        setSheets([]);
        setPlans([]);
        setActivePlanId('default');
      }
      return;
    }
    setRoomLoading(true);
    const unsub = subscribeGradeRoom(
      activeRoomId,
      (data) => {
        setRoom(data);
        setRoomLoading(false);
        if (!data) {
          const vanishedRoomId = activeRoomId;
          setActiveRoomId(null);
          try {
            sessionStorage.removeItem('sindong_active_room_id');
          } catch {
            // ignore
          }
          void removeUserRoomShortcut(user.uid, vanishedRoomId).catch(() => {});
          setToast({
            message: '삭제되었거나 존재하지 않는 학년 방입니다.',
            tone: 'warning',
          });
        }
      },
      () => {
        setRoomLoading(false);
        setActiveRoomId(null);
      },
    );
    return () => unsub();
  }, [user, activeRoomId, roomDeleting]);

  // Clamp selectedClass if room.classCount shrinks
  useEffect(() => {
    if (room && selectedClass > room.classCount) {
      setSelectedClass(1);
    }
  }, [room, selectedClass]);

  // Subscribe to deterministic class sheets class_1..N
  useEffect(() => {
    if (!user || !room || roomDeleting) {
      if (!room) setSheets([]);
      return;
    }
    return subscribeClassSheets(room.roomId, room.classCount, (list) => {
      setSheets(list);
    });
  }, [user, room?.roomId, room?.classCount, roomDeleting]);

  // Subscribe to deterministic emergency plans plan_1..3
  useEffect(() => {
    if (!user || !room || roomDeleting) {
      if (!room) setPlans([]);
      return;
    }
    return subscribeAssignmentPlans(room.roomId, (list) => {
      setPlans(list);
    });
  }, [user, room?.roomId, roomDeleting]);

  // Reset activePlanId to 'default' only when a previously existing active plan disappears (e.g. deleted)
  useEffect(() => {
    if (activePlanId === 'default') {
      prevExistedPlanIdRef.current = null;
      return;
    }
    const exists = plans.some((p) => p.planId === activePlanId);
    if (exists) {
      prevExistedPlanIdRef.current = activePlanId;
    } else if (prevExistedPlanIdRef.current === activePlanId) {
      prevExistedPlanIdRef.current = null;
      setActivePlanId('default');
    }
  }, [activePlanId, plans]);

  const activePlan = useMemo<AssignmentPlan | null>(() => {
    if (activePlanId === 'default') return null;
    return plans.find((p) => p.planId === activePlanId) ?? null;
  }, [activePlanId, plans]);

  const effectiveRoom = useMemo<GradeRoom | null>(() => {
    if (!room) return null;
    if (!activePlan) return room;
    return {
      ...room,
      nextClassCount: activePlan.nextClassCount,
      maxStudentsPerClass: activePlan.maxStudentsPerClass,
    };
  }, [room, activePlan]);

  const effectiveSheets = useMemo<ClassSheet[]>(() => {
    if (!activePlan) return sheets;
    return sheets.map((sh) => ({
      ...sh,
      students: sh.students.map((st) => {
        const rawAssigned = activePlan.assignments[st.id] ?? 0;
        const assignedClass =
          rawAssigned >= 1 && rawAssigned <= activePlan.nextClassCount
            ? rawAssigned
            : 0;
        return {
          ...st,
          assignedClass,
        };
      }),
    }));
  }, [sheets, activePlan]);

  const effectiveAnalysis = useMemo(() => {
    if (!effectiveRoom) {
      return analyzeGrade([], 4, 25, []);
    }
    return analyzeGrade(
      effectiveSheets,
      effectiveRoom.nextClassCount,
      effectiveRoom.maxStudentsPerClass,
      effectiveRoom.considerationTags,
    );
  }, [effectiveRoom, effectiveSheets]);

  const validStudentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const sh of sheets) {
      for (const st of sh.students) {
        ids.add(st.id);
      }
    }
    return ids;
  }, [sheets]);

  const currentSourceAssignments = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    const limit = effectiveRoom?.nextClassCount ?? 4;
    for (const sh of effectiveSheets) {
      for (const st of sh.students) {
        if (st.assignedClass >= 1 && st.assignedClass <= limit) {
          map[st.id] = st.assignedClass;
        }
      }
    }
    return map;
  }, [effectiveSheets, effectiveRoom?.nextClassCount]);

  const notify = (
    msg: string,
    tone?: 'info' | 'success' | 'warning' | 'error',
  ) => {
    const resolvedTone =
      tone ??
      (/실패|오류/.test(msg)
        ? 'error'
        : /제한|최소|이미|도달|찾지 못했습니다|인식하지 못했습니다/.test(msg)
          ? 'warning'
          : 'success');
    setToast({ message: msg, tone: resolvedTone });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.tone === 'error' ? 5000 : 3600);
    return () => clearTimeout(t);
  }, [toast]);

  const handleEnterRoom = (roomId: string, initialTab?: WorkspaceTab) => {
    setActiveRoomId(roomId);
    setPlans([]);
    setActivePlanId('default');
    setPendingDeletePlan(null);
    setPlanModalState({ open: false, mode: 'create', editingPlan: null });
    setInviteTarget(null);
    setSelectedClass(1);
    setActiveTab(initialTab ?? (user?.isAnonymous ? 'input' : 'dashboard'));
    setMobileMenuOpen(false);
    setHasUnsavedChanges(false);
    setPendingLeaveAction(null);
    try {
      sessionStorage.setItem('sindong_active_room_id', roomId);
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // ignore
    }
  };

  const handleCopyCurrentInviteLink = async () => {
    if (!room) return;
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('year', String(room.academicYear));
    url.searchParams.set('grade', String(room.grade));
    if (room.schoolName) {
      url.searchParams.set('school', room.schoolName);
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      notify('초대 링크가 복사되었습니다.', 'success');
    } catch {
      notify('링크 복사에 실패했습니다.', 'error');
    }
  };

  const handleLeaveRoomView = () => {
    setActiveRoomId(null);
    setRoom(null);
    setSheets([]);
    setPlans([]);
    setActivePlanId('default');
    setPendingDeletePlan(null);
    setPlanModalState({ open: false, mode: 'create', editingPlan: null });
    setMobileMenuOpen(false);
    setHasUnsavedChanges(false);
    setPendingLeaveAction(null);
    try {
      sessionStorage.removeItem('sindong_active_room_id');
    } catch {
      // ignore
    }
  };

  const handleDeleteActiveRoom = async () => {
    if (!user || !room) return;
    const targetRoom = room;
    setRoomDeleting(true);
    try {
      await deleteGradeRoom(targetRoom.roomId, user);
      setActiveRoomId(null);
      setRoom(null);
      setSheets([]);
      setPlans([]);
      setActivePlanId('default');
      setPendingDeletePlan(null);
      setPlanModalState({ open: false, mode: 'create', editingPlan: null });
      setMobileMenuOpen(false);
      setHasUnsavedChanges(false);
      setPendingLeaveAction(null);
      try {
        sessionStorage.removeItem('sindong_active_room_id');
      } catch {
        // ignore
      }
      notify(
        `${targetRoom.academicYear}학년도 ${getGradeLabel(targetRoom.grade)} 방을 영구 삭제했습니다.`,
        'success',
      );
    } catch (err) {
      notify(
        err instanceof Error ? `방 삭제 실패: ${err.message}` : '방 삭제에 실패했습니다.',
        'error',
      );
    } finally {
      setRoomDeleting(false);
    }
  };

  const handleOpenCreatePlan = () => {
    if (plans.length >= ASSIGNMENT_PLAN_SLOTS.length) {
      notify('비상 편성안은 최대 3개까지 만들 수 있습니다.', 'warning');
      return;
    }
    setPlanModalState({ open: true, mode: 'create', editingPlan: null });
  };

  const handleOpenEditPlan = (plan: AssignmentPlan) => {
    setPlanModalState({ open: true, mode: 'edit', editingPlan: plan });
  };

  const handleSavePlanAssignments = async (
    plan: AssignmentPlan,
    nextAssignments: Record<string, number>,
  ) => {
    if (!user || !room) return;
    await saveAssignmentPlan(
      room.roomId,
      {
        planId: plan.planId,
        label: plan.label,
        nextClassCount: plan.nextClassCount,
        maxStudentsPerClass: plan.maxStudentsPerClass,
        assignments: nextAssignments,
      },
      user,
      { isCreate: false, validStudentIds },
    );
  };

  const handleCreatePlan = async (payload: {
    planId: AssignmentPlanSlotId;
    label: string;
    nextClassCount: number;
    maxStudentsPerClass: number;
    startMode: PlanCreateStartMode;
  }) => {
    if (!user || !room) return;
    setPlanBusy(true);
    try {
      const initialAssignments: Record<string, number> = {};
      if (payload.startMode === 'auto') {
        const assignedSheets = autoAssignClasses(
          sheets,
          payload.nextClassCount,
          payload.maxStudentsPerClass,
          { useAcademicLevel: Boolean(room.useAcademicLevel) },
        );
        for (const sh of assignedSheets) {
          for (const st of sh.students) {
            if (st.assignedClass >= 1 && st.assignedClass <= payload.nextClassCount) {
              initialAssignments[st.id] = st.assignedClass;
            }
          }
        }
      } else if (payload.startMode === 'copy') {
        for (const [studentId, assignedClass] of Object.entries(currentSourceAssignments)) {
          if (assignedClass >= 1 && assignedClass <= payload.nextClassCount) {
            initialAssignments[studentId] = assignedClass;
          }
        }
      }

      await saveAssignmentPlan(
        room.roomId,
        {
          planId: payload.planId,
          label: payload.label,
          nextClassCount: payload.nextClassCount,
          maxStudentsPerClass: payload.maxStudentsPerClass,
          assignments: initialAssignments,
        },
        user,
        { isCreate: true, validStudentIds },
      );

      prevExistedPlanIdRef.current = null;
      setActivePlanId(payload.planId);
      if (isRoomOwner) {
        void updateRoomActivePlan(room.roomId, payload.planId).catch(() => {});
      }
      setPlanModalState({ open: false, mode: 'create', editingPlan: null });
      notify(`「${payload.label}」 비상 편성안을 생성했습니다.`, 'success');
    } catch (err) {
      notify(
        err instanceof Error ? `편성안 생성 실패: ${err.message}` : '편성안 생성에 실패했습니다.',
        'error',
      );
    } finally {
      setPlanBusy(false);
    }
  };

  const handleEditPlan = async (payload: {
    planId: AssignmentPlanSlotId;
    label: string;
    nextClassCount: number;
    maxStudentsPerClass: number;
  }) => {
    if (!user || !room) return;
    const existing = plans.find((p) => p.planId === payload.planId);
    if (!existing) return;

    setPlanBusy(true);
    try {
      const overflowCount = Object.values(existing.assignments).filter(
        (cls) => cls > payload.nextClassCount,
      ).length;

      await saveAssignmentPlan(
        room.roomId,
        {
          planId: payload.planId,
          label: payload.label,
          nextClassCount: payload.nextClassCount,
          maxStudentsPerClass: payload.maxStudentsPerClass,
          assignments: existing.assignments,
        },
        user,
        { isCreate: false, validStudentIds },
      );

      setPlanModalState({ open: false, mode: 'create', editingPlan: null });
      notify(
        overflowCount > 0
          ? `「${payload.label}」 설정을 저장했습니다. (범위 초과 ${overflowCount}명 미배정 처리)`
          : `「${payload.label}」 설정을 저장했습니다.`,
        'success',
      );
    } catch (err) {
      notify(
        err instanceof Error ? `설정 저장 실패: ${err.message}` : '설정 저장에 실패했습니다.',
        'error',
      );
    } finally {
      setPlanBusy(false);
    }
  };

  const handleConfirmDeletePlan = async () => {
    if (!room || !pendingDeletePlan) return;
    const target = pendingDeletePlan;
    setPlanBusy(true);
    try {
      await deleteAssignmentPlan(room.roomId, target.planId);
      const wasActive =
        activePlanId === target.planId || room.activePlanId === target.planId;
      if (activePlanId === target.planId) {
        prevExistedPlanIdRef.current = null;
        setActivePlanId('default');
      }
      if (wasActive && isRoomOwner) {
        void updateRoomActivePlan(room.roomId, 'default').catch(() => {});
      }
      if (planModalState.editingPlan?.planId === target.planId) {
        setPlanModalState({ open: false, mode: 'create', editingPlan: null });
      }
      setPendingDeletePlan(null);
      notify(`「${target.label}」 비상 편성안을 삭제했습니다.`, 'success');
    } catch (err) {
      notify(
        err instanceof Error ? `편성안 삭제 실패: ${err.message}` : '편성안 삭제에 실패했습니다.',
        'error',
      );
    } finally {
      setPlanBusy(false);
    }
  };

  const toastNode = toast ? (
    <div
      role="status"
      aria-live="polite"
      className={`no-print animate-toast-enter fixed bottom-16 md:bottom-5 right-3 md:right-5 z-50 max-w-md flex items-center gap-2.5 pl-3.5 pr-2.5 py-2.5 rounded-xl border shadow-[0_20px_48px_-12px_rgba(0,0,0,0.22)] text-xs font-medium ${
        toast.tone === 'error'
          ? 'bg-[#FEF2F2] dark:bg-[#2F1A1C] border-red-500/30 text-red-800 dark:text-red-200'
          : toast.tone === 'warning'
            ? 'bg-[#FFFBEB] dark:bg-[#312615] border-amber-500/30 text-amber-900 dark:text-amber-200'
            : toast.tone === 'success'
              ? 'bg-[#ECFDF5] dark:bg-[#142B22] border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
              : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-primary)]'
      }`}
    >
      {toast.tone === 'error' ? (
        <AlertCircle className="w-4 h-4 text-[#DC2626] dark:text-red-400 shrink-0" />
      ) : toast.tone === 'warning' ? (
        <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-amber-400 shrink-0" />
      ) : toast.tone === 'success' ? (
        <CheckCircle2 className="w-4 h-4 text-[#047857] dark:text-emerald-400 shrink-0" />
      ) : (
        <Info className="w-4 h-4 text-[var(--color-primary)] shrink-0" />
      )}
      <span className="leading-snug">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={toast.onAction}
          className="px-2 py-0.5 rounded-md bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.12] text-2xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
        >
          {toast.actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="알림 닫기"
        className="p-1 rounded-md opacity-70 hover:opacity-100 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-opacity cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null;

  if (!user || !activeRoomId) {
    return (
      <>
        <RoomGateway
          user={user}
          authLoading={authLoading}
          userRooms={userRooms}
          roomsLoading={userRoomsLoading}
          inviteTarget={inviteTarget}
          darkMode={darkMode}
          onToggleDarkMode={toggleDarkMode}
          onEnterRoom={handleEnterRoom}
          onNotify={notify}
        />
        {toastNode}
      </>
    );
  }

  if (roomLoading || !room) {
    return (
      <div className="min-h-screen bg-[var(--color-bg-canvas)] flex items-center justify-center p-6">
        <div className="w-72 space-y-3 text-center">
          <div className="w-10 h-10 mx-auto rounded-xl bg-[var(--color-primary-soft)] flex items-center justify-center text-[var(--color-primary)]">
            <School className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-[var(--color-text-primary)]">
            학년 방을 불러오는 중입니다...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] flex">
      {/* Left Desktop Sidebar (Collapsible: 244px <-> 64px) */}
      <aside
        className={`no-print hidden md:flex flex-col shrink-0 bg-[var(--color-bg-sidebar)] border-r border-[var(--color-border)] sticky top-0 h-screen z-40 transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[64px]' : 'w-[244px]'
        }`}
      >
        {/* Brand + Collapse Toggle */}
        <div
          className={`h-14 flex items-center border-b border-[var(--color-border-subtle)] ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-expanded={false}
              title="사이드바 펼치기"
              aria-label="사이드바 펼치기"
              className="w-9 h-9 rounded-lg text-[var(--color-text-secondary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--color-primary)] flex items-center justify-center transition-colors duration-150 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-[var(--color-primary-solid)] text-white flex items-center justify-center shrink-0">
                  <School className="w-4 h-4" />
                </div>
                <span
                  className="font-display text-xs font-bold text-[var(--color-text-primary)] truncate"
                  title={room.schoolName}
                >
                  {room.schoolName}
                </span>
              </div>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-expanded={true}
                title="사이드바 접기"
                aria-label="사이드바 접기"
                className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        {/* Active Grade Room Context */}
        {sidebarCollapsed ? (
          <div className="py-3 px-2 border-b border-[var(--color-border-subtle)] flex flex-col items-center gap-2">
            <div
              title={`${room.schoolName} ${room.academicYear}학년도 ${getGradeLabel(room.grade)} (코드 ${room.passcode})`}
              className="w-10 h-10 rounded-lg bg-[var(--color-primary-soft)] text-[var(--color-primary)] flex flex-col items-center justify-center leading-none"
            >
              <span className={`${room.grade === 0 ? 'text-[11px]' : 'text-xs'} font-bold font-mono-num`}>
                {getGradeLabel(room.grade)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => requestWithUnsavedGuard(handleLeaveRoomView)}
              className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer"
              title="다른 학년 방 전환"
            >
              <ArrowLeftRight className="w-4 h-4 text-[var(--color-primary)]" />
            </button>
          </div>
        ) : (
          <div className="px-4 py-3.5 border-b border-[var(--color-border-subtle)]">
            <div className="text-2xs font-medium text-[var(--color-text-muted)] truncate">
              {room.schoolName}
            </div>
            <div className="mt-0.5 text-base font-bold text-[var(--color-text-primary)] font-mono-num truncate">
              {room.academicYear}학년도 {getGradeLabel(room.grade)}
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
              <span className="font-code">코드 {room.passcode}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                정원 {effectiveRoom?.maxStudentsPerClass ?? room.maxStudentsPerClass}명
              </span>
            </div>
            <div className="mt-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => requestWithUnsavedGuard(handleLeaveRoomView)}
                className="flex-1 h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
                방 전환
              </button>
              <button
                type="button"
                onClick={() => void handleCopyCurrentInviteLink()}
                title="초대 링크 복사"
                aria-label="초대 링크 복사"
                className="h-8 inline-flex items-center justify-center gap-1 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-xs font-medium text-[var(--color-primary)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                초대
              </button>
            </div>
          </div>
        )}

        {/* Navigation List */}
        <nav className={`flex-1 py-4 space-y-1 overflow-y-auto ${sidebarCollapsed ? 'px-2' : 'px-3'}`}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id !== activeTab) {
                    requestWithUnsavedGuard(() => setActiveTab(item.id));
                  }
                }}
                title={item.label}
                className={`w-full flex items-center rounded-lg text-sm font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap relative ${
                  sidebarCollapsed ? 'justify-center h-10' : 'justify-between px-3 h-9'
                } ${
                  active
                    ? 'bg-[var(--color-primary-solid)] text-white'
                    : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </span>
                {item.id === 'dashboard' && effectiveAnalysis.conflicts.length > 0 && (
                  <span
                    className={`font-mono-num text-2xs font-semibold ${
                      sidebarCollapsed ? 'absolute top-1 right-1' : ''
                    } ${active ? 'text-white' : 'text-[var(--color-danger)]'}`}
                  >
                    {effectiveAnalysis.conflicts.length}
                  </span>
                )}
              </button>
            );
          })}

          {/* Quick Homeroom Jump Section */}
          <div className="pt-4">
            {!sidebarCollapsed && (
              <div className="px-2.5 pb-1.5 flex items-center justify-between text-2xs font-semibold text-[var(--color-text-muted)]">
                <span>반별 바로가기</span>
                <span className="font-mono-num">
                  {effectiveAnalysis.completedClassCount}/{room.classCount}
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {Array.from({ length: room.classCount }, (_, idx) => {
                const cNum = idx + 1;
                const sh = sheets.find((s) => s.classNumber === cNum);
                const teacher = sh?.teacherName || room.homeroomTeachers[idx] || '';
                const isSelected = activeTab === 'input' && selectedClass === cNum;

                return (
                  <button
                    key={cNum}
                    type="button"
                    onClick={() => {
                      if (activeTab === 'input' && selectedClass === cNum) return;
                      requestWithUnsavedGuard(() => {
                        setSelectedClass(cNum);
                        setActiveTab('input');
                      });
                    }}
                    title={`${cNum}반${teacher ? ` (${teacher})` : ''} · ${sh?.students.length ?? 0}명`}
                    className={`w-full flex items-center rounded-lg text-xs transition-colors duration-150 cursor-pointer ${
                      sidebarCollapsed ? 'justify-center py-1.5 px-1 font-mono-num font-semibold' : 'justify-between px-3 py-1.5'
                    } ${
                      isSelected
                        ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    {sidebarCollapsed ? (
                      <span>{cNum}반</span>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="w-7 font-mono-num shrink-0">{cNum}반</span>
                          {teacher && (
                            <span className="truncate text-[var(--color-text-muted)]">{teacher}</span>
                          )}
                        </span>
                        <span
                          className={`font-mono-num text-2xs shrink-0 ${
                            sh?.status === 'completed'
                              ? 'text-[var(--color-success)] font-medium'
                              : sh?.status === 'in_progress'
                                ? 'text-[var(--color-primary)] font-medium'
                                : 'text-[var(--color-text-muted)]'
                          }`}
                        >
                          {sh?.students.length ?? 0}명
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Bottom Teacher Profile & Guide */}
        <div
          className={`p-3 border-t border-[var(--color-border-subtle)] ${
            sidebarCollapsed ? 'flex flex-col items-center gap-1.5' : 'space-y-2.5'
          }`}
        >
          {sidebarCollapsed ? (
            <>
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="p-2 rounded-lg text-[var(--color-text-muted)] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] transition-colors duration-150 cursor-pointer"
                title="사용 안내"
                aria-label="사용 안내"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => requestWithUnsavedGuard(() => void signOutUser())}
                className="p-2 rounded-lg text-[var(--color-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors duration-150 cursor-pointer"
                title={
                  user.isAnonymous
                    ? `나가기 (${user.displayName || '담임교사'})`
                    : `로그아웃 (${user.displayName || user.email})`
                }
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="w-full h-8 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer whitespace-nowrap"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
                <span>사용 안내</span>
              </button>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--color-text-primary)] truncate">
                    {user.displayName || (user.isAnonymous ? '담임교사' : '교사')}
                  </div>
                  <div className="text-2xs text-[var(--color-text-muted)] truncate">
                    {user.isAnonymous ? '초대 링크 참여' : user.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => requestWithUnsavedGuard(() => void signOutUser())}
                  className="p-2 rounded-lg text-[var(--color-text-muted)] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors duration-150 cursor-pointer shrink-0"
                  title={user.isAnonymous ? '나가기' : '로그아웃'}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer (< md) */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-50 md:hidden bg-black/45 backdrop-blur-xs flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 max-w-[82vw] bg-[var(--color-bg-sidebar)] h-full flex flex-col border-r border-[var(--color-border)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--color-border-subtle)]">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-[var(--color-primary-solid)] text-white flex items-center justify-center shrink-0">
                  <School className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-2xs font-medium text-[var(--color-text-muted)] truncate">
                    {room.schoolName}
                  </div>
                  <div className="text-sm font-bold text-[var(--color-text-primary)] truncate leading-tight">
                    {room.academicYear}학년도 {getGradeLabel(room.grade)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="메뉴 닫기"
                className="p-2 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-3 border-b border-[var(--color-border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[var(--color-text-muted)]">
                <span className="font-code">코드 {room.passcode}</span>
                <span className="font-mono-num">
                  정원 {effectiveRoom?.maxStudentsPerClass ?? room.maxStudentsPerClass}명
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => requestWithUnsavedGuard(handleLeaveRoomView)}
                  className="flex-1 h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-text-primary)]"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                  방 전환
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyCurrentInviteLink()}
                  className="h-9 inline-flex items-center justify-center gap-1 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-primary)]"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  초대
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              <div className="px-2 pb-1 text-2xs font-semibold text-[var(--color-text-muted)]">
                반별 바로가기 ({effectiveAnalysis.completedClassCount}/{room.classCount})
              </div>
              {Array.from({ length: room.classCount }, (_, idx) => {
                const cNum = idx + 1;
                const sh = sheets.find((s) => s.classNumber === cNum);
                const teacher = sh?.teacherName || room.homeroomTeachers[idx] || '';
                const isSelected = activeTab === 'input' && selectedClass === cNum;
                return (
                  <button
                    key={cNum}
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      if (activeTab === 'input' && selectedClass === cNum) return;
                      requestWithUnsavedGuard(() => {
                        setSelectedClass(cNum);
                        setActiveTab('input');
                      });
                    }}
                    className={`w-full min-h-[40px] flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span className="w-7 font-mono-num shrink-0">{cNum}반</span>
                      {teacher && (
                        <span className="truncate text-[var(--color-text-muted)]">{teacher}</span>
                      )}
                    </span>
                    <span
                      className={`font-mono-num text-2xs shrink-0 ${
                        sh?.status === 'completed'
                          ? 'text-[var(--color-success)] font-medium'
                          : sh?.status === 'in_progress'
                            ? 'text-[var(--color-primary)] font-medium'
                            : 'text-[var(--color-text-muted)]'
                      }`}
                    >
                      {sh?.students.length ?? 0}명
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-3 border-t border-[var(--color-border-subtle)] space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setOnboardingOpen(true);
                }}
                className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-text-primary)]"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                <span>사용 안내</span>
              </button>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--color-text-primary)] truncate">
                    {user.displayName || (user.isAnonymous ? '담임교사' : '교사')}
                  </div>
                  <div className="text-2xs text-[var(--color-text-muted)] truncate">
                    {user.isAnonymous ? '초대 링크 참여' : user.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => requestWithUnsavedGuard(() => void signOutUser())}
                  className="h-9 inline-flex items-center gap-1 px-2.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {user.isAnonymous ? '나가기' : '로그아웃'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Right Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Toolbar (Strict Single-Row on Both Mobile & Desktop) */}
        <header className="no-print sticky top-0 z-30 bg-[var(--color-bg-canvas)]/92 backdrop-blur-xl border-b border-[var(--color-border)]">
          <div className="h-12 md:h-14 px-3 sm:px-4 lg:px-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="inline-flex md:hidden items-center justify-center w-9 h-9 -ml-1 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] cursor-pointer shrink-0"
                aria-label="메뉴 열기"
              >
                <Menu className="w-4 h-4" />
              </button>
              <span className="text-sm sm:text-base font-bold text-[var(--color-text-primary)] truncate">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
              </span>
              {(activePlan || plans.length > 0) && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--color-primary-soft)] text-[var(--color-primary)] text-xs font-semibold truncate max-w-[160px] sm:max-w-[220px]">
                  {activePlan ? activePlan.label : `기본안 (${room.nextClassCount}학급)`}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <span className="hidden sm:inline text-xs text-[var(--color-text-muted)] font-mono-num">
                재적 {effectiveAnalysis.totalActive}명
              </span>
              {activeTab !== 'export' && (
                <>
                  <span className="hidden sm:inline text-[var(--color-text-muted)]" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => requestWithUnsavedGuard(() => setActiveTab('export'))}
                    className="hidden sm:inline text-xs font-semibold text-[var(--color-primary)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    출력센터
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
                title="사용 안내"
                aria-label="사용 안내"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
                <span className="hidden sm:inline">사용 안내</span>
              </button>
              <button
                type="button"
                onClick={toggleDarkMode}
                className="inline-flex items-center justify-center w-9 h-9 -mr-1 rounded-lg text-[var(--color-text-muted)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer shrink-0"
                title={darkMode ? '라이트 모드' : '다크 모드'}
                aria-label={darkMode ? '라이트 모드' : '다크 모드'}
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>

        {/* Active Workspace Content (Full Width with Balanced Outer Breathing Room) */}
        <main className="flex-1 p-3 pb-20 sm:p-4 sm:pb-20 md:pb-6 lg:p-6">
          {activeTab === 'setup' && (
            <SetupView
              room={room}
              sheets={sheets}
              user={user}
              plans={plans}
              activePlanId={activePlanId}
              onRequestCreatePlan={handleOpenCreatePlan}
              onRequestEditPlan={handleOpenEditPlan}
              deletingRoom={roomDeleting}
              onNotify={notify}
              onGoToInput={() => setActiveTab('input')}
              onDeleteRoom={handleDeleteActiveRoom}
              onDirtyChange={setHasUnsavedChanges}
            />
          )}

          {activeTab === 'input' && (
            <ClassInputView
              room={room}
              sheets={sheets}
              analysis={effectiveAnalysis}
              selectedClass={selectedClass}
              onSelectClass={setSelectedClass}
              user={user}
              plans={plans}
              activePlanId={activePlanId}
              activePlan={activePlan}
              onSelectPlan={(planId) => {
                if (planId === activePlanId) return;
                requestWithUnsavedGuard(() => handleSelectPlan(planId));
              }}
              onRequestCreatePlan={handleOpenCreatePlan}
              onRequestEditPlan={handleOpenEditPlan}
              onRequestDeletePlan={(plan) => setPendingDeletePlan(plan)}
              onSavePlanAssignments={handleSavePlanAssignments}
              onNotify={notify}
              onDirtyChange={setHasUnsavedChanges}
              onGoToDashboard={(targetSubTab) => {
                if (targetSubTab) {
                  setDashboardViewRequest((prev) => ({
                    tab: targetSubTab,
                    seq: (prev?.seq ?? 0) + 1,
                  }));
                }
                setActiveTab('dashboard');
              }}
            />
          )}

          {activeTab === 'dashboard' && effectiveRoom && (
            <GradeDashboardView
              room={effectiveRoom}
              sheets={effectiveSheets}
              analysis={effectiveAnalysis}
              user={user}
              plans={plans}
              activePlanId={activePlanId}
              activePlan={activePlan}
              defaultNextClassCount={room.nextClassCount}
              defaultMaxStudentsPerClass={room.maxStudentsPerClass}
              viewRequest={dashboardViewRequest}
              onSelectPlan={handleSelectPlan}
              onRequestCreatePlan={handleOpenCreatePlan}
              onRequestEditPlan={handleOpenEditPlan}
              onRequestDeletePlan={(plan) => setPendingDeletePlan(plan)}
              onSavePlanAssignments={handleSavePlanAssignments}
              onNotify={notify}
              onJumpToClass={(cNum) => {
                setSelectedClass(cNum);
                setActiveTab('input');
              }}
            />
          )}

          {activeTab === 'export' && effectiveRoom && (
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-16 text-xs text-[var(--color-text-muted)]">
                  출력센터를 불러오는 중입니다...
                </div>
              }
            >
              <ExportCenterView
                room={effectiveRoom}
                sheets={effectiveSheets}
                analysis={effectiveAnalysis}
                plans={plans}
                activePlanId={activePlanId}
                activePlan={activePlan}
                defaultNextClassCount={room.nextClassCount}
                defaultMaxStudentsPerClass={room.maxStudentsPerClass}
                onSelectPlan={handleSelectPlan}
                onRequestCreatePlan={handleOpenCreatePlan}
                onRequestEditPlan={handleOpenEditPlan}
                onRequestDeletePlan={(plan) => setPendingDeletePlan(plan)}
                onNotify={notify}
                onGoToTab={setActiveTab}
              />
            </Suspense>
          )}
        </main>

        {/* Mobile Bottom Navigation Bar (44px+ Touch Targets + Conflict Indicator) */}
        <nav
          aria-label="주요 메뉴"
          className="no-print fixed bottom-0 inset-x-0 z-40 md:hidden h-14 bg-[var(--color-surface)]/95 backdrop-blur-xl border-t border-[var(--color-border)] grid grid-cols-4 px-1"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const conflictCount = item.id === 'dashboard' ? effectiveAnalysis.conflicts.length : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id !== activeTab) {
                    requestWithUnsavedGuard(() => setActiveTab(item.id));
                  }
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-lg transition-colors duration-150 ${
                  active
                    ? 'text-[var(--color-primary)] font-semibold'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                <span className="relative">
                  <Icon className="w-4 h-4" />
                  {conflictCount > 0 && (
                    <span className="absolute -top-1.5 -right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#DC2626] text-white text-[10px] leading-4 font-mono-num font-bold text-center">
                      {conflictCount}
                    </span>
                  )}
                </span>
                <span className="text-[11px] leading-none whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <AssignmentPlanModal
        open={planModalState.open}
        mode={planModalState.mode}
        editingPlan={planModalState.editingPlan}
        existingPlans={plans}
        defaultNextClassCount={room.nextClassCount}
        defaultMaxStudentsPerClass={room.maxStudentsPerClass}
        sourcePlanLabel={activePlan ? activePlan.label : '기본안'}
        sourceNextClassCount={effectiveRoom?.nextClassCount ?? room.nextClassCount}
        sourceAssignments={currentSourceAssignments}
        totalActiveStudents={effectiveAnalysis.totalActive}
        busy={planBusy}
        onClose={() => {
          if (!planBusy) {
            setPlanModalState({ open: false, mode: 'create', editingPlan: null });
          }
        }}
        onSubmitCreate={handleCreatePlan}
        onSubmitEdit={handleEditPlan}
        onRequestDelete={isRoomOwner ? (plan) => setPendingDeletePlan(plan) : undefined}
      />

      <ConfirmDialog
        open={Boolean(pendingDeletePlan)}
        title="비상 편성안 삭제"
        description={
          pendingDeletePlan
            ? `「${pendingDeletePlan.label}」 (${pendingDeletePlan.nextClassCount}학급 · 정원 ${pendingDeletePlan.maxStudentsPerClass}명) 비상 편성안과 해당 안의 반 배정 정보를 삭제합니다.\n기본안 및 학생 명부·참고사항 데이터는 그대로 유지됩니다.`
            : ''
        }
        confirmLabel={planBusy ? '삭제 중...' : '삭제'}
        tone="danger"
        onConfirm={() => void handleConfirmDeletePlan()}
        onCancel={() => {
          if (!planBusy) setPendingDeletePlan(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingLeaveAction)}
        title="저장하지 않은 변경사항"
        description="저장하지 않은 변경사항이 있습니다. 저장하지 않고 이동할까요?"
        confirmLabel="저장하지 않고 이동"
        cancelLabel="계속 작성"
        tone="danger"
        onConfirm={() => {
          const action = pendingLeaveAction;
          setPendingLeaveAction(null);
          setHasUnsavedChanges(false);
          action?.();
        }}
        onCancel={() => setPendingLeaveAction(null)}
      />

      <OnboardingGuideModal
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
      />

      {/* Status-Typed Notification Toast */}
      {toastNode}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
