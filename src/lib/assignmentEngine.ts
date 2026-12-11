import type ExcelJS from 'exceljs';
import {
  getNewClassLabel,
  hasTransferNote,
  isTransferStudent,
  isTransferTag,
  type AcademicLevel,
  type ClassSheet,
  type ConflictAlert,
  type CrossTabRow,
  type Gender,
  type GradeAnalysis,
  type NewClassStats,
  type StudentRecord,
} from '../types/classAssignment';

/**
 * Cleans cell text from Excel/Sheets copy-paste:
 * Converts embedded newlines like "3-3\n차은우" -> "3-3 차은우" and collapses extra spaces.
 */
export function cleanCellText(raw: string): string {
  return (raw ?? '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDelimitedRowsWithStats(rawText: string): {
  rows: string[][];
  cleanedLineBreaks: number;
} {
  const text = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return { rows: [], cleanedLineBreaks: 0 };

  const firstLine = text.split('\n')[0] || '';
  const delimiter = firstLine.includes('\t') ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let cleanedLineBreaks = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        if (ch === '\n') cleanedLineBreaks++;
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cleanCellText(cell));
      cell = '';
    } else if (ch === '\n') {
      row.push(cleanCellText(cell));
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cleanCellText(cell));
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }

  return { rows, cleanedLineBreaks };
}

/**
 * Parses raw TSV (Excel/Sheets copy-paste) or CSV text, properly preserving
 * quoted multiline cells ("3-3\n차은우") so they stay in one cell and get cleaned.
 */
export function parseDelimitedRows(rawText: string): string[][] {
  return parseDelimitedRowsWithStats(rawText).rows;
}

function isGenderToken(val: string): boolean {
  const v = (val || '').trim().toLowerCase();
  return v === '남' || v === '여' || v === '남자' || v === '여자' || v === 'm' || v === 'f' || v === 'male' || v === 'female';
}

function detectGender(val: string): Gender {
  const v = (val || '').trim().toLowerCase();
  if (v === '여' || v === '여자' || v === 'f' || v === 'female' || v === '2') {
    return '여';
  }
  return '남';
}

export function normalizeAcademicLevel(val: string | undefined | null): AcademicLevel {
  const compact = (val ?? '').replace(/\s+/g, '').trim();
  if (!compact) return '';
  const lower = compact.toLowerCase();
  if (compact === '상' || compact === '우수' || lower === 'a' || compact === '1') {
    return '상';
  }
  if (compact === '중' || compact === '보통' || lower === 'b' || compact === '2') {
    return '중';
  }
  if (compact === '하' || compact === '노력' || compact === '기초' || lower === 'c' || compact === '3') {
    return '하';
  }
  return '';
}

function isHeaderRow(cells: string[]): boolean {
  const joined = cells.join(' ');
  return (
    (joined.includes('성명') || joined.includes('이름') || joined.includes('학생명') || joined.includes('학생')) &&
    (joined.includes('번호') ||
      joined.includes('성별') ||
      joined.includes('성적') ||
      joined.includes('학업') ||
      joined.includes('수준') ||
      joined.includes('비고') ||
      joined.includes('전화') ||
      joined.includes('주소') ||
      joined.includes('보호자') ||
      joined.includes('동거'))
  );
}

/**
 * Maps pasted spreadsheet rows into StudentRecord objects.
 * Primary supported layout (전주신동초 학급명부 표준 순서):
 * [번호, 학생명, 주소(아파트), 번지(동/호), 동거학생, 보호자1, 전화번호, 보호자2, 전화번호, 비고, 배정참고사항, 분리요청 학생, 함께배정 학생]
 * Also supports legacy layouts with 성별 column.
 */
export function parsePastedStudents(
  rawText: string,
  currentClass: number,
  availableTags: string[],
  startNumber = 1,
): { students: StudentRecord[]; cleanedLineBreaks: number; hasGenderColumn: boolean } {
  const { rows, cleanedLineBreaks } = parseDelimitedRowsWithStats(rawText);
  if (rows.length === 0) {
    return { students: [], cleanedLineBreaks: 0, hasGenderColumn: false };
  }

  let dataRows = rows;
  let header: string[] | null = null;
  if (isHeaderRow(rows[0])) {
    header = rows[0];
    dataRows = rows.slice(1);
  }

  const findCol = (keywords: string[], excludeKeywords: string[] = []): number => {
    if (!header) return -1;
    return header.findIndex((h) => {
      const normalized = h.replace(/\s+/g, '');
      if (excludeKeywords.some((ex) => normalized.includes(ex))) return false;
      return keywords.some((kw) => normalized.includes(kw));
    });
  };

  const findAllCols = (keywords: string[]): number[] => {
    if (!header) return [];
    const indices: number[] = [];
    header.forEach((h, idx) => {
      const normalized = h.replace(/\s+/g, '');
      if (keywords.some((kw) => normalized.includes(kw))) {
        indices.push(idx);
      }
    });
    return indices;
  };

  const colNum = findCol(['번호', '연번'], ['전화']);
  const colName = findCol(['학생명', '성명', '이름'], ['동거', '분리', '담임', '보호자', '함께', '합반']);
  const colGender = findCol(['성별', '남/여']);
  const colAcademicLevel = findCol(['학업수준', '성적', '학업', '수준', '상중하', '등급']);
  const colAddressApt = findCol(['주소(아파트)', '아파트', '집주소', '주소'], ['번지', '동/호', '상세']);
  const colAddressDetail = findCol(['번지', '동/호', '동호', '상세주소']);
  const colCohabiting = findCol(['동거학생', '동거', '형제']);

  const guardianCols = findAllCols(['보호자']);
  const colGuardian1 = findCol(['보호자1']) >= 0 ? findCol(['보호자1']) : (guardianCols[0] ?? -1);
  const colGuardian2 = findCol(['보호자2']) >= 0 ? findCol(['보호자2']) : (guardianCols[1] ?? -1);

  const phoneCols = findAllCols(['전화번호', '전화', '연락처', '휴대폰']);
  const colGuardian1Phone = phoneCols[0] ?? -1;
  const colGuardian2Phone = phoneCols[1] ?? -1;

  const colNote = findCol(['비고', '메모', '특이사항']);
  const colTags = findCol(['배정참고', '참고사항', '참고', '배정', '특기', '유형'], ['함께', '분리']);
  const colSep = findCol(['분리요청', '분리', '교우']);
  const colTogether = findCol(['함께배정', '합반요청', '합반', '동반배정', '함께']);

  const students: StudentRecord[] = [];
  const now = Date.now();
  let matchedAnyHeaderlessGender = false;

  dataRows.forEach((cols, idx) => {
    let studentNumber = startNumber + idx;
    let name = '';
    let gender: Gender = '남';
    let academicLevel: AcademicLevel = '';
    let addressApt = '';
    let addressDetail = '';
    let cohabitingStudent = '';
    let guardian1 = '';
    let guardian1Phone = '';
    let guardian2 = '';
    let guardian2Phone = '';
    let rawTags = '';
    let rawSep = '';
    let rawTogether = '';
    let note = '';

    if (header && colName >= 0) {
      if (colNum >= 0 && /^\d+$/.test(cols[colNum] || '')) {
        studentNumber = parseInt(cols[colNum], 10);
      }
      name = cols[colName] || '';
      if (colGender >= 0) gender = detectGender(cols[colGender] || '');
      if (colAcademicLevel >= 0) academicLevel = normalizeAcademicLevel(cols[colAcademicLevel] || '');
      if (colAddressApt >= 0) addressApt = cols[colAddressApt] || '';
      if (colAddressDetail >= 0) addressDetail = cols[colAddressDetail] || '';
      if (colCohabiting >= 0) cohabitingStudent = cols[colCohabiting] || '';
      if (colGuardian1 >= 0) guardian1 = cols[colGuardian1] || '';
      if (colGuardian1Phone >= 0) guardian1Phone = cols[colGuardian1Phone] || '';
      if (colGuardian2 >= 0) guardian2 = cols[colGuardian2] || '';
      if (colGuardian2Phone >= 0) guardian2Phone = cols[colGuardian2Phone] || '';
      if (colNote >= 0) note = cols[colNote] || '';
      if (colTags >= 0) rawTags = cols[colTags] || '';
      if (colSep >= 0) rawSep = cols[colSep] || '';
      if (colTogether >= 0) rawTogether = cols[colTogether] || '';
    } else {
      const c0 = cols[0] || '';
      const c1 = cols[1] || '';
      const c2 = cols[2] || '';

      if (/^\d+$/.test(c0)) {
        studentNumber = parseInt(c0, 10);
        // Check if this matches the new 학급명부 column order (no gender in col 2, >= 6 cols)
        if (cols.length >= 6 && !isGenderToken(c2) && !/^\d+(반|-\d+)?$/.test(c1)) {
          name = c1;
          addressApt = cols[2] || '';
          addressDetail = cols[3] || '';
          cohabitingStudent = cols[4] || '';
          guardian1 = cols[5] || '';
          guardian1Phone = cols[6] || '';
          guardian2 = cols[7] || '';
          guardian2Phone = cols[8] || '';
          note = cols[9] || '';
          rawTags = cols[10] || '';
          rawSep = cols[11] || '';
          rawTogether = cols[12] || '';
        } else if (/^\d+(반|-\d+)?$/.test(c1) && c2) {
          // Legacy: [번호, 반, 성명, (성별?), ...]
          name = c2;
          const c3 = cols[3] || '';
          const hasGenderTok = isGenderToken(c3);
          if (hasGenderTok) {
            gender = detectGender(c3);
            matchedAnyHeaderlessGender = true;
          } else {
            gender = '남';
          }
          const rest = hasGenderTok ? cols.slice(4) : cols.slice(3);
          rest.forEach((val) => {
            if (!val) return;
            if (/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/.test(val) && !guardian1Phone) {
              guardian1Phone = val;
            } else if ((val.includes('전주') || val.includes('시 ') || val.includes('로 ') || val.includes('길 ') || val.includes('동 ') || val.includes('아파트')) && !addressApt) {
              addressApt = val;
            } else if (availableTags.some((t) => val.includes(t)) && !rawTags) {
              rawTags = val;
            } else {
              note = note ? `${note} / ${val}` : val;
            }
          });
        } else {
          // Legacy: [번호, 성명, (성별?), ...]
          name = c1;
          const hasGenderTok = isGenderToken(c2);
          if (hasGenderTok) {
            gender = detectGender(c2);
            matchedAnyHeaderlessGender = true;
          } else {
            gender = '남';
          }
          const rest = hasGenderTok ? cols.slice(3) : cols.slice(2);
          rest.forEach((val) => {
            if (!val) return;
            if (/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/.test(val) && !guardian1Phone) {
              guardian1Phone = val;
            } else if ((val.includes('전주') || val.includes('시 ') || val.includes('로 ') || val.includes('길 ') || val.includes('동 ') || val.includes('아파트')) && !addressApt) {
              addressApt = val;
            } else if (availableTags.some((t) => val.includes(t)) && !rawTags) {
              rawTags = val;
            } else {
              note = note ? `${note} / ${val}` : val;
            }
          });
        }
      } else {
        name = c0;
        if (isGenderToken(c1)) {
          matchedAnyHeaderlessGender = true;
          gender = detectGender(c1);
          guardian1Phone = cols[2] || '';
          addressApt = cols[3] || '';
          note = cols[4] || '';
        } else {
          addressApt = c1;
          addressDetail = cols[2] || '';
          cohabitingStudent = cols[3] || '';
          guardian1 = cols[4] || '';
          guardian1Phone = cols[5] || '';
          guardian2 = cols[6] || '';
          guardian2Phone = cols[7] || '';
          note = cols[8] || '';
          rawTags = cols[9] || '';
          rawSep = cols[10] || '';
          rawTogether = cols[11] || '';
        }
      }
    }

    name = cleanCellText(name);
    if (!name) return;

    const cleanApt = cleanCellText(addressApt);
    const cleanDetail = cleanCellText(addressDetail);
    const cleanCohab = cleanCellText(cohabitingStudent);
    const cleanG1 = cleanCellText(guardian1);
    const cleanG1Phone = cleanCellText(guardian1Phone);
    const cleanG2 = cleanCellText(guardian2);
    const cleanG2Phone = cleanCellText(guardian2Phone);
    const cleanNote = cleanCellText(note);

    const matchedTags = new Set<string>();
    const explicitTagsMode = Boolean(header && colTags >= 0);
    const combinedTagSource = explicitTagsMode ? rawTags : `${rawTags} ${cleanNote}`;
    const compactTagSource = combinedTagSource.replace(/\s+/g, '');
    availableTags.forEach((tag) => {
      const compactTag = tag.replace(/\s+/g, '');
      if (
        combinedTagSource.includes(tag) ||
        (compactTag.length > 0 && compactTagSource.includes(compactTag))
      ) {
        matchedTags.add(tag);
      }
    });
    if (
      explicitTagsMode &&
      cleanNote.includes('정원외') &&
      availableTags.includes('정원외관리')
    ) {
      matchedTags.add('정원외관리');
    }

    const separationTargets = rawSep
      .split(/[,/·]/)
      .map((s) => cleanCellText(s))
      .filter(Boolean);

    const togetherTargets = rawTogether
      .split(/[,/·]/)
      .map((s) => cleanCellText(s))
      .filter(Boolean);

    const considerations = Array.from(matchedTags);
    const isTransferredOut =
      considerations.some(isTransferTag) || hasTransferNote(cleanNote);
    if (
      isTransferredOut &&
      availableTags.includes('전출예정') &&
      !considerations.some(isTransferTag)
    ) {
      considerations.push('전출예정');
    }
    const isOutOfQuota = considerations.includes('정원외관리') || cleanNote.includes('정원외');

    students.push({
      id: `c${currentClass}_p${idx + 1}_${now}_${Math.random().toString(36).slice(2, 6)}`,
      studentNumber,
      currentClass,
      name,
      gender,
      academicLevel,
      assignedClass: 0,
      addressApt: cleanApt,
      addressDetail: cleanDetail,
      cohabitingStudent: cleanCohab,
      guardian1: cleanG1,
      guardian1Phone: cleanG1Phone,
      guardian2: cleanG2,
      guardian2Phone: cleanG2Phone,
      considerations,
      separationTargets,
      togetherTargets,
      parentPhone: cleanG1Phone || cleanG2Phone,
      address: [cleanApt, cleanDetail].filter(Boolean).join(' '),
      note: cleanNote,
      isTransferredOut,
      isOutOfQuota,
    });
  });

  const hasGenderColumn = header ? colGender >= 0 : matchedAnyHeaderlessGender;
  return { students, cleanedLineBreaks, hasGenderColumn };
}

function excelCellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((r) => r.text).join('');
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text;
    }
    if ('result' in value && value.result !== undefined) {
      return excelCellToString(value.result as ExcelJS.CellValue);
    }
  }
  return '';
}

export async function parseUploadedExcelFile(
  file: File,
  currentClass: number,
  availableTags: string[],
): Promise<StudentRecord[]> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt')) {
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buffer);
    if (text.includes('\uFFFD')) {
      try {
        text = new TextDecoder('euc-kr').decode(buffer);
      } catch {
        // Fallback to UTF-8 decoded text
      }
    }
    return parsePastedStudents(text, currentClass, availableTags).students;
  }

  const { default: ExcelJS } = await import('exceljs');
  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) return [];

  const tsvLines: string[] = [];
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    const maxCol = row.cellCount;
    for (let c = 1; c <= maxCol; c++) {
      const raw = excelCellToString(row.getCell(c).value);
      const escaped = raw.includes('\n') || raw.includes('\t') || raw.includes('"')
        ? `"${raw.replace(/"/g, '""')}"`
        : raw;
      cells.push(escaped);
    }
    if (cells.some((v) => v.trim().length > 0)) {
      tsvLines.push(cells.join('\t'));
    }
  });

  return parsePastedStudents(tsvLines.join('\n'), currentClass, availableTags).students;
}

/**
 * Full real-time grade analysis:
 * - Cross-class homonym detection (동명이인)
 * - Twin / separation conflict detection (쌍둥이·분리요청 충돌)
 * - Class quota overflow detection
 * - Cross-tabulation matrix (기존반 × 신배정반 for 양식 3)
 * - Tag distribution across new classes (for 양식 2 & 양식 3)
 */
export function analyzeGrade(
  sheets: ClassSheet[],
  nextClassCount: number,
  maxStudentsPerClass: number,
  considerationTags: string[],
): GradeAnalysis {
  const allStudents: StudentRecord[] = [];
  let completedClassCount = 0;

  for (const sheet of sheets) {
    if (sheet.status === 'completed') completedClassCount++;
    for (const s of sheet.students) {
      allStudents.push({ ...s, currentClass: sheet.classNumber });
    }
  }

  // Include all students (including 전출예정) in 신학년도 편성 so they are assigned until official transfer
  const activeStudents = allStudents;
  const transferredStudents = allStudents.filter(isTransferStudent);
  const unassignedStudents = activeStudents.filter(
    (s) => !s.assignedClass || s.assignedClass < 1 || s.assignedClass > nextClassCount,
  );

  // Detect homonyms across entire grade
  const byName: Record<string, StudentRecord[]> = {};
  for (const s of activeStudents) {
    const clean = s.name.trim();
    if (!clean) continue;
    if (!byName[clean]) byName[clean] = [];
    byName[clean].push(s);
  }
  const homonymNames = new Set<string>();
  const homonymGroups: Record<string, StudentRecord[]> = {};
  Object.entries(byName).forEach(([name, list]) => {
    if (list.length > 1) {
      homonymNames.add(name);
      homonymGroups[name] = list;
    }
  });

  // Detect Korean phonetically similar names across entire grade
  const similarNameIds = new Set<string>();
  for (let i = 0; i < activeStudents.length; i++) {
    for (let j = i + 1; j < activeStudents.length; j++) {
      if (compareKoreanNameSimilarity(activeStudents[i].name, activeStudents[j].name)) {
        similarNameIds.add(activeStudents[i].id);
        similarNameIds.add(activeStudents[j].id);
      }
    }
  }

  // Resolve bidirectional connected components for 함께배정 students
  const { togetherPartnersByStudentId, components: togetherComponents } = buildTogetherComponents(
    activeStudents,
    homonymNames,
  );

  // Build New Class stats (전출예정 students always placed at the very last numbers)
  const newClasses: NewClassStats[] = [];
  for (let nc = 1; nc <= nextClassCount; nc++) {
    const assigned = activeStudents
      .filter((s) => s.assignedClass === nc)
      .sort(
        (a, b) =>
          Number(isTransferStudent(a)) - Number(isTransferStudent(b)) ||
          a.currentClass - b.currentClass ||
          a.studentNumber - b.studentNumber,
      );

    const male = assigned.filter((s) => s.gender === '남').length;
    const female = assigned.filter((s) => s.gender === '여').length;
    const outOfQuota = assigned.filter((s) => s.isOutOfQuota).length;
    const transferredOut = assigned.filter(isTransferStudent).length;
    const quotaCount = assigned.length - outOfQuota;
    const specialEd = assigned.filter((s) => s.considerations.includes('특수학급')).length;

    const tagCounts: Record<string, number> = {};
    for (const tag of considerationTags) {
      tagCounts[tag] = isTransferTag(tag)
        ? assigned.filter(isTransferStudent).length
        : assigned.filter((s) => s.considerations.includes(tag)).length;
    }

    let acHigh = 0;
    let acMid = 0;
    let acLow = 0;
    let acUnset = 0;
    for (const s of assigned) {
      if (s.academicLevel === '상') acHigh++;
      else if (s.academicLevel === '중') acMid++;
      else if (s.academicLevel === '하') acLow++;
      else acUnset++;
    }

    newClasses.push({
      classNumber: nc,
      total: assigned.length,
      activeCount: quotaCount,
      male,
      female,
      outOfQuota,
      transferredOut,
      specialEd,
      tagCounts,
      academicCounts: { high: acHigh, mid: acMid, low: acLow, unset: acUnset },
      students: assigned,
      isOverQuota: quotaCount > maxStudentsPerClass,
    });
  }

  // Build Cross-Tabulation Matrix (기존반 × 신배정반, including 전출예정)
  const crossTab: CrossTabRow[] = sheets.map((sheet) => {
    const byNextClass: Record<number, { male: number; female: number; total: number }> = {};
    for (let nc = 1; nc <= nextClassCount; nc++) {
      byNextClass[nc] = { male: 0, female: 0, total: 0 };
    }

    let unassigned = 0;
    let transferredOut = 0;
    let totalActive = 0;
    let totalMale = 0;
    let totalFemale = 0;

    for (const s of sheet.students) {
      if (isTransferStudent(s)) {
        transferredOut++;
      }
      totalActive++;
      if (s.gender === '남') totalMale++;
      else totalFemale++;

      if (s.assignedClass >= 1 && s.assignedClass <= nextClassCount) {
        const bucket = byNextClass[s.assignedClass];
        bucket.total++;
        if (s.gender === '남') bucket.male++;
        else bucket.female++;
      } else {
        unassigned++;
      }
    }

    return {
      fromClass: sheet.classNumber,
      teacherName: sheet.teacherName,
      byNextClass,
      unassigned,
      transferredOut,
      totalActive,
      totalMale,
      totalFemale,
    };
  });

  // Conflict Detection
  const conflicts: ConflictAlert[] = [];

  // 0. Together-assignment split / partial unassignment conflicts
  for (const comp of togetherComponents) {
    if (comp.length < 2) continue;
    const assignedMembers = comp.filter(
      (m) => m.assignedClass >= 1 && m.assignedClass <= nextClassCount,
    );
    if (assignedMembers.length === 0) continue;

    const distinctClasses = new Set(assignedMembers.map((m) => m.assignedClass));
    if (distinctClasses.size > 1 || assignedMembers.length < comp.length) {
      const compKey = comp
        .map((m) => m.id)
        .sort()
        .join('_');
      const isSplit = distinctClasses.size > 1;
      const detail = comp
        .map((m) => {
          const clsText =
            m.assignedClass >= 1 && m.assignedClass <= nextClassCount
              ? getNewClassLabel(m.assignedClass)
              : '미배정';
          return `${m.currentClass}반 ${m.name}(${clsText})`;
        })
        .join(' · ');

      conflicts.push({
        id: `together_${compKey}`,
        type: 'together',
        severity: 'error',
        assignedClass: assignedMembers[0].assignedClass,
        title: isSplit ? '함께배정 학생 반 분리됨' : '함께배정 학생 일부 미배정',
        detail,
        studentIds: comp.map((m) => m.id),
      });
    }
  }

  for (const nc of newClasses) {
    const newClassName = getNewClassLabel(nc.classNumber);

    // 1. Quota overflow
    if (nc.isOverQuota) {
      conflicts.push({
        id: `quota_${nc.classNumber}`,
        type: 'quota',
        severity: 'error',
        assignedClass: nc.classNumber,
        title: `${newClassName} 최대정원 초과`,
        detail: `정원 기준 ${nc.activeCount}명 / 최대 ${maxStudentsPerClass}명 (${nc.activeCount - maxStudentsPerClass}명 초과)`,
        studentIds: nc.students.map((s) => s.id),
      });
    }

    // 2. Homonyms in the same new class
    const localNameMap: Record<string, StudentRecord[]> = {};
    for (const s of nc.students) {
      const k = s.name.trim();
      if (!localNameMap[k]) localNameMap[k] = [];
      localNameMap[k].push(s);
    }
    Object.entries(localNameMap).forEach(([name, list]) => {
      if (list.length > 1) {
        conflicts.push({
          id: `homonym_${nc.classNumber}_${name}`,
          type: 'homonym',
          severity: 'error',
          assignedClass: nc.classNumber,
          title: `${newClassName} 동명이인 중복 (${name})`,
          detail: list.map((s) => `${s.currentClass}반 ${s.studentNumber}번 ${s.name}`).join(', '),
          studentIds: list.map((s) => s.id),
        });
      }
    });

    // 3. Separation target conflicts (supports both "김서준" and disambiguated "1-1 김서준" / "1반 김서준")
    const seenPairs = new Set<string>();
    for (const s of nc.students) {
      for (const targetName of s.separationTargets) {
        const trimmedTarget = targetName.trim();
        const isPlainName = !/^(\d+)-(\d+)\s+/.test(trimmedTarget) && !/^(\d+)반/.test(trimmedTarget);
        const contextText = `${s.note || ''} ${s.cohabitingStudent || ''}`;
        const classHintMatch = isPlainName
          ? contextText.match(new RegExp(`(\\d+)반\\s*(?:\\d+번\\s*)?${trimmedTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
          : null;
        const hintedClass = classHintMatch ? Number(classHintMatch[1]) : null;

        const match = nc.students.find((other) => {
          if (other.id === s.id) return false;
          if (!matchesSeparationTarget(other, trimmedTarget, activeStudents)) return false;
          if (hintedClass !== null && homonymNames.has(trimmedTarget)) {
            return other.currentClass === hintedClass;
          }
          return true;
        });

        if (match) {
          const pairKey = [s.id, match.id].sort().join('_');
          if (!seenPairs.has(pairKey)) {
            seenPairs.add(pairKey);
            const isTwin = s.considerations.includes('쌍둥이') || match.considerations.includes('쌍둥이');
            const homonymHint =
              isPlainName && hintedClass === null && homonymNames.has(trimmedTarget)
                ? ' (동명이인: 반-번호 지정 권장)'
                : '';
            conflicts.push({
              id: `sep_${nc.classNumber}_${pairKey}`,
              type: isTwin ? 'twin' : 'separation',
              severity: 'error',
              assignedClass: nc.classNumber,
              title: `${newClassName} ${isTwin ? '쌍둥이 분리' : '분리요청'} 충돌`,
              detail: `${s.currentClass}반 ${s.name} ↔ ${match.currentClass}반 ${match.name}${homonymHint}`,
              studentIds: [s.id, match.id],
            });
          }
        }
      }
    }

    // 4. Implicit twin check: students tagged '쌍둥이' sharing surname or cohabitingStudent in same new class
    const twinStudents = nc.students.filter((s) => s.considerations.includes('쌍둥이'));
    for (let i = 0; i < twinStudents.length; i++) {
      for (let j = i + 1; j < twinStudents.length; j++) {
        const a = twinStudents[i];
        const b = twinStudents[j];
        const pairKey = [a.id, b.id].sort().join('_');
        if (seenPairs.has(pairKey)) continue;
        // Skip warning when explicitly configured to be assigned together
        const isIntentionalTogether = (togetherPartnersByStudentId[a.id] ?? []).some(
          (p) => p.id === b.id,
        );
        if (isIntentionalTogether) continue;
        const sameSurname = a.name.trim().charAt(0) !== '' && a.name.trim().charAt(0) === b.name.trim().charAt(0);
        const mentionsEachOther =
          (a.cohabitingStudent && a.cohabitingStudent.includes(b.name.trim())) ||
          (b.cohabitingStudent && b.cohabitingStudent.includes(a.name.trim()));
        if (sameSurname || mentionsEachOther) {
          seenPairs.add(pairKey);
          conflicts.push({
            id: `twin_warn_${nc.classNumber}_${pairKey}`,
            type: 'twin',
            severity: 'warning',
            assignedClass: nc.classNumber,
            title: `${newClassName} 쌍둥이 동반 배정 확인`,
            detail: `${a.currentClass}반 ${a.name} · ${b.currentClass}반 ${b.name} (분리 필요 시 분리요청 입력)`,
            studentIds: [a.id, b.id],
          });
        }
      }
    }

    // 5. Similar Korean name check in the same new class (skip intentional 함께배정 partners)
    const seenSimilarPairs = new Set<string>();
    for (let i = 0; i < nc.students.length; i++) {
      for (let j = i + 1; j < nc.students.length; j++) {
        const a = nc.students[i];
        const b = nc.students[j];
        const pairKey = [a.id, b.id].sort().join('_');
        if (seenSimilarPairs.has(pairKey)) continue;
        const isIntentionalTogether = (togetherPartnersByStudentId[a.id] ?? []).some(
          (p) => p.id === b.id,
        );
        if (isIntentionalTogether) continue;
        const sim = compareKoreanNameSimilarity(a.name, b.name);
        if (sim) {
          seenSimilarPairs.add(pairKey);
          conflicts.push({
            id: `similar_${nc.classNumber}_${pairKey}`,
            type: 'similarName',
            severity: 'warning',
            assignedClass: nc.classNumber,
            title: `${newClassName} 유사 이름 주의 (${sim.reason})`,
            detail: `${a.currentClass}반 ${a.name} ↔ ${b.currentClass}반 ${b.name}`,
            studentIds: [a.id, b.id],
          });
        }
      }
    }
  }

  return {
    allStudents,
    activeStudents,
    transferredStudents,
    unassignedStudents,
    totalActive: activeStudents.length,
    totalMale: activeStudents.filter((s) => s.gender === '남').length,
    totalFemale: activeStudents.filter((s) => s.gender === '여').length,
    totalOutOfQuota: activeStudents.filter((s) => s.isOutOfQuota).length,
    homonymNames,
    homonymGroups,
    similarNameIds,
    togetherPartnersByStudentId,
    newClasses,
    crossTab,
    conflicts,
    completedClassCount,
  };
}

/**
 * Finds the best matching candidate student for a separation or together target string,
 * using class hints from note / cohabitingStudent if homonyms exist.
 */
function findMatchedTargetStudent(
  source: StudentRecord,
  rawTarget: string,
  candidates: StudentRecord[],
  homonymNames: Set<string>,
): StudentRecord | undefined {
  const trimmedTarget = rawTarget.trim();
  if (!trimmedTarget) return undefined;

  const isPlainName =
    !/^(\d+)-(\d+)\s+/.test(trimmedTarget) && !/^(\d+)반/.test(trimmedTarget);
  const contextText = `${source.note || ''} ${source.cohabitingStudent || ''}`;
  const classHintMatch = isPlainName
    ? contextText.match(
        new RegExp(
          `(\\d+)반\\s*(?:\\d+번\\s*)?${trimmedTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
        ),
      )
    : null;
  const hintedClass = classHintMatch ? Number(classHintMatch[1]) : null;

  return candidates.find((other) => {
    if (other.id === source.id) return false;
    if (!matchesSeparationTarget(other, trimmedTarget, candidates)) return false;
    if (hintedClass !== null && homonymNames.has(trimmedTarget)) {
      return other.currentClass === hintedClass;
    }
    return true;
  });
}

/**
 * Builds bidirectional connected components for 함께배정 (togetherTargets) students.
 */
function buildTogetherComponents(
  students: StudentRecord[],
  homonymNames: Set<string>,
): {
  togetherPartnersByStudentId: Record<string, StudentRecord[]>;
  components: StudentRecord[][];
} {
  const byId = new Map<string, StudentRecord>();
  const adjacency = new Map<string, Set<string>>();

  for (const s of students) {
    byId.set(s.id, s);
    adjacency.set(s.id, new Set<string>());
  }

  for (const s of students) {
    const targets = s.togetherTargets ?? [];
    for (const rawTarget of targets) {
      const match = findMatchedTargetStudent(s, rawTarget, students, homonymNames);
      if (match) {
        adjacency.get(s.id)?.add(match.id);
        adjacency.get(match.id)?.add(s.id);
      }
    }
  }

  const visited = new Set<string>();
  const components: StudentRecord[][] = [];
  const togetherPartnersByStudentId: Record<string, StudentRecord[]> = {};

  for (const s of students) {
    if (visited.has(s.id)) continue;
    const queue: string[] = [s.id];
    const compIds: string[] = [];
    visited.add(s.id);

    while (queue.length > 0) {
      const currId = queue.shift()!;
      compIds.push(currId);
      const neighbors = adjacency.get(currId);
      if (!neighbors) continue;
      for (const nxt of neighbors) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }

    const compStudents = compIds
      .map((id) => byId.get(id)!)
      .sort(
        (a, b) =>
          a.currentClass - b.currentClass ||
          a.studentNumber - b.studentNumber ||
          a.name.localeCompare(b.name, 'ko'),
      );
    components.push(compStudents);

    if (compStudents.length > 1) {
      for (const member of compStudents) {
        togetherPartnersByStudentId[member.id] = compStudents.filter((o) => o.id !== member.id);
      }
    }
  }

  return { togetherPartnersByStudentId, components };
}

/**
 * Matches separation / together targets even when homonyms exist across classes.
 * Accepts: "1-1 김서준", "1반 1번 김서준", "1반 김서준", or plain "김서준".
 * When student numbers shift after renumbering, falls back to unique name match in targetClass if allCandidates is provided.
 */
export function matchesSeparationTarget(
  candidate: StudentRecord,
  rawTarget: string,
  allCandidates?: StudentRecord[],
): boolean {
  const target = rawTarget.trim();
  if (!target) return false;
  const candidateName = candidate.name.trim();
  if (!candidateName) return false;

  // Format: "1-1 김서준"
  const classNumMatch = target.match(/^(\d+)-(\d+)\s+(.+)$/);
  if (classNumMatch) {
    const targetClass = Number(classNumMatch[1]);
    const targetNum = Number(classNumMatch[2]);
    const targetName = classNumMatch[3].trim();
    if (candidate.currentClass !== targetClass || candidateName !== targetName) {
      return false;
    }
    if (candidate.studentNumber === targetNum) return true;
    if (allCandidates) {
      const hasExactMatch = allCandidates.some(
        (s) =>
          s.currentClass === targetClass &&
          s.studentNumber === targetNum &&
          s.name.trim() === targetName,
      );
      if (!hasExactMatch) {
        const sameNameInClassCount = allCandidates.filter(
          (s) => s.currentClass === targetClass && s.name.trim() === targetName,
        ).length;
        return sameNameInClassCount === 1;
      }
    }
    return false;
  }

  // Format: "1반 1번 김서준" or "1반 김서준"
  const classKoreanMatch = target.match(/^(\d+)반(?:\s+(\d+)번)?\s+(.+)$/);
  if (classKoreanMatch) {
    const targetClass = Number(classKoreanMatch[1]);
    const targetNum = classKoreanMatch[2] ? Number(classKoreanMatch[2]) : null;
    const targetName = classKoreanMatch[3].trim();
    if (candidate.currentClass !== targetClass || candidateName !== targetName) {
      return false;
    }
    if (targetNum === null || candidate.studentNumber === targetNum) return true;
    if (allCandidates) {
      const hasExactMatch = allCandidates.some(
        (s) =>
          s.currentClass === targetClass &&
          s.studentNumber === targetNum &&
          s.name.trim() === targetName,
      );
      if (!hasExactMatch) {
        const sameNameInClassCount = allCandidates.filter(
          (s) => s.currentClass === targetClass && s.name.trim() === targetName,
        ).length;
        return sameNameInClassCount === 1;
      }
    }
    return false;
  }

  return candidateName === target;
}

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;

const CHOSEONG_LIST = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
] as const;

const JUNGSEONG_LIST = [
  'ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ',
  'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ',
] as const;

const JONGSEONG_LIST = [
  '', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ',
  'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
] as const;

const COMPOUND_SURNAMES = [
  '남궁', '황보', '제갈', '선우', '사공', '서문', '독고', '동방',
] as const;

const VOWEL_MERGER_MAP: Record<string, string> = {
  ㅔ: 'ㅐ',
  ㅖ: 'ㅒ',
  ㅞ: 'ㅙ',
  ㅚ: 'ㅙ',
};

const SEVEN_CODA_MAP: Record<string, string> = {
  ㄲ: 'ㄱ',
  ㅋ: 'ㄱ',
  ㄳ: 'ㄱ',
  ㄺ: 'ㄱ',
  ㄵ: 'ㄴ',
  ㄶ: 'ㄴ',
  ㅌ: 'ㄷ',
  ㅅ: 'ㄷ',
  ㅆ: 'ㄷ',
  ㅈ: 'ㄷ',
  ㅊ: 'ㄷ',
  ㅎ: 'ㄷ',
  ㄾ: 'ㄷ',
  ㄼ: 'ㄹ',
  ㄽ: 'ㄹ',
  ㄿ: 'ㄹ',
  ㅀ: 'ㄹ',
  ㄻ: 'ㅁ',
  ㅍ: 'ㅂ',
  ㅄ: 'ㅂ',
};

const CHO_CONFUSION_PAIRS = new Set([
  'ㅈ|ㅅ', 'ㅅ|ㅈ',
  'ㅈ|ㅊ', 'ㅊ|ㅈ',
  'ㅅ|ㅊ', 'ㅊ|ㅅ',
  'ㅇ|ㅎ', 'ㅎ|ㅇ',
  'ㄱ|ㅋ', 'ㅋ|ㄱ',
  'ㄱ|ㄲ', 'ㄲ|ㄱ',
  'ㄷ|ㅌ', 'ㅌ|ㄷ',
  'ㅂ|ㅍ', 'ㅍ|ㅂ',
]);

const JUNG_CONFUSION_PAIRS = new Set([
  'ㅗ|ㅜ', 'ㅜ|ㅗ',
  'ㅜ|ㅠ', 'ㅠ|ㅜ',
  'ㅗ|ㅛ', 'ㅛ|ㅗ',
  'ㅓ|ㅕ', 'ㅕ|ㅓ',
  'ㅏ|ㅑ', 'ㅑ|ㅏ',
  'ㅕ|ㅠ', 'ㅠ|ㅕ',
  'ㅡ|ㅣ', 'ㅣ|ㅡ',
  'ㅐ|ㅒ', 'ㅒ|ㅐ',
]);

const JONG_CONFUSION_PAIRS = new Set([
  'ㄴ|ㄹ', 'ㄹ|ㄴ',
  'ㄴ|ㅇ', 'ㅇ|ㄴ',
  'ㅁ|ㄴ', 'ㄴ|ㅁ',
]);

const FINAL_JONG_PRESENCE_ALLOWED = new Set(['ㄴ', 'ㄹ', 'ㅇ']);

export interface PhoneticSyllable {
  cho: string;
  jung: string;
  jong: string;
}

function isPureHangul(text: string): boolean {
  if (!text) return false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < HANGUL_START || code > HANGUL_END) return false;
  }
  return true;
}

const COMPOUND_CODA_LIAISON_MAP: Record<string, [string, string]> = {
  ㄳ: ['ㄱ', 'ㅅ'],
  ㄵ: ['ㄴ', 'ㅈ'],
  ㄶ: ['', 'ㄴ'],
  ㄺ: ['ㄹ', 'ㄱ'],
  ㄻ: ['ㄹ', 'ㅁ'],
  ㄼ: ['ㄹ', 'ㅂ'],
  ㄽ: ['ㄹ', 'ㅅ'],
  ㄾ: ['ㄹ', 'ㅌ'],
  ㄿ: ['ㄹ', 'ㅍ'],
  ㅀ: ['', 'ㄹ'],
  ㅄ: ['ㅂ', 'ㅅ'],
};

export function extractGivenName(fullName: string): string {
  const compact = (fullName ?? '').replace(/\s+/g, '');
  if (!compact) return '';
  if (
    compact.length === 4 &&
    COMPOUND_SURNAMES.some((surname) => compact.startsWith(surname))
  ) {
    return compact.slice(2);
  }
  if (compact.length >= 3) {
    return compact.slice(1);
  }
  if (compact.length === 2 && isPureHangul(compact)) {
    return compact.slice(1);
  }
  return compact;
}

export function normalizeKoreanPhonetic(text: string): PhoneticSyllable[] {
  const syllables: PhoneticSyllable[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < HANGUL_START || code > HANGUL_END) continue;
    const offset = code - HANGUL_START;
    const choIdx = Math.floor(offset / 588);
    const jungIdx = Math.floor((offset % 588) / 28);
    const jongIdx = offset % 28;
    const rawJung = JUNGSEONG_LIST[jungIdx];
    syllables.push({
      cho: CHOSEONG_LIST[choIdx],
      jung: VOWEL_MERGER_MAP[rawJung] ?? rawJung,
      jong: JONGSEONG_LIST[jongIdx],
    });
  }

  // 1. Liaison (연음): non-'ㅇ' coda before 'ㅇ' onset moves to next onset ('ㅎ' coda drops, compound codas split)
  for (let i = 0; i < syllables.length - 1; i++) {
    const curr = syllables[i];
    const next = syllables[i + 1];
    if (curr.jong !== '' && curr.jong !== 'ㅇ' && next.cho === 'ㅇ') {
      const compound = COMPOUND_CODA_LIAISON_MAP[curr.jong];
      if (compound) {
        curr.jong = compound[0];
        next.cho = compound[1];
      } else if (curr.jong === 'ㅎ') {
        curr.jong = '';
      } else {
        next.cho = curr.jong;
        curr.jong = '';
      }
    }
  }

  // 2. 7-jongseong neutralization (7종성 대표음 중화)
  for (let i = 0; i < syllables.length; i++) {
    const jong = syllables[i].jong;
    if (jong && SEVEN_CODA_MAP[jong]) {
      syllables[i].jong = SEVEN_CODA_MAP[jong];
    }
  }

  // 3. Basic liquidization (유음화): ㄴ+ㄹ / ㄹ+ㄴ -> ㄹ+ㄹ
  for (let i = 0; i < syllables.length - 1; i++) {
    const curr = syllables[i];
    const next = syllables[i + 1];
    if (
      (curr.jong === 'ㄴ' && next.cho === 'ㄹ') ||
      (curr.jong === 'ㄹ' && next.cho === 'ㄴ')
    ) {
      curr.jong = 'ㄹ';
      next.cho = 'ㄹ';
    }
  }

  return syllables;
}

const phoneticCache = new Map<string, { given: string; norm: PhoneticSyllable[]; key: string }>();

function getNamePhoneticProfile(compactHangulName: string): {
  given: string;
  norm: PhoneticSyllable[];
  key: string;
} {
  const cached = phoneticCache.get(compactHangulName);
  if (cached) return cached;
  const given = extractGivenName(compactHangulName);
  const norm = normalizeKoreanPhonetic(given);
  const key = norm.map((s) => `${s.cho}|${s.jung}|${s.jong}`).join('/');
  const profile = { given, norm, key };
  if (phoneticCache.size > 4000) phoneticCache.clear();
  phoneticCache.set(compactHangulName, profile);
  return profile;
}

export function compareKoreanNameSimilarity(
  nameA: string,
  nameB: string,
): { level: 'exact' | 'near'; reason: string } | null {
  const trimmedA = (nameA ?? '').trim();
  const trimmedB = (nameB ?? '').trim();
  if (!trimmedA || !trimmedB || trimmedA === trimmedB) return null;

  const compactA = trimmedA.replace(/\s+/g, '');
  const compactB = trimmedB.replace(/\s+/g, '');
  if (compactA.length < 2 || compactB.length < 2) return null;
  if (!isPureHangul(compactA) || !isPureHangul(compactB)) return null;

  const profA = getNamePhoneticProfile(compactA);
  const profB = getNamePhoneticProfile(compactB);

  // Level 1: exact same given name or identical phonetic pronunciation
  if (profA.given === profB.given) {
    return { level: 'exact', reason: '성만 다른 동명' };
  }
  if (profA.key === profB.key && profA.norm.length >= 2) {
    return { level: 'exact', reason: '동일 발음' };
  }

  // Level 2: same syllable count (>= 2) and exactly 1 confusable jamo difference
  if (profA.norm.length < 2 || profA.norm.length !== profB.norm.length) {
    return null;
  }

  let diffCount = 0;
  const len = profA.norm.length;
  for (let i = 0; i < len; i++) {
    const a = profA.norm[i];
    const b = profB.norm[i];

    if (a.cho !== b.cho) {
      if (!CHO_CONFUSION_PAIRS.has(`${a.cho}|${b.cho}`)) return null;
      diffCount++;
      if (diffCount > 1) return null;
    }

    if (a.jung !== b.jung) {
      if (!JUNG_CONFUSION_PAIRS.has(`${a.jung}|${b.jung}`)) return null;
      diffCount++;
      if (diffCount > 1) return null;
    }

    if (a.jong !== b.jong) {
      const isPairMatch = JONG_CONFUSION_PAIRS.has(`${a.jong}|${b.jong}`);
      const isLastPresenceMatch =
        i === len - 1 &&
        ((a.jong === '' && FINAL_JONG_PRESENCE_ALLOWED.has(b.jong)) ||
          (b.jong === '' && FINAL_JONG_PRESENCE_ALLOWED.has(a.jong)));
      if (!isPairMatch && !isLastPresenceMatch) return null;
      diffCount++;
      if (diffCount > 1) return null;
    }
  }

  return diffCount === 1 ? { level: 'near', reason: '유사 발음' } : null;
}

function buildExactSimilarIdSet(students: StudentRecord[]): Set<string> {
  const exactIds = new Set<string>();
  for (let i = 0; i < students.length; i++) {
    for (let j = i + 1; j < students.length; j++) {
      const sim = compareKoreanNameSimilarity(students[i].name, students[j].name);
      if (sim?.level === 'exact') {
        exactIds.add(students[i].id);
        exactIds.add(students[j].id);
      }
    }
  }
  return exactIds;
}

function computeStudentPriorityScore(
  s: StudentRecord,
  nameCounts: Record<string, number>,
  exactSimilarIds?: Set<string>,
  useAcademicLevel = false,
): number {
  let score = 0;
  if (s.considerations.includes('특수학급')) score += 100;
  if (s.considerations.includes('쌍둥이')) score += 80;
  if (s.separationTargets.length > 0) score += 70 + s.separationTargets.length * 10;
  if ((s.togetherTargets?.length ?? 0) > 0) score += 75;
  if ((nameCounts[s.name.trim()] || 0) > 1) score += 60;
  if (exactSimilarIds?.has(s.id)) score += 35;
  if (s.considerations.includes('폭력성') || s.considerations.includes('생활지도')) score += 45;
  if (s.considerations.includes('학부모')) score += 35;
  if (isTransferStudent(s)) score += 30;
  if (useAcademicLevel && (s.academicLevel === '상' || s.academicLevel === '하')) score += 20;
  score += s.considerations.length * 12;
  return score;
}

function computeUnitPriority(
  unit: StudentRecord[],
  nameCounts: Record<string, number>,
  exactSimilarIds?: Set<string>,
  useAcademicLevel = false,
): number {
  const maxP = Math.max(
    ...unit.map((s) => computeStudentPriorityScore(s, nameCounts, exactSimilarIds, useAcademicLevel)),
  );
  return maxP + (unit.length > 1 ? 90 + unit.length * 15 : 0);
}

interface BalanceTargets {
  originMaxTarget: Record<number, number>;
  originGenderMaxTarget: Record<string, number>;
  totalInQuotaMaxTarget: number;
  totalGenderMaxTarget: Record<Gender, number>;
  academicLevelMaxTarget: Record<'상' | '중' | '하', number>;
}

function buildBalanceTargets(
  allStudents: StudentRecord[],
  nextClassCount: number,
): BalanceTargets {
  const safeClassCount = Math.max(1, nextClassCount);
  const originCounts: Record<number, number> = {};
  const originGenderCounts: Record<string, number> = {};
  let totalInQuota = 0;
  const totalGenderCounts: Record<Gender, number> = { 남: 0, 여: 0 };
  const academicCounts: Record<'상' | '중' | '하', number> = { 상: 0, 중: 0, 하: 0 };

  for (const s of allStudents) {
    originCounts[s.currentClass] = (originCounts[s.currentClass] || 0) + 1;
    const ogKey = `${s.currentClass}_${s.gender}`;
    originGenderCounts[ogKey] = (originGenderCounts[ogKey] || 0) + 1;
    if (!s.isOutOfQuota) totalInQuota++;
    totalGenderCounts[s.gender] = (totalGenderCounts[s.gender] || 0) + 1;
    if (s.academicLevel === '상' || s.academicLevel === '중' || s.academicLevel === '하') {
      academicCounts[s.academicLevel]++;
    }
  }

  const originMaxTarget: Record<number, number> = {};
  for (const [clsStr, cnt] of Object.entries(originCounts)) {
    originMaxTarget[Number(clsStr)] = Math.ceil(cnt / safeClassCount);
  }

  const originGenderMaxTarget: Record<string, number> = {};
  for (const [ogKey, cnt] of Object.entries(originGenderCounts)) {
    originGenderMaxTarget[ogKey] = Math.ceil(cnt / safeClassCount);
  }

  return {
    originMaxTarget,
    originGenderMaxTarget,
    totalInQuotaMaxTarget: Math.ceil(totalInQuota / safeClassCount),
    totalGenderMaxTarget: {
      남: Math.ceil(totalGenderCounts['남'] / safeClassCount),
      여: Math.ceil(totalGenderCounts['여'] / safeClassCount),
    },
    academicLevelMaxTarget: {
      상: Math.ceil(academicCounts['상'] / safeClassCount),
      중: Math.ceil(academicCounts['중'] / safeClassCount),
      하: Math.ceil(academicCounts['하'] / safeClassCount),
    },
  };
}

/**
 * Sorts units in descending priority order while shuffling units that share
 * the exact same priority score using a fresh random key.
 */
function sortUnitsWithRandomTieBreak(
  units: StudentRecord[][],
  nameCounts: Record<string, number>,
  exactSimilarIds: Set<string>,
  useAcademicLevel = false,
): StudentRecord[][] {
  return units
    .map((unit) => ({
      unit,
      priority: computeUnitPriority(unit, nameCounts, exactSimilarIds, useAcademicLevel),
      rand: Math.random(),
    }))
    .sort((a, b) => b.priority - a.priority || a.rand - b.rand)
    .map((item) => item.unit);
}

function evaluateUnitPlacementCost(
  unit: StudentRecord[],
  existingMembers: StudentRecord[],
  maxStudentsPerClass: number,
  balanceTargets: BalanceTargets,
  togetherPartnersByStudentId: Record<string, StudentRecord[]> | undefined,
  allStudents: StudentRecord[],
  useAcademicLevel = false,
): number {
  const unitIds = new Set(unit.map((s) => s.id));
  const simMembers = [...existingMembers];
  let cost = 0;

  for (const s of unit) {
    const quotaMembers = simMembers.filter((m) => !m.isOutOfQuota).length;
    const partnerIds = new Set(
      (togetherPartnersByStudentId?.[s.id] ?? []).map((p) => p.id),
    );

    // 1. Hard penalties (must strictly exceed sum of all Rank 2 balance caps = 8000+7000+6000+6000+5500 = 32500)
    if (!s.isOutOfQuota && quotaMembers >= maxStudentsPerClass) {
      cost += 150000;
    }
    // Separation / twin conflict (bidirectional check)
    const hasSepConflict = simMembers.some(
      (m) =>
        s.separationTargets.some((t) => matchesSeparationTarget(m, t, allStudents)) ||
        m.separationTargets.some((t) => matchesSeparationTarget(s, t, allStudents)),
    );
    if (hasSepConflict) {
      cost += 90000;
    }
    // Homonym conflict
    if (simMembers.some((m) => m.name.trim() === s.name.trim())) {
      cost += 60000;
    }
    // Implicit twin separation (skip members of the same together unit)
    if (s.considerations.includes('쌍둥이')) {
      const hasLikelyTwin = simMembers.some(
        (m) =>
          !unitIds.has(m.id) &&
          !partnerIds.has(m.id) &&
          m.considerations.includes('쌍둥이') &&
          ((m.name.trim().charAt(0) !== '' && m.name.trim().charAt(0) === s.name.trim().charAt(0)) ||
            (s.cohabitingStudent && s.cohabitingStudent.includes(m.name.trim())) ||
            (m.cohabitingStudent && m.cohabitingStudent.includes(s.name.trim()))),
      );
      if (hasLikelyTwin) {
        cost += 45000;
      }
    }

    const sameGenderCount = simMembers.filter((m) => m.gender === s.gender).length;
    const sameOriginCount = simMembers.filter((m) => m.currentClass === s.currentClass).length;
    const sameOriginGenderCount = simMembers.filter(
      (m) => m.currentClass === s.currentClass && m.gender === s.gender,
    ).length;
    const validAcLevel =
      useAcademicLevel &&
      (s.academicLevel === '상' || s.academicLevel === '중' || s.academicLevel === '하')
        ? s.academicLevel
        : null;
    const sameAcademicLevelCount = validAcLevel
      ? simMembers.filter((m) => m.academicLevel === validAcLevel).length
      : 0;

    // 2. Absolute balance upper-bound caps (outrank similar names)
    const originGenderTarget =
      balanceTargets.originGenderMaxTarget[`${s.currentClass}_${s.gender}`];
    if (originGenderTarget !== undefined && sameOriginGenderCount + 1 > originGenderTarget) {
      cost += 8000;
    }

    const originTarget = balanceTargets.originMaxTarget[s.currentClass];
    if (originTarget !== undefined && sameOriginCount + 1 > originTarget) {
      cost += 7000;
    }

    if (!s.isOutOfQuota && quotaMembers + 1 > balanceTargets.totalInQuotaMaxTarget) {
      cost += 6000;
    }
    if (sameGenderCount + 1 > balanceTargets.totalGenderMaxTarget[s.gender]) {
      cost += 6000;
    }
    if (validAcLevel && sameAcademicLevelCount + 1 > balanceTargets.academicLevelMaxTarget[validAcLevel]) {
      cost += 5500;
    }

    // 3. Similar Korean name dispersion
    for (const m of simMembers) {
      if (unitIds.has(m.id) || partnerIds.has(m.id)) continue;
      const sim = compareKoreanNameSimilarity(s.name, m.name);
      if (sim) {
        cost += sim.level === 'exact' ? 3500 : 1200;
      }
    }

    // 4. Soft balance terms
    cost += sameOriginGenderCount * 420;
    cost += sameOriginCount * 320;
    if (validAcLevel) {
      cost += sameAcademicLevelCount * 280;
    }

    if (isTransferStudent(s)) {
      const sameTransferCount = simMembers.filter((m) => isTransferStudent(m)).length;
      cost += sameTransferCount * 240;
    }

    if (s.isOutOfQuota) {
      const outOfQuotaCount = simMembers.filter((m) => m.isOutOfQuota).length;
      cost += outOfQuotaCount * 220;
    }

    cost += (s.isOutOfQuota ? simMembers.length : quotaMembers) * 200;
    cost += sameGenderCount * 180;

    // Distribute consideration tags evenly
    for (const tag of s.considerations) {
      const sameTagCount = simMembers.filter((m) => m.considerations.includes(tag)).length;
      const weight =
        tag === '특수학급'
          ? 600
          : tag === '폭력성' || tag === '생활지도'
            ? 220
            : 85;
      cost += sameTagCount * weight;
    }

    simMembers.push(s);
  }

  return cost;
}

function pickBalancedTargetClass(
  unit: StudentRecord[],
  buckets: StudentRecord[][],
  nextClassCount: number,
  maxStudentsPerClass: number,
  balanceTargets: BalanceTargets,
  togetherPartnersByStudentId: Record<string, StudentRecord[]>,
  allStudents: StudentRecord[],
  fallbackIdx: number,
  useAcademicLevel = false,
): number {
  const costs = new Array<number>(nextClassCount);
  let minCost = Number.POSITIVE_INFINITY;

  for (let c = 0; c < nextClassCount; c++) {
    const cost = evaluateUnitPlacementCost(
      unit,
      buckets[c],
      maxStudentsPerClass,
      balanceTargets,
      togetherPartnersByStudentId,
      allStudents,
      useAcademicLevel,
    );
    costs[c] = cost;
    if (cost < minCost) minCost = cost;
  }

  const candidates: number[] = [];
  for (let c = 0; c < nextClassCount; c++) {
    if (costs[c] === minCost) {
      candidates.push(c);
    }
  }

  if (candidates.length === 0) return fallbackIdx % nextClassCount;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function computeSpreadAfterDelta(
  vSrc: number,
  vDst: number,
  minV: number,
  maxV: number,
  cntMin: number,
  cntMax: number,
): number {
  const newMax =
    vDst >= maxV
      ? vDst + 1
      : vSrc === maxV && cntMax === 1 && vDst < maxV - 1
        ? maxV - 1
        : maxV;
  const newMin =
    vSrc <= minV
      ? vSrc - 1
      : vDst === minV && cntMin === 1 && vSrc > minV + 1
        ? minV + 1
        : minV;
  return newMax - newMin;
}

interface DimStats {
  min: number;
  max: number;
  cntMin: number;
  cntMax: number;
}

function buildDimStats(values: number[]): DimStats {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let cntMin = 0;
  let cntMax = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < min) {
      min = v;
      cntMin = 1;
    } else if (v === min) {
      cntMin++;
    }
    if (v > max) {
      max = v;
      cntMax = 1;
    } else if (v === max) {
      cntMax++;
    }
  }
  return { min, max, cntMin, cntMax };
}

function shuffledIndices(length: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Post-assignment rebalancing pass: moves or swaps solo students across new classes
 * until (originClass, gender), originClass, gender, and inQuota counts all satisfy
 * max - min <= 1 without introducing any new hard conflicts.
 * Uses precomputed pairwise maps + O(1) incremental histogram stats so even 12 classes (336+ students)
 * rebalance in a few milliseconds.
 */
function rebalanceBuckets(
  buckets: StudentRecord[][],
  maxStudentsPerClass: number,
  togetherPartnersByStudentId: Record<string, StudentRecord[]>,
  allStudents: StudentRecord[],
  useAcademicLevel = false,
): void {
  const bLen = buckets.length;
  if (bLen <= 1) return;

  // Map every student in buckets to a compact integer index 0..N-1
  const flatStudents: StudentRecord[] = [];
  const idToIdx = new Map<string, number>();
  const bucketMemberIdxs: number[][] = Array.from({ length: bLen }, () => []);

  for (let c = 0; c < bLen; c++) {
    for (const s of buckets[c]) {
      const idx = flatStudents.length;
      flatStudents.push(s);
      idToIdx.set(s.id, idx);
      bucketMemberIdxs[c].push(idx);
    }
  }
  const N = flatStudents.length;
  if (N === 0) return;

  const originClasses = Array.from(new Set(allStudents.map((s) => s.currentClass)));
  const originClassToIdx = new Map<number, number>();
  originClasses.forEach((oc, idx) => originClassToIdx.set(oc, idx));

  const ogKeys = Array.from(
    new Set(allStudents.map((s) => `${s.currentClass}_${s.gender}`)),
  );
  const ogKeyToIdx = new Map<string, number>();
  ogKeys.forEach((k, idx) => ogKeyToIdx.set(k, idx));

  const oLen = originClasses.length;
  const ogLen = ogKeys.length;

  const sOriginIdx = new Int32Array(N);
  const sOgIdx = new Int32Array(N);
  const sGenderIdx = new Uint8Array(N);
  const sAcademicIdx = new Int8Array(N);
  const sOutOfQuota = new Uint8Array(N);
  const sSolo = new Uint8Array(N);
  const sNameKey: string[] = new Array(N);

  for (let i = 0; i < N; i++) {
    const s = flatStudents[i];
    sOriginIdx[i] = originClassToIdx.get(s.currentClass) ?? 0;
    sOgIdx[i] = ogKeyToIdx.get(`${s.currentClass}_${s.gender}`) ?? 0;
    sGenderIdx[i] = s.gender === '남' ? 0 : 1;
    sAcademicIdx[i] =
      useAcademicLevel && s.academicLevel === '상'
        ? 0
        : useAcademicLevel && s.academicLevel === '중'
          ? 1
          : useAcademicLevel && s.academicLevel === '하'
            ? 2
            : -1;
    sOutOfQuota[i] = s.isOutOfQuota ? 1 : 0;
    sSolo[i] = (togetherPartnersByStudentId[s.id]?.length ?? 0) === 0 ? 1 : 0;
    sNameKey[i] = s.name.trim();
  }

  // Precompute pairwise hard conflicts (separation + implicit twins) and similar-name penalties once
  const hardPairSets: Set<number>[] = Array.from({ length: N }, () => new Set<number>());
  const simPairMaps: Map<number, number>[] = Array.from(
    { length: N },
    () => new Map<number, number>(),
  );
  const partnerIdxSets: Set<number>[] = Array.from({ length: N }, (_, i) => {
    const set = new Set<number>();
    for (const p of togetherPartnersByStudentId[flatStudents[i].id] ?? []) {
      const pIdx = idToIdx.get(p.id);
      if (pIdx !== undefined) set.add(pIdx);
    }
    return set;
  });

  for (let i = 0; i < N; i++) {
    const a = flatStudents[i];
    const aTrim = a.name.trim();
    const aIsTwin = a.considerations.includes('쌍둥이');
    const aFirst = aTrim.charAt(0);
    for (let j = i + 1; j < N; j++) {
      const b = flatStudents[j];
      let hard =
        a.separationTargets.some((t) => matchesSeparationTarget(b, t, allStudents)) ||
        b.separationTargets.some((t) => matchesSeparationTarget(a, t, allStudents));

      if (!hard && aIsTwin && b.considerations.includes('쌍둥이') && !partnerIdxSets[i].has(j)) {
        const bTrim = b.name.trim();
        const sameSurname = aFirst !== '' && aFirst === bTrim.charAt(0);
        const mentionsEachOther =
          Boolean(a.cohabitingStudent && bTrim && a.cohabitingStudent.includes(bTrim)) ||
          Boolean(b.cohabitingStudent && aTrim && b.cohabitingStudent.includes(aTrim));
        if (sameSurname || mentionsEachOther) {
          hard = true;
        }
      }
      if (hard) {
        hardPairSets[i].add(j);
        hardPairSets[j].add(i);
      }

      if (!partnerIdxSets[i].has(j)) {
        const sim = compareKoreanNameSimilarity(a.name, b.name);
        if (sim) {
          const w = sim.level === 'exact' ? 300 : 60;
          simPairMaps[i].set(j, w);
          simPairMaps[j].set(i, w);
        }
      }
    }
  }

  // Per-bucket counts
  const ogCounts = Array.from({ length: ogLen }, () => new Array<number>(bLen).fill(0));
  const oCounts = Array.from({ length: oLen }, () => new Array<number>(bLen).fill(0));
  const gCounts = [new Array<number>(bLen).fill(0), new Array<number>(bLen).fill(0)];
  const acCounts = [
    new Array<number>(bLen).fill(0),
    new Array<number>(bLen).fill(0),
    new Array<number>(bLen).fill(0),
  ];
  const qCounts = new Array<number>(bLen).fill(0);

  for (let c = 0; c < bLen; c++) {
    for (const sIdx of bucketMemberIdxs[c]) {
      ogCounts[sOgIdx[sIdx]][c]++;
      oCounts[sOriginIdx[sIdx]][c]++;
      gCounts[sGenderIdx[sIdx]][c]++;
      if (sAcademicIdx[sIdx] >= 0) acCounts[sAcademicIdx[sIdx]][c]++;
      if (!sOutOfQuota[sIdx]) qCounts[c]++;
    }
  }

  const linkHardExcluding = (studentIdx: number, bucketIdx: number, excludeIdx: number): number => {
    const members = bucketMemberIdxs[bucketIdx];
    const hSet = hardPairSets[studentIdx];
    const nameKey = sNameKey[studentIdx];
    let links = 0;
    let sameNamePresent = 0;
    for (let k = 0; k < members.length; k++) {
      const mIdx = members[k];
      if (mIdx === studentIdx || mIdx === excludeIdx) continue;
      if (hSet.has(mIdx)) links++;
      if (nameKey !== '' && sNameKey[mIdx] === nameKey) sameNamePresent = 1;
    }
    return links + sameNamePresent;
  };

  const linkSimExcluding = (studentIdx: number, bucketIdx: number, excludeIdx: number): number => {
    const sMap = simPairMaps[studentIdx];
    if (sMap.size === 0) return 0;
    const members = bucketMemberIdxs[bucketIdx];
    let sum = 0;
    for (let k = 0; k < members.length; k++) {
      const mIdx = members[k];
      if (mIdx === studentIdx || mIdx === excludeIdx) continue;
      sum += sMap.get(mIdx) ?? 0;
    }
    return sum;
  };

  const MAX_ITERATIONS = 90;
  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    const ogStats = ogCounts.map(buildDimStats);
    const oStats = oCounts.map(buildDimStats);
    const gStats = gCounts.map(buildDimStats);
    const acStats = useAcademicLevel ? acCounts.map(buildDimStats) : null;
    const qStats = buildDimStats(qCounts);

    let hasImbalanceOverOne = qStats.max - qStats.min > 1;
    if (!hasImbalanceOverOne) {
      for (let i = 0; i < ogLen; i++) {
        if (ogStats[i].max - ogStats[i].min > 1) {
          hasImbalanceOverOne = true;
          break;
        }
      }
    }
    if (!hasImbalanceOverOne) {
      for (let i = 0; i < oLen; i++) {
        if (oStats[i].max - oStats[i].min > 1) {
          hasImbalanceOverOne = true;
          break;
        }
      }
    }
    if (!hasImbalanceOverOne) {
      for (let i = 0; i < 2; i++) {
        if (gStats[i].max - gStats[i].min > 1) {
          hasImbalanceOverOne = true;
          break;
        }
      }
    }
    if (!hasImbalanceOverOne && acStats) {
      for (let i = 0; i < 3; i++) {
        if (acStats[i].max - acStats[i].min > 1) {
          hasImbalanceOverOne = true;
          break;
        }
      }
    }
    if (!hasImbalanceOverOne) break;

    let bestTotalDelta = 0;
    let bestAction:
      | { type: 'move'; src: number; dst: number; srcPos: number }
      | { type: 'swap'; src: number; dst: number; srcPos: number; dstPos: number }
      | null = null;

    const evalMoveBalanceDelta = (
      src: number,
      dst: number,
      og: number,
      o: number,
      g: number,
      ac: number,
      isInQ: boolean,
    ): number => {
      let d = 0;
      // og
      const ogV1 = ogCounts[og][src];
      const ogV2 = ogCounts[og][dst];
      const ogSt = ogStats[og];
      const ogNewSpread = computeSpreadAfterDelta(ogV1, ogV2, ogSt.min, ogSt.max, ogSt.cntMin, ogSt.cntMax);
      d += (Math.max(0, ogNewSpread - 1) - Math.max(0, ogSt.max - ogSt.min - 1)) * 1_000_000;
      d += 2 * (ogV2 - ogV1 + 1) * 500;

      // origin
      const oV1 = oCounts[o][src];
      const oV2 = oCounts[o][dst];
      const oSt = oStats[o];
      const oNewSpread = computeSpreadAfterDelta(oV1, oV2, oSt.min, oSt.max, oSt.cntMin, oSt.cntMax);
      d += (Math.max(0, oNewSpread - 1) - Math.max(0, oSt.max - oSt.min - 1)) * 100_000;
      d += 2 * (oV2 - oV1 + 1) * 350;

      // gender
      const gV1 = gCounts[g][src];
      const gV2 = gCounts[g][dst];
      const gSt = gStats[g];
      const gNewSpread = computeSpreadAfterDelta(gV1, gV2, gSt.min, gSt.max, gSt.cntMin, gSt.cntMax);
      d += (Math.max(0, gNewSpread - 1) - Math.max(0, gSt.max - gSt.min - 1)) * 50_000;
      d += 2 * (gV2 - gV1 + 1) * 250;

      // academicLevel (5th dimension, unset -1 ignored)
      if (acStats && ac >= 0) {
        const acV1 = acCounts[ac][src];
        const acV2 = acCounts[ac][dst];
        const acSt = acStats[ac];
        const acNewSpread = computeSpreadAfterDelta(acV1, acV2, acSt.min, acSt.max, acSt.cntMin, acSt.cntMax);
        d += (Math.max(0, acNewSpread - 1) - Math.max(0, acSt.max - acSt.min - 1)) * 35_000;
        d += 2 * (acV2 - acV1 + 1) * 200;
      }

      // inQuota
      if (isInQ) {
        const qV1 = qCounts[src];
        const qV2 = qCounts[dst];
        const qNewSpread = computeSpreadAfterDelta(qV1, qV2, qStats.min, qStats.max, qStats.cntMin, qStats.cntMax);
        d += (Math.max(0, qNewSpread - 1) - Math.max(0, qStats.max - qStats.min - 1)) * 50_000;
        d += 2 * (qV2 - qV1 + 1) * 250;
      }
      return d;
    };

    const evalSwapBalanceDelta = (
      src: number,
      dst: number,
      ogA: number,
      oA: number,
      gA: number,
      acA: number,
      inQA: boolean,
      ogB: number,
      oB: number,
      gB: number,
      acB: number,
      inQB: boolean,
    ): number => {
      let d = 0;
      if (ogA !== ogB) {
        // ogA: src -> dst, ogB: dst -> src
        const a1 = ogCounts[ogA][src];
        const a2 = ogCounts[ogA][dst];
        const stA = ogStats[ogA];
        const spA = computeSpreadAfterDelta(a1, a2, stA.min, stA.max, stA.cntMin, stA.cntMax);
        d += (Math.max(0, spA - 1) - Math.max(0, stA.max - stA.min - 1)) * 1_000_000;
        d += 2 * (a2 - a1 + 1) * 500;

        const b1 = ogCounts[ogB][dst];
        const b2 = ogCounts[ogB][src];
        const stB = ogStats[ogB];
        const spB = computeSpreadAfterDelta(b1, b2, stB.min, stB.max, stB.cntMin, stB.cntMax);
        d += (Math.max(0, spB - 1) - Math.max(0, stB.max - stB.min - 1)) * 1_000_000;
        d += 2 * (b2 - b1 + 1) * 500;
      }

      if (oA !== oB) {
        const a1 = oCounts[oA][src];
        const a2 = oCounts[oA][dst];
        const stA = oStats[oA];
        const spA = computeSpreadAfterDelta(a1, a2, stA.min, stA.max, stA.cntMin, stA.cntMax);
        d += (Math.max(0, spA - 1) - Math.max(0, stA.max - stA.min - 1)) * 100_000;
        d += 2 * (a2 - a1 + 1) * 350;

        const b1 = oCounts[oB][dst];
        const b2 = oCounts[oB][src];
        const stB = oStats[oB];
        const spB = computeSpreadAfterDelta(b1, b2, stB.min, stB.max, stB.cntMin, stB.cntMax);
        d += (Math.max(0, spB - 1) - Math.max(0, stB.max - stB.min - 1)) * 100_000;
        d += 2 * (b2 - b1 + 1) * 350;
      }

      if (gA !== gB) {
        const a1 = gCounts[gA][src];
        const a2 = gCounts[gA][dst];
        const stA = gStats[gA];
        const spA = computeSpreadAfterDelta(a1, a2, stA.min, stA.max, stA.cntMin, stA.cntMax);
        d += (Math.max(0, spA - 1) - Math.max(0, stA.max - stA.min - 1)) * 50_000;
        d += 2 * (a2 - a1 + 1) * 250;

        const b1 = gCounts[gB][dst];
        const b2 = gCounts[gB][src];
        const stB = gStats[gB];
        const spB = computeSpreadAfterDelta(b1, b2, stB.min, stB.max, stB.cntMin, stB.cntMax);
        d += (Math.max(0, spB - 1) - Math.max(0, stB.max - stB.min - 1)) * 50_000;
        d += 2 * (b2 - b1 + 1) * 250;
      }

      if (acStats && acA !== acB) {
        if (acA >= 0) {
          const a1 = acCounts[acA][src];
          const a2 = acCounts[acA][dst];
          const stA = acStats[acA];
          const spA = computeSpreadAfterDelta(a1, a2, stA.min, stA.max, stA.cntMin, stA.cntMax);
          d += (Math.max(0, spA - 1) - Math.max(0, stA.max - stA.min - 1)) * 35_000;
          d += 2 * (a2 - a1 + 1) * 200;
        }
        if (acB >= 0) {
          const b1 = acCounts[acB][dst];
          const b2 = acCounts[acB][src];
          const stB = acStats[acB];
          const spB = computeSpreadAfterDelta(b1, b2, stB.min, stB.max, stB.cntMin, stB.cntMax);
          d += (Math.max(0, spB - 1) - Math.max(0, stB.max - stB.min - 1)) * 35_000;
          d += 2 * (b2 - b1 + 1) * 200;
        }
      }

      if (inQA !== inQB) {
        const q1 = inQA ? qCounts[src] : qCounts[dst];
        const q2 = inQA ? qCounts[dst] : qCounts[src];
        const qSp = computeSpreadAfterDelta(q1, q2, qStats.min, qStats.max, qStats.cntMin, qStats.cntMax);
        d += (Math.max(0, qSp - 1) - Math.max(0, qStats.max - qStats.min - 1)) * 50_000;
        d += 2 * (q2 - q1 + 1) * 250;
      }
      return d;
    };

    const bucketOrder = shuffledIndices(bLen);
    for (const src of bucketOrder) {
      const srcMembers = bucketMemberIdxs[src];
      const srcOrder = shuffledIndices(srcMembers.length);

      for (const dst of bucketOrder) {
        if (src === dst) continue;
        const dstMembers = bucketMemberIdxs[dst];
        const dstOrder = shuffledIndices(dstMembers.length);

        // 1-student moves: src -> dst
        for (const srcPos of srcOrder) {
          const idxA = srcMembers[srcPos];
          if (!sSolo[idxA]) continue;

          const inQA = !sOutOfQuota[idxA];
          const balDelta = evalMoveBalanceDelta(
            src,
            dst,
            sOgIdx[idxA],
            sOriginIdx[idxA],
            sGenderIdx[idxA],
            sAcademicIdx[idxA],
            inQA,
          );
          if (balDelta > 0 || balDelta > bestTotalDelta + 4000) continue;

          const qOverDelta =
            inQA
              ? Math.max(0, qCounts[src] - 1 - maxStudentsPerClass) +
                Math.max(0, qCounts[dst] + 1 - maxStudentsPerClass) -
                (Math.max(0, qCounts[src] - maxStudentsPerClass) +
                  Math.max(0, qCounts[dst] - maxStudentsPerClass))
              : 0;
          const hardDelta =
            linkHardExcluding(idxA, dst, -1) -
            linkHardExcluding(idxA, src, -1) +
            qOverDelta;
          if (hardDelta > 0) continue;

          const simDelta =
            linkSimExcluding(idxA, dst, -1) - linkSimExcluding(idxA, src, -1);
          const totalDelta = balDelta + simDelta;
          if (totalDelta < bestTotalDelta) {
            bestTotalDelta = totalDelta;
            bestAction = { type: 'move', src, dst, srcPos };
          }
        }

        // 1:1 swaps: src <-> dst
        for (const srcPos of srcOrder) {
          const idxA = srcMembers[srcPos];
          if (!sSolo[idxA]) continue;
          const ogA = sOgIdx[idxA];
          const oA = sOriginIdx[idxA];
          const gA = sGenderIdx[idxA];
          const acA = sAcademicIdx[idxA];
          const inQA = !sOutOfQuota[idxA];

          for (const dstPos of dstOrder) {
            const idxB = dstMembers[dstPos];
            if (!sSolo[idxB]) continue;
            const ogB = sOgIdx[idxB];
            const oB = sOriginIdx[idxB];
            const gB = sGenderIdx[idxB];
            const acB = sAcademicIdx[idxB];
            const inQB = !sOutOfQuota[idxB];
            if (ogA === ogB && inQA === inQB && (!useAcademicLevel || acA === acB)) continue;

            const balDelta = evalSwapBalanceDelta(
              src,
              dst,
              ogA,
              oA,
              gA,
              acA,
              inQA,
              ogB,
              oB,
              gB,
              acB,
              inQB,
            );
            if (balDelta > 0 || balDelta > bestTotalDelta + 4000) continue;

            const qDeltaA = (inQB ? 1 : 0) - (inQA ? 1 : 0);
            const qOverDelta =
              qDeltaA !== 0
                ? Math.max(0, qCounts[src] + qDeltaA - maxStudentsPerClass) +
                  Math.max(0, qCounts[dst] - qDeltaA - maxStudentsPerClass) -
                  (Math.max(0, qCounts[src] - maxStudentsPerClass) +
                    Math.max(0, qCounts[dst] - maxStudentsPerClass))
                : 0;
            const hardDelta =
              linkHardExcluding(idxB, src, idxA) -
              linkHardExcluding(idxA, src, -1) +
              (linkHardExcluding(idxA, dst, idxB) -
                linkHardExcluding(idxB, dst, -1)) +
              qOverDelta;
            if (hardDelta > 0) continue;

            const simDelta =
              linkSimExcluding(idxB, src, idxA) -
              linkSimExcluding(idxA, src, -1) +
              (linkSimExcluding(idxA, dst, idxB) -
                linkSimExcluding(idxB, dst, -1));
            const totalDelta = balDelta + simDelta;
            if (totalDelta < bestTotalDelta) {
              bestTotalDelta = totalDelta;
              bestAction = { type: 'swap', src, dst, srcPos, dstPos };
            }
          }
        }
      }
    }

    if (!bestAction) break;

    if (bestAction.type === 'move') {
      const [movedIdx] = bucketMemberIdxs[bestAction.src].splice(bestAction.srcPos, 1);
      bucketMemberIdxs[bestAction.dst].push(movedIdx);
      const [movedStu] = buckets[bestAction.src].splice(bestAction.srcPos, 1);
      movedStu.assignedClass = bestAction.dst + 1;
      buckets[bestAction.dst].push(movedStu);

      ogCounts[sOgIdx[movedIdx]][bestAction.src]--;
      ogCounts[sOgIdx[movedIdx]][bestAction.dst]++;
      oCounts[sOriginIdx[movedIdx]][bestAction.src]--;
      oCounts[sOriginIdx[movedIdx]][bestAction.dst]++;
      gCounts[sGenderIdx[movedIdx]][bestAction.src]--;
      gCounts[sGenderIdx[movedIdx]][bestAction.dst]++;
      if (sAcademicIdx[movedIdx] >= 0) {
        acCounts[sAcademicIdx[movedIdx]][bestAction.src]--;
        acCounts[sAcademicIdx[movedIdx]][bestAction.dst]++;
      }
      if (!sOutOfQuota[movedIdx]) {
        qCounts[bestAction.src]--;
        qCounts[bestAction.dst]++;
      }
    } else {
      const idxA = bucketMemberIdxs[bestAction.src][bestAction.srcPos];
      const idxB = bucketMemberIdxs[bestAction.dst][bestAction.dstPos];
      bucketMemberIdxs[bestAction.src][bestAction.srcPos] = idxB;
      bucketMemberIdxs[bestAction.dst][bestAction.dstPos] = idxA;

      const stuA = buckets[bestAction.src][bestAction.srcPos];
      const stuB = buckets[bestAction.dst][bestAction.dstPos];
      stuA.assignedClass = bestAction.dst + 1;
      stuB.assignedClass = bestAction.src + 1;
      buckets[bestAction.src][bestAction.srcPos] = stuB;
      buckets[bestAction.dst][bestAction.dstPos] = stuA;

      ogCounts[sOgIdx[idxA]][bestAction.src]--;
      ogCounts[sOgIdx[idxA]][bestAction.dst]++;
      ogCounts[sOgIdx[idxB]][bestAction.dst]--;
      ogCounts[sOgIdx[idxB]][bestAction.src]++;

      oCounts[sOriginIdx[idxA]][bestAction.src]--;
      oCounts[sOriginIdx[idxA]][bestAction.dst]++;
      oCounts[sOriginIdx[idxB]][bestAction.dst]--;
      oCounts[sOriginIdx[idxB]][bestAction.src]++;

      gCounts[sGenderIdx[idxA]][bestAction.src]--;
      gCounts[sGenderIdx[idxA]][bestAction.dst]++;
      gCounts[sGenderIdx[idxB]][bestAction.dst]--;
      gCounts[sGenderIdx[idxB]][bestAction.src]++;

      if (sAcademicIdx[idxA] >= 0) {
        acCounts[sAcademicIdx[idxA]][bestAction.src]--;
        acCounts[sAcademicIdx[idxA]][bestAction.dst]++;
      }
      if (sAcademicIdx[idxB] >= 0) {
        acCounts[sAcademicIdx[idxB]][bestAction.dst]--;
        acCounts[sAcademicIdx[idxB]][bestAction.src]++;
      }

      if (!sOutOfQuota[idxA]) {
        qCounts[bestAction.src]--;
        qCounts[bestAction.dst]++;
      }
      if (!sOutOfQuota[idxB]) {
        qCounts[bestAction.dst]--;
        qCounts[bestAction.src]++;
      }
    }
  }
}

/**
 * Automatic Balanced Class Assignment Algorithm
 * Balances:
 * 1. Total headcount & max quota
 * 2. Male/Female ratio per class & per origin class (양식 3 교차 집계표 균등)
 * 3. Zero same-class homonyms & Korean phonetic similar-name dispersion
 * 4. Zero same-class separation/twin targets
 * 5. Always assigns connected 함께배정 groups into the same class
 * 6. Even distribution of consideration tags (특수학급, 다문화, 기초학습부진, 생활지도 등), original classes, and optional 학업수준(상/중/하)
 */
export function autoAssignClasses(
  sheets: ClassSheet[],
  nextClassCount: number,
  maxStudentsPerClass: number,
  options?: { useAcademicLevel?: boolean },
): ClassSheet[] {
  const useAcademicLevel = Boolean(options?.useAcademicLevel);
  const cloned: ClassSheet[] = sheets.map((sheet) => ({
    ...sheet,
    students: sheet.students.map((s) => ({
      ...s,
      currentClass: sheet.classNumber,
      assignedClass: 0,
    })),
  }));

  const allStudents: StudentRecord[] = cloned.flatMap((sh) => sh.students);

  const nameCounts: Record<string, number> = {};
  const homonymNames = new Set<string>();
  allStudents.forEach((student) => {
    const clean = student.name.trim();
    nameCounts[clean] = (nameCounts[clean] || 0) + 1;
    if (nameCounts[clean] > 1) homonymNames.add(clean);
  });

  const balanceTargets = buildBalanceTargets(allStudents, nextClassCount);
  const exactSimilarIds = buildExactSimilarIdSet(allStudents);
  const { components: rawUnits, togetherPartnersByStudentId } = buildTogetherComponents(
    allStudents,
    homonymNames,
  );

  const units = sortUnitsWithRandomTieBreak(
    rawUnits,
    nameCounts,
    exactSimilarIds,
    useAcademicLevel,
  );
  const buckets: StudentRecord[][] = Array.from({ length: nextClassCount }, () => []);

  for (let unitIdx = 0; unitIdx < units.length; unitIdx++) {
    const unit = units[unitIdx];
    const chosenClassIdx = pickBalancedTargetClass(
      unit,
      buckets,
      nextClassCount,
      maxStudentsPerClass,
      balanceTargets,
      togetherPartnersByStudentId,
      allStudents,
      unitIdx,
      useAcademicLevel,
    );

    for (const student of unit) {
      student.assignedClass = chosenClassIdx + 1;
      buckets[chosenClassIdx].push(student);
    }
  }

  rebalanceBuckets(
    buckets,
    maxStudentsPerClass,
    togetherPartnersByStudentId,
    allStudents,
    useAcademicLevel,
  );

  return cloned;
}

/**
 * Auto-assigns students from a single existing class (`targetClassNumber`)
 * while preserving all other classes' existing assignments and (optionally)
 * already-assigned students inside `targetClassNumber`.
 */
export function autoAssignSingleClass(
  sheets: ClassSheet[],
  targetClassNumber: number,
  nextClassCount: number,
  maxStudentsPerClass: number,
  options?: { onlyUnassigned?: boolean; useAcademicLevel?: boolean },
): ClassSheet[] {
  const onlyUnassigned = options?.onlyUnassigned ?? true;
  const useAcademicLevel = Boolean(options?.useAcademicLevel);

  const cloned: ClassSheet[] = sheets.map((sheet) => ({
    ...sheet,
    students: sheet.students.map((s) => ({
      ...s,
      currentClass: sheet.classNumber,
      assignedClass:
        !onlyUnassigned && sheet.classNumber === targetClassNumber
          ? 0
          : s.assignedClass >= 1 && s.assignedClass <= nextClassCount
            ? s.assignedClass
            : 0,
    })),
  }));

  const allStudents: StudentRecord[] = cloned.flatMap((sh) => sh.students);

  const nameCounts: Record<string, number> = {};
  const homonymNames = new Set<string>();
  allStudents.forEach((student) => {
    const clean = student.name.trim();
    nameCounts[clean] = (nameCounts[clean] || 0) + 1;
    if (nameCounts[clean] > 1) homonymNames.add(clean);
  });

  const balanceTargets = buildBalanceTargets(allStudents, nextClassCount);
  const exactSimilarIds = buildExactSimilarIdSet(allStudents);
  const buckets: StudentRecord[][] = Array.from({ length: nextClassCount }, () => []);
  for (const s of allStudents) {
    if (s.assignedClass >= 1 && s.assignedClass <= nextClassCount) {
      buckets[s.assignedClass - 1].push(s);
    }
  }

  const { components, togetherPartnersByStudentId } = buildTogetherComponents(
    allStudents,
    homonymNames,
  );

  // Only process units that have at least one unassigned student in targetClassNumber
  const rawUnitsToAssign: StudentRecord[][] = [];
  for (const comp of components) {
    const hasTargetUnassigned = comp.some(
      (s) =>
        s.currentClass === targetClassNumber &&
        (s.assignedClass < 1 || s.assignedClass > nextClassCount),
    );
    if (!hasTargetUnassigned) continue;

    const lockedMembers = comp.filter(
      (s) => s.assignedClass >= 1 && s.assignedClass <= nextClassCount,
    );
    const unassignedMembers = comp.filter(
      (s) => s.assignedClass < 1 || s.assignedClass > nextClassCount,
    );

    if (lockedMembers.length > 0) {
      // Follow an already-assigned together partner's class
      const targetAssigned = lockedMembers[0].assignedClass;
      for (const member of unassignedMembers) {
        member.assignedClass = targetAssigned;
        buckets[targetAssigned - 1].push(member);
      }
    } else if (unassignedMembers.length > 0) {
      rawUnitsToAssign.push(unassignedMembers);
    }
  }

  const unitsToAssign = sortUnitsWithRandomTieBreak(
    rawUnitsToAssign,
    nameCounts,
    exactSimilarIds,
    useAcademicLevel,
  );

  for (let unitIdx = 0; unitIdx < unitsToAssign.length; unitIdx++) {
    const unit = unitsToAssign[unitIdx];
    const chosenClassIdx = pickBalancedTargetClass(
      unit,
      buckets,
      nextClassCount,
      maxStudentsPerClass,
      balanceTargets,
      togetherPartnersByStudentId,
      allStudents,
      unitIdx,
      useAcademicLevel,
    );

    for (const student of unit) {
      student.assignedClass = chosenClassIdx + 1;
      buckets[chosenClassIdx].push(student);
    }
  }

  return cloned;
}

/**
 * Generates realistic Korean elementary school sample data
 * including intentional homonyms, twins, special ed, and separation requests.
 */
export function generateSampleGradeSheets(
  roomId: string,
  classCount: number,
  homeroomTeachers: string[],
  userUid: string,
  userName: string,
  useAcademicLevel = false,
): ClassSheet[] {
  const boyNames = [
    '김서준', '이도윤', '박시우', '최하준', '정주원', '강지호', '조유준', '윤은우', '장민준', '임선우',
    '한지후', '오시현', '서예준', '신건우', '권우진', '황도현', '안현우', '송지환', '전승우', '홍준서',
    '유재윤', '고태양', '문정우', '양서진', '손민재', '배율', '백이준', '허준우', '남시윤', '심하율',
    '노지안', '하준혁', '곽도하', '성우빈', '차은우', '주연우', '우태민', '구지성', '라민호', '민서호',
  ];

  const girlNames = [
    '김서윤', '이하윤', '박지우', '최서연', '정하은', '강지아', '조수아', '윤지유', '장채원', '임소율',
    '한지민', '오예린', '서유나', '신다은', '권채은', '황예원', '안시은', '송서아', '전아린', '홍지안',
    '유하린', '고민서', '문소윤', '양예서', '손윤서', '배수빈', '백나연', '허가은', '남다인', '심채린',
    '노유진', '하서현', '곽보민', '성지율', '차유림', '주하영', '우소희', '구다연', '라예지', '민아윤',
  ];

  const apartments = [
    { apt: '푸른마을 포스코더샵', detail: '102동 804호' },
    { apt: '중앙대로 현대아파트', detail: '105동 1203호' },
    { apt: '한빛 센트럴파크', detail: '205동 1102호' },
    { apt: '햇살 휴먼시아', detail: '301동 405호' },
    { apt: '새봄 아이파크', detail: '108동 1503호' },
    { apt: '미소마을 제일풍경채', detail: '403동 701호' },
    { apt: '에코파크 데시앙', detail: '502동 1201호' },
    { apt: '행복로 14길', detail: '22번지 201호' },
  ];

  const fatherFirstNames = ['민수', '영철', '성훈', '지훈', '현우', '재현', '동현', '승호', '태훈', '준영'];
  const motherFirstNames = ['지영', '수진', '은정', '미영', '현정', '서영', '혜진', '유진', '선영', '소연'];
  // 25% 상 (5), 50% 중 (9), 25% 하 (4) per 18-student class
  const sampleAcademicCycle: AcademicLevel[] = [
    '상', '중', '중', '하', '상', '중', '중', '상', '하', '하',
    '중', '중', '상', '중', '중', '상', '중', '하',
  ];

  const sheets: ClassSheet[] = [];
  let boyIdx = 0;
  let girlIdx = 0;
  const studentsPerClass = 18;

  for (let c = 1; c <= classCount; c++) {
    const students: StudentRecord[] = [];
    for (let num = 1; num <= studentsPerClass; num++) {
      const isBoy = num % 2 === 1;
      let name = isBoy
        ? boyNames[boyIdx++ % boyNames.length]
        : girlNames[girlIdx++ % girlNames.length];

      // Create realistic homonyms & twins for testing the engine
      const considerations: string[] = [];
      const separationTargets: string[] = [];
      const togetherTargets: string[] = [];
      let note = '';
      let cohabitingStudent = '';
      let isTransferredOut = false;
      let isOutOfQuota = false;

      if (c === 1 && num === 1) {
        name = '김서준';
        considerations.push('교우관계');
        separationTargets.push('이도윤');
        note = '이도윤 학생과 분리 배정 희망';
      } else if (c === 3 && num === 1) {
        name = '김서준';
        note = '1반 동명이인 확인 필요';
      } else if (c === 1 && num === 2) {
        name = '박지우';
        cohabitingStudent = '2반 박지호(쌍둥이)';
        considerations.push('쌍둥이');
        separationTargets.push('박지호');
        note = '쌍둥이(2반 박지호) 분리 희망';
      } else if (c === 2 && num === 1) {
        name = '박지호';
        cohabitingStudent = '1반 박지우(쌍둥이)';
        considerations.push('쌍둥이');
        separationTargets.push('박지우');
        note = '쌍둥이(1반 박지우) 분리 희망';
      } else if (c === 2 && num === 3) {
        name = '이도윤';
        considerations.push('교우관계', '생활지도');
        separationTargets.push('김서준');
        note = '교우 갈등 이력, 1반 김서준과 분리';
      } else if (c === 1 && num === 6) {
        name = '강다은';
        considerations.push('교우관계');
        togetherTargets.push('2-6 오서연');
        note = '등하교 동행으로 2반 오서연과 함께배정 희망';
      } else if (c === 2 && num === 6) {
        name = '오서연';
        considerations.push('교우관계');
        togetherTargets.push('1-6 강다은');
        note = '등하교 동행으로 1반 강다은과 함께배정 희망';
      } else if (num === 4) {
        considerations.push('특수학급');
        note = '도움반 주 4시간 이용';
      } else if (num === 7 && c % 2 === 1) {
        considerations.push('다문화');
        note = '한국어 소통 원활';
      } else if (num === 10) {
        considerations.push('기초학습부진');
        note = '기초학력 보충지도 대상';
      } else if (num === 13 && c === 2) {
        considerations.push('기초소득');
      } else if (num === 15 && c === 1) {
        considerations.push('학부모');
        cohabitingStudent = '3학년 동생';
        note = '학부모 상담 이력 참고';
      } else if (num === 17 && c === classCount) {
        considerations.push('정원외관리');
        isOutOfQuota = true;
        note = '장기 해외 체류 예정 정원외 관리';
      } else if (num === 18 && c === 1) {
        considerations.push('전출예정');
        isTransferredOut = true;
        note = '2월 중 타시도 전출 예정';
      } else if (c === 3 && num === 5) {
        name = '차은우';
        considerations.push('인성');
        note = '학급 임원 활동 성실';
      }

      const surname = name.charAt(0) || '김';
      const guardian1 = `${surname}${fatherFirstNames[(c * 5 + num) % fatherFirstNames.length]}(부)`;
      const guardian2 = `${motherFirstNames[(c * 3 + num) % motherFirstNames.length]}(모)`;
      const phone1Mid = String(2100 + c * 731 + num * 17).slice(0, 4);
      const phone1End = String(1000 + c * 419 + num * 53).slice(0, 4);
      const phone2Mid = String(3200 + c * 521 + num * 29).slice(0, 4);
      const phone2End = String(1100 + c * 313 + num * 67).slice(0, 4);
      const addrObj = apartments[(c * 3 + num) % apartments.length];
      const guardian1Phone = `010-${phone1Mid}-${phone1End}`;
      const guardian2Phone = `010-${phone2Mid}-${phone2End}`;
      const academicLevel: AcademicLevel = useAcademicLevel
        ? sampleAcademicCycle[(num - 1 + (c - 1) * 5) % sampleAcademicCycle.length]
        : '';

      students.push({
        id: `sample_c${c}_n${num}`,
        studentNumber: num,
        currentClass: c,
        name,
        gender: isBoy ? '남' : '여',
        academicLevel,
        assignedClass: 0,
        addressApt: addrObj.apt,
        addressDetail: addrObj.detail,
        cohabitingStudent,
        guardian1,
        guardian1Phone,
        guardian2,
        guardian2Phone,
        considerations,
        separationTargets,
        togetherTargets,
        parentPhone: guardian1Phone,
        address: `${addrObj.apt} ${addrObj.detail}`,
        note,
        isTransferredOut,
        isOutOfQuota,
      });
    }

    sheets.push({
      roomId,
      classNumber: c,
      teacherName: homeroomTeachers[c - 1] || `${c}반 담임`,
      status: 'completed',
      students,
      updatedBy: userUid,
      updatedByName: userName,
    });
  }

  return sheets;
}
