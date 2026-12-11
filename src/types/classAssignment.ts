export type Gender = '남' | '여';

export type AcademicLevel = '상' | '중' | '하' | '';

export type ClassStatus = 'not_started' | 'in_progress' | 'completed';

export type WorkspaceTab = 'setup' | 'input' | 'dashboard' | 'export';

export type ExportFormType =
  | 'form2'
  | 'form3'
  | 'form4'
  | 'roster'
  | 'subForm2'
  | 'subForm3'
  | 'subForm4';

export interface StudentRecord {
  id: string;
  studentNumber: number;
  currentClass: number;
  name: string;
  gender: Gender;
  academicLevel?: AcademicLevel;
  assignedClass: number; // 0 = 미배정, 1..N = 신학년도 배정반
  addressApt?: string; // 주소(아파트)
  addressDetail?: string; // 번지(동/호)
  cohabitingStudent?: string; // 동거학생
  guardian1?: string; // 보호자1
  guardian1Phone?: string; // 보호자1 전화번호
  guardian2?: string; // 보호자2
  guardian2Phone?: string; // 보호자2 전화번호
  considerations: string[];
  separationTargets: string[];
  togetherTargets?: string[];
  parentPhone: string; // 레거시 호환용 (보호자1 전화번호 자동 동기화)
  address: string; // 레거시 호환용 (주소(아파트) + 번지(동/호) 자동 동기화)
  note: string;
  isTransferredOut: boolean;
  isOutOfQuota: boolean;
}

export function getStudentRosterFields(s: StudentRecord) {
  const addressApt = (s.addressApt ?? s.address ?? '').trim();
  const addressDetail = (s.addressDetail ?? '').trim();
  const cohabitingStudent = (s.cohabitingStudent ?? '').trim();
  const guardian1 = (s.guardian1 ?? '').trim();
  const guardian1Phone = (s.guardian1Phone ?? s.parentPhone ?? '').trim();
  const guardian2 = (s.guardian2 ?? '').trim();
  const guardian2Phone = (s.guardian2Phone ?? '').trim();
  return {
    addressApt,
    addressDetail,
    cohabitingStudent,
    guardian1,
    guardian1Phone,
    guardian2,
    guardian2Phone,
  };
}

const TRANSFER_NEGATION_RE =
  /전출(취소|아님|안함|철회|제외)|전학(취소|아님|안함|철회|제외|옴|왔|온)/;

const TRANSFER_POSITIVE_RE = /전출|전학(예정|감|갈|계획)/;

export function isTransferTag(tag: string): boolean {
  const compact = (tag ?? '').replace(/\s+/g, '');
  if (!compact || TRANSFER_NEGATION_RE.test(compact)) return false;
  return TRANSFER_POSITIVE_RE.test(compact);
}

export function hasTransferNote(note: string | undefined): boolean {
  const compact = (note ?? '').replace(/\s+/g, '');
  if (!compact || TRANSFER_NEGATION_RE.test(compact)) return false;
  return TRANSFER_POSITIVE_RE.test(compact);
}

export function isTransferStudent(
  s: Pick<StudentRecord, 'isTransferredOut' | 'considerations' | 'note'>,
): boolean {
  return Boolean(
    s.isTransferredOut ||
      (Array.isArray(s.considerations) && s.considerations.some(isTransferTag)) ||
      hasTransferNote(s.note),
  );
}

export interface GradeRoom {
  roomId: string;
  schoolName: string;
  academicYear: number;
  grade: number;
  passcode: string;
  maxStudentsPerClass: number;
  classCount: number;
  nextClassCount: number;
  homeroomTeachers: string[];
  considerationTags: string[];
  ownerId: string;
  ownerName: string;
  activePlanId?: AssignmentPlanId;
  useAcademicLevel?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoomMember {
  uid: string;
  displayName: string;
  role: 'owner' | 'teacher';
  passcodeAttempt: string;
  schoolNameAttempt?: string;
  assignedHomeroom: number;
  joinedAt?: unknown;
}

export interface ClassSheet {
  roomId: string;
  classNumber: number;
  teacherName: string;
  status: ClassStatus;
  students: StudentRecord[];
  updatedBy: string;
  updatedByName: string;
  updatedAt?: unknown;
}

export interface UserRoomRef {
  roomId: string;
  schoolName: string;
  academicYear: number;
  grade: number;
  role: 'owner' | 'teacher';
  joinedAt?: unknown;
  passcode?: string;
  classCount?: number;
  nextClassCount?: number;
}

export type AssignmentPlanSlotId = 'plan_1' | 'plan_2' | 'plan_3';

export type AssignmentPlanId = 'default' | AssignmentPlanSlotId;

export const ASSIGNMENT_PLAN_SLOTS: readonly AssignmentPlanSlotId[] = [
  'plan_1',
  'plan_2',
  'plan_3',
] as const;

export interface AssignmentPlan {
  planId: AssignmentPlanSlotId;
  roomId: string;
  label: string;
  nextClassCount: number;
  maxStudentsPerClass: number;
  assignments: Record<string, number>;
  updatedBy: string;
  updatedByName: string;
  updatedAt?: unknown;
}

export interface ConflictAlert {
  id: string;
  type: 'homonym' | 'similarName' | 'separation' | 'twin' | 'quota' | 'together';
  severity: 'error' | 'warning';
  assignedClass: number;
  title: string;
  detail: string;
  studentIds: string[];
}

export interface NewClassStats {
  classNumber: number;
  total: number;
  activeCount: number;
  male: number;
  female: number;
  outOfQuota: number;
  transferredOut: number;
  specialEd: number;
  tagCounts: Record<string, number>;
  academicCounts: { high: number; mid: number; low: number; unset: number };
  students: StudentRecord[];
  isOverQuota: boolean;
}

export interface CrossTabRow {
  fromClass: number;
  teacherName: string;
  byNextClass: Record<number, { male: number; female: number; total: number }>;
  unassigned: number;
  transferredOut: number;
  totalActive: number;
  totalMale: number;
  totalFemale: number;
}

export interface GradeAnalysis {
  allStudents: StudentRecord[];
  activeStudents: StudentRecord[];
  transferredStudents: StudentRecord[];
  unassignedStudents: StudentRecord[];
  totalActive: number;
  totalMale: number;
  totalFemale: number;
  totalOutOfQuota: number;
  homonymNames: Set<string>;
  homonymGroups: Record<string, StudentRecord[]>;
  similarNameIds: Set<string>;
  togetherPartnersByStudentId: Record<string, StudentRecord[]>;
  newClasses: NewClassStats[];
  crossTab: CrossTabRow[];
  conflicts: ConflictAlert[];
  completedClassCount: number;
}

export const DEFAULT_SCHOOL_NAME = '우리학교';

export const DEFAULT_HOMEROOM_TEACHERS: string[] = [
  '임정숙',
  '나민수',
  '김신의',
  '최진아',
];

export const DEFAULT_CONSIDERATION_TAGS: string[] = [
  '특수학급',
  '쌍둥이',
  '다문화',
  '기초소득',
  '차상위',
  '기초학습부진',
  '교과학습부진',
  '교우관계',
  '인성',
  '사회성',
  '폭력성',
  '학부모',
  '정원외관리',
  '전출예정',
  '생활지도',
];

export const SHEET_USAGE_GUIDELINES = [
  {
    step: '01',
    title: '전출생 정리',
    body: '학생명부를 깔끔히 정리합니다. 전학 간 학생은 전출예정 표시 또는 명부에서 제외해 주세요.',
  },
  {
    step: '02',
    title: '셀 줄바꿈 자동 정제',
    body: '엑셀 복사 시 줄바꿈("3-3↵차은우")이 포함된 데이터는 "3-3 차은우" 형태로 자동 정리됩니다.',
  },
  {
    step: '03',
    title: '연락처·주소 정확 입력',
    body: '다음 학년도 담임 선생님이 수정하지 않도록 학부모 전화번호와 집주소를 정확히 확인해 주세요.',
  },
  {
    step: '04',
    title: '학년 전체 협업 및 동명이인 주의',
    body: '학년 전체 반이 함께 입력해야 동명이인 자동 감지와 균등 학급편성이 정확하게 작동합니다.',
  },
];

export const GRADE_OPTIONS = [0, 1, 2, 3, 4, 5] as const;

export function getGradeLabel(grade: number): string {
  return grade === 0 ? '신입생' : `${grade}학년`;
}

export function getGradeLeaderLabel(grade: number): string {
  if (grade === 0) return '학년부장';
  return `${Math.min(6, grade)}학년부장`;
}

export const NEW_CLASS_NAMES = [
  '가',
  '나',
  '다',
  '라',
  '마',
  '바',
  '사',
  '아',
  '자',
  '차',
  '카',
  '타',
] as const;

export function getNewClassLabel(classNumber: number): string {
  if (!classNumber || classNumber < 1) return '미배정';
  const letter = NEW_CLASS_NAMES[classNumber - 1];
  return letter ? `${letter}반` : `${classNumber}반`;
}

export function getNewClassRangeLabel(nextClassCount: number): string {
  if (nextClassCount <= 1) return getNewClassLabel(1);
  return `${getNewClassLabel(1)}~${getNewClassLabel(nextClassCount)}`;
}

export interface ClassColorTheme {
  headerBg: string;
  border: string;
  titleText: string;
  rowTint: string;
  cardBorder: string;
  codeText: string;
  badgeBg: string;
  swatchBg: string;
  ring: string;
}

const CLASS_COLOR_THEMES: ClassColorTheme[] = [
  // 1반 / 가반 — Blue
  {
    headerBg: 'bg-blue-100/90 dark:bg-blue-500/[0.2]',
    border: 'border-blue-300/90 dark:border-blue-400/35',
    titleText: 'text-blue-800 dark:text-blue-200',
    rowTint: 'bg-blue-50/90 dark:bg-blue-500/[0.12]',
    cardBorder: 'border-blue-200/90 dark:border-blue-400/30',
    codeText: 'text-blue-700 dark:text-blue-200',
    badgeBg: 'bg-blue-700 text-white dark:bg-blue-400/20 dark:text-blue-200 dark:border dark:border-blue-400/35',
    swatchBg: 'bg-blue-700 dark:bg-blue-400',
    ring: 'ring-blue-500/35 border-blue-500',
  },
  // 2반 / 나반 — Emerald
  {
    headerBg: 'bg-emerald-100/90 dark:bg-emerald-500/[0.2]',
    border: 'border-emerald-300/90 dark:border-emerald-400/35',
    titleText: 'text-emerald-800 dark:text-emerald-200',
    rowTint: 'bg-emerald-50/90 dark:bg-emerald-500/[0.12]',
    cardBorder: 'border-emerald-200/90 dark:border-emerald-400/30',
    codeText: 'text-emerald-700 dark:text-emerald-200',
    badgeBg: 'bg-emerald-700 text-white dark:bg-emerald-400/20 dark:text-emerald-200 dark:border dark:border-emerald-400/35',
    swatchBg: 'bg-emerald-700 dark:bg-emerald-400',
    ring: 'ring-emerald-500/35 border-emerald-500',
  },
  // 3반 / 다반 — Amber
  {
    headerBg: 'bg-amber-100/90 dark:bg-amber-500/[0.2]',
    border: 'border-amber-300/90 dark:border-amber-400/35',
    titleText: 'text-amber-900 dark:text-amber-200',
    rowTint: 'bg-amber-50/90 dark:bg-amber-500/[0.12]',
    cardBorder: 'border-amber-200/90 dark:border-amber-400/30',
    codeText: 'text-amber-800 dark:text-amber-200',
    badgeBg: 'bg-amber-800 text-white dark:bg-amber-400/20 dark:text-amber-200 dark:border dark:border-amber-400/35',
    swatchBg: 'bg-amber-600 dark:bg-amber-400',
    ring: 'ring-amber-500/35 border-amber-500',
  },
  // 4반 / 라반 — Violet
  {
    headerBg: 'bg-violet-100/90 dark:bg-violet-500/[0.2]',
    border: 'border-violet-300/90 dark:border-violet-400/35',
    titleText: 'text-violet-800 dark:text-violet-200',
    rowTint: 'bg-violet-50/90 dark:bg-violet-500/[0.12]',
    cardBorder: 'border-violet-200/90 dark:border-violet-400/30',
    codeText: 'text-violet-700 dark:text-violet-200',
    badgeBg: 'bg-violet-700 text-white dark:bg-violet-400/20 dark:text-violet-200 dark:border dark:border-violet-400/35',
    swatchBg: 'bg-violet-700 dark:bg-violet-400',
    ring: 'ring-violet-500/35 border-violet-500',
  },
  // 5반 / 마반 — Rose
  {
    headerBg: 'bg-rose-100/90 dark:bg-rose-500/[0.2]',
    border: 'border-rose-300/90 dark:border-rose-400/35',
    titleText: 'text-rose-800 dark:text-rose-200',
    rowTint: 'bg-rose-50/90 dark:bg-rose-500/[0.12]',
    cardBorder: 'border-rose-200/90 dark:border-rose-400/30',
    codeText: 'text-rose-700 dark:text-rose-200',
    badgeBg: 'bg-rose-700 text-white dark:bg-rose-400/20 dark:text-rose-200 dark:border dark:border-rose-400/35',
    swatchBg: 'bg-rose-700 dark:bg-rose-400',
    ring: 'ring-rose-500/35 border-rose-500',
  },
  // 6반 / 바반 — Teal
  {
    headerBg: 'bg-teal-100/90 dark:bg-teal-500/[0.2]',
    border: 'border-teal-300/90 dark:border-teal-400/35',
    titleText: 'text-teal-800 dark:text-teal-200',
    rowTint: 'bg-teal-50/90 dark:bg-teal-500/[0.12]',
    cardBorder: 'border-teal-200/90 dark:border-teal-400/30',
    codeText: 'text-teal-700 dark:text-teal-200',
    badgeBg: 'bg-teal-700 text-white dark:bg-teal-400/20 dark:text-teal-200 dark:border dark:border-teal-400/35',
    swatchBg: 'bg-teal-700 dark:bg-teal-400',
    ring: 'ring-teal-500/35 border-teal-500',
  },
  // 7반 / 사반 — Indigo
  {
    headerBg: 'bg-indigo-100/90 dark:bg-indigo-500/[0.2]',
    border: 'border-indigo-300/90 dark:border-indigo-400/35',
    titleText: 'text-indigo-800 dark:text-indigo-200',
    rowTint: 'bg-indigo-50/90 dark:bg-indigo-500/[0.12]',
    cardBorder: 'border-indigo-200/90 dark:border-indigo-400/30',
    codeText: 'text-indigo-700 dark:text-indigo-200',
    badgeBg: 'bg-indigo-700 text-white dark:bg-indigo-400/20 dark:text-indigo-200 dark:border dark:border-indigo-400/35',
    swatchBg: 'bg-indigo-700 dark:bg-indigo-400',
    ring: 'ring-indigo-500/35 border-indigo-500',
  },
  // 8반 / 아반 — Orange
  {
    headerBg: 'bg-orange-100/90 dark:bg-orange-500/[0.2]',
    border: 'border-orange-300/90 dark:border-orange-400/35',
    titleText: 'text-orange-800 dark:text-orange-200',
    rowTint: 'bg-orange-50/90 dark:bg-orange-500/[0.12]',
    cardBorder: 'border-orange-200/90 dark:border-orange-400/30',
    codeText: 'text-orange-700 dark:text-orange-200',
    badgeBg: 'bg-orange-700 text-white dark:bg-orange-400/20 dark:text-orange-200 dark:border dark:border-orange-400/35',
    swatchBg: 'bg-orange-700 dark:bg-orange-400',
    ring: 'ring-orange-500/35 border-orange-500',
  },
  // 9반 / 자반 — Cyan
  {
    headerBg: 'bg-cyan-100/90 dark:bg-cyan-500/[0.2]',
    border: 'border-cyan-300/90 dark:border-cyan-400/35',
    titleText: 'text-cyan-800 dark:text-cyan-200',
    rowTint: 'bg-cyan-50/90 dark:bg-cyan-500/[0.12]',
    cardBorder: 'border-cyan-200/90 dark:border-cyan-400/30',
    codeText: 'text-cyan-700 dark:text-cyan-200',
    badgeBg: 'bg-cyan-800 text-white dark:bg-cyan-400/20 dark:text-cyan-200 dark:border dark:border-cyan-400/35',
    swatchBg: 'bg-cyan-700 dark:bg-cyan-400',
    ring: 'ring-cyan-500/35 border-cyan-500',
  },
  // 10반 / 차반 — Fuchsia
  {
    headerBg: 'bg-fuchsia-100/90 dark:bg-fuchsia-500/[0.2]',
    border: 'border-fuchsia-300/90 dark:border-fuchsia-400/35',
    titleText: 'text-fuchsia-800 dark:text-fuchsia-200',
    rowTint: 'bg-fuchsia-50/90 dark:bg-fuchsia-500/[0.12]',
    cardBorder: 'border-fuchsia-200/90 dark:border-fuchsia-400/30',
    codeText: 'text-fuchsia-700 dark:text-fuchsia-200',
    badgeBg: 'bg-fuchsia-700 text-white dark:bg-fuchsia-400/20 dark:text-fuchsia-200 dark:border dark:border-fuchsia-400/35',
    swatchBg: 'bg-fuchsia-700 dark:bg-fuchsia-400',
    ring: 'ring-fuchsia-500/35 border-fuchsia-500',
  },
  // 11반 / 카반 — Lime
  {
    headerBg: 'bg-lime-100/90 dark:bg-lime-500/[0.2]',
    border: 'border-lime-300/90 dark:border-lime-400/35',
    titleText: 'text-lime-900 dark:text-lime-200',
    rowTint: 'bg-lime-50/90 dark:bg-lime-500/[0.12]',
    cardBorder: 'border-lime-200/90 dark:border-lime-400/30',
    codeText: 'text-lime-800 dark:text-lime-200',
    badgeBg: 'bg-lime-800 text-white dark:bg-lime-400/20 dark:text-lime-200 dark:border dark:border-lime-400/35',
    swatchBg: 'bg-lime-700 dark:bg-lime-400',
    ring: 'ring-lime-500/35 border-lime-500',
  },
  // 12반 / 타반 — Sky
  {
    headerBg: 'bg-sky-100/90 dark:bg-sky-500/[0.2]',
    border: 'border-sky-300/90 dark:border-sky-400/35',
    titleText: 'text-sky-800 dark:text-sky-200',
    rowTint: 'bg-sky-50/90 dark:bg-sky-500/[0.12]',
    cardBorder: 'border-sky-200/90 dark:border-sky-400/30',
    codeText: 'text-sky-700 dark:text-sky-200',
    badgeBg: 'bg-sky-800 text-white dark:bg-sky-400/20 dark:text-sky-200 dark:border dark:border-sky-400/35',
    swatchBg: 'bg-sky-700 dark:bg-sky-400',
    ring: 'ring-sky-500/35 border-sky-500',
  },
];

export function getClassColorTheme(classNumber: number): ClassColorTheme {
  const idx = Math.max(0, classNumber - 1) % CLASS_COLOR_THEMES.length;
  return CLASS_COLOR_THEMES[idx];
}

