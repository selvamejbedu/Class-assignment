import ExcelJS from 'exceljs';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  Packer,
  PageBreak,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { saveAs } from 'file-saver';
import {
  NEW_CLASS_NAMES,
  getGradeLabel,
  getGradeLeaderLabel,
  getNewClassLabel,
  getStudentRosterFields,
  isTransferStudent,
  type ClassSheet,
  type ExportFormType,
  type GradeAnalysis,
  type GradeRoom,
  type NewClassStats,
  type StudentRecord,
} from '../types/classAssignment';

export type CustomizableExportForm =
  | 'form2'
  | 'form4'
  | 'roster'
  | 'subForm2'
  | 'subForm3'
  | 'subForm4';

export type ColumnAlign = 'left' | 'center' | 'right';

export type SubForm2NoteMode = 'all' | 'noteOnly' | 'empty';

export type ExportColumnConfig = Partial<Record<CustomizableExportForm, string[]>>;

export type ExportColumnAlignConfig = Partial<
  Record<CustomizableExportForm, Record<string, ColumnAlign>>
>;

export type ExportFormLabelConfig = Partial<Record<ExportFormType, string>>;

export const DEFAULT_EXPORT_FORM_LABELS: Record<ExportFormType, string> = {
  form2: '배정참고자료',
  form3: '학급편성 집계표',
  form4: '신학년도 편성 명단',
  roster: '학생명부',
  subForm2: '학급편성명단(남/여)',
  subForm3: '학급편성 인원 현황',
  subForm4: '반별 배정현황',
};

export function getResolvedFormLabel(
  formType: ExportFormType,
  customLabels?: ExportFormLabelConfig,
): string {
  const raw = customLabels?.[formType];
  if (typeof raw === 'string') {
    const clean = raw.replace(/\s+/g, ' ').trim().slice(0, 30);
    if (clean.length > 0) return clean;
  }
  return DEFAULT_EXPORT_FORM_LABELS[formType];
}

export function resolveExportFormLabels(
  customLabels?: ExportFormLabelConfig,
): Record<ExportFormType, string> {
  return {
    form2: getResolvedFormLabel('form2', customLabels),
    form3: getResolvedFormLabel('form3', customLabels),
    form4: getResolvedFormLabel('form4', customLabels),
    roster: getResolvedFormLabel('roster', customLabels),
    subForm2: getResolvedFormLabel('subForm2', customLabels),
    subForm3: getResolvedFormLabel('subForm3', customLabels),
    subForm4: getResolvedFormLabel('subForm4', customLabels),
  };
}

export interface ExportOptions {
  form4ClassFilter?: number; // 0 = 전체 반, 1..N = 특정 신배정반
  rosterClassFilter?: number; // 0 = 전체 반, 1..N = 특정 기존반
  subForm2ClassFilter?: number; // 0 = 전체 반, 1..N = 특정 편성반(가/나/...)
  subForm2SearchQuery?: string;
  subForm2NoteMode?: SubForm2NoteMode;
  subFormExcludeTransferOut?: boolean;
  subFormTransferInParens?: boolean;
  subForm4ShowGenderRows?: boolean; // true = 남/여/계, false = 계만
  subFormAuthorName?: string;
  subFormConfirmerName?: string;
  subFormConfirmedClass?: string;
  formOrder?: ExportFormType[];
  customFormLabels?: ExportFormLabelConfig;
  customColumns?: ExportColumnConfig;
  customAlignments?: ExportColumnAlignConfig;
  planLabel?: string;
}

export interface ExportColumnDef {
  id: string;
  header: string;
  chipLabel: string;
  align: ColumnAlign;
  group?: 'prev' | 'next';
  bold?: boolean;
  mono?: boolean;
  nowrap?: boolean;
  xlWidth: number;
  docxWeight: number;
  xlTextFormat?: boolean;
}

export const DEFAULT_EXPORT_COLUMNS: Record<
  'form2' | 'form4' | 'roster',
  ExportColumnDef[]
> = {
  form2: [
    { id: 'seq', header: '연번', chipLabel: '연번', align: 'center', mono: true, nowrap: true, xlWidth: 6, docxWeight: 5 },
    { id: 'currentClass', header: '기존반', chipLabel: '기존반', align: 'center', mono: true, nowrap: true, xlWidth: 9, docxWeight: 7 },
    { id: 'studentNumber', header: '번호', chipLabel: '번호', align: 'center', mono: true, nowrap: true, xlWidth: 6, docxWeight: 5 },
    { id: 'name', header: '학생명', chipLabel: '학생명', align: 'center', bold: true, nowrap: true, xlWidth: 11, docxWeight: 9 },
    { id: 'gender', header: '성별', chipLabel: '성별', align: 'center', nowrap: true, xlWidth: 6, docxWeight: 5 },
    { id: 'assignedClass', header: '신배정반', chipLabel: '신배정반', align: 'center', mono: true, nowrap: true, xlWidth: 14, docxWeight: 11 },
    { id: 'homonym', header: '동명이인', chipLabel: '동명이인', align: 'center', nowrap: true, xlWidth: 10, docxWeight: 8 },
    { id: 'cohabitingStudent', header: '동거학생', chipLabel: '동거학생', align: 'left', xlWidth: 14, docxWeight: 12 },
    { id: 'note', header: '비고', chipLabel: '비고', align: 'left', xlWidth: 24, docxWeight: 22 },
    { id: 'considerations', header: '배정참고사항', chipLabel: '배정참고사항', align: 'left', xlWidth: 24, docxWeight: 22 },
    { id: 'separationTargets', header: '분리요청 학생', chipLabel: '분리요청 학생', align: 'left', xlWidth: 18, docxWeight: 14 },
    { id: 'togetherTargets', header: '함께배정 학생', chipLabel: '함께배정 학생', align: 'left', xlWidth: 18, docxWeight: 14 },
  ],
  form4: [
    { id: 'newNumber', header: '번호', chipLabel: '번호', align: 'center', mono: true, nowrap: true, xlWidth: 6, docxWeight: 4 },
    { id: 'originCode', header: '기존반', chipLabel: '기존반', align: 'center', mono: true, nowrap: true, xlWidth: 8, docxWeight: 6, xlTextFormat: true },
    { id: 'name', header: '학생명', chipLabel: '학생명', align: 'center', bold: true, nowrap: true, xlWidth: 10, docxWeight: 7.5 },
    { id: 'gender', header: '성별', chipLabel: '성별', align: 'center', nowrap: true, xlWidth: 5.5, docxWeight: 4 },
    { id: 'addressApt', header: '주소(아파트)', chipLabel: '주소(아파트)', align: 'left', xlWidth: 22, docxWeight: 14 },
    { id: 'addressDetail', header: '번지(동/호)', chipLabel: '번지(동/호)', align: 'left', nowrap: true, xlWidth: 13, docxWeight: 9.5 },
    { id: 'cohabitingStudent', header: '동거학생', chipLabel: '동거학생', align: 'left', xlWidth: 13, docxWeight: 9 },
    { id: 'guardian1', header: '보호자1', chipLabel: '보호자1', align: 'center', nowrap: true, xlWidth: 10.5, docxWeight: 8 },
    { id: 'guardian1Phone', header: '전화번호', chipLabel: '보호자1 전화번호', align: 'center', mono: true, nowrap: true, xlWidth: 14.5, docxWeight: 11.5, xlTextFormat: true },
    { id: 'guardian2', header: '보호자2', chipLabel: '보호자2', align: 'center', nowrap: true, xlWidth: 10.5, docxWeight: 8 },
    { id: 'guardian2Phone', header: '전화번호', chipLabel: '보호자2 전화번호', align: 'center', mono: true, nowrap: true, xlWidth: 14.5, docxWeight: 11.5, xlTextFormat: true },
    { id: 'note', header: '비고', chipLabel: '비고', align: 'left', xlWidth: 22, docxWeight: 13 },
    { id: 'considerations', header: '배정참고사항', chipLabel: '배정참고사항', align: 'left', xlWidth: 20, docxWeight: 12.5 },
    { id: 'separationTargets', header: '분리요청 학생', chipLabel: '분리요청 학생', align: 'left', xlWidth: 15, docxWeight: 10 },
    { id: 'togetherTargets', header: '함께배정 학생', chipLabel: '함께배정 학생', align: 'left', xlWidth: 15, docxWeight: 10 },
  ],
  roster: [
    { id: 'currentClass', header: '기존반', chipLabel: '기존반', align: 'center', mono: true, nowrap: true, xlWidth: 7.5, docxWeight: 5 },
    { id: 'assignedClass', header: '신배정반', chipLabel: '신배정반', align: 'center', mono: true, nowrap: true, xlWidth: 11, docxWeight: 8 },
    { id: 'studentNumber', header: '번호', chipLabel: '번호', align: 'center', mono: true, nowrap: true, xlWidth: 6, docxWeight: 4 },
    { id: 'name', header: '학생명', chipLabel: '학생명', align: 'center', bold: true, nowrap: true, xlWidth: 10, docxWeight: 7 },
    { id: 'gender', header: '성별', chipLabel: '성별', align: 'center', nowrap: true, xlWidth: 5.5, docxWeight: 4 },
    { id: 'addressApt', header: '주소(아파트)', chipLabel: '주소(아파트)', align: 'left', xlWidth: 22, docxWeight: 13.5 },
    { id: 'addressDetail', header: '번지(동/호)', chipLabel: '번지(동/호)', align: 'left', nowrap: true, xlWidth: 13, docxWeight: 9 },
    { id: 'cohabitingStudent', header: '동거학생', chipLabel: '동거학생', align: 'left', xlWidth: 13, docxWeight: 8.5 },
    { id: 'guardian1', header: '보호자1', chipLabel: '보호자1', align: 'center', nowrap: true, xlWidth: 10.5, docxWeight: 7.5 },
    { id: 'guardian1Phone', header: '전화번호', chipLabel: '보호자1 전화번호', align: 'center', mono: true, nowrap: true, xlWidth: 14.5, docxWeight: 11, xlTextFormat: true },
    { id: 'guardian2', header: '보호자2', chipLabel: '보호자2', align: 'center', nowrap: true, xlWidth: 10.5, docxWeight: 7.5 },
    { id: 'guardian2Phone', header: '전화번호', chipLabel: '보호자2 전화번호', align: 'center', mono: true, nowrap: true, xlWidth: 14.5, docxWeight: 11, xlTextFormat: true },
    { id: 'note', header: '비고', chipLabel: '비고', align: 'left', xlWidth: 22, docxWeight: 12.5 },
    { id: 'considerations', header: '배정참고사항', chipLabel: '배정참고사항', align: 'left', xlWidth: 20, docxWeight: 12 },
    { id: 'separationTargets', header: '분리요청 학생', chipLabel: '분리요청 학생', align: 'left', xlWidth: 15, docxWeight: 9.5 },
    { id: 'togetherTargets', header: '함께배정 학생', chipLabel: '함께배정 학생', align: 'left', xlWidth: 15, docxWeight: 9.5 },
  ],
};

export function getDefaultExportColumns(
  formType: CustomizableExportForm,
  room?: Pick<GradeRoom, 'academicYear' | 'nextClassCount'>,
): ExportColumnDef[] {
  if (formType === 'form2' || formType === 'form4' || formType === 'roster') {
    return DEFAULT_EXPORT_COLUMNS[formType];
  }
  const academicYear = room?.academicYear ?? new Date().getFullYear();
  if (formType === 'subForm2') {
    return [
      { id: 'seq', header: '순', chipLabel: '순', align: 'center', mono: true, nowrap: true, xlWidth: 5.5, docxWeight: 6 },
      { id: 'name', header: '성명', chipLabel: '성명', align: 'center', bold: true, nowrap: true, xlWidth: 11, docxWeight: 11 },
      { id: 'prevClass', header: `${academicYear}학년도 반`, chipLabel: '기존학년도 반', align: 'center', mono: true, nowrap: true, xlWidth: 12.5, docxWeight: 12 },
      { id: 'note', header: '비고', chipLabel: '비고', align: 'center', xlWidth: 14, docxWeight: 14 },
    ];
  }
  if (formType === 'subForm3') {
    return [
      { id: 'classLabel', header: '반', chipLabel: '반', align: 'center', bold: true, nowrap: true, xlWidth: 11, docxWeight: 12 },
      { id: 'prevMale', header: '남', chipLabel: `${academicYear} 남`, group: 'prev', align: 'center', mono: true, nowrap: true, xlWidth: 9.5, docxWeight: 10 },
      { id: 'prevFemale', header: '여', chipLabel: `${academicYear} 여`, group: 'prev', align: 'center', mono: true, nowrap: true, xlWidth: 9.5, docxWeight: 10 },
      { id: 'prevTotal', header: '계', chipLabel: `${academicYear} 계`, group: 'prev', align: 'center', bold: true, mono: true, nowrap: true, xlWidth: 10, docxWeight: 11 },
      { id: 'nextMale', header: '남', chipLabel: `${academicYear + 1} 남`, group: 'next', align: 'center', mono: true, nowrap: true, xlWidth: 9.5, docxWeight: 10 },
      { id: 'nextFemale', header: '여', chipLabel: `${academicYear + 1} 여`, group: 'next', align: 'center', mono: true, nowrap: true, xlWidth: 9.5, docxWeight: 10 },
      { id: 'nextTotal', header: '계', chipLabel: `${academicYear + 1} 계`, group: 'next', align: 'center', bold: true, mono: true, nowrap: true, xlWidth: 10, docxWeight: 11 },
    ];
  }
  const nextCount = room?.nextClassCount ?? 5;
  const cols: ExportColumnDef[] = [
    { id: 'fromClass', header: '현재학년-반', chipLabel: '현재학년-반', align: 'center', bold: true, mono: true, nowrap: true, xlWidth: 12, docxWeight: 13 },
    { id: 'genderRow', header: '새학년-반', chipLabel: '새학년-반', align: 'center', nowrap: true, xlWidth: 10, docxWeight: 11 },
  ];
  for (let i = 1; i <= nextCount; i++) {
    const letter = NEW_CLASS_NAMES[i - 1] ?? String(i);
    cols.push({
      id: `next_${i}`,
      header: letter,
      chipLabel: `${letter}반`,
      align: 'center',
      mono: true,
      nowrap: true,
      xlWidth: 8,
      docxWeight: 9,
    });
  }
  cols.push({
    id: 'rowTotal',
    header: '합계',
    chipLabel: '합계',
    align: 'center',
    bold: true,
    mono: true,
    nowrap: true,
    xlWidth: 9.5,
    docxWeight: 11,
  });
  return cols;
}

export function getResolvedColumns(
  formType: CustomizableExportForm,
  customColumns?: ExportColumnConfig,
  customAlignments?: ExportColumnAlignConfig,
  room?: Pick<GradeRoom, 'academicYear' | 'nextClassCount'>,
): ExportColumnDef[] {
  const defaults = getDefaultExportColumns(formType, room);
  const ids = customColumns?.[formType];
  const alignOverrides = customAlignments?.[formType];

  const applyAlign = (def: ExportColumnDef): ExportColumnDef => {
    const override = alignOverrides?.[def.id];
    return override ? { ...def, align: override } : def;
  };

  if (!ids || ids.length === 0) return defaults.map(applyAlign);

  const byId = new Map(defaults.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const resolved: ExportColumnDef[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const def = byId.get(id);
    if (def) {
      seen.add(id);
      resolved.push(applyAlign(def));
    }
  }
  return resolved.length > 0 ? resolved : defaults.map(applyAlign);
}

export function getExportCellValue(
  colId: string,
  student: StudentRecord,
  rowIndex: number,
  homonymNames?: Set<string>,
  togetherPartnersByStudentId?: Record<string, StudentRecord[]>,
): string | number {
  const f = getStudentRosterFields(student);
  switch (colId) {
    case 'seq':
    case 'newNumber':
      return rowIndex + 1;
    case 'currentClass':
      return `${student.currentClass}반`;
    case 'originCode':
      return `${student.currentClass}-${student.studentNumber}`;
    case 'studentNumber':
      return student.studentNumber;
    case 'name':
      return student.name;
    case 'gender':
      return student.gender;
    case 'assignedClass':
      return formatAssignedClassLabel(student);
    case 'homonym':
      return homonymNames?.has(student.name.trim()) ? '동명이인' : '-';
    case 'addressApt':
      return f.addressApt || '-';
    case 'addressDetail':
      return f.addressDetail || '-';
    case 'cohabitingStudent':
      return f.cohabitingStudent || '-';
    case 'guardian1':
      return f.guardian1 || '-';
    case 'guardian1Phone':
      return f.guardian1Phone || '-';
    case 'guardian2':
      return f.guardian2 || '-';
    case 'guardian2Phone':
      return f.guardian2Phone || '-';
    case 'note':
      return student.note || '-';
    case 'considerations':
      return student.considerations.join(', ') || '-';
    case 'separationTargets':
      return student.separationTargets.join(', ') || '-';
    case 'togetherTargets': {
      const partners = togetherPartnersByStudentId?.[student.id];
      if (partners && partners.length > 0) {
        return partners.map((p) => `${p.currentClass}-${p.studentNumber} ${p.name}`).join(', ');
      }
      return (student.togetherTargets ?? []).join(', ') || '-';
    }
    default:
      return '-';
  }
}

// =============================================================================
// SHARED FORMATTERS (Used by Preview, Excel, and Word for 1:1 parity)
// =============================================================================

export function formatDateKorean(date: Date = new Date()): string {
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`;
}

export function getNextGradeLabel(room: GradeRoom): string {
  const nextYear = room.academicYear + 1;
  if (room.grade >= 6) {
    return `${nextYear}학년도 진학(6학년)`;
  }
  return `${nextYear}학년도 ${room.grade + 1}학년`;
}

/**
 * Neutralizes spreadsheet formula prefixes (=, +, @, or - followed by non-digit text)
 * so untrusted text cannot trigger Excel formula evaluation or #NAME? errors.
 */
function sanitizeExcelValue(val: string | number): string | number {
  if (typeof val !== 'string') return val;
  if (val === '-') return val;
  if (/^[=+@]/.test(val) || /^-(?![0-9])/.test(val)) {
    return `'${val}`;
  }
  return val;
}

export function formatAssignedClassLabel(
  student: Pick<StudentRecord, 'assignedClass' | 'isTransferredOut' | 'considerations' | 'note'>,
): string {
  const isTransfer = isTransferStudent(student);
  if (student.assignedClass > 0) {
    const label = getNewClassLabel(student.assignedClass);
    return isTransfer ? `${label} (전출)` : label;
  }
  return isTransfer ? '미배정 (전출)' : '미배정';
}

export function getSpecialStudents(analysis: GradeAnalysis): StudentRecord[] {
  return analysis.allStudents.filter(
    (s) =>
      s.considerations.length > 0 ||
      s.separationTargets.length > 0 ||
      (s.togetherTargets?.length ?? 0) > 0 ||
      (analysis.togetherPartnersByStudentId[s.id]?.length ?? 0) > 0 ||
      analysis.homonymNames.has(s.name.trim()) ||
      isTransferStudent(s) ||
      s.isOutOfQuota,
  );
}

export function formatClassSummary(nc: NewClassStats): string {
  const parts = [`남 ${nc.male} / 여 ${nc.female}`];
  if (nc.outOfQuota > 0) parts.push(`정원외 ${nc.outOfQuota}`);
  if (nc.transferredOut > 0) parts.push(`전출예정 ${nc.transferredOut}`);
  return `총 ${nc.total}명 (${parts.join(' · ')})`;
}

export function getNextGradeNumberLabel(room: GradeRoom): string {
  if (room.grade >= 6) return '진학(6학년)';
  return `${room.grade + 1}학년`;
}

export function getDocumentHeaderMeta(
  formType: ExportFormType,
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
  sheets?: ClassSheet[],
): { formBadge: string; title: string; metaLine: string; targetCountText: string } {
  const nextYear = room.academicYear + 1;
  const nextGradeLabel = getNextGradeLabel(room);
  const todayStr = formatDateKorean();

  const resolvedLabel = getResolvedFormLabel(formType, options.customFormLabels);
  const isCustomLabel = resolvedLabel !== DEFAULT_EXPORT_FORM_LABELS[formType];

  let title = '';
  let targetCountText = `편성 대상: ${analysis.totalActive}명 (남 ${analysis.totalMale} / 여 ${analysis.totalFemale})`;

  if (formType === 'form2') {
    title = `${room.academicYear}학년도 ${getGradeLabel(room.grade)} ${resolvedLabel}`;
  } else if (formType === 'form3') {
    title = `${nextGradeLabel} ${resolvedLabel}`;
  } else if (formType === 'form4') {
    const filter = options.form4ClassFilter ?? 0;
    const titleSuffix = isCustomLabel ? resolvedLabel : '학급편성 명단';
    title =
      filter > 0
        ? `${nextGradeLabel} ${getNewClassLabel(filter)} ${titleSuffix}`
        : `${nextGradeLabel} ${titleSuffix}`;
    if (filter > 0) {
      const nc = analysis.newClasses.find((c) => c.classNumber === filter);
      if (nc) {
        targetCountText = `${getNewClassLabel(filter)} 인원: ${nc.total}명 (남 ${nc.male} / 여 ${nc.female})`;
      }
    }
  } else if (formType === 'roster') {
    const filter = options.rosterClassFilter ?? 0;
    title =
      filter > 0
        ? `${room.academicYear}학년도 ${getGradeLabel(room.grade)} ${filter}반 ${resolvedLabel}`
        : `${room.academicYear}학년도 ${getGradeLabel(room.grade)} ${resolvedLabel}`;
    if (filter > 0) {
      const sheetStudents = sheets
        ? sheets.find((s) => s.classNumber === filter)?.students ?? []
        : analysis.allStudents.filter((s) => s.currentClass === filter);
      const m = sheetStudents.filter((s) => s.gender === '남').length;
      const f = sheetStudents.filter((s) => s.gender === '여').length;
      targetCountText = `기존 ${filter}반 인원: ${sheetStudents.length}명 (남 ${m} / 여 ${f})`;
    }
  } else if (formType === 'subForm2') {
    const filter = options.subForm2ClassFilter ?? 1;
    const classLetter = NEW_CLASS_NAMES[filter - 1] ?? String(filter);
    const baseTitle = isCustomLabel ? resolvedLabel : '학급편성 명단';
    title =
      filter > 0
        ? `${nextYear}학년도 ${baseTitle}(${classLetter})`
        : `${nextYear}학년도 ${baseTitle}`;
    if (filter > 0) {
      const nc = analysis.newClasses.find((c) => c.classNumber === filter);
      if (nc) {
        const list = options.subFormExcludeTransferOut
          ? nc.students.filter((s) => !isTransferStudent(s))
          : nc.students;
        const m = list.filter((s) => s.gender === '남').length;
        const f = list.filter((s) => s.gender === '여').length;
        targetCountText = `${classLetter}반 인원: ${list.length}명 (남 ${m} / 여 ${f})`;
      }
    }
  } else if (formType === 'subForm3') {
    title = resolvedLabel;
    const transferTotal = analysis.transferredStudents.length;
    const transferMale = analysis.transferredStudents.filter((s) => s.gender === '남').length;
    const transferFemale = analysis.transferredStudents.filter((s) => s.gender === '여').length;
    const excludedCount = options.subFormExcludeTransferOut ? transferTotal : 0;
    const adjustedTotal = analysis.totalActive - excludedCount;
    const adjustedMale =
      analysis.totalMale - (options.subFormExcludeTransferOut ? transferMale : 0);
    const adjustedFemale =
      analysis.totalFemale - (options.subFormExcludeTransferOut ? transferFemale : 0);
    const showParens = Boolean(options.subFormTransferInParens);
    targetCountText = `총 인원: ${formatCountWithTransfer(adjustedTotal, transferTotal, showParens)}명 (남 ${formatCountWithTransfer(adjustedMale, transferMale, showParens)} / 여 ${formatCountWithTransfer(adjustedFemale, transferFemale, showParens)})`;
  } else {
    title = isCustomLabel
      ? `${room.academicYear}-${nextYear}학년도 ${resolvedLabel}`
      : `${room.academicYear}-${nextYear}학년도 반별 학생수 배정현황`;
    const transferTotal = analysis.transferredStudents.length;
    const excludedCount = options.subFormExcludeTransferOut ? transferTotal : 0;
    const adjustedTotal = analysis.totalActive - excludedCount;
    const showParens = Boolean(options.subFormTransferInParens);
    targetCountText = `총 인원: ${formatCountWithTransfer(adjustedTotal, transferTotal, showParens)}명 (${room.classCount}개반 → ${room.nextClassCount}개반)`;
  }

  const metaLine = `작성일: ${todayStr}  ·  학급당 최대정원: ${room.maxStudentsPerClass}명  ·  ${targetCountText}`;
  const cleanPlanLabel = (options.planLabel ?? '').trim();
  const formBadge = cleanPlanLabel
    ? `${resolvedLabel} · ${cleanPlanLabel}`
    : resolvedLabel;

  return {
    formBadge,
    title,
    metaLine,
    targetCountText,
  };
}

// =============================================================================
// SHARED DATA BUILDERS FOR 제출서류 양식2 · 양식3 · 양식4 (1:1 Parity)
// =============================================================================

export interface SubForm2PageData {
  classNumber: number;
  classLetter: string;
  classLabel: string;
  maleRows: StudentRecord[];
  femaleRows: StudentRecord[];
  rowCount: number;
  matchedStudentIds: Set<string>;
}

export function getSubForm2NoteText(
  student: StudentRecord,
  noteMode: SubForm2NoteMode = 'all',
): string {
  if (noteMode === 'empty') return '';
  const note = (student.note ?? '').trim();
  if (noteMode === 'noteOnly') return note;
  const parts: string[] = [];
  if (Array.isArray(student.considerations) && student.considerations.length > 0) {
    parts.push(...student.considerations.map((t) => t.trim()).filter(Boolean));
  }
  if (note && !parts.includes(note)) {
    parts.push(note);
  }
  return parts.join(', ');
}

export function getSubForm2CellValue(
  colId: string,
  student: StudentRecord | undefined,
  rowIndex: number,
  noteMode: SubForm2NoteMode = 'all',
): string | number {
  if (colId === 'seq') return rowIndex + 1;
  if (!student) return '';
  if (colId === 'name') return student.name;
  if (colId === 'prevClass') return student.currentClass;
  if (colId === 'note') return getSubForm2NoteText(student, noteMode);
  return '';
}

export function buildSubForm2Pages(
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): SubForm2PageData[] {
  const filter = options.subForm2ClassFilter ?? 1;
  const query = (options.subForm2SearchQuery ?? '').trim().toLowerCase();
  const noteMode = options.subForm2NoteMode ?? 'all';
  const excludeTransfer = Boolean(options.subFormExcludeTransferOut);

  const pages: SubForm2PageData[] = [];

  for (const nc of analysis.newClasses) {
    if (filter > 0 && nc.classNumber !== filter) continue;
    const classLetter = NEW_CLASS_NAMES[nc.classNumber - 1] ?? String(nc.classNumber);
    const classLabel = getNewClassLabel(nc.classNumber);

    const baseList = excludeTransfer
      ? nc.students.filter((s) => !isTransferStudent(s))
      : nc.students;

    const matchedStudentIds = new Set<string>();
    const classMatchesQuery =
      query.length > 0 &&
      (classLetter.toLowerCase().includes(query) || classLabel.toLowerCase().includes(query));

    if (query.length > 0) {
      for (const s of baseList) {
        const noteText = getSubForm2NoteText(s, noteMode).toLowerCase();
        const prevText = `${s.currentClass}반 ${s.currentClass}-${s.studentNumber}`.toLowerCase();
        if (
          s.name.toLowerCase().includes(query) ||
          noteText.includes(query) ||
          prevText.includes(query) ||
          classMatchesQuery
        ) {
          matchedStudentIds.add(s.id);
        }
      }
      if (filter === 0 && matchedStudentIds.size === 0 && !classMatchesQuery) {
        continue;
      }
    }

    const maleRows = baseList
      .filter((s) => s.gender === '남')
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, 'ko') ||
          a.currentClass - b.currentClass ||
          a.studentNumber - b.studentNumber,
      );
    const femaleRows = baseList
      .filter((s) => s.gender === '여')
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, 'ko') ||
          a.currentClass - b.currentClass ||
          a.studentNumber - b.studentNumber,
      );

    pages.push({
      classNumber: nc.classNumber,
      classLetter,
      classLabel,
      maleRows,
      femaleRows,
      rowCount: Math.max(20, maleRows.length, femaleRows.length),
      matchedStudentIds,
    });
  }

  return pages;
}

export function formatCountWithTransfer(
  count: number,
  transferCount: number,
  showParens: boolean,
): string | number {
  if (showParens && transferCount > 0) {
    return `${count}(${transferCount})`;
  }
  return count;
}

export function getSubFormTransferFootnote(
  transferCount: number,
  showInParens: boolean,
  excludeTransferOut: boolean,
  alwaysShowDefault = false,
): string {
  if (transferCount <= 0) {
    return alwaysShowDefault ? '* 나이스상의 학생수(전출예정수)' : '';
  }
  if (showInParens && !excludeTransferOut) {
    return `* 나이스상의 학생수(전출예정수) · 괄호 안은 전출예정 ${transferCount}명`;
  }
  if (showInParens && excludeTransferOut) {
    return `* 전출예정 ${transferCount}명 본수 제외 · 괄호 안은 전출예정수`;
  }
  return `* 나이스상의 학생수(전출예정 ${transferCount}명 ${excludeTransferOut ? '제외' : '포함'})`;
}

export interface SubForm3RowData {
  index: number;
  classLabel: string;
  prevMale: number;
  prevFemale: number;
  prevTotal: number;
  nextMale: number;
  nextFemale: number;
  nextTotal: number;
  prevMaleTransfer: number;
  prevFemaleTransfer: number;
  prevTotalTransfer: number;
  nextMaleTransfer: number;
  nextFemaleTransfer: number;
  nextTotalTransfer: number;
  isTotal?: boolean;
}

export interface SubForm3HeaderSegment {
  type: 'single' | 'group';
  col?: ExportColumnDef;
  group?: 'prev' | 'next';
  label?: string;
  cols?: ExportColumnDef[];
}

export function buildSubForm3HeaderSegments(
  cols: ExportColumnDef[],
  academicYear: number,
): SubForm3HeaderSegment[] {
  const segments: SubForm3HeaderSegment[] = [];
  for (const col of cols) {
    if (!col.group) {
      segments.push({ type: 'single', col });
    } else {
      const last = segments[segments.length - 1];
      if (last && last.type === 'group' && last.group === col.group && last.cols) {
        last.cols.push(col);
      } else {
        segments.push({
          type: 'group',
          group: col.group,
          label:
            col.group === 'prev'
              ? `${academicYear}학년도 학급별 학생수(12월 현재)`
              : `${academicYear + 1}학년도 학급별 학생수`,
          cols: [col],
        });
      }
    }
  }
  return segments;
}

export function buildSubForm3Rows(
  room: GradeRoom,
  analysis: GradeAnalysis,
  excludeTransferOut = false,
): { rows: SubForm3RowData[]; totalRow: SubForm3RowData } {
  const rowCount = Math.max(room.classCount, room.nextClassCount);
  const rows: SubForm3RowData[] = [];

  const totals: SubForm3RowData = {
    index: 0,
    classLabel: '계',
    prevMale: 0,
    prevFemale: 0,
    prevTotal: 0,
    nextMale: 0,
    nextFemale: 0,
    nextTotal: 0,
    prevMaleTransfer: 0,
    prevFemaleTransfer: 0,
    prevTotalTransfer: 0,
    nextMaleTransfer: 0,
    nextFemaleTransfer: 0,
    nextTotalTransfer: 0,
    isTotal: true,
  };

  for (let i = 1; i <= rowCount; i++) {
    const letter = NEW_CLASS_NAMES[i - 1] ?? String(i);
    const prevAll = analysis.allStudents.filter((s) => s.currentClass === i);
    const prevTransfer = prevAll.filter(isTransferStudent);
    const prevMaleTransfer = prevTransfer.filter((s) => s.gender === '남').length;
    const prevFemaleTransfer = prevTransfer.filter((s) => s.gender === '여').length;
    const prevTotalTransfer = prevTransfer.length;

    const prev = analysis.crossTab.find((r) => r.fromClass === i);
    const prevMale =
      (prev?.totalMale ?? 0) - (excludeTransferOut ? prevMaleTransfer : 0);
    const prevFemale =
      (prev?.totalFemale ?? 0) - (excludeTransferOut ? prevFemaleTransfer : 0);
    const prevTotal =
      (prev?.totalActive ?? 0) - (excludeTransferOut ? prevTotalTransfer : 0);

    const nc = analysis.newClasses.find((c) => c.classNumber === i);
    const ncStudents = nc?.students ?? [];
    const nextTransfer = ncStudents.filter(isTransferStudent);
    const nextMaleTransfer = nextTransfer.filter((s) => s.gender === '남').length;
    const nextFemaleTransfer = nextTransfer.filter((s) => s.gender === '여').length;
    const nextTotalTransfer = nextTransfer.length;

    const nextStudents = excludeTransferOut
      ? ncStudents.filter((s) => !isTransferStudent(s))
      : ncStudents;
    const nextMale = nextStudents.filter((s) => s.gender === '남').length;
    const nextFemale = nextStudents.filter((s) => s.gender === '여').length;
    const nextTotal = nextStudents.length;

    rows.push({
      index: i,
      classLabel: `${i}(${letter})`,
      prevMale,
      prevFemale,
      prevTotal,
      nextMale,
      nextFemale,
      nextTotal,
      prevMaleTransfer,
      prevFemaleTransfer,
      prevTotalTransfer,
      nextMaleTransfer,
      nextFemaleTransfer,
      nextTotalTransfer,
    });

    totals.prevMale += prevMale;
    totals.prevFemale += prevFemale;
    totals.prevTotal += prevTotal;
    totals.nextMale += nextMale;
    totals.nextFemale += nextFemale;
    totals.nextTotal += nextTotal;
    totals.prevMaleTransfer += prevMaleTransfer;
    totals.prevFemaleTransfer += prevFemaleTransfer;
    totals.prevTotalTransfer += prevTotalTransfer;
    totals.nextMaleTransfer += nextMaleTransfer;
    totals.nextFemaleTransfer += nextFemaleTransfer;
    totals.nextTotalTransfer += nextTotalTransfer;
  }

  return { rows, totalRow: totals };
}

export function getSubForm3CellValue(
  colId: string,
  row: SubForm3RowData,
  showTransferInParens = false,
): string | number {
  switch (colId) {
    case 'classLabel':
      return row.classLabel;
    case 'prevMale':
      return formatCountWithTransfer(row.prevMale, row.prevMaleTransfer, showTransferInParens);
    case 'prevFemale':
      return formatCountWithTransfer(row.prevFemale, row.prevFemaleTransfer, showTransferInParens);
    case 'prevTotal':
      return formatCountWithTransfer(row.prevTotal, row.prevTotalTransfer, showTransferInParens);
    case 'nextMale':
      return formatCountWithTransfer(row.nextMale, row.nextMaleTransfer, showTransferInParens);
    case 'nextFemale':
      return formatCountWithTransfer(row.nextFemale, row.nextFemaleTransfer, showTransferInParens);
    case 'nextTotal':
      return formatCountWithTransfer(row.nextTotal, row.nextTotalTransfer, showTransferInParens);
    default:
      return 0;
  }
}

export interface SubForm4SubRowData {
  genderLabel: '남' | '여' | '계';
  countsByNextClass: Record<number, number>;
  transferCountsByNextClass: Record<number, number>;
  rowTotal: number;
  rowTransferTotal: number;
}

export interface SubForm4BlockData {
  blockLabel: string;
  isTotal: boolean;
  subRows: SubForm4SubRowData[];
}

export function buildSubForm4Blocks(
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): SubForm4BlockData[] {
  const excludeTransfer = Boolean(options.subFormExcludeTransferOut);
  const showGenderRows = options.subForm4ShowGenderRows !== false;
  const blocks: SubForm4BlockData[] = [];

  const grandMale: Record<number, number> = {};
  const grandFemale: Record<number, number> = {};
  const grandTotal: Record<number, number> = {};
  const grandMaleTransfer: Record<number, number> = {};
  const grandFemaleTransfer: Record<number, number> = {};
  const grandTotalTransfer: Record<number, number> = {};
  for (let nc = 1; nc <= room.nextClassCount; nc++) {
    grandMale[nc] = 0;
    grandFemale[nc] = 0;
    grandTotal[nc] = 0;
    grandMaleTransfer[nc] = 0;
    grandFemaleTransfer[nc] = 0;
    grandTotalTransfer[nc] = 0;
  }

  for (let cls = 1; cls <= room.classCount; cls++) {
    const maleCounts: Record<number, number> = {};
    const femaleCounts: Record<number, number> = {};
    const totalCounts: Record<number, number> = {};
    const maleTransferCounts: Record<number, number> = {};
    const femaleTransferCounts: Record<number, number> = {};
    const totalTransferCounts: Record<number, number> = {};
    for (let nc = 1; nc <= room.nextClassCount; nc++) {
      maleCounts[nc] = 0;
      femaleCounts[nc] = 0;
      totalCounts[nc] = 0;
      maleTransferCounts[nc] = 0;
      femaleTransferCounts[nc] = 0;
      totalTransferCounts[nc] = 0;
    }

    for (const s of analysis.allStudents) {
      if (s.currentClass !== cls) continue;
      if (s.assignedClass >= 1 && s.assignedClass <= room.nextClassCount) {
        const isTransfer = isTransferStudent(s);
        if (isTransfer) {
          totalTransferCounts[s.assignedClass]++;
          grandTotalTransfer[s.assignedClass]++;
          if (s.gender === '남') {
            maleTransferCounts[s.assignedClass]++;
            grandMaleTransfer[s.assignedClass]++;
          } else {
            femaleTransferCounts[s.assignedClass]++;
            grandFemaleTransfer[s.assignedClass]++;
          }
        }
        if (!(excludeTransfer && isTransfer)) {
          totalCounts[s.assignedClass]++;
          grandTotal[s.assignedClass]++;
          if (s.gender === '남') {
            maleCounts[s.assignedClass]++;
            grandMale[s.assignedClass]++;
          } else {
            femaleCounts[s.assignedClass]++;
            grandFemale[s.assignedClass]++;
          }
        }
      }
    }

    const sumMap = (m: Record<number, number>) =>
      Object.values(m).reduce((acc, v) => acc + v, 0);

    const subRows: SubForm4SubRowData[] = showGenderRows
      ? [
          {
            genderLabel: '남',
            countsByNextClass: maleCounts,
            transferCountsByNextClass: maleTransferCounts,
            rowTotal: sumMap(maleCounts),
            rowTransferTotal: sumMap(maleTransferCounts),
          },
          {
            genderLabel: '여',
            countsByNextClass: femaleCounts,
            transferCountsByNextClass: femaleTransferCounts,
            rowTotal: sumMap(femaleCounts),
            rowTransferTotal: sumMap(femaleTransferCounts),
          },
          {
            genderLabel: '계',
            countsByNextClass: totalCounts,
            transferCountsByNextClass: totalTransferCounts,
            rowTotal: sumMap(totalCounts),
            rowTransferTotal: sumMap(totalTransferCounts),
          },
        ]
      : [
          {
            genderLabel: '계',
            countsByNextClass: totalCounts,
            transferCountsByNextClass: totalTransferCounts,
            rowTotal: sumMap(totalCounts),
            rowTransferTotal: sumMap(totalTransferCounts),
          },
        ];

    blocks.push({
      blockLabel: String(cls),
      isTotal: false,
      subRows,
    });
  }

  const sumGrand = (m: Record<number, number>) =>
    Object.values(m).reduce((acc, v) => acc + v, 0);

  blocks.push({
    blockLabel: '총계',
    isTotal: true,
    subRows: showGenderRows
      ? [
          {
            genderLabel: '남',
            countsByNextClass: grandMale,
            transferCountsByNextClass: grandMaleTransfer,
            rowTotal: sumGrand(grandMale),
            rowTransferTotal: sumGrand(grandMaleTransfer),
          },
          {
            genderLabel: '여',
            countsByNextClass: grandFemale,
            transferCountsByNextClass: grandFemaleTransfer,
            rowTotal: sumGrand(grandFemale),
            rowTransferTotal: sumGrand(grandFemaleTransfer),
          },
          {
            genderLabel: '계',
            countsByNextClass: grandTotal,
            transferCountsByNextClass: grandTotalTransfer,
            rowTotal: sumGrand(grandTotal),
            rowTransferTotal: sumGrand(grandTotalTransfer),
          },
        ]
      : [
          {
            genderLabel: '계',
            countsByNextClass: grandTotal,
            transferCountsByNextClass: grandTotalTransfer,
            rowTotal: sumGrand(grandTotal),
            rowTransferTotal: sumGrand(grandTotalTransfer),
          },
        ],
  });

  return blocks;
}

export function getSubForm4CellValue(
  colId: string,
  block: SubForm4BlockData,
  subRow: SubForm4SubRowData,
  showTransferInParens = false,
): string | number {
  if (colId === 'fromClass') return block.blockLabel;
  if (colId === 'genderRow') return subRow.genderLabel;
  if (colId === 'rowTotal') {
    return formatCountWithTransfer(
      subRow.rowTotal,
      subRow.rowTransferTotal,
      showTransferInParens,
    );
  }
  if (colId.startsWith('next_')) {
    const nc = Number(colId.slice(5));
    return formatCountWithTransfer(
      subRow.countsByNextClass[nc] ?? 0,
      subRow.transferCountsByNextClass[nc] ?? 0,
      showTransferInParens,
    );
  }
  return '';
}

// =============================================================================
// 1. EXCEL (.xlsx) EXPORTER — Styled Official Forms Matching Preview 1:1
// =============================================================================

const XL_FONT_NAME = '맑은 고딕';

const XL_COLORS = {
  ink: 'FF111827',
  muted: 'FF4B5563',
  zeroMuted: 'FFA3A3A3',
  border: 'FFC4C9D0',
  outerBorder: 'FF52525B',
  approvalBorder: 'FF52525B',
  headerFill: 'FFF3F4F6',
  subHeaderFill: 'FFF9FAFB',
  accentHeaderFill: 'FFE5E7EB',
  transferFill: 'FFFFFBEB',
  white: 'FFFFFFFF',
};

const XL_THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: XL_COLORS.border } },
  bottom: { style: 'thin', color: { argb: XL_COLORS.border } },
  left: { style: 'thin', color: { argb: XL_COLORS.border } },
  right: { style: 'thin', color: { argb: XL_COLORS.border } },
};

const XL_APPROVAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: XL_COLORS.approvalBorder } },
  bottom: { style: 'thin', color: { argb: XL_COLORS.approvalBorder } },
  left: { style: 'thin', color: { argb: XL_COLORS.approvalBorder } },
  right: { style: 'thin', color: { argb: XL_COLORS.approvalBorder } },
};

function xlFill(argb: string): ExcelJS.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb },
  };
}

function xlFont(
  size: number,
  bold = false,
  colorArgb: string = XL_COLORS.ink,
): Partial<ExcelJS.Font> {
  return {
    name: XL_FONT_NAME,
    size,
    bold,
    color: { argb: colorArgb },
  };
}

function applyRangeBorder(
  ws: ExcelJS.Worksheet,
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
  border: Partial<ExcelJS.Borders>,
) {
  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      ws.getCell(r, c).border = border;
    }
  }
}

/**
 * Applies crisp outer frame borders (#52525B medium) and header-bottom / total-top
 * emphasis rules (#52525B thin) matching the preview/print .export-doc-table CSS.
 */
function applyTableFrameBorders(
  ws: ExcelJS.Worksheet,
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
  headerEndRow: number,
  totalRow?: number,
) {
  const outerEdge: ExcelJS.Border = { style: 'medium', color: { argb: XL_COLORS.outerBorder } };
  const ruleEdge: ExcelJS.Border = { style: 'thin', color: { argb: XL_COLORS.outerBorder } };

  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      const cell = ws.getCell(r, c);
      const next: Partial<ExcelJS.Borders> = {
        top: cell.border?.top ?? XL_THIN_BORDER.top,
        bottom: cell.border?.bottom ?? XL_THIN_BORDER.bottom,
        left: cell.border?.left ?? XL_THIN_BORDER.left,
        right: cell.border?.right ?? XL_THIN_BORDER.right,
      };
      if (r === startRow) next.top = outerEdge;
      if (r === endRow) next.bottom = outerEdge;
      if (c === startCol) next.left = outerEdge;
      if (c === endCol) next.right = outerEdge;
      if (r === headerEndRow && r < endRow) next.bottom = ruleEdge;
      if (totalRow !== undefined && r === totalRow && r > startRow) next.top = ruleEdge;
      cell.border = next;
    }
  }
}

function configureWorksheetPrint(
  ws: ExcelJS.Worksheet,
  orientation: 'landscape' | 'portrait' = 'landscape',
  printTitleRows?: string,
) {
  ws.views = [{ showGridLines: true }];
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    // Exact parity with @page { size: A4 landscape; margin: 10mm 12mm; }
    // 10mm = 0.394in, 12mm = 0.472in
    margins: {
      left: 0.472,
      right: 0.472,
      top: 0.394,
      bottom: 0.394,
      header: 0.2,
      footer: 0.2,
    },
    ...(printTitleRows ? { printTitlesRow: printTitleRows } : {}),
  };
}

/**
 * Renders the exact official school document header + top-right 4-role approval stamp box
 * (담임 | 학년부장 | 교감 | 교장) across rows 1..4, returning the first body row index (5).
 */
function addExcelDocumentHeader(
  ws: ExcelJS.Worksheet,
  totalCols: number,
  schoolName: string,
  formBadge: string,
  title: string,
  metaLine: string,
  approvalColSpan = 1,
): number {
  const approvalColsTotal = 4 * approvalColSpan;
  // When user trims table to <= 4 columns, place title block on rows 1..3 and approval box neatly below or aligned to 4 cols
  if (totalCols <= approvalColsTotal) {
    const headerSpan = Math.max(totalCols, 4);
    for (let c = totalCols + 1; c <= headerSpan; c++) {
      ws.getColumn(c).width = 10;
    }

    ws.mergeCells(1, 1, 1, headerSpan);
    const c1 = ws.getCell(1, 1);
    c1.value = `${schoolName} · ${formBadge}`;
    c1.font = xlFont(9, false, XL_COLORS.muted);
    c1.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(1).height = 20;

    ws.mergeCells(2, 1, 2, headerSpan);
    const c2 = ws.getCell(2, 1);
    c2.value = title;
    c2.font = xlFont(14, true, XL_COLORS.ink);
    c2.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(2).height = 28;

    ws.mergeCells(3, 1, 3, headerSpan);
    const c3 = ws.getCell(3, 1);
    c3.value = metaLine;
    c3.font = xlFont(8.5, false, XL_COLORS.muted);
    c3.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    ws.getRow(3).height = 20;

    const roles = ['담임', '학년부장', '교감', '교장'];
    const startCol = headerSpan - 3;
    roles.forEach((role, idx) => {
      const col = startCol + idx;
      const hCell = ws.getCell(4, col);
      hCell.value = role;
      hCell.font = xlFont(8.5, true, XL_COLORS.ink);
      hCell.fill = xlFill(XL_COLORS.headerFill);
      hCell.alignment = { vertical: 'middle', horizontal: 'center' };
      hCell.border = XL_APPROVAL_BORDER;

      const sCell = ws.getCell(5, col);
      sCell.value = '';
      sCell.border = XL_APPROVAL_BORDER;
    });
    ws.getRow(4).height = 18;
    ws.getRow(5).height = 26;

    ws.getRow(6).height = 10;
    for (let c = 1; c <= headerSpan; c++) {
      ws.getCell(6, c).border = {
        top: { style: 'medium', color: { argb: XL_COLORS.ink } },
      };
    }
    return 7;
  }

  const effectiveCols = totalCols;
  const approvalStartCol = effectiveCols - approvalColsTotal + 1;
  const leftEndCol = Math.max(1, approvalStartCol - 1);

  // Row 1: School · Form Badge
  if (leftEndCol > 1) ws.mergeCells(1, 1, 1, leftEndCol);
  const c1 = ws.getCell(1, 1);
  c1.value = `${schoolName} · ${formBadge}`;
  c1.font = xlFont(9, false, XL_COLORS.muted);
  c1.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 20;

  // Row 2: Main Title (14pt bold — matches preview/print & Word)
  if (leftEndCol > 1) ws.mergeCells(2, 1, 2, leftEndCol);
  const c2 = ws.getCell(2, 1);
  c2.value = title;
  c2.font = xlFont(14, true, XL_COLORS.ink);
  c2.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(2).height = 28;

  // Row 3: Meta Line (8.5pt — matches preview/print & Word)
  if (leftEndCol > 1) ws.mergeCells(3, 1, 3, leftEndCol);
  const c3 = ws.getCell(3, 1);
  c3.value = metaLine;
  c3.font = xlFont(8.5, false, XL_COLORS.muted);
  c3.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  ws.getRow(3).height = 20;

  // Approval Box (Rows 1..3 on right side)
  const roles = ['담임', '학년부장', '교감', '교장'];
  roles.forEach((role, idx) => {
    const sc = approvalStartCol + idx * approvalColSpan;
    const ec = sc + approvalColSpan - 1;
    if (approvalColSpan > 1) {
      ws.mergeCells(1, sc, 1, ec);
    }
    const headerCell = ws.getCell(1, sc);
    headerCell.value = role;
    headerCell.font = xlFont(8.5, true, XL_COLORS.ink);
    headerCell.fill = xlFill(XL_COLORS.headerFill);
    headerCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, 1, sc, 1, ec, XL_APPROVAL_BORDER);

    // Rows 2..3 merged for generous signature space
    ws.mergeCells(2, sc, 3, ec);
    const stampCell = ws.getCell(2, sc);
    stampCell.value = '';
    stampCell.font = xlFont(8.5, false, XL_COLORS.ink);
    stampCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, 2, sc, 3, ec, XL_APPROVAL_BORDER);
  });

  // Row 4: Thick divider line (matches preview's border-b-2 border-[#111827])
  ws.getRow(4).height = 10;
  for (let c = 1; c <= effectiveCols; c++) {
    ws.getCell(4, c).border = {
      top: { style: 'medium', color: { argb: XL_COLORS.ink } },
    };
  }

  return 5;
}

function estimateRowHeight(values: (string | number)[], colWidths: number[], baseHeight = 20): number {
  let maxLines = 1;
  values.forEach((v, idx) => {
    const str = String(v ?? '');
    if (!str) return;
    const w = Math.max(6, (colWidths[idx] ?? 12) - 2);
    const visualLen = Array.from(str).reduce(
      (acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 2 : 1),
      0,
    );
    const lines = Math.ceil(visualLen / w);
    if (lines > maxLines) maxLines = lines;
  });
  return Math.max(baseHeight, Math.min(84, maxLines * 15 + 6));
}

function buildUniqueExcelSheetName(
  wb: ExcelJS.Workbook,
  rawName: string,
  fallback: string,
): string {
  const cleaned = rawName
    .replace(/[\\/*?:[\]]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || fallback).slice(0, 31);
  const existing = new Set(wb.worksheets.map((ws) => ws.name));
  if (!existing.has(base)) return base;
  for (let i = 2; i <= 20; i++) {
    const suffix = `_${i}`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!existing.has(candidate)) return candidate;
  }
  return base;
}

function sanitizeExportFileSegment(rawName: string, fallback: string): string {
  const cleaned = rawName
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '')
    .trim();
  return cleaned || fallback;
}

function buildForm2Sheet(
  wb: ExcelJS.Workbook,
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
) {
  const sheetLabel = getResolvedFormLabel('form2', options.customFormLabels);
  const ws = wb.addWorksheet(buildUniqueExcelSheetName(wb, sheetLabel, '배정참고자료'));
  const cols = getResolvedColumns('form2', options.customColumns, options.customAlignments);
  const colWidths = cols.map((c) => c.xlWidth);
  ws.columns = colWidths.map((width) => ({ width }));

  const meta = getDocumentHeaderMeta('form2', room, analysis, options);
  let rowIdx = addExcelDocumentHeader(
    ws,
    cols.length,
    room.schoolName,
    meta.formBadge,
    meta.title,
    meta.metaLine,
    1,
  );

  const headerRow = ws.getRow(rowIdx);
  headerRow.height = 24;
  cols.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = xlFont(9.5, true, XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.headerFill);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = XL_THIN_BORDER;
  });
  const headerRowNum = rowIdx;
  rowIdx++;

  const specialStudents = getSpecialStudents(analysis);

  if (specialStudents.length === 0) {
    if (cols.length > 1) ws.mergeCells(rowIdx, 1, rowIdx, cols.length);
    const emptyCell = ws.getCell(rowIdx, 1);
    emptyCell.value = '등록된 배정참고사항 대상 학생이 없습니다.';
    emptyCell.font = xlFont(9, false, XL_COLORS.muted);
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, rowIdx, 1, rowIdx, cols.length, XL_THIN_BORDER);
    ws.getRow(rowIdx).height = 34;
    rowIdx++;
  } else {
    specialStudents.forEach((s, idx) => {
      const values = cols.map((col) =>
        getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId),
      );
      const row = ws.getRow(rowIdx);
      row.height = estimateRowHeight(values, colWidths, 21);
      cols.forEach((col, i) => {
        const cell = row.getCell(i + 1);
        cell.value = sanitizeExcelValue(values[i]);
        if (col.xlTextFormat) cell.numFmt = '@';
        cell.font = xlFont(9, Boolean(col.bold), XL_COLORS.ink);
        if (isTransferStudent(s)) {
          cell.fill = xlFill(XL_COLORS.transferFill);
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: col.align,
          wrapText: true,
        };
        cell.border = XL_THIN_BORDER;
      });
      rowIdx++;
    });
  }

  applyTableFrameBorders(ws, headerRowNum, 1, rowIdx - 1, cols.length, headerRowNum);
  configureWorksheetPrint(ws, 'landscape', `${headerRowNum}:${headerRowNum}`);
}

function buildForm3Sheet(
  wb: ExcelJS.Workbook,
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
) {
  const rawLabel = getResolvedFormLabel('form3', options.customFormLabels);
  const sheetTitle =
    rawLabel === DEFAULT_EXPORT_FORM_LABELS.form3 ? '학급편성_집계표' : rawLabel;
  const ws = wb.addWorksheet(buildUniqueExcelSheetName(wb, sheetTitle, '학급편성_집계표'));
  const nextCount = room.nextClassCount;
  const colWidths: number[] = [9, 11];
  for (let i = 0; i < nextCount; i++) {
    colWidths.push(5.5, 5.5, 6);
  }
  colWidths.push(7.5, 7, 5.5, 5.5, 6.5);
  const totalCols = colWidths.length;
  // Use 2-col spans per approval role when sheet has enough columns; otherwise ensure last 4 cols fit "학년부장"
  const approvalSpan = totalCols >= 12 ? 2 : 1;
  if (approvalSpan === 1) {
    for (let i = Math.max(0, totalCols - 4); i < totalCols; i++) {
      colWidths[i] = Math.max(colWidths[i], 8.5);
    }
  }
  ws.columns = colWidths.map((width) => ({ width }));

  const meta = getDocumentHeaderMeta('form3', room, analysis, options);
  let rowIdx = addExcelDocumentHeader(
    ws,
    totalCols,
    room.schoolName,
    meta.formBadge,
    meta.title,
    meta.metaLine,
    approvalSpan,
  );

  // Section 1 Title
  ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
  const sec1Cell = ws.getCell(rowIdx, 1);
  sec1Cell.value = '1. 기존반 × 신배정반 인원 교차 집계표';
  sec1Cell.font = xlFont(10.5, true, XL_COLORS.ink);
  sec1Cell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(rowIdx).height = 24;
  rowIdx++;

  // Table 1: True 2-Row Merged Header (identical to Preview)
  const h1Row = rowIdx;
  const h2Row = rowIdx + 1;
  ws.getRow(h1Row).height = 22;
  ws.getRow(h2Row).height = 20;

  const setMergedHeader = (r1: number, c1: number, r2: number, c2: number, text: string) => {
    if (r1 !== r2 || c1 !== c2) {
      ws.mergeCells(r1, c1, r2, c2);
    }
    const cell = ws.getCell(r1, c1);
    cell.value = text;
    cell.font = xlFont(9, true, XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.headerFill);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    applyRangeBorder(ws, r1, c1, r2, c2, XL_THIN_BORDER);
  };

  setMergedHeader(h1Row, 1, h2Row, 1, '기존반');
  setMergedHeader(h1Row, 2, h2Row, 2, '담임교사');

  let colPtr = 3;
  for (let nc = 1; nc <= nextCount; nc++) {
    setMergedHeader(h1Row, colPtr, h1Row, colPtr + 2, getNewClassLabel(nc));
    ['남', '여', '계'].forEach((sub, sIdx) => {
      const cell = ws.getCell(h2Row, colPtr + sIdx);
      cell.value = sub;
      cell.font = xlFont(8.5, sub === '계', XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.subHeaderFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = XL_THIN_BORDER;
    });
    colPtr += 3;
  }

  setMergedHeader(h1Row, colPtr, h2Row, colPtr, '미배정');
  setMergedHeader(h1Row, colPtr + 1, h2Row, colPtr + 1, '전출');
  setMergedHeader(h1Row, colPtr + 2, h1Row, colPtr + 4, '재적 합계');
  ['남', '여', '계'].forEach((sub, sIdx) => {
    const cell = ws.getCell(h2Row, colPtr + 2 + sIdx);
    cell.value = sub;
    cell.font = xlFont(8.5, sub === '계', XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.subHeaderFill);
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = XL_THIN_BORDER;
  });

  rowIdx += 2;

  // Cross-tab body rows
  analysis.crossTab.forEach((row) => {
    const r = ws.getRow(rowIdx);
    r.height = 20;

    const cFrom = r.getCell(1);
    cFrom.value = `${row.fromClass}반`;
    cFrom.font = xlFont(9, true, XL_COLORS.ink);
    cFrom.alignment = { vertical: 'middle', horizontal: 'center' };
    cFrom.border = XL_THIN_BORDER;

    const cTeacher = r.getCell(2);
    cTeacher.value = row.teacherName || '-';
    cTeacher.font = xlFont(9, false, XL_COLORS.ink);
    cTeacher.alignment = { vertical: 'middle', horizontal: 'center' };
    cTeacher.border = XL_THIN_BORDER;

    let cPtr = 3;
    for (let nc = 1; nc <= nextCount; nc++) {
      const b = row.byNextClass[nc] || { male: 0, female: 0, total: 0 };
      const vals = [b.male, b.female, b.total];
      vals.forEach((val, vIdx) => {
        const cell = r.getCell(cPtr + vIdx);
        cell.value = val;
        cell.font = xlFont(9, vIdx === 2, XL_COLORS.ink);
        if (vIdx === 2) cell.fill = xlFill(XL_COLORS.subHeaderFill);
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = XL_THIN_BORDER;
      });
      cPtr += 3;
    }

    const tailVals = [row.unassigned, row.transferredOut, row.totalMale, row.totalFemale, row.totalActive];
    tailVals.forEach((val, tIdx) => {
      const cell = r.getCell(cPtr + tIdx);
      cell.value = val;
      const isGrandTotalCol = tIdx === 4;
      cell.font = xlFont(9, isGrandTotalCol, XL_COLORS.ink);
      if (isGrandTotalCol) cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = XL_THIN_BORDER;
    });

    rowIdx++;
  });

  // Grand total row (merged cols 1..2: "신학년도 학급 합계")
  const totalRow = ws.getRow(rowIdx);
  totalRow.height = 22;
  ws.mergeCells(rowIdx, 1, rowIdx, 2);
  const totalLabelCell = ws.getCell(rowIdx, 1);
  totalLabelCell.value = '신학년도 학급 합계';
  totalLabelCell.font = xlFont(9, true, XL_COLORS.ink);
  totalLabelCell.fill = xlFill(XL_COLORS.headerFill);
  totalLabelCell.alignment = { vertical: 'middle', horizontal: 'center' };
  applyRangeBorder(ws, rowIdx, 1, rowIdx, 2, XL_THIN_BORDER);

  let tCol = 3;
  analysis.newClasses.forEach((nc) => {
    [nc.male, nc.female, nc.total].forEach((val, vIdx) => {
      const cell = totalRow.getCell(tCol + vIdx);
      cell.value = val;
      cell.font = xlFont(9, true, XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = XL_THIN_BORDER;
    });
    tCol += 3;
  });

  [
    analysis.unassignedStudents.length,
    analysis.transferredStudents.length,
    analysis.totalMale,
    analysis.totalFemale,
    analysis.totalActive,
  ].forEach((val, tIdx) => {
    const cell = totalRow.getCell(tCol + tIdx);
    cell.value = val;
    cell.font = xlFont(9, true, XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.headerFill);
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = XL_THIN_BORDER;
  });

  const totalRowNum = rowIdx;
  applyTableFrameBorders(ws, h1Row, 1, totalRowNum, totalCols, h2Row, totalRowNum);

  rowIdx += 2; // blank spacing row

  // Section 2: 배정참고사항 항목별 신학년도 학급 분포 현황
  ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
  const sec2Cell = ws.getCell(rowIdx, 1);
  sec2Cell.value = '2. 배정참고사항 항목별 신학년도 학급 분포 현황';
  sec2Cell.font = xlFont(10, true, XL_COLORS.ink);
  sec2Cell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(rowIdx).height = 24;
  rowIdx++;

  const sumStartCol = 3 + nextCount * 3;
  const tagHeaderRowNum = rowIdx;
  const tagHeaderRow = ws.getRow(rowIdx);
  tagHeaderRow.height = 22;

  ws.mergeCells(rowIdx, 1, rowIdx, 2);
  const thLabel = ws.getCell(rowIdx, 1);
  thLabel.value = '배정참고사항 항목';
  thLabel.font = xlFont(9, true, XL_COLORS.ink);
  thLabel.fill = xlFill(XL_COLORS.headerFill);
  thLabel.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  applyRangeBorder(ws, rowIdx, 1, rowIdx, 2, XL_THIN_BORDER);

  for (let nc = 1; nc <= nextCount; nc++) {
    const sc = 3 + (nc - 1) * 3;
    const ec = sc + 2;
    ws.mergeCells(rowIdx, sc, rowIdx, ec);
    const cell = ws.getCell(rowIdx, sc);
    cell.value = getNewClassLabel(nc);
    cell.font = xlFont(9, true, XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.headerFill);
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, rowIdx, sc, rowIdx, ec, XL_THIN_BORDER);
  }

  ws.mergeCells(rowIdx, sumStartCol, rowIdx, totalCols);
  const thSum = ws.getCell(rowIdx, sumStartCol);
  thSum.value = '합계';
  thSum.font = xlFont(9, true, XL_COLORS.ink);
  thSum.fill = xlFill(XL_COLORS.accentHeaderFill);
  thSum.alignment = { vertical: 'middle', horizontal: 'center' };
  applyRangeBorder(ws, rowIdx, sumStartCol, rowIdx, totalCols, XL_THIN_BORDER);
  rowIdx++;

  room.considerationTags.forEach((tag) => {
    const r = ws.getRow(rowIdx);
    r.height = 20;

    ws.mergeCells(rowIdx, 1, rowIdx, 2);
    const labelCell = ws.getCell(rowIdx, 1);
    labelCell.value = tag;
    labelCell.font = xlFont(9, true, XL_COLORS.ink);
    labelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    applyRangeBorder(ws, rowIdx, 1, rowIdx, 2, XL_THIN_BORDER);

    let sum = 0;
    analysis.newClasses.forEach((nc, idx) => {
      const val = nc.tagCounts[tag] || 0;
      sum += val;
      const sc = 3 + idx * 3;
      const ec = sc + 2;
      ws.mergeCells(rowIdx, sc, rowIdx, ec);
      const cell = ws.getCell(rowIdx, sc);
      cell.value = val;
      cell.font = xlFont(9, val > 0, val > 0 ? XL_COLORS.ink : XL_COLORS.zeroMuted);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      applyRangeBorder(ws, rowIdx, sc, rowIdx, ec, XL_THIN_BORDER);
    });

    ws.mergeCells(rowIdx, sumStartCol, rowIdx, totalCols);
    const sumCell = ws.getCell(rowIdx, sumStartCol);
    sumCell.value = sum;
    sumCell.font = xlFont(9, true, XL_COLORS.ink);
    sumCell.fill = xlFill(XL_COLORS.subHeaderFill);
    sumCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, rowIdx, sumStartCol, rowIdx, totalCols, XL_THIN_BORDER);

    rowIdx++;
  });

  if (rowIdx - 1 >= tagHeaderRowNum) {
    applyTableFrameBorders(ws, tagHeaderRowNum, 1, rowIdx - 1, totalCols, tagHeaderRowNum);
  }

  if (room.useAcademicLevel) {
    rowIdx += 2; // blank spacing row

    ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
    const sec3Cell = ws.getCell(rowIdx, 1);
    sec3Cell.value = '3. 신학년도 학급별 학업수준(상·중·하) 분포 현황';
    sec3Cell.font = xlFont(10, true, XL_COLORS.ink);
    sec3Cell.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(rowIdx).height = 24;
    rowIdx++;

    const acHeaderRowNum = rowIdx;
    ws.getRow(rowIdx).height = 22;

    ws.mergeCells(rowIdx, 1, rowIdx, 2);
    const acThLabel = ws.getCell(rowIdx, 1);
    acThLabel.value = '학업수준';
    acThLabel.font = xlFont(9, true, XL_COLORS.ink);
    acThLabel.fill = xlFill(XL_COLORS.headerFill);
    acThLabel.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    applyRangeBorder(ws, rowIdx, 1, rowIdx, 2, XL_THIN_BORDER);

    for (let nc = 1; nc <= nextCount; nc++) {
      const sc = 3 + (nc - 1) * 3;
      const ec = sc + 2;
      ws.mergeCells(rowIdx, sc, rowIdx, ec);
      const cell = ws.getCell(rowIdx, sc);
      cell.value = getNewClassLabel(nc);
      cell.font = xlFont(9, true, XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      applyRangeBorder(ws, rowIdx, sc, rowIdx, ec, XL_THIN_BORDER);
    }

    ws.mergeCells(rowIdx, sumStartCol, rowIdx, totalCols);
    const acThSum = ws.getCell(rowIdx, sumStartCol);
    acThSum.value = '합계';
    acThSum.font = xlFont(9, true, XL_COLORS.ink);
    acThSum.fill = xlFill(XL_COLORS.accentHeaderFill);
    acThSum.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, rowIdx, sumStartCol, rowIdx, totalCols, XL_THIN_BORDER);
    rowIdx++;

    const totalUnset = analysis.newClasses.reduce((sum, nc) => sum + nc.academicCounts.unset, 0);
    const acRows: Array<{ label: string; values: number[] }> = [
      { label: '상', values: analysis.newClasses.map((nc) => nc.academicCounts.high) },
      { label: '중', values: analysis.newClasses.map((nc) => nc.academicCounts.mid) },
      { label: '하', values: analysis.newClasses.map((nc) => nc.academicCounts.low) },
    ];
    if (totalUnset > 0) {
      acRows.push({
        label: '미입력',
        values: analysis.newClasses.map((nc) => nc.academicCounts.unset),
      });
    }

    acRows.forEach((acRow) => {
      ws.getRow(rowIdx).height = 20;

      ws.mergeCells(rowIdx, 1, rowIdx, 2);
      const labelCell = ws.getCell(rowIdx, 1);
      labelCell.value = acRow.label;
      labelCell.font = xlFont(9, true, XL_COLORS.ink);
      labelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      applyRangeBorder(ws, rowIdx, 1, rowIdx, 2, XL_THIN_BORDER);

      let sum = 0;
      acRow.values.forEach((val, idx) => {
        sum += val;
        const sc = 3 + idx * 3;
        const ec = sc + 2;
        ws.mergeCells(rowIdx, sc, rowIdx, ec);
        const cell = ws.getCell(rowIdx, sc);
        cell.value = val;
        cell.font = xlFont(9, val > 0, val > 0 ? XL_COLORS.ink : XL_COLORS.zeroMuted);
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        applyRangeBorder(ws, rowIdx, sc, rowIdx, ec, XL_THIN_BORDER);
      });

      ws.mergeCells(rowIdx, sumStartCol, rowIdx, totalCols);
      const sumCell = ws.getCell(rowIdx, sumStartCol);
      sumCell.value = sum;
      sumCell.font = xlFont(9, true, XL_COLORS.ink);
      sumCell.fill = xlFill(XL_COLORS.subHeaderFill);
      sumCell.alignment = { vertical: 'middle', horizontal: 'center' };
      applyRangeBorder(ws, rowIdx, sumStartCol, rowIdx, totalCols, XL_THIN_BORDER);

      rowIdx++;
    });

    // Total row ("계")
    const acTotalRowNum = rowIdx;
    ws.getRow(rowIdx).height = 21;
    ws.mergeCells(rowIdx, 1, rowIdx, 2);
    const acTotalLabel = ws.getCell(rowIdx, 1);
    acTotalLabel.value = '계';
    acTotalLabel.font = xlFont(9, true, XL_COLORS.ink);
    acTotalLabel.fill = xlFill(XL_COLORS.headerFill);
    acTotalLabel.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    applyRangeBorder(ws, rowIdx, 1, rowIdx, 2, XL_THIN_BORDER);

    let grandTotal = 0;
    analysis.newClasses.forEach((nc, idx) => {
      const val =
        nc.academicCounts.high +
        nc.academicCounts.mid +
        nc.academicCounts.low +
        nc.academicCounts.unset;
      grandTotal += val;
      const sc = 3 + idx * 3;
      const ec = sc + 2;
      ws.mergeCells(rowIdx, sc, rowIdx, ec);
      const cell = ws.getCell(rowIdx, sc);
      cell.value = val;
      cell.font = xlFont(9, true, XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      applyRangeBorder(ws, rowIdx, sc, rowIdx, ec, XL_THIN_BORDER);
    });

    ws.mergeCells(rowIdx, sumStartCol, rowIdx, totalCols);
    const acGrandCell = ws.getCell(rowIdx, sumStartCol);
    acGrandCell.value = grandTotal;
    acGrandCell.font = xlFont(9, true, XL_COLORS.ink);
    acGrandCell.fill = xlFill(XL_COLORS.headerFill);
    acGrandCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, rowIdx, sumStartCol, rowIdx, totalCols, XL_THIN_BORDER);
    rowIdx++;

    applyTableFrameBorders(ws, acHeaderRowNum, 1, rowIdx - 1, totalCols, acHeaderRowNum, acTotalRowNum);
  }

  configureWorksheetPrint(ws, 'landscape');
}

function buildForm4Sheet(
  wb: ExcelJS.Workbook,
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
) {
  const classFilter = options.form4ClassFilter ?? 0;
  const rawLabel = getResolvedFormLabel('form4', options.customFormLabels);
  const baseSheetLabel =
    rawLabel === DEFAULT_EXPORT_FORM_LABELS.form4
      ? classFilter > 0
        ? '신학년도편성명단'
        : '신학년도_편성명단'
      : rawLabel;
  const sheetName =
    classFilter > 0 ? `${baseSheetLabel}_${getNewClassLabel(classFilter)}` : baseSheetLabel;
  const ws = wb.addWorksheet(buildUniqueExcelSheetName(wb, sheetName, '신학년도_편성명단'));

  const cols = getResolvedColumns('form4', options.customColumns, options.customAlignments);
  const colWidths = cols.map((c) => c.xlWidth);
  const totalCols = cols.length;
  ws.columns = colWidths.map((width) => ({ width }));

  const meta = getDocumentHeaderMeta('form4', room, analysis, { ...options, form4ClassFilter: classFilter });
  let rowIdx = addExcelDocumentHeader(
    ws,
    totalCols,
    room.schoolName,
    meta.formBadge,
    meta.title,
    meta.metaLine,
    1,
  );

  const targetClasses = analysis.newClasses.filter(
    (nc) => classFilter === 0 || nc.classNumber === classFilter,
  );
  const nextGradeLabel = getNextGradeLabel(room);
  const bannerCols = Math.max(totalCols, 1);
  const bannerSplit = bannerCols > 1 ? Math.max(1, Math.min(bannerCols - 1, Math.ceil(bannerCols * 0.6))) : 1;

  targetClasses.forEach((nc, sectionIdx) => {
    if (sectionIdx > 0) {
      ws.getRow(rowIdx - 1).addPageBreak();
    }

    // Class Section Banner Row aligned strictly with actual table columns
    if (bannerCols === 1) {
      const titleCell = ws.getCell(rowIdx, 1);
      titleCell.value = `${nextGradeLabel} ${getNewClassLabel(nc.classNumber)} 편성 명단 · ${formatClassSummary(nc)}`;
      titleCell.font = xlFont(10, true, XL_COLORS.ink);
      titleCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    } else {
      if (bannerSplit > 1) ws.mergeCells(rowIdx, 1, rowIdx, bannerSplit);
      const titleCell = ws.getCell(rowIdx, 1);
      titleCell.value = `${nextGradeLabel} ${getNewClassLabel(nc.classNumber)} 편성 명단`;
      titleCell.font = xlFont(10, true, XL_COLORS.ink);
      titleCell.alignment = { vertical: 'middle', horizontal: 'left' };

      if (bannerCols > bannerSplit + 1) {
        ws.mergeCells(rowIdx, bannerSplit + 1, rowIdx, bannerCols);
      }
      const summaryCell = ws.getCell(rowIdx, bannerSplit + 1);
      summaryCell.value = formatClassSummary(nc);
      summaryCell.font = xlFont(8.5, false, XL_COLORS.muted);
      summaryCell.alignment = { vertical: 'middle', horizontal: 'right' };
    }
    ws.getRow(rowIdx).height = 24;
    rowIdx++;

    const tableFontSize = totalCols > 10 ? 8.5 : 9;

    // Table Header Row
    const tableHeaderRowNum = rowIdx;
    const hRow = ws.getRow(rowIdx);
    hRow.height = 23;
    cols.forEach((col, i) => {
      const cell = hRow.getCell(i + 1);
      cell.value = col.header;
      cell.font = xlFont(tableFontSize, true, XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = XL_THIN_BORDER;
    });
    rowIdx++;

    if (nc.students.length === 0) {
      if (totalCols > 1) ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
      const emptyCell = ws.getCell(rowIdx, 1);
      emptyCell.value = `${getNewClassLabel(nc.classNumber)}에 배정된 학생이 없습니다.`;
      emptyCell.font = xlFont(tableFontSize, false, XL_COLORS.muted);
      emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
      applyRangeBorder(ws, rowIdx, 1, rowIdx, totalCols, XL_THIN_BORDER);
      ws.getRow(rowIdx).height = 28;
      rowIdx++;
    } else {
      nc.students.forEach((s, idx) => {
        const values = cols.map((col) =>
          getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId),
        );
        const row = ws.getRow(rowIdx);
        row.height = estimateRowHeight(values, colWidths, 20);
        cols.forEach((col, i) => {
          const cell = row.getCell(i + 1);
          cell.value = sanitizeExcelValue(values[i]);
          if (col.xlTextFormat) cell.numFmt = '@';
          cell.font = xlFont(tableFontSize, Boolean(col.bold), XL_COLORS.ink);
          if (isTransferStudent(s)) {
            cell.fill = xlFill(XL_COLORS.transferFill);
          }
          cell.alignment = {
            vertical: 'middle',
            horizontal: col.align,
            wrapText: true,
          };
          cell.border = XL_THIN_BORDER;
        });
        rowIdx++;
      });
    }

    applyTableFrameBorders(ws, tableHeaderRowNum, 1, rowIdx - 1, totalCols, tableHeaderRowNum);
    ws.getRow(rowIdx).height = 14;
    rowIdx++;
  });

  configureWorksheetPrint(ws, 'landscape');
}

function buildRosterSheet(
  wb: ExcelJS.Workbook,
  room: GradeRoom,
  sheets: ClassSheet[],
  analysis: GradeAnalysis,
  options: ExportOptions = {},
  sheetTitleOverride?: string,
) {
  const classFilter = options.rosterClassFilter ?? 0;
  const rawLabel = getResolvedFormLabel('roster', options.customFormLabels);
  const sheetName =
    sheetTitleOverride ?? (classFilter > 0 ? `${rawLabel}_${classFilter}반` : rawLabel);
  const ws = wb.addWorksheet(buildUniqueExcelSheetName(wb, sheetName, '학생명부'));

  const cols = getResolvedColumns('roster', options.customColumns, options.customAlignments);
  const colWidths = cols.map((c) => c.xlWidth);
  const totalCols = cols.length;
  ws.columns = colWidths.map((width) => ({ width }));

  const meta = getDocumentHeaderMeta('roster', room, analysis, { ...options, rosterClassFilter: classFilter }, sheets);
  let rowIdx = addExcelDocumentHeader(
    ws,
    totalCols,
    room.schoolName,
    meta.formBadge,
    meta.title,
    meta.metaLine,
    1,
  );

  const tableFontSize = totalCols > 10 ? 8.5 : 9;
  const headerRowNum = rowIdx;
  const hRow = ws.getRow(rowIdx);
  hRow.height = 23;
  cols.forEach((col, i) => {
    const cell = hRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = xlFont(tableFontSize, true, XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.headerFill);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = XL_THIN_BORDER;
  });
  rowIdx++;

  const list = sheets
    .filter((sh) => classFilter === 0 || sh.classNumber === classFilter)
    .flatMap((sh) => sh.students.map((s) => ({ ...s, currentClass: sh.classNumber })));

  if (list.length === 0) {
    if (totalCols > 1) ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
    const emptyCell = ws.getCell(rowIdx, 1);
    emptyCell.value = '출력할 학생 명부가 없습니다.';
    emptyCell.font = xlFont(9, false, XL_COLORS.muted);
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, rowIdx, 1, rowIdx, totalCols, XL_THIN_BORDER);
    ws.getRow(rowIdx).height = 32;
    rowIdx++;
  } else {
    list.forEach((s, idx) => {
      const values = cols.map((col) =>
        getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId),
      );
      const row = ws.getRow(rowIdx);
      row.height = estimateRowHeight(values, colWidths, 20);
      cols.forEach((col, i) => {
        const cell = row.getCell(i + 1);
        cell.value = sanitizeExcelValue(values[i]);
        if (col.xlTextFormat) cell.numFmt = '@';
        cell.font = xlFont(tableFontSize, Boolean(col.bold), XL_COLORS.ink);
        if (isTransferStudent(s)) {
          cell.fill = xlFill(XL_COLORS.transferFill);
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: col.align,
          wrapText: true,
        };
        cell.border = XL_THIN_BORDER;
      });
      rowIdx++;
    });
  }

  applyTableFrameBorders(ws, headerRowNum, 1, rowIdx - 1, totalCols, headerRowNum);
  configureWorksheetPrint(ws, 'landscape', `${headerRowNum}:${headerRowNum}`);
}

function buildConfigSheet(wb: ExcelJS.Workbook, room: GradeRoom, planLabel?: string) {
  const ws = wb.addWorksheet('환경설정');
  ws.columns = [{ width: 22 }, { width: 34 }];

  ws.mergeCells(1, 1, 1, 2);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `${room.schoolName} 학급편성 자동화 환경설정`;
  titleCell.font = xlFont(13, true, XL_COLORS.ink);
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 28;

  let rowIdx = 3;
  const writeKVSection = (headers: [string, string], pairs: [string, string | number][]) => {
    const hRow = ws.getRow(rowIdx);
    hRow.height = 22;
    headers.forEach((h, i) => {
      const cell = hRow.getCell(i + 1);
      cell.value = h;
      cell.font = xlFont(9.5, true, XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = XL_THIN_BORDER;
    });
    rowIdx++;

    pairs.forEach(([k, v]) => {
      const r = ws.getRow(rowIdx);
      r.height = 20;
      const c1 = r.getCell(1);
      c1.value = k;
      c1.font = xlFont(9.5, true, XL_COLORS.ink);
      c1.fill = xlFill(XL_COLORS.subHeaderFill);
      c1.alignment = { vertical: 'middle', horizontal: 'center' };
      c1.border = XL_THIN_BORDER;

      const c2 = r.getCell(2);
      c2.value = v;
      c2.font = xlFont(9.5, false, XL_COLORS.ink);
      c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      c2.border = XL_THIN_BORDER;
      rowIdx++;
    });

    rowIdx++;
  };

  const cleanPlan = (planLabel ?? '').trim();
  const basePairs: [string, string | number][] = [
    ['학교명', room.schoolName],
    ['학년도', `${room.academicYear}학년도`],
    ['학년', getGradeLabel(room.grade)],
    ['학급당 최대정원', `${room.maxStudentsPerClass}명`],
    ['기존 학급 수', `${room.classCount}개 반`],
    ['신학년도 학급 수', `${room.nextClassCount}개 반`],
  ];
  if (cleanPlan) {
    basePairs.push(['적용 편성안', cleanPlan]);
  }

  writeKVSection(['항목', '설정값'], basePairs);

  writeKVSection(
    ['기존반', '담임교사 성명'],
    room.homeroomTeachers.map((t, i) => [`${i + 1}반 담임`, t || '-']),
  );

  writeKVSection(
    ['번호', '배정참고사항 항목'],
    room.considerationTags.map((tag, i) => [`${i + 1}`, tag]),
  );

  configureWorksheetPrint(ws, 'portrait');
}

function addSubMetaPairRowsExcel(
  ws: ExcelJS.Worksheet,
  rowIdx: number,
  totalCols: number,
  rows: [string, string][],
): number {
  const effectiveCols = Math.max(totalCols, 4);
  const splitCol = Math.max(1, Math.floor(effectiveCols / 2));
  let curRow = rowIdx;

  rows.forEach(([leftText, rightText]) => {
    const r = ws.getRow(curRow);
    r.height = 20;
    if (splitCol > 1) {
      ws.mergeCells(curRow, 1, curRow, splitCol);
    }
    const leftCell = ws.getCell(curRow, 1);
    leftCell.value = leftText;
    leftCell.font = xlFont(9, true, XL_COLORS.ink);
    leftCell.alignment = { vertical: 'middle', horizontal: 'left' };

    if (effectiveCols > splitCol + 1) {
      ws.mergeCells(curRow, splitCol + 1, curRow, effectiveCols);
    }
    const rightCell = ws.getCell(curRow, splitCol + 1);
    rightCell.value = rightText;
    rightCell.font = xlFont(9, true, XL_COLORS.ink);
    rightCell.alignment = { vertical: 'middle', horizontal: 'right' };
    curRow++;
  });

  ws.getRow(curRow).height = 6;
  return curRow + 1;
}

function buildSubForm2Sheet(
  wb: ExcelJS.Workbook,
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
) {
  const filter = options.subForm2ClassFilter ?? 1;
  const rawLabel = getResolvedFormLabel('subForm2', options.customFormLabels);
  const baseLabel =
    rawLabel === DEFAULT_EXPORT_FORM_LABELS.subForm2
      ? filter > 0
        ? '학급편성명단'
        : '학급편성명단(남·여)'
      : rawLabel;
  const sheetName =
    filter > 0
      ? `${baseLabel}_${getNewClassLabel(filter)}`
      : baseLabel;
  const ws = wb.addWorksheet(buildUniqueExcelSheetName(wb, sheetName, '학급편성명단'));

  const halfCols = getResolvedColumns('subForm2', options.customColumns, options.customAlignments, room);
  const k = halfCols.length;
  const totalCols = k * 2;
  const colWidths = [...halfCols.map((c) => c.xlWidth), ...halfCols.map((c) => c.xlWidth)];
  ws.columns = colWidths.map((width) => ({ width }));

  const meta = getDocumentHeaderMeta('subForm2', room, analysis, options);
  let rowIdx = addExcelDocumentHeader(
    ws,
    totalCols,
    room.schoolName,
    meta.formBadge,
    meta.title,
    meta.metaLine,
    1,
  );

  const pages = buildSubForm2Pages(room, analysis, options);
  const noteMode = options.subForm2NoteMode ?? 'all';
  const authorName = (options.subFormAuthorName ?? '').trim();
  const confirmerName = (options.subFormConfirmerName ?? '').trim();
  const confirmedClass = (options.subFormConfirmedClass ?? '').trim();

  if (pages.length === 0) {
    if (totalCols > 1) ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
    const emptyCell = ws.getCell(rowIdx, 1);
    emptyCell.value = '표시할 학급편성 명단이 없습니다.';
    emptyCell.font = xlFont(9, false, XL_COLORS.muted);
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, rowIdx, 1, rowIdx, totalCols, XL_THIN_BORDER);
    ws.getRow(rowIdx).height = 32;
    configureWorksheetPrint(ws, 'portrait');
    return;
  }

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) {
      ws.getRow(rowIdx - 1).addPageBreak();
    }

    if (filter === 0) {
      ws.mergeCells(rowIdx, 1, rowIdx, totalCols);
      const secCell = ws.getCell(rowIdx, 1);
      secCell.value = `${room.academicYear + 1}학년도 학급편성 명단(${page.classLetter}) · 남 ${page.maleRows.length}명 / 여 ${page.femaleRows.length}명`;
      secCell.font = xlFont(10.5, true, XL_COLORS.ink);
      secCell.alignment = { vertical: 'middle', horizontal: 'left' };
      ws.getRow(rowIdx).height = 24;
      rowIdx++;
    }

    rowIdx = addSubMetaPairRowsExcel(ws, rowIdx, totalCols, [
      [
        `임시 : ${room.academicYear}학년도 ${getGradeLabel(room.grade)}`,
        `작성자 : 교사 ${authorName || '          '} (서명)`,
      ],
      [
        `확정 : 제 ${getNextGradeNumberLabel(room)}   ${confirmedClass || '      '}반`,
        `확인자 : 학년부장 ${confirmerName || '          '} (서명)`,
      ],
    ]);

    const headerRowNum = rowIdx;
    const hRow = ws.getRow(rowIdx);
    hRow.height = 23;
    [...halfCols, ...halfCols].forEach((col, i) => {
      const cell = hRow.getCell(i + 1);
      cell.value = col.header;
      cell.font = xlFont(9, true, XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = XL_THIN_BORDER;
    });
    rowIdx++;

    const centerSplitBorder: ExcelJS.Border = { style: 'medium', color: { argb: XL_COLORS.outerBorder } };

    for (let r = 0; r < page.rowCount; r++) {
      const mStudent = page.maleRows[r];
      const fStudent = page.femaleRows[r];
      const leftVals = halfCols.map((col) => getSubForm2CellValue(col.id, mStudent, r, noteMode));
      const rightVals = halfCols.map((col) => getSubForm2CellValue(col.id, fStudent, r, noteMode));
      const row = ws.getRow(rowIdx);
      row.height = estimateRowHeight([...leftVals, ...rightVals], colWidths, 20);

      halfCols.forEach((col, i) => {
        const cell = row.getCell(i + 1);
        cell.value = sanitizeExcelValue(leftVals[i]);
        cell.font = xlFont(9, Boolean(col.bold), XL_COLORS.ink);
        if (mStudent && isTransferStudent(mStudent)) {
          cell.fill = xlFill(XL_COLORS.transferFill);
        }
        cell.alignment = { vertical: 'middle', horizontal: col.align, wrapText: true };
        cell.border = i === k - 1 ? { ...XL_THIN_BORDER, right: centerSplitBorder } : XL_THIN_BORDER;
      });

      halfCols.forEach((col, i) => {
        const cell = row.getCell(k + i + 1);
        cell.value = sanitizeExcelValue(rightVals[i]);
        cell.font = xlFont(9, Boolean(col.bold), XL_COLORS.ink);
        if (fStudent && isTransferStudent(fStudent)) {
          cell.fill = xlFill(XL_COLORS.transferFill);
        }
        cell.alignment = { vertical: 'middle', horizontal: col.align, wrapText: true };
        cell.border = XL_THIN_BORDER;
      });

      rowIdx++;
    }

    // Center divider on header row
    const headerSplitCell = ws.getCell(headerRowNum, k);
    headerSplitCell.border = { ...XL_THIN_BORDER, right: centerSplitBorder };

    // Summary row: 남 N | 여 M
    const sumRowNum = rowIdx;
    ws.getRow(sumRowNum).height = 22;
    if (k > 1) ws.mergeCells(sumRowNum, 1, sumRowNum, k);
    const leftSum = ws.getCell(sumRowNum, 1);
    leftSum.value = `남 ${page.maleRows.length}`;
    leftSum.font = xlFont(9.5, true, XL_COLORS.ink);
    leftSum.fill = xlFill(XL_COLORS.headerFill);
    leftSum.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, sumRowNum, 1, sumRowNum, k, XL_THIN_BORDER);

    if (k > 1) ws.mergeCells(sumRowNum, k + 1, sumRowNum, totalCols);
    const rightSum = ws.getCell(sumRowNum, k + 1);
    rightSum.value = `여 ${page.femaleRows.length}`;
    rightSum.font = xlFont(9.5, true, XL_COLORS.ink);
    rightSum.fill = xlFill(XL_COLORS.headerFill);
    rightSum.alignment = { vertical: 'middle', horizontal: 'center' };
    applyRangeBorder(ws, sumRowNum, k + 1, sumRowNum, totalCols, XL_THIN_BORDER);

    applyTableFrameBorders(ws, headerRowNum, 1, sumRowNum, totalCols, headerRowNum, sumRowNum);
    ws.getCell(sumRowNum, k).border = {
      ...ws.getCell(sumRowNum, k).border,
      right: centerSplitBorder,
    };
    rowIdx++;

    // Guidance footer (□ 기재요령 □)
    const spanCols = Math.max(totalCols, 4);
    ws.getRow(rowIdx).height = 10;
    rowIdx++;

    [
      '□ 기재요령 □',
      `1. '순'란에는 ${room.academicYear}학년도말 편성된 학생수를 남녀별로 기재하되, 실제 번호는 전출입생을 포함하여 ${room.academicYear}학년도 담임교사가 부여하고 남녀 구분 없이 가,나,다 순으로 작성`,
      '2. 비고란은 학교생활 등의 특기사항을 기재',
    ].forEach((line, lIdx) => {
      ws.mergeCells(rowIdx, 1, rowIdx, spanCols);
      const cell = ws.getCell(rowIdx, 1);
      cell.value = line;
      cell.font = xlFont(8.5, lIdx === 0, XL_COLORS.muted);
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      ws.getRow(rowIdx).height = lIdx === 1 ? 30 : 18;
      rowIdx++;
    });

    if (pageIdx < pages.length - 1) {
      ws.getRow(rowIdx).height = 12;
      rowIdx++;
    }
  });

  configureWorksheetPrint(ws, 'portrait');
}

function buildSubForm3Sheet(
  wb: ExcelJS.Workbook,
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
) {
  const rawLabel = getResolvedFormLabel('subForm3', options.customFormLabels);
  const sheetTitle =
    rawLabel === DEFAULT_EXPORT_FORM_LABELS.subForm3 ? '학급편성_인원현황' : rawLabel;
  const ws = wb.addWorksheet(buildUniqueExcelSheetName(wb, sheetTitle, '학급편성_인원현황'));
  const cols = getResolvedColumns('subForm3', options.customColumns, options.customAlignments, room);
  const colWidths = cols.map((c) => c.xlWidth);
  const totalCols = cols.length;
  ws.columns = colWidths.map((width) => ({ width }));

  const meta = getDocumentHeaderMeta('subForm3', room, analysis, options);
  let rowIdx = addExcelDocumentHeader(
    ws,
    totalCols,
    room.schoolName,
    meta.formBadge,
    meta.title,
    meta.metaLine,
    1,
  );

  const authorName = (options.subFormAuthorName ?? '').trim();
  const gradeLeaderLabel = getGradeLeaderLabel(room.grade);
  rowIdx = addSubMetaPairRowsExcel(ws, rowIdx, totalCols, [
    [
      `제 ${getNextGradeNumberLabel(room)}`,
      `작성자: ${gradeLeaderLabel} ${authorName || '          '} (서명)`,
    ],
  ]);

  const segments = buildSubForm3HeaderSegments(cols, room.academicYear);
  const hasGroupCols = segments.some((s) => s.type === 'group');
  const h1Row = rowIdx;
  const h2Row = hasGroupCols ? rowIdx + 1 : rowIdx;
  ws.getRow(h1Row).height = 24;
  if (hasGroupCols) ws.getRow(h2Row).height = 20;

  let cPtr = 1;
  segments.forEach((seg) => {
    if (seg.type === 'single' && seg.col) {
      if (hasGroupCols) {
        ws.mergeCells(h1Row, cPtr, h2Row, cPtr);
      }
      const cell = ws.getCell(h1Row, cPtr);
      cell.value = seg.col.header;
      cell.font = xlFont(9, true, XL_COLORS.ink);
      cell.fill = xlFill(XL_COLORS.headerFill);
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      applyRangeBorder(ws, h1Row, cPtr, h2Row, cPtr, XL_THIN_BORDER);
      cPtr += 1;
    } else if (seg.type === 'group' && seg.cols) {
      const endCol = cPtr + seg.cols.length - 1;
      if (seg.cols.length > 1) {
        ws.mergeCells(h1Row, cPtr, h1Row, endCol);
      }
      const topCell = ws.getCell(h1Row, cPtr);
      topCell.value = seg.label ?? '';
      topCell.font = xlFont(9, true, XL_COLORS.ink);
      topCell.fill = xlFill(XL_COLORS.headerFill);
      topCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      applyRangeBorder(ws, h1Row, cPtr, h1Row, endCol, XL_THIN_BORDER);

      seg.cols.forEach((subCol, sIdx) => {
        const subCell = ws.getCell(h2Row, cPtr + sIdx);
        subCell.value = subCol.header;
        subCell.font = xlFont(8.5, Boolean(subCol.bold), XL_COLORS.ink);
        subCell.fill = xlFill(XL_COLORS.subHeaderFill);
        subCell.alignment = { vertical: 'middle', horizontal: 'center' };
        subCell.border = XL_THIN_BORDER;
      });
      cPtr += seg.cols.length;
    }
  });
  rowIdx += hasGroupCols ? 2 : 1;

  const { rows, totalRow } = buildSubForm3Rows(
    room,
    analysis,
    Boolean(options.subFormExcludeTransferOut),
  );

  const showTransferInParens = Boolean(options.subFormTransferInParens);

  rows.forEach((rData) => {
    const r = ws.getRow(rowIdx);
    r.height = 22;
    cols.forEach((col, i) => {
      const cell = r.getCell(i + 1);
      cell.value = getSubForm3CellValue(col.id, rData, showTransferInParens);
      cell.font = xlFont(9, Boolean(col.bold), XL_COLORS.ink);
      if (col.id === 'prevTotal' || col.id === 'nextTotal') {
        cell.fill = xlFill(XL_COLORS.subHeaderFill);
      }
      cell.alignment = { vertical: 'middle', horizontal: col.align };
      cell.border = XL_THIN_BORDER;
    });
    rowIdx++;
  });

  const totalRowNum = rowIdx;
  const tRow = ws.getRow(rowIdx);
  tRow.height = 23;
  cols.forEach((col, i) => {
    const cell = tRow.getCell(i + 1);
    cell.value = getSubForm3CellValue(col.id, totalRow, showTransferInParens);
    cell.font = xlFont(9.5, true, XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.headerFill);
    cell.alignment = { vertical: 'middle', horizontal: col.align };
    cell.border = XL_THIN_BORDER;
  });
  rowIdx++;

  applyTableFrameBorders(ws, h1Row, 1, totalRowNum, totalCols, h2Row, totalRowNum);

  const footnoteSpan = Math.max(totalCols, 4);
  ws.getRow(rowIdx).height = 20;
  ws.mergeCells(rowIdx, 1, rowIdx, footnoteSpan);
  const footCell = ws.getCell(rowIdx, 1);
  footCell.value = getSubFormTransferFootnote(
    analysis.transferredStudents.length,
    showTransferInParens,
    Boolean(options.subFormExcludeTransferOut),
    true,
  );
  footCell.font = xlFont(8.5, false, XL_COLORS.muted);
  footCell.alignment = { vertical: 'middle', horizontal: 'right' };

  configureWorksheetPrint(ws, 'portrait');
}

function buildSubForm4Sheet(
  wb: ExcelJS.Workbook,
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
) {
  const rawLabel = getResolvedFormLabel('subForm4', options.customFormLabels);
  const sheetTitle =
    rawLabel === DEFAULT_EXPORT_FORM_LABELS.subForm4 ? '반별_배정현황' : rawLabel;
  const ws = wb.addWorksheet(buildUniqueExcelSheetName(wb, sheetTitle, '반별_배정현황'));
  const cols = getResolvedColumns('subForm4', options.customColumns, options.customAlignments, room);
  const colWidths = cols.map((c) => c.xlWidth);
  const totalCols = cols.length;
  ws.columns = colWidths.map((width) => ({ width }));

  const meta = getDocumentHeaderMeta('subForm4', room, analysis, options);
  let rowIdx = addExcelDocumentHeader(
    ws,
    totalCols,
    room.schoolName,
    meta.formBadge,
    meta.title,
    meta.metaLine,
    1,
  );

  const authorName = (options.subFormAuthorName ?? '').trim();
  const gradeLeaderLabel = getGradeLeaderLabel(room.grade);
  rowIdx = addSubMetaPairRowsExcel(ws, rowIdx, totalCols, [
    [
      `${room.academicYear + 1}학년도 ${getNextGradeNumberLabel(room)}`,
      `작성자: ${gradeLeaderLabel} ${authorName || '          '} (서명)`,
    ],
  ]);

  const headerRowNum = rowIdx;
  const hRow = ws.getRow(rowIdx);
  hRow.height = 23;
  cols.forEach((col, i) => {
    const cell = hRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = xlFont(9, true, XL_COLORS.ink);
    cell.fill = xlFill(XL_COLORS.headerFill);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = XL_THIN_BORDER;
  });
  rowIdx++;

  const showTransferInParens = Boolean(options.subFormTransferInParens);
  const blocks = buildSubForm4Blocks(room, analysis, options);
  const fromClassColIdx = cols.findIndex((c) => c.id === 'fromClass');
  let totalBlockStartRow: number | undefined;
  const blockStartRows: number[] = [];

  blocks.forEach((block, blockIdx) => {
    const startRow = rowIdx;
    if (block.isTotal) totalBlockStartRow = startRow;
    else if (blockIdx > 0) blockStartRows.push(startRow);

    block.subRows.forEach((subRow) => {
      const r = ws.getRow(rowIdx);
      r.height = 20;
      const isSumLine = subRow.genderLabel === '계';
      cols.forEach((col, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = getSubForm4CellValue(col.id, block, subRow, showTransferInParens);
        const isBold = Boolean(col.bold) || block.isTotal || isSumLine;
        cell.font = xlFont(9, isBold, XL_COLORS.ink);
        if (block.isTotal) {
          cell.fill = xlFill(isSumLine ? XL_COLORS.headerFill : XL_COLORS.subHeaderFill);
        } else if (isSumLine || col.id === 'rowTotal') {
          cell.fill = xlFill(XL_COLORS.subHeaderFill);
        }
        cell.alignment = { vertical: 'middle', horizontal: col.align };
        cell.border = XL_THIN_BORDER;
      });
      rowIdx++;
    });

    const endRow = rowIdx - 1;
    if (fromClassColIdx >= 0 && block.subRows.length > 1) {
      ws.mergeCells(startRow, fromClassColIdx + 1, endRow, fromClassColIdx + 1);
      const mergedCell = ws.getCell(startRow, fromClassColIdx + 1);
      mergedCell.font = xlFont(9.5, true, XL_COLORS.ink);
      if (block.isTotal) {
        mergedCell.fill = xlFill(XL_COLORS.headerFill);
      }
      applyRangeBorder(ws, startRow, fromClassColIdx + 1, endRow, fromClassColIdx + 1, XL_THIN_BORDER);
    }
  });

  if (rowIdx - 1 >= headerRowNum) {
    applyTableFrameBorders(
      ws,
      headerRowNum,
      1,
      rowIdx - 1,
      totalCols,
      headerRowNum,
      totalBlockStartRow,
    );
    const blockRuleEdge: ExcelJS.Border = { style: 'thin', color: { argb: XL_COLORS.outerBorder } };
    blockStartRows.forEach((bRow) => {
      for (let c = 1; c <= totalCols; c++) {
        const cell = ws.getCell(bRow, c);
        cell.border = {
          ...cell.border,
          top: blockRuleEdge,
        };
      }
    });
  }

  const footnoteText = getSubFormTransferFootnote(
    analysis.transferredStudents.length,
    showTransferInParens,
    Boolean(options.subFormExcludeTransferOut),
    false,
  );
  if (footnoteText) {
    const footnoteSpan = Math.max(totalCols, 4);
    ws.getRow(rowIdx).height = 20;
    ws.mergeCells(rowIdx, 1, rowIdx, footnoteSpan);
    const footCell = ws.getCell(rowIdx, 1);
    footCell.value = footnoteText;
    footCell.font = xlFont(8.5, false, XL_COLORS.muted);
    footCell.alignment = { vertical: 'middle', horizontal: 'right' };
  }

  configureWorksheetPrint(ws, 'portrait');
}

function formatPlanFileTag(planLabel?: string): string {
  const trimmed = (planLabel ?? '').trim();
  if (!trimmed) return '';
  const safe = trimmed
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return safe ? `_${safe}` : '';
}

export async function buildExcelWorkbookBuffer(
  target: ExportFormType | 'all',
  room: GradeRoom,
  sheets: ClassSheet[],
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = room.schoolName;
  wb.created = new Date();

  const planTag = formatPlanFileTag(options.planLabel);
  const basePrefix = `${room.schoolName}_${room.academicYear}학년도_${getGradeLabel(room.grade)}${planTag}`;
  let fileName = '';

  if (target === 'all') {
    buildConfigSheet(wb, room, options.planLabel);
    const defaultOrder: ExportFormType[] = [
      'form2',
      'form3',
      'form4',
      'roster',
      'subForm2',
      'subForm3',
      'subForm4',
    ];
    const seen = new Set<ExportFormType>();
    const resolvedOrder: ExportFormType[] = [];
    for (const id of options.formOrder ?? []) {
      if (defaultOrder.includes(id) && !seen.has(id)) {
        seen.add(id);
        resolvedOrder.push(id);
      }
    }
    for (const id of defaultOrder) {
      if (!seen.has(id)) resolvedOrder.push(id);
    }

    for (const id of resolvedOrder) {
      if (id === 'form2') {
        buildForm2Sheet(wb, room, analysis, options);
      } else if (id === 'form3') {
        buildForm3Sheet(wb, room, analysis, options);
      } else if (id === 'form4') {
        buildForm4Sheet(wb, room, analysis, { ...options, form4ClassFilter: 0 });
      } else if (id === 'roster') {
        buildRosterSheet(wb, room, sheets, analysis, { ...options, rosterClassFilter: 0 });
      } else if (id === 'subForm2') {
        buildSubForm2Sheet(wb, room, analysis, { ...options, subForm2ClassFilter: 0 });
      } else if (id === 'subForm3') {
        buildSubForm3Sheet(wb, room, analysis, options);
      } else if (id === 'subForm4') {
        buildSubForm4Sheet(wb, room, analysis, options);
      }
    }
    fileName = `${basePrefix}_학급편성_전체통합.xlsx`;
  } else if (target === 'form2') {
    buildForm2Sheet(wb, room, analysis, options);
    const labelSeg = sanitizeExportFileSegment(
      getResolvedFormLabel('form2', options.customFormLabels),
      '배정참고자료',
    );
    fileName = `${basePrefix}_${labelSeg}.xlsx`;
  } else if (target === 'form3') {
    buildForm3Sheet(wb, room, analysis, options);
    const labelSeg = sanitizeExportFileSegment(
      getResolvedFormLabel('form3', options.customFormLabels),
      '학급편성집계표',
    );
    fileName = `${basePrefix}_${labelSeg}.xlsx`;
  } else if (target === 'form4') {
    const filter = options.form4ClassFilter ?? 0;
    buildForm4Sheet(wb, room, analysis, options);
    const labelSeg = sanitizeExportFileSegment(
      getResolvedFormLabel('form4', options.customFormLabels),
      '신학년도편성명단',
    );
    const suffix = filter > 0 ? `_${getNewClassLabel(filter)}` : '';
    fileName = `${basePrefix}_${labelSeg}${suffix}.xlsx`;
  } else if (target === 'roster') {
    const filter = options.rosterClassFilter ?? 0;
    buildRosterSheet(wb, room, sheets, analysis, options);
    const labelSeg = sanitizeExportFileSegment(
      getResolvedFormLabel('roster', options.customFormLabels),
      '학생명부',
    );
    const suffix = filter > 0 ? `_기존${filter}반` : '';
    fileName = `${basePrefix}_${labelSeg}${suffix}.xlsx`;
  } else if (target === 'subForm2') {
    const filter = options.subForm2ClassFilter ?? 1;
    buildSubForm2Sheet(wb, room, analysis, options);
    const rawLabel = getResolvedFormLabel('subForm2', options.customFormLabels);
    const labelSeg = sanitizeExportFileSegment(
      rawLabel === DEFAULT_EXPORT_FORM_LABELS.subForm2 ? '학급편성명단' : rawLabel,
      '학급편성명단',
    );
    const suffix = filter > 0 ? `_${getNewClassLabel(filter)}` : '';
    fileName = `${basePrefix}_${labelSeg}${suffix}.xlsx`;
  } else if (target === 'subForm3') {
    buildSubForm3Sheet(wb, room, analysis, options);
    const labelSeg = sanitizeExportFileSegment(
      getResolvedFormLabel('subForm3', options.customFormLabels),
      '학급편성인원현황',
    );
    fileName = `${basePrefix}_${labelSeg}.xlsx`;
  } else {
    buildSubForm4Sheet(wb, room, analysis, options);
    const labelSeg = sanitizeExportFileSegment(
      getResolvedFormLabel('subForm4', options.customFormLabels),
      '반별배정현황',
    );
    fileName = `${basePrefix}_${labelSeg}.xlsx`;
  }

  const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  return { buffer, fileName };
}

export async function exportFormToExcel(
  target: ExportFormType | 'all',
  room: GradeRoom,
  sheets: ClassSheet[],
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): Promise<void> {
  const { buffer, fileName } = await buildExcelWorkbookBuffer(
    target,
    room,
    sheets,
    analysis,
    options,
  );
  saveAs(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
}

// =============================================================================
// 2. WORD (.docx) EXPORTER — Official Formatted A4 Landscape Forms Matching Preview 1:1
// =============================================================================

const DOCX_A4_PORTRAIT_WIDTH = 11906; // 210mm in twips (docx v9 swaps w/h when orientation = LANDSCAPE)
const DOCX_A4_PORTRAIT_HEIGHT = 16838; // 297mm in twips
// Exact parity with @page { size: A4 landscape; margin: 10mm 12mm; }
// 10mm = 567 twips, 12mm = 680 twips
const DOCX_MARGIN_Y = 567;
const DOCX_MARGIN_X = 680;
const DOCX_CONTENT_WIDTH = DOCX_A4_PORTRAIT_HEIGHT - DOCX_MARGIN_X * 2; // 15478 twips (273mm)
const DOCX_PORTRAIT_CONTENT_WIDTH = DOCX_A4_PORTRAIT_WIDTH - DOCX_MARGIN_X * 2; // 10546 twips (186mm)

const DOCX_COLORS = {
  ink: '111827',
  muted: '4B5563',
  zeroMuted: 'A3A3A3',
  borderInner: 'C4C9D0',
  borderOuter: '52525B',
  headerFill: 'F3F4F6',
  subFill: 'F9FAFB',
  accentFill: 'E5E7EB',
  transferFill: 'FFFBEB',
};

const DOCX_FONT = {
  ascii: '맑은 고딕',
  hAnsi: '맑은 고딕',
  eastAsia: '맑은 고딕',
  cs: '맑은 고딕',
};

// Table-level border frame: 1.25pt (#52525B) outer border + 0.5pt (#C4C9D0) inner grid
const DOCX_TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 10, color: DOCX_COLORS.borderOuter },
  bottom: { style: BorderStyle.SINGLE, size: 10, color: DOCX_COLORS.borderOuter },
  left: { style: BorderStyle.SINGLE, size: 10, color: DOCX_COLORS.borderOuter },
  right: { style: BorderStyle.SINGLE, size: 10, color: DOCX_COLORS.borderOuter },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: DOCX_COLORS.borderInner },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: DOCX_COLORS.borderInner },
};

const DOCX_HEADER_BOTTOM_BORDER = {
  bottom: { style: BorderStyle.SINGLE, size: 8, color: DOCX_COLORS.borderOuter },
};

const DOCX_TOTAL_TOP_BORDER = {
  top: { style: BorderStyle.SINGLE, size: 8, color: DOCX_COLORS.borderOuter },
};

const DOCX_APPROVAL_BORDER = {
  top: { style: BorderStyle.SINGLE, size: 6, color: DOCX_COLORS.borderOuter },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: DOCX_COLORS.borderOuter },
  left: { style: BorderStyle.SINGLE, size: 6, color: DOCX_COLORS.borderOuter },
  right: { style: BorderStyle.SINGLE, size: 6, color: DOCX_COLORS.borderOuter },
};

const DOCX_APPROVAL_TABLE_BORDERS = {
  ...DOCX_APPROVAL_BORDER,
  insideHorizontal: { style: BorderStyle.SINGLE, size: 6, color: DOCX_COLORS.borderOuter },
  insideVertical: { style: BorderStyle.SINGLE, size: 6, color: DOCX_COLORS.borderOuter },
};

const DOCX_NO_BORDER = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

const DOCX_NO_TABLE_BORDERS = {
  ...DOCX_NO_BORDER,
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

function scaleColumnWidths(weights: number[], totalWidth = DOCX_CONTENT_WIDTH): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.floor((w / sum) * totalWidth));
  const diff = totalWidth - widths.reduce((a, b) => a + b, 0);
  if (widths.length > 0) {
    widths[widths.length - 1] += diff;
  }
  return widths;
}

interface DocxCellOptions {
  width: number;
  bold?: boolean;
  size?: number;
  color?: string;
  align?: (typeof AlignmentType)[keyof typeof AlignmentType];
  fill?: string;
  compact?: boolean;
  columnSpan?: number;
  rowSpan?: number;
  borders?: Partial<
    Record<
      'top' | 'bottom' | 'left' | 'right',
      { style: (typeof BorderStyle)[keyof typeof BorderStyle]; size: number; color: string }
    >
  >;
}

function toDocxAlign(align: ColumnAlign) {
  if (align === 'center') return AlignmentType.CENTER;
  if (align === 'right') return AlignmentType.RIGHT;
  return AlignmentType.LEFT;
}

function makeDocxCell(text: string | number, opts: DocxCellOptions): TableCell {
  const margins = opts.compact
    ? { top: 48, bottom: 48, left: 54, right: 54 }
    : { top: 68, bottom: 68, left: 80, right: 80 };

  return new TableCell({
    width: { size: opts.width, type: WidthType.DXA },
    columnSpan: opts.columnSpan,
    rowSpan: opts.rowSpan,
    verticalAlign: VerticalAlign.CENTER,
    borders: opts.borders,
    shading: opts.fill
      ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.fill }
      : undefined,
    margins,
    children: [
      new Paragraph({
        alignment: opts.align ?? AlignmentType.LEFT,
        spacing: { before: 0, after: 0, line: 240 },
        children: [
          new TextRun({
            text: String(text ?? ''),
            bold: opts.bold ?? false,
            size: opts.size ?? (opts.compact ? 15 : 17),
            color: opts.color ?? DOCX_COLORS.ink,
            font: DOCX_FONT,
          }),
        ],
      }),
    ],
  });
}

function buildDocxDocumentHeader(
  schoolName: string,
  formBadge: string,
  title: string,
  metaLine: string,
  contentWidth: number = DOCX_CONTENT_WIDTH,
): Table {
  const approvalBoxWidth = contentWidth < 12000 ? 3800 : 4400;
  const approvalColW = approvalBoxWidth / 4;
  const leftWidth = contentWidth - approvalBoxWidth;

  const approvalTable = new Table({
    width: { size: approvalBoxWidth, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    alignment: AlignmentType.RIGHT,
    borders: DOCX_APPROVAL_TABLE_BORDERS,
    columnWidths: [approvalColW, approvalColW, approvalColW, approvalColW],
    rows: [
      new TableRow({
        height: { value: 320, rule: HeightRule.ATLEAST },
        children: ['담임', '학년부장', '교감', '교장'].map((role) =>
          makeDocxCell(role, {
            width: approvalColW,
            bold: true,
            size: 17,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.headerFill,
            compact: true,
            borders: DOCX_APPROVAL_BORDER,
          }),
        ),
      }),
      new TableRow({
        height: { value: 640, rule: HeightRule.ATLEAST },
        children: ['', '', '', ''].map((v) =>
          makeDocxCell(v, {
            width: approvalColW,
            size: 15,
            align: AlignmentType.CENTER,
            compact: true,
            borders: DOCX_APPROVAL_BORDER,
          }),
        ),
      }),
    ],
  });

  const headerBottomBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.SINGLE, size: 12, color: '111827' },
  };

  return new Table({
    width: { size: contentWidth, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: DOCX_NO_TABLE_BORDERS,
    columnWidths: [leftWidth, approvalBoxWidth],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: leftWidth, type: WidthType.DXA },
            verticalAlign: VerticalAlign.BOTTOM,
            borders: headerBottomBorder,
            margins: { top: 0, bottom: 140, left: 0, right: 160 },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: `${schoolName} · ${formBadge}`,
                    size: 18,
                    color: DOCX_COLORS.muted,
                    font: DOCX_FONT,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 90 },
                children: [
                  new TextRun({
                    text: title,
                    bold: true,
                    size: contentWidth < 12000 ? 25 : 28,
                    color: DOCX_COLORS.ink,
                    font: DOCX_FONT,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 0 },
                children: [
                  new TextRun({
                    text: metaLine,
                    size: 16,
                    color: DOCX_COLORS.muted,
                    font: DOCX_FONT,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: approvalBoxWidth, type: WidthType.DXA },
            verticalAlign: VerticalAlign.BOTTOM,
            borders: headerBottomBorder,
            margins: { top: 0, bottom: 140, left: 0, right: 0 },
            children: [
              approvalTable,
              new Paragraph({
                spacing: { before: 0, after: 0, line: 20 },
                children: [],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildDocxSectionHeading(
  leftText: string,
  rightText?: string,
  compactTop = false,
): Paragraph | Table {
  if (!rightText) {
    return new Paragraph({
      spacing: { before: compactTop ? 40 : 220, after: 100 },
      children: [
        new TextRun({
          text: leftText,
          bold: true,
          size: 20,
          color: '111827',
          font: DOCX_FONT,
        }),
      ],
    });
  }

  const leftW = Math.floor(DOCX_CONTENT_WIDTH * 0.62);
  const rightW = DOCX_CONTENT_WIDTH - leftW;
  return new Table({
    width: { size: DOCX_CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: DOCX_NO_TABLE_BORDERS,
    columnWidths: [leftW, rightW],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: leftW, type: WidthType.DXA },
            borders: DOCX_NO_BORDER,
            margins: { top: compactTop ? 0 : 180, bottom: 80, left: 0, right: 80 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: leftText,
                    bold: true,
                    size: 20,
                    color: '111827',
                    font: DOCX_FONT,
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: rightW, type: WidthType.DXA },
            borders: DOCX_NO_BORDER,
            verticalAlign: VerticalAlign.BOTTOM,
            margins: { top: compactTop ? 0 : 180, bottom: 80, left: 80, right: 0 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 0, after: 0 },
                children: [
                  new TextRun({
                    text: rightText,
                    size: 16,
                    color: '525252',
                    font: DOCX_FONT,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildDocxForm2Body(
  analysis: GradeAnalysis,
  customColumns?: ExportColumnConfig,
  customAlignments?: ExportColumnAlignConfig,
): (Paragraph | Table)[] {
  const cols = getResolvedColumns('form2', customColumns, customAlignments);
  const colWidths = scaleColumnWidths(cols.map((c) => c.docxWeight));
  const compact = cols.length > 10;
  const specialStudents = getSpecialStudents(analysis);

  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: cols.map((col, i) =>
        makeDocxCell(col.header, {
          width: colWidths[i],
          bold: true,
          size: compact ? 16 : 17,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.headerFill,
          borders: DOCX_HEADER_BOTTOM_BORDER,
          compact,
        }),
      ),
    }),
  ];

  if (specialStudents.length === 0) {
    rows.push(
      new TableRow({
        height: { value: 520, rule: HeightRule.ATLEAST },
        children: [
          makeDocxCell('등록된 배정참고사항 대상 학생이 없습니다.', {
            width: DOCX_CONTENT_WIDTH,
            columnSpan: cols.length,
            size: 17,
            color: DOCX_COLORS.muted,
            align: AlignmentType.CENTER,
          }),
        ],
      }),
    );
  } else {
    specialStudents.forEach((s, idx) => {
      rows.push(
        new TableRow({
          cantSplit: true,
          children: cols.map((col, i) =>
            makeDocxCell(getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId), {
              width: colWidths[i],
              bold: Boolean(col.bold),
              size: compact ? 15 : 17,
              align: toDocxAlign(col.align),
              fill: isTransferStudent(s) ? DOCX_COLORS.transferFill : undefined,
              compact,
            }),
          ),
        }),
      );
    });
  }

  return [
    new Table({
      width: { size: DOCX_CONTENT_WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: DOCX_TABLE_BORDERS,
      columnWidths: colWidths,
      rows,
    }),
  ];
}

function buildDocxForm3Body(room: GradeRoom, analysis: GradeAnalysis): (Paragraph | Table)[] {
  const nextCount = room.nextClassCount;

  const weights1: number[] = [7.5, 9.5];
  for (let i = 0; i < nextCount; i++) {
    weights1.push(4.5, 4.5, 5);
  }
  weights1.push(6.5, 6, 4.5, 4.5, 5.5);
  const colWidths1 = scaleColumnWidths(weights1);

  const headerRow1Cells: TableCell[] = [
    makeDocxCell('기존반', {
      width: colWidths1[0],
      rowSpan: 2,
      bold: true,
      size: 16,
      align: AlignmentType.CENTER,
      fill: DOCX_COLORS.headerFill,
      borders: DOCX_HEADER_BOTTOM_BORDER,
      compact: true,
    }),
    makeDocxCell('담임교사', {
      width: colWidths1[1],
      rowSpan: 2,
      bold: true,
      size: 16,
      align: AlignmentType.CENTER,
      fill: DOCX_COLORS.headerFill,
      borders: DOCX_HEADER_BOTTOM_BORDER,
      compact: true,
    }),
  ];

  const headerRow2Cells: TableCell[] = [];
  let cIdx = 2;
  for (let nc = 1; nc <= nextCount; nc++) {
    const groupW = colWidths1[cIdx] + colWidths1[cIdx + 1] + colWidths1[cIdx + 2];
    headerRow1Cells.push(
      makeDocxCell(getNewClassLabel(nc), {
        width: groupW,
        columnSpan: 3,
        bold: true,
        size: 16,
        align: AlignmentType.CENTER,
        fill: DOCX_COLORS.headerFill,
        compact: true,
      }),
    );
    ['남', '여', '계'].forEach((sub, sIdx) => {
      headerRow2Cells.push(
        makeDocxCell(sub, {
          width: colWidths1[cIdx + sIdx],
          bold: sub === '계',
          size: 15,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.subFill,
          borders: DOCX_HEADER_BOTTOM_BORDER,
          compact: true,
        }),
      );
    });
    cIdx += 3;
  }

  headerRow1Cells.push(
    makeDocxCell('미배정', {
      width: colWidths1[cIdx],
      rowSpan: 2,
      bold: true,
      size: 16,
      align: AlignmentType.CENTER,
      fill: DOCX_COLORS.headerFill,
      borders: DOCX_HEADER_BOTTOM_BORDER,
      compact: true,
    }),
    makeDocxCell('전출', {
      width: colWidths1[cIdx + 1],
      rowSpan: 2,
      bold: true,
      size: 16,
      align: AlignmentType.CENTER,
      fill: DOCX_COLORS.headerFill,
      borders: DOCX_HEADER_BOTTOM_BORDER,
      compact: true,
    }),
    makeDocxCell('재적 합계', {
      width: colWidths1[cIdx + 2] + colWidths1[cIdx + 3] + colWidths1[cIdx + 4],
      columnSpan: 3,
      bold: true,
      size: 16,
      align: AlignmentType.CENTER,
      fill: DOCX_COLORS.headerFill,
      compact: true,
    }),
  );

  ['남', '여', '계'].forEach((sub, sIdx) => {
    headerRow2Cells.push(
      makeDocxCell(sub, {
        width: colWidths1[cIdx + 2 + sIdx],
        bold: sub === '계',
        size: 15,
        align: AlignmentType.CENTER,
        fill: DOCX_COLORS.subFill,
        borders: DOCX_HEADER_BOTTOM_BORDER,
        compact: true,
      }),
    );
  });

  const bodyRows1: TableRow[] = analysis.crossTab.map((row) => {
    const cells: TableCell[] = [
      makeDocxCell(`${row.fromClass}반`, {
        width: colWidths1[0],
        bold: true,
        size: 16,
        align: AlignmentType.CENTER,
        compact: true,
      }),
      makeDocxCell(row.teacherName || '-', {
        width: colWidths1[1],
        size: 16,
        align: AlignmentType.CENTER,
        compact: true,
      }),
    ];

    let p = 2;
    for (let nc = 1; nc <= nextCount; nc++) {
      const b = row.byNextClass[nc] || { male: 0, female: 0, total: 0 };
      [b.male, b.female, b.total].forEach((val, vIdx) => {
        cells.push(
          makeDocxCell(val, {
            width: colWidths1[p + vIdx],
            bold: vIdx === 2,
            size: 16,
            align: AlignmentType.CENTER,
            fill: vIdx === 2 ? DOCX_COLORS.subFill : undefined,
            compact: true,
          }),
        );
      });
      p += 3;
    }

    [row.unassigned, row.transferredOut, row.totalMale, row.totalFemale, row.totalActive].forEach(
      (val, tIdx) => {
        cells.push(
          makeDocxCell(val, {
            width: colWidths1[p + tIdx],
            bold: tIdx === 4,
            size: 16,
            align: AlignmentType.CENTER,
            fill: tIdx === 4 ? DOCX_COLORS.headerFill : undefined,
            compact: true,
          }),
        );
      },
    );

    return new TableRow({ cantSplit: true, children: cells });
  });

  const totalCells: TableCell[] = [
    makeDocxCell('신학년도 학급 합계', {
      width: colWidths1[0] + colWidths1[1],
      columnSpan: 2,
      bold: true,
      size: 16,
      align: AlignmentType.CENTER,
      fill: DOCX_COLORS.headerFill,
      borders: DOCX_TOTAL_TOP_BORDER,
      compact: true,
    }),
  ];
  let tp = 2;
  analysis.newClasses.forEach((nc) => {
    [nc.male, nc.female, nc.total].forEach((val, vIdx) => {
      totalCells.push(
        makeDocxCell(val, {
          width: colWidths1[tp + vIdx],
          bold: true,
          size: 16,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.headerFill,
          borders: DOCX_TOTAL_TOP_BORDER,
          compact: true,
        }),
      );
    });
    tp += 3;
  });
  [
    analysis.unassignedStudents.length,
    analysis.transferredStudents.length,
    analysis.totalMale,
    analysis.totalFemale,
    analysis.totalActive,
  ].forEach((val, tIdx) => {
    totalCells.push(
      makeDocxCell(val, {
        width: colWidths1[tp + tIdx],
        bold: true,
        size: 16,
        align: AlignmentType.CENTER,
        fill: DOCX_COLORS.headerFill,
        borders: DOCX_TOTAL_TOP_BORDER,
        compact: true,
      }),
    );
  });

  const crossTabTable = new Table({
    width: { size: DOCX_CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: DOCX_TABLE_BORDERS,
    columnWidths: colWidths1,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headerRow1Cells }),
      new TableRow({ tableHeader: true, cantSplit: true, children: headerRow2Cells }),
      ...bodyRows1,
      new TableRow({ cantSplit: true, children: totalCells }),
    ],
  });

  const weights2: number[] = [22, ...Array.from({ length: nextCount }, () => 10), 11];
  const colWidths2 = scaleColumnWidths(weights2);

  const tagRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: [
        makeDocxCell('배정참고사항 항목', {
          width: colWidths2[0],
          bold: true,
          size: 16,
          align: AlignmentType.LEFT,
          fill: DOCX_COLORS.headerFill,
          borders: DOCX_HEADER_BOTTOM_BORDER,
          compact: true,
        }),
        ...analysis.newClasses.map((nc, idx) =>
          makeDocxCell(getNewClassLabel(nc.classNumber), {
            width: colWidths2[idx + 1],
            bold: true,
            size: 16,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.headerFill,
            borders: DOCX_HEADER_BOTTOM_BORDER,
            compact: true,
          }),
        ),
        makeDocxCell('합계', {
          width: colWidths2[colWidths2.length - 1],
          bold: true,
          size: 16,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.accentFill,
          borders: DOCX_HEADER_BOTTOM_BORDER,
          compact: true,
        }),
      ],
    }),
    ...room.considerationTags.map((tag) => {
      const counts = analysis.newClasses.map((nc) => nc.tagCounts[tag] || 0);
      const sum = counts.reduce((a, b) => a + b, 0);
      return new TableRow({
        cantSplit: true,
        children: [
          makeDocxCell(tag, {
            width: colWidths2[0],
            bold: true,
            size: 16,
            align: AlignmentType.LEFT,
            compact: true,
          }),
          ...counts.map((val, idx) =>
            makeDocxCell(val, {
              width: colWidths2[idx + 1],
              bold: val > 0,
              size: 16,
              color: val > 0 ? DOCX_COLORS.ink : DOCX_COLORS.zeroMuted,
              align: AlignmentType.CENTER,
              compact: true,
            }),
          ),
          makeDocxCell(sum, {
            width: colWidths2[colWidths2.length - 1],
            bold: true,
            size: 16,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.subFill,
            compact: true,
          }),
        ],
      });
    }),
  ];

  const tagTable = new Table({
    width: { size: DOCX_CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: DOCX_TABLE_BORDERS,
    columnWidths: colWidths2,
    rows: tagRows,
  });

  const resultBlocks: (Paragraph | Table)[] = [
    buildDocxSectionHeading('1. 기존반 × 신배정반 인원 교차 집계표'),
    crossTabTable,
    buildDocxSectionHeading('2. 배정참고사항 항목별 신학년도 학급 분포 현황'),
    tagTable,
  ];

  if (room.useAcademicLevel) {
    const totalUnset = analysis.newClasses.reduce((sum, nc) => sum + nc.academicCounts.unset, 0);
    const acDefs: Array<{ label: string; counts: number[] }> = [
      { label: '상', counts: analysis.newClasses.map((nc) => nc.academicCounts.high) },
      { label: '중', counts: analysis.newClasses.map((nc) => nc.academicCounts.mid) },
      { label: '하', counts: analysis.newClasses.map((nc) => nc.academicCounts.low) },
    ];
    if (totalUnset > 0) {
      acDefs.push({
        label: '미입력',
        counts: analysis.newClasses.map((nc) => nc.academicCounts.unset),
      });
    }

    const colTotals = analysis.newClasses.map(
      (nc) =>
        nc.academicCounts.high +
        nc.academicCounts.mid +
        nc.academicCounts.low +
        nc.academicCounts.unset,
    );
    const grandTotal = colTotals.reduce((a, b) => a + b, 0);

    const acTableRows: TableRow[] = [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          makeDocxCell('학업수준', {
            width: colWidths2[0],
            bold: true,
            size: 16,
            align: AlignmentType.LEFT,
            fill: DOCX_COLORS.headerFill,
            borders: DOCX_HEADER_BOTTOM_BORDER,
            compact: true,
          }),
          ...analysis.newClasses.map((nc, idx) =>
            makeDocxCell(getNewClassLabel(nc.classNumber), {
              width: colWidths2[idx + 1],
              bold: true,
              size: 16,
              align: AlignmentType.CENTER,
              fill: DOCX_COLORS.headerFill,
              borders: DOCX_HEADER_BOTTOM_BORDER,
              compact: true,
            }),
          ),
          makeDocxCell('합계', {
            width: colWidths2[colWidths2.length - 1],
            bold: true,
            size: 16,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.accentFill,
            borders: DOCX_HEADER_BOTTOM_BORDER,
            compact: true,
          }),
        ],
      }),
      ...acDefs.map((row) => {
        const sum = row.counts.reduce((a, b) => a + b, 0);
        return new TableRow({
          cantSplit: true,
          children: [
            makeDocxCell(row.label, {
              width: colWidths2[0],
              bold: true,
              size: 16,
              align: AlignmentType.LEFT,
              compact: true,
            }),
            ...row.counts.map((val, idx) =>
              makeDocxCell(val, {
                width: colWidths2[idx + 1],
                bold: val > 0,
                size: 16,
                color: val > 0 ? DOCX_COLORS.ink : DOCX_COLORS.zeroMuted,
                align: AlignmentType.CENTER,
                compact: true,
              }),
            ),
            makeDocxCell(sum, {
              width: colWidths2[colWidths2.length - 1],
              bold: true,
              size: 16,
              align: AlignmentType.CENTER,
              fill: DOCX_COLORS.subFill,
              compact: true,
            }),
          ],
        });
      }),
      new TableRow({
        cantSplit: true,
        children: [
          makeDocxCell('계', {
            width: colWidths2[0],
            bold: true,
            size: 16,
            align: AlignmentType.LEFT,
            fill: DOCX_COLORS.headerFill,
            borders: DOCX_TOTAL_TOP_BORDER,
            compact: true,
          }),
          ...colTotals.map((val, idx) =>
            makeDocxCell(val, {
              width: colWidths2[idx + 1],
              bold: true,
              size: 16,
              align: AlignmentType.CENTER,
              fill: DOCX_COLORS.headerFill,
              borders: DOCX_TOTAL_TOP_BORDER,
              compact: true,
            }),
          ),
          makeDocxCell(grandTotal, {
            width: colWidths2[colWidths2.length - 1],
            bold: true,
            size: 16,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.headerFill,
            borders: DOCX_TOTAL_TOP_BORDER,
            compact: true,
          }),
        ],
      }),
    ];

    const acTable = new Table({
      width: { size: DOCX_CONTENT_WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: DOCX_TABLE_BORDERS,
      columnWidths: colWidths2,
      rows: acTableRows,
    });

    resultBlocks.push(
      buildDocxSectionHeading('3. 신학년도 학급별 학업수준(상·중·하) 분포 현황'),
      acTable,
    );
  }

  return resultBlocks;
}

function buildDocxForm4Body(
  room: GradeRoom,
  analysis: GradeAnalysis,
  classFilter = 0,
  customColumns?: ExportColumnConfig,
  customAlignments?: ExportColumnAlignConfig,
): (Paragraph | Table)[] {
  const cols = getResolvedColumns('form4', customColumns, customAlignments);
  const colWidths = scaleColumnWidths(cols.map((c) => c.docxWeight));
  const compact = cols.length > 9;
  const fontSize = cols.length > 10 ? 15 : cols.length > 7 ? 16 : 17;
  const nextGradeLabel = getNextGradeLabel(room);

  const targetClasses = analysis.newClasses.filter(
    (nc) => classFilter === 0 || nc.classNumber === classFilter,
  );

  const blocks: (Paragraph | Table)[] = [];

  targetClasses.forEach((nc, sectionIdx) => {
    const addBreak = sectionIdx > 0 && classFilter === 0;
    if (addBreak) {
      blocks.push(
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: [new PageBreak()],
        }),
      );
    }
    blocks.push(
      buildDocxSectionHeading(
        `${nextGradeLabel} ${getNewClassLabel(nc.classNumber)} 편성 명단`,
        formatClassSummary(nc),
        addBreak || sectionIdx === 0,
      ),
    );

    const rows: TableRow[] = [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: cols.map((col, i) =>
          makeDocxCell(col.header, {
            width: colWidths[i],
            bold: true,
            size: fontSize,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.headerFill,
            borders: DOCX_HEADER_BOTTOM_BORDER,
            compact,
          }),
        ),
      }),
    ];

    if (nc.students.length === 0) {
      rows.push(
        new TableRow({
          height: { value: 460, rule: HeightRule.ATLEAST },
          children: [
            makeDocxCell(`${getNewClassLabel(nc.classNumber)}에 배정된 학생이 없습니다.`, {
              width: DOCX_CONTENT_WIDTH,
              columnSpan: cols.length,
              size: 16,
              color: DOCX_COLORS.muted,
              align: AlignmentType.CENTER,
              compact,
            }),
          ],
        }),
      );
    } else {
      nc.students.forEach((s, idx) => {
        rows.push(
          new TableRow({
            cantSplit: true,
            children: cols.map((col, i) =>
              makeDocxCell(getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId), {
                width: colWidths[i],
                bold: Boolean(col.bold),
                size: fontSize,
                align: toDocxAlign(col.align),
                fill: isTransferStudent(s) ? DOCX_COLORS.transferFill : undefined,
                compact,
              }),
            ),
          }),
        );
      });
    }

    blocks.push(
      new Table({
        width: { size: DOCX_CONTENT_WIDTH, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        borders: DOCX_TABLE_BORDERS,
        columnWidths: colWidths,
        rows,
      }),
    );
  });

  return blocks;
}

function buildDocxRosterBody(
  sheets: ClassSheet[],
  analysis: GradeAnalysis,
  classFilter = 0,
  customColumns?: ExportColumnConfig,
  customAlignments?: ExportColumnAlignConfig,
): (Paragraph | Table)[] {
  const cols = getResolvedColumns('roster', customColumns, customAlignments);
  const colWidths = scaleColumnWidths(cols.map((c) => c.docxWeight));
  const compact = cols.length > 9;
  const fontSize = cols.length > 10 ? 15 : cols.length > 7 ? 16 : 17;

  const list = sheets
    .filter((sh) => classFilter === 0 || sh.classNumber === classFilter)
    .flatMap((sh) => sh.students.map((s) => ({ ...s, currentClass: sh.classNumber })));

  const rows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: cols.map((col, i) =>
        makeDocxCell(col.header, {
          width: colWidths[i],
          bold: true,
          size: fontSize,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.headerFill,
          borders: DOCX_HEADER_BOTTOM_BORDER,
          compact,
        }),
      ),
    }),
  ];

  if (list.length === 0) {
    rows.push(
      new TableRow({
        height: { value: 520, rule: HeightRule.ATLEAST },
        children: [
          makeDocxCell('출력할 학생 명부가 없습니다.', {
            width: DOCX_CONTENT_WIDTH,
            columnSpan: cols.length,
            size: 16,
            color: DOCX_COLORS.muted,
            align: AlignmentType.CENTER,
            compact,
          }),
        ],
      }),
    );
  } else {
    list.forEach((s, idx) => {
      rows.push(
        new TableRow({
          cantSplit: true,
          children: cols.map((col, i) =>
            makeDocxCell(getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId), {
              width: colWidths[i],
              bold: Boolean(col.bold),
              size: fontSize,
              align: toDocxAlign(col.align),
              fill: isTransferStudent(s) ? DOCX_COLORS.transferFill : undefined,
              compact,
            }),
          ),
        }),
      );
    });
  }

  return [
    new Table({
      width: { size: DOCX_CONTENT_WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: DOCX_TABLE_BORDERS,
      columnWidths: colWidths,
      rows,
    }),
  ];
}

function buildDocxSubMetaTable(
  pairs: [string, string][],
  contentWidth: number = DOCX_PORTRAIT_CONTENT_WIDTH,
): Table {
  const leftW = Math.floor(contentWidth * 0.5);
  const rightW = contentWidth - leftW;
  return new Table({
    width: { size: contentWidth, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    borders: DOCX_NO_TABLE_BORDERS,
    columnWidths: [leftW, rightW],
    rows: pairs.map(
      ([leftText, rightText]) =>
        new TableRow({
          children: [
            makeDocxCell(leftText, {
              width: leftW,
              bold: true,
              size: 17,
              align: AlignmentType.LEFT,
              compact: true,
              borders: DOCX_NO_BORDER,
            }),
            makeDocxCell(rightText, {
              width: rightW,
              bold: true,
              size: 17,
              align: AlignmentType.RIGHT,
              compact: true,
              borders: DOCX_NO_BORDER,
            }),
          ],
        }),
    ),
  });
}

function buildDocxSubForm2Body(
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): (Paragraph | Table)[] {
  const halfCols = getResolvedColumns('subForm2', options.customColumns, options.customAlignments, room);
  const k = halfCols.length;
  const colWidths = scaleColumnWidths(
    [...halfCols.map((c) => c.docxWeight), ...halfCols.map((c) => c.docxWeight)],
    DOCX_PORTRAIT_CONTENT_WIDTH,
  );
  const pages = buildSubForm2Pages(room, analysis, options);
  const noteMode = options.subForm2NoteMode ?? 'all';
  const authorName = (options.subFormAuthorName ?? '').trim();
  const confirmerName = (options.subFormConfirmerName ?? '').trim();
  const confirmedClass = (options.subFormConfirmedClass ?? '').trim();
  const filter = options.subForm2ClassFilter ?? 1;

  if (pages.length === 0) {
    return [
      new Paragraph({
        spacing: { before: 160, after: 160 },
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: '표시할 학급편성 명단이 없습니다.',
            size: 18,
            color: DOCX_COLORS.muted,
            font: DOCX_FONT,
          }),
        ],
      }),
    ];
  }

  const centerSplitBorder = {
    right: { style: BorderStyle.SINGLE, size: 10, color: DOCX_COLORS.borderOuter },
  };
  const centerHeaderSplitBorder = {
    ...DOCX_HEADER_BOTTOM_BORDER,
    ...centerSplitBorder,
  };
  const centerTotalSplitBorder = {
    ...DOCX_TOTAL_TOP_BORDER,
    ...centerSplitBorder,
  };

  const blocks: (Paragraph | Table)[] = [];

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) {
      blocks.push(
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: [new PageBreak()],
        }),
      );
    }

    if (filter === 0) {
      blocks.push(
        new Paragraph({
          spacing: { before: pageIdx === 0 ? 40 : 80, after: 80 },
          children: [
            new TextRun({
              text: `${room.academicYear + 1}학년도 학급편성 명단(${page.classLetter}) · 남 ${page.maleRows.length}명 / 여 ${page.femaleRows.length}명`,
              bold: true,
              size: 20,
              color: DOCX_COLORS.ink,
              font: DOCX_FONT,
            }),
          ],
        }),
      );
    }

    blocks.push(
      buildDocxSubMetaTable([
        [
          `임시 : ${room.academicYear}학년도 ${getGradeLabel(room.grade)}`,
          `작성자 : 교사 ${authorName || '          '} (서명)`,
        ],
        [
          `확정 : 제 ${getNextGradeNumberLabel(room)}   ${confirmedClass || '      '}반`,
          `확인자 : 학년부장 ${confirmerName || '          '} (서명)`,
        ],
      ]),
    );
    blocks.push(new Paragraph({ spacing: { before: 40, after: 40 }, children: [] }));

    const rows: TableRow[] = [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [...halfCols, ...halfCols].map((col, i) =>
          makeDocxCell(col.header, {
            width: colWidths[i],
            bold: true,
            size: 16,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.headerFill,
            borders: i === k - 1 ? centerHeaderSplitBorder : DOCX_HEADER_BOTTOM_BORDER,
            compact: true,
          }),
        ),
      }),
    ];

    for (let r = 0; r < page.rowCount; r++) {
      const mStudent = page.maleRows[r];
      const fStudent = page.femaleRows[r];
      const cells: TableCell[] = [
        ...halfCols.map((col, i) =>
          makeDocxCell(getSubForm2CellValue(col.id, mStudent, r, noteMode), {
            width: colWidths[i],
            bold: Boolean(col.bold),
            size: 16,
            align: toDocxAlign(col.align),
            fill: mStudent && isTransferStudent(mStudent) ? DOCX_COLORS.transferFill : undefined,
            borders: i === k - 1 ? centerSplitBorder : undefined,
            compact: true,
          }),
        ),
        ...halfCols.map((col, i) =>
          makeDocxCell(getSubForm2CellValue(col.id, fStudent, r, noteMode), {
            width: colWidths[k + i],
            bold: Boolean(col.bold),
            size: 16,
            align: toDocxAlign(col.align),
            fill: fStudent && isTransferStudent(fStudent) ? DOCX_COLORS.transferFill : undefined,
            compact: true,
          }),
        ),
      ];
      rows.push(new TableRow({ cantSplit: true, children: cells }));
    }

    const leftSumW = colWidths.slice(0, k).reduce((a, b) => a + b, 0);
    const rightSumW = colWidths.slice(k).reduce((a, b) => a + b, 0);
    rows.push(
      new TableRow({
        cantSplit: true,
        children: [
          makeDocxCell(`남 ${page.maleRows.length}`, {
            width: leftSumW,
            columnSpan: k,
            bold: true,
            size: 17,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.headerFill,
            borders: centerTotalSplitBorder,
            compact: true,
          }),
          makeDocxCell(`여 ${page.femaleRows.length}`, {
            width: rightSumW,
            columnSpan: k,
            bold: true,
            size: 17,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.headerFill,
            borders: DOCX_TOTAL_TOP_BORDER,
            compact: true,
          }),
        ],
      }),
    );

    blocks.push(
      new Table({
        width: { size: DOCX_PORTRAIT_CONTENT_WIDTH, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        borders: DOCX_TABLE_BORDERS,
        columnWidths: colWidths,
        rows,
      }),
    );

    blocks.push(
      new Paragraph({
        spacing: { before: 140, after: 40 },
        children: [
          new TextRun({
            text: '□ 기재요령 □',
            bold: true,
            size: 16,
            color: DOCX_COLORS.ink,
            font: DOCX_FONT,
          }),
        ],
      }),
    );
    blocks.push(
      new Paragraph({
        spacing: { before: 20, after: 30 },
        children: [
          new TextRun({
            text: `1. '순'란에는 ${room.academicYear}학년도말 편성된 학생수를 남녀별로 기재하되, 실제 번호는 전출입생을 포함하여 ${room.academicYear}학년도 담임교사가 부여하고 남녀 구분 없이 가,나,다 순으로 작성`,
            size: 15,
            color: DOCX_COLORS.muted,
            font: DOCX_FONT,
          }),
        ],
      }),
    );
    blocks.push(
      new Paragraph({
        spacing: { before: 0, after: 40 },
        children: [
          new TextRun({
            text: '2. 비고란은 학교생활 등의 특기사항을 기재',
            size: 15,
            color: DOCX_COLORS.muted,
            font: DOCX_FONT,
          }),
        ],
      }),
    );
  });

  return blocks;
}

function buildDocxSubForm3Body(
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): (Paragraph | Table)[] {
  const cols = getResolvedColumns('subForm3', options.customColumns, options.customAlignments, room);
  const colWidths = scaleColumnWidths(
    cols.map((c) => c.docxWeight),
    DOCX_PORTRAIT_CONTENT_WIDTH,
  );
  const segments = buildSubForm3HeaderSegments(cols, room.academicYear);
  const hasGroupCols = segments.some((s) => s.type === 'group');
  const authorName = (options.subFormAuthorName ?? '').trim();
  const gradeNumText = room.grade >= 6 ? '6' : String(room.grade);

  const h1Cells: TableCell[] = [];
  const h2Cells: TableCell[] = [];
  let cIdx = 0;

  segments.forEach((seg) => {
    if (seg.type === 'single' && seg.col) {
      h1Cells.push(
        makeDocxCell(seg.col.header, {
          width: colWidths[cIdx],
          rowSpan: hasGroupCols ? 2 : undefined,
          bold: true,
          size: 17,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.headerFill,
          borders: DOCX_HEADER_BOTTOM_BORDER,
          compact: true,
        }),
      );
      cIdx += 1;
    } else if (seg.type === 'group' && seg.cols) {
      const spanW = colWidths.slice(cIdx, cIdx + seg.cols.length).reduce((a, b) => a + b, 0);
      h1Cells.push(
        makeDocxCell(seg.label ?? '', {
          width: spanW,
          columnSpan: seg.cols.length,
          bold: true,
          size: 16,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.headerFill,
          compact: true,
        }),
      );
      seg.cols.forEach((subCol, sIdx) => {
        h2Cells.push(
          makeDocxCell(subCol.header, {
            width: colWidths[cIdx + sIdx],
            bold: Boolean(subCol.bold),
            size: 16,
            align: AlignmentType.CENTER,
            fill: DOCX_COLORS.subFill,
            borders: DOCX_HEADER_BOTTOM_BORDER,
            compact: true,
          }),
        );
      });
      cIdx += seg.cols.length;
    }
  });

  const headerRows: TableRow[] = [
    new TableRow({ tableHeader: true, cantSplit: true, children: h1Cells }),
  ];
  if (h2Cells.length > 0) {
    headerRows.push(new TableRow({ tableHeader: true, cantSplit: true, children: h2Cells }));
  }

  const showTransferInParens = Boolean(options.subFormTransferInParens);

  const { rows, totalRow } = buildSubForm3Rows(
    room,
    analysis,
    Boolean(options.subFormExcludeTransferOut),
  );

  const bodyRows: TableRow[] = rows.map(
    (rData) =>
      new TableRow({
        cantSplit: true,
        children: cols.map((col, i) =>
          makeDocxCell(getSubForm3CellValue(col.id, rData, showTransferInParens), {
            width: colWidths[i],
            bold: Boolean(col.bold),
            size: 17,
            align: toDocxAlign(col.align),
            fill:
              col.id === 'prevTotal' || col.id === 'nextTotal'
                ? DOCX_COLORS.subFill
                : undefined,
            compact: false,
          }),
        ),
      }),
  );

  const totalTableRow = new TableRow({
    cantSplit: true,
    children: cols.map((col, i) =>
      makeDocxCell(getSubForm3CellValue(col.id, totalRow, showTransferInParens), {
        width: colWidths[i],
        bold: true,
        size: 17,
        align: toDocxAlign(col.align),
        fill: DOCX_COLORS.headerFill,
        borders: DOCX_TOTAL_TOP_BORDER,
        compact: false,
      }),
    ),
  });

  const footnoteText = getSubFormTransferFootnote(
    analysis.transferredStudents.length,
    showTransferInParens,
    Boolean(options.subFormExcludeTransferOut),
    true,
  );

  return [
    buildDocxSubMetaTable([
      [
        `제 ${getNextGradeNumberLabel(room)}`,
        `작성자: ${getGradeLeaderLabel(room.grade)} ${authorName || '          '} (서명)`,
      ],
    ]),
    new Paragraph({ spacing: { before: 40, after: 40 }, children: [] }),
    new Table({
      width: { size: DOCX_PORTRAIT_CONTENT_WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: DOCX_TABLE_BORDERS,
      columnWidths: colWidths,
      rows: [...headerRows, ...bodyRows, totalTableRow],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 100, after: 0 },
      children: [
        new TextRun({
          text: footnoteText,
          size: 15,
          color: DOCX_COLORS.muted,
          font: DOCX_FONT,
        }),
      ],
    }),
  ];
}

function buildDocxSubForm4Body(
  room: GradeRoom,
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): (Paragraph | Table)[] {
  const cols = getResolvedColumns('subForm4', options.customColumns, options.customAlignments, room);
  const colWidths = scaleColumnWidths(
    cols.map((c) => c.docxWeight),
    DOCX_PORTRAIT_CONTENT_WIDTH,
  );
  const authorName = (options.subFormAuthorName ?? '').trim();
  const gradeLeaderLabel = getGradeLeaderLabel(room.grade);

  const tableRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: cols.map((col, i) =>
        makeDocxCell(col.header, {
          width: colWidths[i],
          bold: true,
          size: 16,
          align: AlignmentType.CENTER,
          fill: DOCX_COLORS.headerFill,
          borders: DOCX_HEADER_BOTTOM_BORDER,
          compact: true,
        }),
      ),
    }),
  ];

  const DOCX_BLOCK_TOP_BORDER = {
    top: { style: BorderStyle.SINGLE, size: 6, color: DOCX_COLORS.borderOuter },
  };
  const showTransferInParens = Boolean(options.subFormTransferInParens);
  const blocks = buildSubForm4Blocks(room, analysis, options);
  blocks.forEach((block, blockIdx) => {
    const isBlockSeparator = blockIdx > 0 && !block.isTotal;
    block.subRows.forEach((subRow, sIdx) => {
      const isSumLine = subRow.genderLabel === '계';
      const rowTopBorder = block.isTotal && sIdx === 0
        ? DOCX_TOTAL_TOP_BORDER
        : isBlockSeparator && sIdx === 0
          ? DOCX_BLOCK_TOP_BORDER
          : undefined;
      const cells: TableCell[] = [];
      cols.forEach((col, i) => {
        if (col.id === 'fromClass') {
          if (sIdx === 0) {
            cells.push(
              makeDocxCell(block.blockLabel, {
                width: colWidths[i],
                rowSpan: block.subRows.length,
                bold: true,
                size: 16,
                align: toDocxAlign(col.align),
                fill: block.isTotal ? DOCX_COLORS.headerFill : undefined,
                borders: rowTopBorder,
                compact: true,
              }),
            );
          }
          return;
        }
        cells.push(
          makeDocxCell(getSubForm4CellValue(col.id, block, subRow, showTransferInParens), {
            width: colWidths[i],
            bold: Boolean(col.bold) || block.isTotal || isSumLine,
            size: 16,
            align: toDocxAlign(col.align),
            fill: block.isTotal
              ? isSumLine
                ? DOCX_COLORS.headerFill
                : DOCX_COLORS.subFill
              : isSumLine || col.id === 'rowTotal'
                ? DOCX_COLORS.subFill
                : undefined,
            borders: rowTopBorder,
            compact: true,
          }),
        );
      });
      tableRows.push(new TableRow({ cantSplit: true, children: cells }));
    });
  });

  const footnoteText = getSubFormTransferFootnote(
    analysis.transferredStudents.length,
    showTransferInParens,
    Boolean(options.subFormExcludeTransferOut),
    false,
  );

  const elements: (Paragraph | Table)[] = [
    buildDocxSubMetaTable([
      [
        `${room.academicYear + 1}학년도 ${getNextGradeNumberLabel(room)}`,
        `작성자: ${gradeLeaderLabel} ${authorName || '          '} (서명)`,
      ],
    ]),
    new Paragraph({ spacing: { before: 40, after: 40 }, children: [] }),
    new Table({
      width: { size: DOCX_PORTRAIT_CONTENT_WIDTH, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      borders: DOCX_TABLE_BORDERS,
      columnWidths: colWidths,
      rows: tableRows,
    }),
  ];

  if (footnoteText) {
    elements.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 100, after: 0 },
        children: [
          new TextRun({
            text: footnoteText,
            size: 15,
            color: DOCX_COLORS.muted,
            font: DOCX_FONT,
          }),
        ],
      }),
    );
  }

  return elements;
}

export async function buildWordDocumentBlob(
  formType: ExportFormType,
  room: GradeRoom,
  sheets: ClassSheet[],
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): Promise<{ blob: Blob; fileName: string }> {
  const meta = getDocumentHeaderMeta(formType, room, analysis, options, sheets);
  const isPortraitForm =
    formType === 'subForm2' || formType === 'subForm3' || formType === 'subForm4';
  const contentWidth = isPortraitForm ? DOCX_PORTRAIT_CONTENT_WIDTH : DOCX_CONTENT_WIDTH;

  const subForm2Filter = options.subForm2ClassFilter ?? 1;
  const subForm2RawLabel = getResolvedFormLabel('subForm2', options.customFormLabels);
  const subForm2Seg = sanitizeExportFileSegment(
    subForm2RawLabel === DEFAULT_EXPORT_FORM_LABELS.subForm2
      ? '학급편성명단'
      : subForm2RawLabel,
    '학급편성명단',
  );
  const fileSuffixMap: Record<ExportFormType, string> = {
    form2: sanitizeExportFileSegment(
      getResolvedFormLabel('form2', options.customFormLabels),
      '배정참고자료',
    ),
    form3: sanitizeExportFileSegment(
      getResolvedFormLabel('form3', options.customFormLabels),
      '학급편성집계표',
    ),
    form4:
      (options.form4ClassFilter ?? 0) > 0
        ? `${sanitizeExportFileSegment(
            getResolvedFormLabel('form4', options.customFormLabels),
            '신학년도편성명단',
          )}_${getNewClassLabel(options.form4ClassFilter!)}`
        : sanitizeExportFileSegment(
            getResolvedFormLabel('form4', options.customFormLabels),
            '신학년도편성명단',
          ),
    roster:
      (options.rosterClassFilter ?? 0) > 0
        ? `${sanitizeExportFileSegment(
            getResolvedFormLabel('roster', options.customFormLabels),
            '학생명부',
          )}_기존${options.rosterClassFilter}반`
        : sanitizeExportFileSegment(
            getResolvedFormLabel('roster', options.customFormLabels),
            '학생명부',
          ),
    subForm2:
      subForm2Filter > 0
        ? `${subForm2Seg}_${getNewClassLabel(subForm2Filter)}`
        : subForm2Seg,
    subForm3: sanitizeExportFileSegment(
      getResolvedFormLabel('subForm3', options.customFormLabels),
      '학급편성인원현황',
    ),
    subForm4: sanitizeExportFileSegment(
      getResolvedFormLabel('subForm4', options.customFormLabels),
      '반별배정현황',
    ),
  };

  let bodyElements: (Paragraph | Table)[] = [];
  if (formType === 'form2') {
    bodyElements = buildDocxForm2Body(analysis, options.customColumns, options.customAlignments);
  } else if (formType === 'form3') {
    bodyElements = buildDocxForm3Body(room, analysis);
  } else if (formType === 'form4') {
    bodyElements = buildDocxForm4Body(
      room,
      analysis,
      options.form4ClassFilter ?? 0,
      options.customColumns,
      options.customAlignments,
    );
  } else if (formType === 'roster') {
    bodyElements = buildDocxRosterBody(
      sheets,
      analysis,
      options.rosterClassFilter ?? 0,
      options.customColumns,
      options.customAlignments,
    );
  } else if (formType === 'subForm2') {
    bodyElements = buildDocxSubForm2Body(room, analysis, options);
  } else if (formType === 'subForm3') {
    bodyElements = buildDocxSubForm3Body(room, analysis, options);
  } else {
    bodyElements = buildDocxSubForm4Body(room, analysis, options);
  }

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: DOCX_FONT,
            size: 18,
            color: DOCX_COLORS.ink,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: DOCX_A4_PORTRAIT_WIDTH,
              height: DOCX_A4_PORTRAIT_HEIGHT,
              orientation: isPortraitForm
                ? PageOrientation.PORTRAIT
                : PageOrientation.LANDSCAPE,
            },
            margin: {
              top: DOCX_MARGIN_Y,
              right: DOCX_MARGIN_X,
              bottom: DOCX_MARGIN_Y,
              left: DOCX_MARGIN_X,
            },
          },
        },
        children: [
          buildDocxDocumentHeader(
            room.schoolName,
            meta.formBadge,
            meta.title,
            meta.metaLine,
            contentWidth,
          ),
          new Paragraph({ spacing: { before: 120, after: 40 }, children: [] }),
          ...bodyElements,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const planTag = formatPlanFileTag(options.planLabel);
  const fileName = `${room.schoolName}_${room.academicYear}학년도_${getGradeLabel(room.grade)}${planTag}_${fileSuffixMap[formType]}.docx`;
  return { blob, fileName };
}

export async function exportFormToWord(
  formType: ExportFormType,
  room: GradeRoom,
  sheets: ClassSheet[],
  analysis: GradeAnalysis,
  options: ExportOptions = {},
): Promise<void> {
  const { blob, fileName } = await buildWordDocumentBlob(
    formType,
    room,
    sheets,
    analysis,
    options,
  );
  saveAs(blob, fileName);
}
