import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  setDoc,
  updateDoc,
  deleteDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ASSIGNMENT_PLAN_SLOTS,
  DEFAULT_CONSIDERATION_TAGS,
  DEFAULT_SCHOOL_NAME,
  hasTransferNote,
  isTransferTag,
  type AcademicLevel,
  type AssignmentPlan,
  type AssignmentPlanId,
  type AssignmentPlanSlotId,
  type ClassSheet,
  type GradeRoom,
  type StudentRecord,
  type UserRoomRef,
} from '../types/classAssignment';

export function normalizeSchoolName(schoolName: string): string {
  return clampString(schoolName, 60);
}

function hashSchoolKey(schoolName: string): string {
  const normalized = normalizeSchoolName(schoolName).replace(/\s+/g, '').toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i + 1) * 31;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36).padStart(7, '0');
  const part2 = (h2 >>> 0).toString(36).padStart(7, '0');
  return `${part1}${part2}`.slice(0, 12);
}

export function buildLegacyRoomId(academicYear: number, grade: number, passcode: string): string {
  const cleanPass = passcode.replace(/[^0-9]/g, '').slice(0, 4);
  return `y${academicYear}_g${grade}_p${cleanPass}`;
}

export function buildRoomId(
  academicYear: number,
  grade: number,
  passcode: string,
  schoolName?: string,
): string {
  const base = buildLegacyRoomId(academicYear, grade, passcode);
  const cleanSchool = normalizeSchoolName(schoolName ?? '');
  if (!cleanSchool) return base;
  return `${base}_s${hashSchoolKey(cleanSchool)}`;
}

function clampString(value: string, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

function sanitizeStudent(s: StudentRecord, classNumber: number, idx: number): StudentRecord {
  const cleanConsiderations = Array.isArray(s.considerations)
    ? s.considerations.map((t) => clampString(t, 40)).filter(Boolean).slice(0, 15)
    : [];
  const cleanSeparations = Array.isArray(s.separationTargets)
    ? s.separationTargets.map((t) => clampString(t, 40)).filter(Boolean).slice(0, 10)
    : [];
  const cleanTogethers = Array.isArray(s.togetherTargets)
    ? s.togetherTargets.map((t) => clampString(t, 40)).filter(Boolean).slice(0, 10)
    : [];

  const addressApt = clampString(s.addressApt ?? s.address ?? '', 100);
  const addressDetail = clampString(s.addressDetail ?? '', 60);
  const cohabitingStudent = clampString(s.cohabitingStudent ?? '', 60);
  const guardian1 = clampString(s.guardian1 ?? '', 40);
  const guardian1Phone = clampString(s.guardian1Phone ?? s.parentPhone ?? '', 40);
  const guardian2 = clampString(s.guardian2 ?? '', 40);
  const guardian2Phone = clampString(s.guardian2Phone ?? '', 40);

  const combinedAddress = clampString(
    [addressApt, addressDetail].filter(Boolean).join(' ') || s.address || '',
    140,
  );
  const primaryPhone = clampString(guardian1Phone || guardian2Phone || s.parentPhone || '', 40);
  const cleanNote = clampString(s.note, 200);

  const cleanAcademicLevel: AcademicLevel =
    s.academicLevel === '상' || s.academicLevel === '중' || s.academicLevel === '하'
      ? s.academicLevel
      : '';

  return {
    id: clampString(s.id || `c${classNumber}_s${idx + 1}_${Date.now()}`, 64),
    studentNumber: Number.isFinite(s.studentNumber) && s.studentNumber > 0 ? Math.floor(s.studentNumber) : idx + 1,
    currentClass: classNumber,
    name: clampString(s.name, 40),
    gender: s.gender === '여' ? '여' : '남',
    academicLevel: cleanAcademicLevel,
    assignedClass: Number.isFinite(s.assignedClass) && s.assignedClass >= 0 ? Math.floor(s.assignedClass) : 0,
    addressApt,
    addressDetail,
    cohabitingStudent,
    guardian1,
    guardian1Phone,
    guardian2,
    guardian2Phone,
    considerations: cleanConsiderations,
    separationTargets: cleanSeparations,
    togetherTargets: cleanTogethers,
    parentPhone: primaryPhone,
    address: combinedAddress,
    note: cleanNote,
    isTransferredOut: Boolean(
      s.isTransferredOut ||
        cleanConsiderations.some(isTransferTag) ||
        hasTransferNote(cleanNote),
    ),
    isOutOfQuota: Boolean(s.isOutOfQuota || cleanConsiderations.includes('정원외관리')),
  };
}

export interface CreateRoomInput {
  schoolName?: string;
  academicYear: number;
  grade: number;
  passcode: string;
  maxStudentsPerClass: number;
  classCount: number;
  nextClassCount: number;
  homeroomTeachers: string[];
  considerationTags?: string[];
  useAcademicLevel?: boolean;
  initialPlans?: Array<{
    label: string;
    nextClassCount: number;
    maxStudentsPerClass: number;
  }>;
}

export class RoomAlreadyExistsError extends Error {
  readonly roomId: string;
  readonly isExistingMember: boolean;

  constructor(roomId: string, isExistingMember: boolean) {
    super(
      isExistingMember
        ? '이미 개설하거나 참여 중인 학년 방입니다.'
        : '동일한 학년도·학년·입장 코드로 이미 개설된 방이 있습니다.',
    );
    this.name = 'RoomAlreadyExistsError';
    this.roomId = roomId;
    this.isExistingMember = isExistingMember;
  }
}

function isPermissionOrExistsError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return (
    code === 'permission-denied' ||
    code === 'already-exists' ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('already-exists')
  );
}

export async function createGradeRoom(input: CreateRoomInput, user: User): Promise<string> {
  const passcode = input.passcode.replace(/[^0-9]/g, '').slice(0, 4);
  if (!/^[0-9]{4}$/.test(passcode)) {
    throw new Error('4자리 숫자 입장 코드를 입력해 주세요.');
  }

  const academicYear = Math.min(2099, Math.max(2020, Math.floor(input.academicYear)));
  const grade = Math.min(5, Math.max(0, Math.floor(input.grade)));
  const classCount = Math.min(12, Math.max(1, Math.floor(input.classCount)));
  const nextClassCount = Math.min(12, Math.max(1, Math.floor(input.nextClassCount)));
  const maxStudentsPerClass = Math.min(45, Math.max(1, Math.floor(input.maxStudentsPerClass)));

  const schoolName = normalizeSchoolName(input.schoolName || '');
  if (!schoolName) {
    throw new Error('학교명을 입력해 주세요.');
  }

  const roomId = buildRoomId(academicYear, grade, passcode, schoolName);
  const displayName = clampString(user.displayName || user.email?.split('@')[0] || '선생님', 60) || '선생님';

  // Pre-check if current user is already a member/owner of this roomId
  const memberRef = doc(db, 'rooms', roomId, 'members', user.uid);
  try {
    const existingMemberSnap = await getDoc(memberRef);
    if (existingMemberSnap.exists()) {
      throw new RoomAlreadyExistsError(roomId, true);
    }
  } catch (error) {
    if (error instanceof RoomAlreadyExistsError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `rooms/${roomId}/members/${user.uid}`);
  }

  const teachers: string[] = [];
  for (let i = 0; i < classCount; i++) {
    teachers.push(clampString(input.homeroomTeachers[i] ?? '', 60));
  }

  const tags = (input.considerationTags && input.considerationTags.length > 0
    ? input.considerationTags
    : DEFAULT_CONSIDERATION_TAGS
  )
    .map((t) => clampString(t, 40))
    .filter(Boolean)
    .slice(0, 30);

  if (tags.length === 0) {
    tags.push('특수학급');
  }

  // Batch 1: Atomically create room metadata, owner membership, and userRoom shortcut (4 rule lookups total)
  const coreBatch = writeBatch(db);
  const now = serverTimestamp();

  const roomRef = doc(db, 'rooms', roomId);
  coreBatch.set(roomRef, {
    roomId,
    schoolName,
    academicYear,
    grade,
    passcode,
    maxStudentsPerClass,
    classCount,
    nextClassCount,
    homeroomTeachers: teachers,
    considerationTags: tags,
    ownerId: user.uid,
    ownerName: displayName,
    useAcademicLevel: Boolean(input.useAcademicLevel),
    createdAt: now,
    updatedAt: now,
  });

  coreBatch.set(memberRef, {
    uid: user.uid,
    displayName,
    role: 'owner',
    passcodeAttempt: passcode,
    schoolNameAttempt: schoolName,
    assignedHomeroom: 0,
    joinedAt: now,
  });

  const userRoomRef = doc(db, 'userRooms', user.uid, 'joined', roomId);
  coreBatch.set(userRoomRef, {
    roomId,
    schoolName,
    academicYear,
    grade,
    role: 'owner',
    joinedAt: now,
  });

  try {
    await coreBatch.commit();
  } catch (error) {
    if (!user.isAnonymous && user.emailVerified && isPermissionOrExistsError(error)) {
      throw new RoomAlreadyExistsError(roomId, false);
    }
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
  }

  // Batch 2: Initialize class sheets now that membership exists (1 rule lookup per class <= 12, stays under 20-call batch cap)
  const classesBatch = writeBatch(db);
  const classNow = serverTimestamp();
  for (let c = 1; c <= classCount; c++) {
    const classRef = doc(db, 'rooms', roomId, 'classes', `class_${c}`);
    classesBatch.set(classRef, {
      roomId,
      classNumber: c,
      teacherName: teachers[c - 1] ?? '',
      status: 'not_started',
      students: [],
      updatedBy: user.uid,
      updatedByName: displayName,
      updatedAt: classNow,
    });
  }

  try {
    await classesBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/classes`);
  }

  // Batch 3: Create initial emergency assignment plans (up to 3 slots) if requested
  const initialPlans = (input.initialPlans ?? []).slice(0, ASSIGNMENT_PLAN_SLOTS.length);
  if (initialPlans.length > 0) {
    const plansBatch = writeBatch(db);
    const planNow = serverTimestamp();

    initialPlans.forEach((p, idx) => {
      const slotId = ASSIGNMENT_PLAN_SLOTS[idx];
      const rawNext = Number.isFinite(p.nextClassCount)
        ? Math.floor(p.nextClassCount)
        : nextClassCount;
      const rawMax = Number.isFinite(p.maxStudentsPerClass)
        ? Math.floor(p.maxStudentsPerClass)
        : maxStudentsPerClass;
      const planNextClassCount = Math.min(12, Math.max(1, rawNext));
      const planMaxStudents = Math.min(45, Math.max(1, rawMax));
      const planLabel =
        clampString(p.label, 40) || `${idx + 1}안 (${planNextClassCount}학급)`;

      plansBatch.set(doc(db, 'rooms', roomId, 'plans', slotId), {
        planId: slotId,
        roomId,
        label: planLabel,
        nextClassCount: planNextClassCount,
        maxStudentsPerClass: planMaxStudents,
        assignments: {},
        updatedBy: user.uid,
        updatedByName: displayName,
        updatedAt: planNow,
      });
    });

    try {
      await plansBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/plans`);
    }
  }

  return roomId;
}

export async function joinGradeRoom(
  schoolName: string,
  academicYear: number,
  grade: number,
  passcode: string,
  user: User,
  teacherNameOverride?: string,
): Promise<{ roomId: string; ok: boolean; message?: string }> {
  const cleanSchool = normalizeSchoolName(schoolName);
  if (!cleanSchool) {
    return { roomId: '', ok: false, message: '학교명을 입력해 주세요.' };
  }

  const cleanPass = passcode.replace(/[^0-9]/g, '').slice(0, 4);
  if (!/^[0-9]{4}$/.test(cleanPass)) {
    return { roomId: '', ok: false, message: '4자리 입장 코드를 정확히 입력해 주세요.' };
  }

  const cleanYear = Math.min(2099, Math.max(2020, Math.floor(academicYear)));
  const cleanGrade = Math.min(5, Math.max(0, Math.floor(grade)));

  const scopedRoomId = buildRoomId(cleanYear, cleanGrade, cleanPass, cleanSchool);
  const legacyRoomId = buildLegacyRoomId(cleanYear, cleanGrade, cleanPass);
  const candidateRoomIds =
    scopedRoomId === legacyRoomId ? [scopedRoomId] : [scopedRoomId, legacyRoomId];

  const displayName =
    clampString(
      teacherNameOverride || user.displayName || user.email?.split('@')[0] || '담임교사',
      60,
    ) || '담임교사';

  let matchedRoomId = '';
  let matchedRoomData: GradeRoom | null = null;
  let matchedRole: 'owner' | 'teacher' = 'teacher';

  for (const candidateId of candidateRoomIds) {
    const memberRef = doc(db, 'rooms', candidateId, 'members', user.uid);
    let alreadyMember = false;
    let existingRole: 'owner' | 'teacher' = 'teacher';

    try {
      const existingMemberSnap = await getDoc(memberRef);
      if (existingMemberSnap.exists()) {
        alreadyMember = true;
        const mData = existingMemberSnap.data();
        if (mData?.role === 'owner') {
          existingRole = 'owner';
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `rooms/${candidateId}/members/${user.uid}`);
    }

    if (!alreadyMember) {
      try {
        await setDoc(memberRef, {
          uid: user.uid,
          displayName,
          role: 'teacher',
          passcodeAttempt: cleanPass,
          schoolNameAttempt: cleanSchool,
          assignedHomeroom: 0,
          joinedAt: serverTimestamp(),
        });
      } catch {
        continue;
      }
    }

    // Verify room metadata matches schoolName, academicYear, grade, and passcode
    const roomRef = doc(db, 'rooms', candidateId);
    try {
      const roomSnap = await getDoc(roomRef);
      if (!roomSnap.exists()) {
        continue;
      }
      const roomData = roomSnap.data() as GradeRoom;
      if (
        normalizeSchoolName(roomData.schoolName) !== cleanSchool ||
        roomData.academicYear !== cleanYear ||
        roomData.grade !== cleanGrade ||
        roomData.passcode !== cleanPass
      ) {
        continue;
      }
      matchedRoomId = candidateId;
      matchedRoomData = roomData;
      matchedRole = existingRole;
      break;
    } catch {
      continue;
    }
  }

  if (!matchedRoomId || !matchedRoomData) {
    return {
      roomId: '',
      ok: false,
      message: '입력하신 학교명, 학년도, 학년 또는 4자리 입장 코드가 일치하는 방을 찾을 수 없습니다.',
    };
  }

  // Ensure userRooms shortcut exists
  const userRoomRef = doc(db, 'userRooms', user.uid, 'joined', matchedRoomId);
  try {
    const existingShortcut = await getDoc(userRoomRef);
    if (!existingShortcut.exists()) {
      await setDoc(userRoomRef, {
        roomId: matchedRoomId,
        schoolName: clampString(matchedRoomData.schoolName || DEFAULT_SCHOOL_NAME, 60),
        academicYear: matchedRoomData.academicYear,
        grade: matchedRoomData.grade,
        role: matchedRole,
        joinedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `userRooms/${user.uid}/joined/${matchedRoomId}`,
    );
  }

  return { roomId: matchedRoomId, ok: true };
}

export function subscribeUserRooms(
  user: User,
  onData: (rooms: UserRoomRef[]) => void,
  onError?: (err: Error) => void,
  onLoaded?: () => void,
): Unsubscribe {
  const uid = user.uid;
  const includeOwnedFromServer = !user.isAnonymous && Boolean(user.emailVerified);

  const ownedMap = new Map<string, UserRoomRef>();
  const joinedMap = new Map<string, UserRoomRef>();
  let ownedLoaded = !includeOwnedFromServer;
  let joinedLoaded = false;
  let notifiedLoaded = false;

  const emit = () => {
    const merged = new Map<string, UserRoomRef>();

    // 1. Authoritative rooms on the server owned by this Google account
    for (const [roomId, ownedRef] of ownedMap.entries()) {
      merged.set(roomId, ownedRef);
    }

    // 2. Rooms joined via invite/passcode shortcut
    for (const [roomId, joinedRef] of joinedMap.entries()) {
      if (merged.has(roomId)) continue;
      // Skip stale owner shortcuts whose room no longer exists on the server
      if (includeOwnedFromServer && ownedLoaded && joinedRef.role === 'owner') {
        continue;
      }
      merged.set(roomId, joinedRef);
    }

    const list = Array.from(merged.values()).sort(
      (a, b) =>
        b.academicYear - a.academicYear ||
        a.grade - b.grade ||
        (a.passcode ?? '').localeCompare(b.passcode ?? '') ||
        a.roomId.localeCompare(b.roomId),
    );
    onData(list);

    if (!notifiedLoaded && ownedLoaded && joinedLoaded) {
      notifiedLoaded = true;
      onLoaded?.();
    }
  };

  const unsubs: Unsubscribe[] = [];

  if (includeOwnedFromServer) {
    const ownedQuery = query(collection(db, 'rooms'), where('ownerId', '==', uid));
    const unsubOwned = onSnapshot(
      ownedQuery,
      (snap) => {
        ownedMap.clear();
        snap.docs.forEach((d) => {
          const r = d.data() as GradeRoom;
          const roomId = r.roomId || d.id;
          ownedMap.set(roomId, {
            roomId,
            schoolName: r.schoolName || DEFAULT_SCHOOL_NAME,
            academicYear: r.academicYear,
            grade: r.grade,
            role: 'owner',
            joinedAt: r.createdAt,
            passcode: r.passcode,
            classCount: r.classCount,
            nextClassCount: r.nextClassCount,
          });
        });
        ownedLoaded = true;
        emit();
      },
      (error) => {
        ownedLoaded = true;
        emit();
        try {
          handleFirestoreError(error, OperationType.LIST, 'rooms');
        } catch (e) {
          if (onError && e instanceof Error) onError(e);
        }
      },
    );
    unsubs.push(unsubOwned);
  }

  const joinedPath = `userRooms/${uid}/joined`;
  const unsubJoined = onSnapshot(
    collection(db, 'userRooms', uid, 'joined'),
    (snap) => {
      joinedMap.clear();
      snap.docs.forEach((d) => {
        const refData = d.data() as UserRoomRef;
        const roomId = refData.roomId || d.id;
        joinedMap.set(roomId, { ...refData, roomId });
      });
      joinedLoaded = true;
      emit();
    },
    (error) => {
      joinedLoaded = true;
      emit();
      try {
        handleFirestoreError(error, OperationType.LIST, joinedPath);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    },
  );
  unsubs.push(unsubJoined);

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

export function subscribeGradeRoom(
  roomId: string,
  onData: (room: GradeRoom | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `rooms/${roomId}`;
  return onSnapshot(
    doc(db, 'rooms', roomId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as GradeRoom) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        if (onError && e instanceof Error) onError(e);
      }
    },
  );
}

export function subscribeClassSheets(
  roomId: string,
  classCount: number,
  onData: (sheets: ClassSheet[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const sheetMap = new Map<number, ClassSheet>();
  const unsubs: Unsubscribe[] = [];

  const emit = () => {
    const ordered: ClassSheet[] = [];
    for (let c = 1; c <= classCount; c++) {
      const existingSheet = sheetMap.get(c);
      if (existingSheet) {
        ordered.push(existingSheet);
      }
    }
    onData(ordered);
  };

  for (let c = 1; c <= classCount; c++) {
    const classId = `class_${c}`;
    const path = `rooms/${roomId}/classes/${classId}`;
    const unsub = onSnapshot(
      doc(db, 'rooms', roomId, 'classes', classId),
      (snap) => {
        if (snap.exists()) {
          sheetMap.set(c, snap.data() as ClassSheet);
        }
        emit();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch (e) {
          if (onError && e instanceof Error) onError(e);
        }
      },
    );
    unsubs.push(unsub);
  }

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

export function sanitizePlanAssignments(
  raw: Record<string, number> | undefined | null,
  maxClassCount = 12,
  validStudentIds?: Set<string>,
): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const cleanMax = Math.min(12, Math.max(1, Math.floor(maxClassCount)));
  const result: Record<string, number> = {};
  let count = 0;
  for (const [rawId, rawClass] of Object.entries(raw)) {
    const id = clampString(rawId, 64);
    if (!id) continue;
    if (validStudentIds && !validStudentIds.has(id)) continue;
    const num = Number(rawClass);
    if (!Number.isFinite(num)) continue;
    const cls = Math.floor(num);
    if (cls >= 1 && cls <= cleanMax) {
      result[id] = cls;
      count++;
      if (count >= 540) break;
    }
  }
  return result;
}

export function subscribeAssignmentPlans(
  roomId: string,
  onData: (plans: AssignmentPlan[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const planMap = new Map<AssignmentPlanSlotId, AssignmentPlan>();
  const unsubs: Unsubscribe[] = [];

  const emit = () => {
    const ordered: AssignmentPlan[] = [];
    for (const slotId of ASSIGNMENT_PLAN_SLOTS) {
      const existing = planMap.get(slotId);
      if (existing) {
        ordered.push(existing);
      }
    }
    onData(ordered);
  };

  for (const slotId of ASSIGNMENT_PLAN_SLOTS) {
    const path = `rooms/${roomId}/plans/${slotId}`;
    const unsub = onSnapshot(
      doc(db, 'rooms', roomId, 'plans', slotId),
      (snap) => {
        if (snap.exists()) {
          planMap.set(slotId, snap.data() as AssignmentPlan);
        } else {
          planMap.delete(slotId);
        }
        emit();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch (e) {
          if (onError && e instanceof Error) onError(e);
        }
      },
    );
    unsubs.push(unsub);
  }

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

export interface SaveAssignmentPlanInput {
  planId: AssignmentPlanSlotId;
  label: string;
  nextClassCount: number;
  maxStudentsPerClass: number;
  assignments: Record<string, number>;
}

export async function saveAssignmentPlan(
  roomId: string,
  input: SaveAssignmentPlanInput,
  user: User,
  options?: { isCreate?: boolean; validStudentIds?: Set<string> },
): Promise<void> {
  const slotIndex = ASSIGNMENT_PLAN_SLOTS.indexOf(input.planId);
  const fallbackLabel = `비상 ${slotIndex >= 0 ? slotIndex + 1 : 1}안`;
  const cleanLabel = clampString(input.label, 40) || fallbackLabel;
  const nextClassCount = Math.min(12, Math.max(1, Math.floor(input.nextClassCount)));
  const maxStudentsPerClass = Math.min(45, Math.max(1, Math.floor(input.maxStudentsPerClass)));
  const cleanAssignments = sanitizePlanAssignments(
    input.assignments,
    nextClassCount,
    options?.validStudentIds,
  );
  const displayName =
    clampString(user.displayName || user.email?.split('@')[0] || '선생님', 60) || '선생님';

  const planRef = doc(db, 'rooms', roomId, 'plans', input.planId);
  const path = `rooms/${roomId}/plans/${input.planId}`;

  let shouldCreate = options?.isCreate;
  if (shouldCreate === undefined) {
    try {
      const snap = await getDoc(planRef);
      shouldCreate = !snap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
      return;
    }
  }

  try {
    if (shouldCreate) {
      await setDoc(planRef, {
        planId: input.planId,
        roomId,
        label: cleanLabel,
        nextClassCount,
        maxStudentsPerClass,
        assignments: cleanAssignments,
        updatedBy: user.uid,
        updatedByName: displayName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(planRef, {
        label: cleanLabel,
        nextClassCount,
        maxStudentsPerClass,
        assignments: cleanAssignments,
        updatedBy: user.uid,
        updatedByName: displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      shouldCreate ? OperationType.CREATE : OperationType.UPDATE,
      path,
    );
  }
}

export async function deleteAssignmentPlan(
  roomId: string,
  planId: AssignmentPlanSlotId,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'plans', planId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/plans/${planId}`);
  }
}

export async function updateRoomConfig(
  room: GradeRoom,
  updates: {
    schoolName?: string;
    maxStudentsPerClass: number;
    classCount?: number;
    nextClassCount: number;
    homeroomTeachers: string[];
    considerationTags: string[];
    useAcademicLevel?: boolean;
  },
  user: User,
  existingSheets: ClassSheet[],
): Promise<void> {
  const isOwner = room.ownerId === user.uid;
  const maxStudentsPerClass = Math.min(45, Math.max(1, Math.floor(updates.maxStudentsPerClass)));
  const nextClassCount = Math.min(12, Math.max(1, Math.floor(updates.nextClassCount)));
  const targetClassCount =
    isOwner && updates.classCount
      ? Math.min(12, Math.max(1, Math.floor(updates.classCount)))
      : room.classCount;
  const nextSchoolName =
    isOwner && typeof updates.schoolName === 'string'
      ? clampString(updates.schoolName, 60)
      : '';

  const teachers: string[] = [];
  for (let i = 0; i < targetClassCount; i++) {
    teachers.push(clampString(updates.homeroomTeachers[i] ?? '', 60));
  }

  const tags = updates.considerationTags
    .map((t) => clampString(t, 40))
    .filter(Boolean)
    .slice(0, 30);
  if (tags.length === 0) {
    tags.push('특수학급');
  }

  const displayName = clampString(user.displayName || user.email?.split('@')[0] || '선생님', 60) || '선생님';
  const batch = writeBatch(db);
  const now = serverTimestamp();

  const roomRef = doc(db, 'rooms', room.roomId);
  const roomPatch: Record<string, unknown> = {
    maxStudentsPerClass,
    nextClassCount,
    homeroomTeachers: teachers,
    considerationTags: tags,
    updatedAt: now,
  };
  if (isOwner) {
    roomPatch.classCount = targetClassCount;
    if (nextSchoolName.length >= 1) {
      roomPatch.schoolName = nextSchoolName;
    }
    if (!user.isAnonymous && typeof updates.useAcademicLevel === 'boolean') {
      roomPatch.useAcademicLevel = updates.useAcademicLevel;
    }
  }
  batch.update(roomRef, roomPatch);

  // Sync teacher names onto existing class sheets, reset out-of-range assignments if nextClassCount shrank, & create newly added class sheets
  for (let c = 1; c <= targetClassCount; c++) {
    const classRef = doc(db, 'rooms', room.roomId, 'classes', `class_${c}`);
    const existing = existingSheets.find((s) => s.classNumber === c);
    if (existing) {
      const teacherChanged = existing.teacherName !== (teachers[c - 1] ?? '');
      const hasOrphanedAssignment = existing.students.some(
        (s) => s.assignedClass > nextClassCount,
      );
      if (teacherChanged || hasOrphanedAssignment) {
        const patch: Record<string, unknown> = {
          teacherName: teachers[c - 1] ?? '',
          updatedBy: user.uid,
          updatedByName: displayName,
          updatedAt: now,
        };
        if (hasOrphanedAssignment) {
          patch.students = existing.students
            .slice(0, 45)
            .map((s, idx) =>
              sanitizeStudent(
                s.assignedClass > nextClassCount ? { ...s, assignedClass: 0 } : s,
                c,
                idx,
              ),
            );
        }
        batch.update(classRef, patch);
      }
    } else {
      batch.set(classRef, {
        roomId: room.roomId,
        classNumber: c,
        teacherName: teachers[c - 1] ?? '',
        status: 'not_started',
        students: [],
        updatedBy: user.uid,
        updatedByName: displayName,
        updatedAt: now,
      });
    }
  }

  // Delete orphaned class sheets if owner reduced classCount
  if (isOwner && targetClassCount < room.classCount) {
    for (let c = targetClassCount + 1; c <= room.classCount; c++) {
      const orphanRef = doc(db, 'rooms', room.roomId, 'classes', `class_${c}`);
      batch.delete(orphanRef);
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomId}`);
  }
}

export async function removeRoomMember(roomId: string, targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'members', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/members/${targetUid}`);
  }
}

export async function saveClassSheet(
  roomId: string,
  classSheet: ClassSheet,
  user: User,
): Promise<void> {
  const displayName = clampString(user.displayName || user.email?.split('@')[0] || '선생님', 60) || '선생님';
  const cleanStudents = classSheet.students
    .slice(0, 45)
    .map((s, idx) => sanitizeStudent(s, classSheet.classNumber, idx));

  const classRef = doc(db, 'rooms', roomId, 'classes', `class_${classSheet.classNumber}`);

  try {
    await updateDoc(classRef, {
      teacherName: clampString(classSheet.teacherName, 60),
      status: classSheet.status,
      students: cleanStudents,
      updatedBy: user.uid,
      updatedByName: displayName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `rooms/${roomId}/classes/class_${classSheet.classNumber}`,
    );
  }
}

export async function batchSaveAllClassSheets(
  roomId: string,
  sheets: ClassSheet[],
  user: User,
): Promise<void> {
  const displayName = clampString(user.displayName || user.email?.split('@')[0] || '선생님', 60) || '선생님';
  const batch = writeBatch(db);
  const now = serverTimestamp();

  for (const sheet of sheets) {
    const cleanStudents = sheet.students
      .slice(0, 45)
      .map((s, idx) => sanitizeStudent(s, sheet.classNumber, idx));
    const classRef = doc(db, 'rooms', roomId, 'classes', `class_${sheet.classNumber}`);
    batch.update(classRef, {
      teacherName: clampString(sheet.teacherName, 60),
      status: sheet.status,
      students: cleanStudents,
      updatedBy: user.uid,
      updatedByName: displayName,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}/classes`);
  }
}

export async function removeUserRoomShortcut(uid: string, roomId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'userRooms', uid, 'joined', roomId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `userRooms/${uid}/joined/${roomId}`);
  }
}

export async function deleteGradeRoom(roomId: string, user: User): Promise<void> {
  if (user.isAnonymous) {
    throw new Error('방 개설자(Google 계정)만 학년 방을 삭제할 수 있습니다.');
  }

  const roomRef = doc(db, 'rooms', roomId);
  const shortcutRef = doc(db, 'userRooms', user.uid, 'joined', roomId);

  let roomSnap;
  try {
    roomSnap = await getDoc(roomRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${roomId}`);
    return;
  }

  if (!roomSnap.exists()) {
    try {
      await deleteDoc(shortcutRef);
    } catch {
      // ignore if shortcut already removed
    }
    return;
  }

  const roomData = roomSnap.data() as GradeRoom;
  if (roomData.ownerId !== user.uid) {
    throw new Error('방 개설자만 학년 방을 영구 삭제할 수 있습니다.');
  }

  // Batch 1: Delete all class sheets (class_1..12) and emergency plans (plan_1..3) while parent room doc still exists
  const classCountToClear = Math.min(12, Math.max(12, Number(roomData.classCount) || 12));
  const classBatch = writeBatch(db);
  for (let c = 1; c <= classCountToClear; c++) {
    classBatch.delete(doc(db, 'rooms', roomId, 'classes', `class_${c}`));
  }
  for (const slotId of ASSIGNMENT_PLAN_SLOTS) {
    classBatch.delete(doc(db, 'rooms', roomId, 'plans', slotId));
  }

  try {
    await classBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/classes`);
  }

  // Batch 2: Atomically remove owner membership, owner room shortcut, and the room document itself
  const roomBatch = writeBatch(db);
  roomBatch.delete(doc(db, 'rooms', roomId, 'members', user.uid));
  roomBatch.delete(shortcutRef);
  roomBatch.delete(roomRef);

  try {
    await roomBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}`);
  }
}

export async function updateRoomActivePlan(
  roomId: string,
  activePlanId: AssignmentPlanId,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      activePlanId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
    throw error;
  }
}

