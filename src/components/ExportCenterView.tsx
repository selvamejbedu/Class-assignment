import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns3,
  FileSpreadsheet,
  FileText,
  GripVertical,
  Layers,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  getGradeLabel,
  getGradeLeaderLabel,
  getNewClassLabel,
  isTransferStudent,
  type AssignmentPlan,
  type AssignmentPlanId,
  type ClassSheet,
  type ExportFormType,
  type GradeAnalysis,
  type GradeRoom,
  type WorkspaceTab,
} from '../types/classAssignment';
import {
  DEFAULT_EXPORT_FORM_LABELS,
  buildSubForm2Pages,
  buildSubForm3HeaderSegments,
  buildSubForm3Rows,
  buildSubForm4Blocks,
  exportFormToExcel,
  exportFormToWord,
  formatClassSummary,
  getDefaultExportColumns,
  getDocumentHeaderMeta,
  getExportCellValue,
  getNextGradeLabel,
  getNextGradeNumberLabel,
  getResolvedColumns,
  getResolvedFormLabel,
  getSpecialStudents,
  getSubForm2CellValue,
  getSubForm3CellValue,
  getSubForm4CellValue,
  getSubFormTransferFootnote,
  resolveExportFormLabels,
  type ColumnAlign,
  type CustomizableExportForm,
  type ExportColumnAlignConfig,
  type ExportColumnConfig,
  type ExportColumnDef,
  type ExportFormLabelConfig,
  type SubForm2NoteMode,
} from '../lib/exporters';
import { AssignmentPlanBar } from './AssignmentPlanBar';

interface ExportCenterViewProps {
  room: GradeRoom;
  sheets: ClassSheet[];
  analysis: GradeAnalysis;
  plans: AssignmentPlan[];
  activePlanId: AssignmentPlanId;
  activePlan: AssignmentPlan | null;
  defaultNextClassCount: number;
  defaultMaxStudentsPerClass: number;
  onSelectPlan: (planId: AssignmentPlanId) => void;
  onRequestCreatePlan: () => void;
  onRequestEditPlan: (plan: AssignmentPlan) => void;
  onRequestDeletePlan: (plan: AssignmentPlan) => void;
  onNotify: (msg: string) => void;
  onGoToTab: (tab: WorkspaceTab) => void;
}

const STORAGE_KEY_EXPORT_COLUMNS = 'sindong_export_columns_v1';
const STORAGE_KEY_EXPORT_ALIGN = 'sindong_export_column_align_v1';
const STORAGE_KEY_SUBFORM_META = 'sindong_export_subform_meta_v1';
const STORAGE_KEY_EXPORT_FORM_ORDER = 'sindong_export_form_order_v1';
const STORAGE_KEY_EXPORT_FORM_LABELS = 'sindong_export_form_labels_v1';

const DEFAULT_FORM_ORDER: ExportFormType[] = [
  'form2',
  'form3',
  'form4',
  'roster',
  'subForm2',
  'subForm3',
  'subForm4',
];

function loadSavedFormLabels(): ExportFormLabelConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_EXPORT_FORM_LABELS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: ExportFormLabelConfig = {};
    for (const id of DEFAULT_FORM_ORDER) {
      const val = parsed[id];
      if (typeof val === 'string') {
        const clean = val.replace(/\s+/g, ' ').trim().slice(0, 30);
        if (clean.length > 0 && clean !== DEFAULT_EXPORT_FORM_LABELS[id]) {
          result[id] = clean;
        }
      }
    }
    return result;
  } catch {
    return {};
  }
}

function loadSavedFormOrder(): ExportFormType[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_EXPORT_FORM_ORDER);
    if (!raw) return DEFAULT_FORM_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_FORM_ORDER;
    const valid = new Set(DEFAULT_FORM_ORDER);
    const seen = new Set<ExportFormType>();
    const result: ExportFormType[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && valid.has(item as ExportFormType) && !seen.has(item as ExportFormType)) {
        seen.add(item as ExportFormType);
        result.push(item as ExportFormType);
      }
    }
    for (const id of DEFAULT_FORM_ORDER) {
      if (!seen.has(id)) result.push(id);
    }
    return result;
  } catch {
    return DEFAULT_FORM_ORDER;
  }
}

function isCustomizableForm(form: ExportFormType): form is CustomizableExportForm {
  return (
    form === 'form2' ||
    form === 'form4' ||
    form === 'roster' ||
    form === 'subForm2' ||
    form === 'subForm3' ||
    form === 'subForm4'
  );
}

function loadSavedColumnConfig(): ExportColumnConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_EXPORT_COLUMNS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ExportColumnConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadSavedAlignConfig(): ExportColumnAlignConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_EXPORT_ALIGN);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ExportColumnAlignConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadSavedSubFormMeta(): { authorName: string; confirmerName: string } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SUBFORM_META);
    if (!raw) return { authorName: '', confirmerName: '' };
    const parsed = JSON.parse(raw) as { authorName?: string; confirmerName?: string };
    return {
      authorName: typeof parsed.authorName === 'string' ? parsed.authorName : '',
      confirmerName: typeof parsed.confirmerName === 'string' ? parsed.confirmerName : '',
    };
  } catch {
    return { authorName: '', confirmerName: '' };
  }
}

const ALIGN_LABELS: Record<ColumnAlign, string> = {
  left: '왼쪽',
  center: '가운데',
  right: '오른쪽',
};

function getTextAlignClass(align: ColumnAlign): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

export function ExportCenterView({
  room,
  sheets,
  analysis,
  plans,
  activePlanId,
  activePlan,
  defaultNextClassCount,
  defaultMaxStudentsPerClass,
  onSelectPlan,
  onRequestCreatePlan,
  onRequestEditPlan,
  onRequestDeletePlan,
  onNotify,
  onGoToTab,
}: ExportCenterViewProps) {
  const [activeForm, setActiveForm] = useState<ExportFormType>('form2');
  const [form4ClassFilter, setForm4ClassFilter] = useState<number>(0);
  const [rosterClassFilter, setRosterClassFilter] = useState<number>(0);
  const [subForm2ClassFilter, setSubForm2ClassFilter] = useState<number>(1);
  const [subForm2SearchQuery, setSubForm2SearchQuery] = useState<string>('');
  const [subForm2NoteMode, setSubForm2NoteMode] = useState<SubForm2NoteMode>('all');
  const [subFormExcludeTransferOut, setSubFormExcludeTransferOut] = useState<boolean>(false);
  const [subFormTransferInParens, setSubFormTransferInParens] = useState<boolean>(true);
  const [subForm4ShowGenderRows, setSubForm4ShowGenderRows] = useState<boolean>(true);
  const [subFormAuthorName, setSubFormAuthorName] = useState<string>(
    () => loadSavedSubFormMeta().authorName,
  );
  const [subFormConfirmerName, setSubFormConfirmerName] = useState<string>(
    () => loadSavedSubFormMeta().confirmerName,
  );
  const [subFormConfirmedClass, setSubFormConfirmedClass] = useState<string>('');
  const [customColumns, setCustomColumns] = useState<ExportColumnConfig>(loadSavedColumnConfig);
  const [customAlignments, setCustomAlignments] =
    useState<ExportColumnAlignConfig>(loadSavedAlignConfig);
  const [customFormLabels, setCustomFormLabels] =
    useState<ExportFormLabelConfig>(loadSavedFormLabels);
  const [formOrder, setFormOrder] = useState<ExportFormType[]>(loadSavedFormOrder);
  const [formSettingsOpen, setFormSettingsOpen] = useState(false);
  const [formSettingsTab, setFormSettingsTab] = useState<'rename' | 'reorder'>('rename');
  const [renameDrafts, setRenameDrafts] = useState<Record<ExportFormType, string>>(() =>
    resolveExportFormLabels(loadSavedFormLabels()),
  );
  const renameInputRefs = useRef<Partial<Record<ExportFormType, HTMLInputElement | null>>>({});
  const [moveSourceFormId, setMoveSourceFormId] = useState<ExportFormType | null>(null);
  const [draggingFormId, setDraggingFormId] = useState<ExportFormType | null>(null);
  const [dragOverFormId, setDragOverFormId] = useState<ExportFormType | null>(null);
  const [selectedColumnId, setSelectedColumnId] = useState<string | null>(null);
  const [columnEditorOpen, setColumnEditorOpen] = useState(false);
  const [exportingExcel, setExportingExcel] = useState<'single' | 'all' | null>(null);
  const [exportingWord, setExportingWord] = useState(false);

  const nextGradeLabel = getNextGradeLabel(room);
  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
  }, []);

  // Reset out-of-range class filters if room or class counts change
  useEffect(() => {
    setForm4ClassFilter((prev) => (prev > room.nextClassCount ? 0 : prev));
    setSubForm2ClassFilter((prev) => (prev > room.nextClassCount ? 1 : prev));
  }, [room.roomId, room.nextClassCount]);

  useEffect(() => {
    setRosterClassFilter((prev) => (prev > room.classCount ? 0 : prev));
  }, [room.roomId, room.classCount]);

  // Persist custom column order/visibility to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_EXPORT_COLUMNS, JSON.stringify(customColumns));
    } catch {
      // Ignore storage quota errors
    }
  }, [customColumns]);

  // Persist custom column alignments to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_EXPORT_ALIGN, JSON.stringify(customAlignments));
    } catch {
      // Ignore storage quota errors
    }
  }, [customAlignments]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY_SUBFORM_META,
        JSON.stringify({
          authorName: subFormAuthorName,
          confirmerName: subFormConfirmerName,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [subFormAuthorName, subFormConfirmerName]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY_EXPORT_FORM_ORDER, JSON.stringify(formOrder));
    } catch {
      // Ignore storage quota errors
    }
  }, [formOrder]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY_EXPORT_FORM_LABELS,
        JSON.stringify(customFormLabels),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [customFormLabels]);

  // Clear column selection when switching forms
  useEffect(() => {
    setSelectedColumnId(null);
  }, [activeForm]);

  const resolvedFormLabels = useMemo(
    () => resolveExportFormLabels(customFormLabels),
    [customFormLabels],
  );

  const orderedFormSpecs = useMemo(
    () =>
      formOrder.map((id) => ({
        id,
        label: resolvedFormLabels[id],
      })),
    [formOrder, resolvedFormLabels],
  );

  const isFormOrderModified = useMemo(
    () => formOrder.some((id, idx) => id !== DEFAULT_FORM_ORDER[idx]),
    [formOrder],
  );

  const isFormLabelsModified = useMemo(
    () =>
      DEFAULT_FORM_ORDER.some(
        (id) => resolvedFormLabels[id] !== DEFAULT_EXPORT_FORM_LABELS[id],
      ),
    [resolvedFormLabels],
  );

  const isRenameActive = formSettingsOpen && formSettingsTab === 'rename';
  const isReorderActive = formSettingsOpen && formSettingsTab === 'reorder';

  const focusRenameInput = (id: ExportFormType) => {
    window.requestAnimationFrame(() => {
      const el = renameInputRefs.current[id];
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const commitAllFormLabels = () => {
    for (const id of DEFAULT_FORM_ORDER) {
      commitSingleFormLabel(id, renameDrafts[id] ?? '');
    }
  };

  const openFormSettings = (
    tab: 'rename' | 'reorder' = formSettingsTab,
    targetId?: ExportFormType,
  ) => {
    setMoveSourceFormId(null);
    setRenameDrafts(resolveExportFormLabels(customFormLabels));
    setFormSettingsTab(tab);
    setFormSettingsOpen(true);
    if (tab === 'rename' && targetId) {
      setActiveForm(targetId);
      focusRenameInput(targetId);
    }
  };

  const switchFormSettingsTab = (nextTab: 'rename' | 'reorder') => {
    if (nextTab === formSettingsTab) return;
    if (formSettingsTab === 'rename') {
      commitAllFormLabels();
    } else {
      setRenameDrafts(resolveExportFormLabels(customFormLabels));
    }
    setMoveSourceFormId(null);
    setFormSettingsTab(nextTab);
  };

  const commitSingleFormLabel = (id: ExportFormType, rawValue: string) => {
    const clean = rawValue.replace(/\s+/g, ' ').trim().slice(0, 30);
    const finalLabel = clean || DEFAULT_EXPORT_FORM_LABELS[id];
    setRenameDrafts((prev) => ({
      ...prev,
      [id]: finalLabel,
    }));
    setCustomFormLabels((prev) => {
      const next = { ...prev };
      if (finalLabel === DEFAULT_EXPORT_FORM_LABELS[id]) {
        delete next[id];
      } else {
        next[id] = finalLabel;
      }
      return next;
    });
  };

  const handleRenameInputChange = (id: ExportFormType, rawValue: string) => {
    const bounded = rawValue.slice(0, 30);
    setRenameDrafts((prev) => ({
      ...prev,
      [id]: bounded,
    }));
    const clean = bounded.replace(/\s+/g, ' ').trim();
    if (clean.length > 0) {
      setCustomFormLabels((prev) => {
        const next = { ...prev };
        if (clean === DEFAULT_EXPORT_FORM_LABELS[id]) {
          delete next[id];
        } else {
          next[id] = clean;
        }
        return next;
      });
    }
  };

  const handleResetSingleFormLabel = (id: ExportFormType) => {
    const def = DEFAULT_EXPORT_FORM_LABELS[id];
    setRenameDrafts((prev) => ({ ...prev, [id]: def }));
    setCustomFormLabels((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleResetAllFormLabels = () => {
    setCustomFormLabels({});
    setRenameDrafts({ ...DEFAULT_EXPORT_FORM_LABELS });
    onNotify('서류 명칭을 기본값으로 복원했습니다.');
  };

  const closeFormSettings = () => {
    commitAllFormLabels();
    setMoveSourceFormId(null);
    setFormSettingsOpen(false);
  };

  const reorderFormIds = (sourceId: ExportFormType, targetId: ExportFormType) => {
    if (sourceId === targetId) return;
    setFormOrder((prev) => {
      const fromIdx = prev.indexOf(sourceId);
      const toIdx = prev.indexOf(targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = [...prev];
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, sourceId);
      return next;
    });
  };

  const handleMoveFormStep = (formId: ExportFormType, direction: -1 | 1) => {
    setFormOrder((prev) => {
      const idx = prev.indexOf(formId);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[nextIdx]] = [next[nextIdx], next[idx]];
      return next;
    });
  };

  const handleResetFormOrder = () => {
    setFormOrder(DEFAULT_FORM_ORDER);
    setMoveSourceFormId(null);
    onNotify('서류 항목 순서를 기본값으로 복원했습니다.');
  };

  const specialStudents = useMemo(() => getSpecialStudents(analysis), [analysis]);

  const defaultColumnsForActive = useMemo<ExportColumnDef[]>(() => {
    if (!isCustomizableForm(activeForm)) return [];
    return getDefaultExportColumns(activeForm, room);
  }, [activeForm, room]);

  const activeColumns = useMemo<ExportColumnDef[]>(() => {
    if (!isCustomizableForm(activeForm)) return [];
    return getResolvedColumns(activeForm, customColumns, customAlignments, room);
  }, [activeForm, customColumns, customAlignments, room]);

  const totalDefaultColCount = defaultColumnsForActive.length;

  const hiddenColumns = useMemo<ExportColumnDef[]>(() => {
    if (!isCustomizableForm(activeForm)) return [];
    const activeIds = new Set(activeColumns.map((c) => c.id));
    return defaultColumnsForActive.filter((c) => !activeIds.has(c.id));
  }, [activeForm, activeColumns, defaultColumnsForActive]);

  const isColumnsModified = useMemo(() => {
    if (!isCustomizableForm(activeForm)) return false;
    if (activeColumns.length !== defaultColumnsForActive.length) return true;
    return activeColumns.some(
      (col, idx) =>
        col.id !== defaultColumnsForActive[idx].id ||
        col.align !== defaultColumnsForActive[idx].align,
    );
  }, [activeForm, activeColumns, defaultColumnsForActive]);

  const selectedColIndex = useMemo(() => {
    if (!selectedColumnId) return -1;
    return activeColumns.findIndex((c) => c.id === selectedColumnId);
  }, [activeColumns, selectedColumnId]);

  const selectedColumnDef = selectedColIndex >= 0 ? activeColumns[selectedColIndex] : null;

  const activeColWidths = useMemo(() => {
    const totalWeight = activeColumns.reduce((sum, c) => sum + c.docxWeight, 0) || 1;
    return activeColumns.map((c) => `${((c.docxWeight / totalWeight) * 100).toFixed(2)}%`);
  }, [activeColumns]);

  const adaptiveTableSizeClass = useMemo(() => {
    const count = activeColumns.length;
    if (count >= 12) return 'text-2xs min-w-[clamp(54rem,72vw,80rem)]';
    if (count >= 8) return 'text-2xs lg:text-xs min-w-[clamp(42rem,58vw,64rem)]';
    return 'text-xs min-w-full';
  }, [activeColumns.length]);

  const updateActiveFormColumns = (nextIds: string[]) => {
    if (!isCustomizableForm(activeForm)) return;
    setCustomColumns((prev) => ({
      ...prev,
      [activeForm]: nextIds,
    }));
  };

  const handleSetColumnAlign = (colId: string, align: ColumnAlign) => {
    if (!isCustomizableForm(activeForm)) return;
    const defaultCol = defaultColumnsForActive.find((c) => c.id === colId);
    setCustomAlignments((prev) => {
      const formMap = { ...(prev[activeForm] ?? {}) };
      if (defaultCol && defaultCol.align === align) {
        delete formMap[colId];
      } else {
        formMap[colId] = align;
      }
      return {
        ...prev,
        [activeForm]: formMap,
      };
    });
  };

  const handleMoveColumn = (colId: string, direction: -1 | 1) => {
    if (!isCustomizableForm(activeForm)) return;
    const ids = activeColumns.map((c) => c.id);
    const idx = ids.indexOf(colId);
    const nextIdx = idx + direction;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
    const nextIds = [...ids];
    [nextIds[idx], nextIds[nextIdx]] = [nextIds[nextIdx], nextIds[idx]];
    updateActiveFormColumns(nextIds);
    setSelectedColumnId(colId);
  };

  const handleRemoveColumn = (colId: string) => {
    if (!isCustomizableForm(activeForm)) return;
    const ids = activeColumns.map((c) => c.id);
    if (ids.length <= 1) {
      onNotify('최소 1개 이상의 열은 남겨두어야 합니다.');
      return;
    }
    const idx = ids.indexOf(colId);
    if (idx < 0) return;
    const nextIds = ids.filter((id) => id !== colId);
    updateActiveFormColumns(nextIds);
    if (selectedColumnId === colId) {
      const nextSelected = nextIds[Math.min(idx, nextIds.length - 1)] ?? null;
      setSelectedColumnId(nextSelected);
    }
  };

  const handleRestoreColumn = (colId: string) => {
    if (!isCustomizableForm(activeForm)) return;
    const defaults = defaultColumnsForActive;
    const currentIds = activeColumns.map((c) => c.id);
    if (currentIds.includes(colId)) return;

    const defaultIdx = defaults.findIndex((c) => c.id === colId);
    let insertAt = currentIds.length;
    for (let i = defaultIdx + 1; i < defaults.length; i++) {
      const existingPos = currentIds.indexOf(defaults[i].id);
      if (existingPos >= 0) {
        insertAt = existingPos;
        break;
      }
    }
    const nextIds = [...currentIds];
    nextIds.splice(insertAt, 0, colId);
    updateActiveFormColumns(nextIds);
    setSelectedColumnId(colId);
  };

  const handleResetColumns = () => {
    if (!isCustomizableForm(activeForm)) return;
    setCustomColumns((prev) => {
      const next = { ...prev };
      delete next[activeForm];
      return next;
    });
    setCustomAlignments((prev) => {
      const next = { ...prev };
      delete next[activeForm];
      return next;
    });
    setSelectedColumnId(null);
    onNotify(
      `${getResolvedFormLabel(activeForm, customFormLabels)} 열 구성을 기본값으로 복원했습니다.`,
    );
  };

  const currentExportOptions = useMemo(
    () => ({
      form4ClassFilter,
      rosterClassFilter,
      subForm2ClassFilter,
      subForm2SearchQuery,
      subForm2NoteMode,
      subFormExcludeTransferOut,
      subFormTransferInParens,
      subForm4ShowGenderRows,
      subFormAuthorName,
      subFormConfirmerName,
      subFormConfirmedClass,
      customFormLabels,
      customColumns,
      customAlignments,
      planLabel: activePlan?.label,
    }),
    [
      form4ClassFilter,
      rosterClassFilter,
      subForm2ClassFilter,
      subForm2SearchQuery,
      subForm2NoteMode,
      subFormExcludeTransferOut,
      subFormTransferInParens,
      subForm4ShowGenderRows,
      subFormAuthorName,
      subFormConfirmerName,
      subFormConfirmedClass,
      customFormLabels,
      customColumns,
      customAlignments,
      activePlan?.label,
    ],
  );

  const headerMeta = useMemo(
    () => getDocumentHeaderMeta(activeForm, room, analysis, currentExportOptions, sheets),
    [activeForm, room, analysis, currentExportOptions, sheets],
  );

  const isPortraitForm =
    activeForm === 'subForm2' || activeForm === 'subForm3' || activeForm === 'subForm4';

  const subForm2Pages = useMemo(
    () =>
      activeForm === 'subForm2'
        ? buildSubForm2Pages(room, analysis, currentExportOptions)
        : [],
    [activeForm, room, analysis, currentExportOptions],
  );

  const subForm3Data = useMemo(
    () =>
      activeForm === 'subForm3'
        ? buildSubForm3Rows(room, analysis, subFormExcludeTransferOut)
        : null,
    [activeForm, room, analysis, subFormExcludeTransferOut],
  );

  const subForm3Segments = useMemo(
    () =>
      activeForm === 'subForm3'
        ? buildSubForm3HeaderSegments(activeColumns, room.academicYear)
        : [],
    [activeForm, activeColumns, room.academicYear],
  );

  const subForm4Blocks = useMemo(
    () =>
      activeForm === 'subForm4'
        ? buildSubForm4Blocks(room, analysis, currentExportOptions)
        : [],
    [activeForm, room, analysis, currentExportOptions],
  );

  const handleExcelDownload = async (target: ExportFormType | 'all') => {
    setExportingExcel(target === 'all' ? 'all' : 'single');
    try {
      await exportFormToExcel(
        target,
        room,
        sheets,
        analysis,
        target === 'all'
          ? {
              subFormExcludeTransferOut,
              subFormTransferInParens,
              subForm4ShowGenderRows,
              subFormAuthorName,
              subFormConfirmerName,
              subFormConfirmedClass,
              customFormLabels,
              customColumns,
              customAlignments,
              formOrder,
              planLabel: activePlan?.label,
            }
          : currentExportOptions,
      );
      onNotify(
        target === 'all'
          ? '통합 엑셀(.xlsx) 파일을 다운로드했습니다.'
          : `${getResolvedFormLabel(target, customFormLabels)} 엑셀(.xlsx) 파일을 다운로드했습니다.`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? `엑셀 출력 오류: ${err.message}` : '엑셀 출력에 실패했습니다.');
    } finally {
      setExportingExcel(null);
    }
  };

  const handleWordDownload = async () => {
    setExportingWord(true);
    try {
      await exportFormToWord(activeForm, room, sheets, analysis, currentExportOptions);
      onNotify(
        `${getResolvedFormLabel(activeForm, customFormLabels)} 워드(.docx) 문서를 다운로드했습니다.`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? `워드 출력 오류: ${err.message}` : '워드 문서 출력에 실패했습니다.');
    } finally {
      setExportingWord(false);
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const activeSpec = {
    id: activeForm,
    label: resolvedFormLabels[activeForm],
  };

  const renderInteractiveHeaderCell = (
    col: ExportColumnDef,
    opts: { key?: string; extraClass?: string } = {},
  ) => {
    const isSelected = selectedColumnId === col.id;

    return (
      <th
        key={opts.key ?? col.id}
        onClick={() => setSelectedColumnId((prev) => (prev === col.id ? null : col.id))}
        title="클릭하여 열 이동 · 정렬 · 삭제"
        className={`px-[var(--cell-px)] py-[var(--cell-py)] text-center whitespace-nowrap cursor-pointer select-none transition-colors duration-150 ${
          isSelected
            ? '!bg-[var(--color-primary-soft)] !text-[var(--color-primary-hover)] ring-2 ring-inset ring-[var(--color-primary-solid)] print:!bg-[#f3f4f6] print:!text-[#111827] print:ring-0'
            : 'hover:!bg-blue-50/70'
        } ${opts.extraClass ?? ''}`}
      >
        <span>{col.header}</span>
      </th>
    );
  };

  return (
    <div className="w-full max-w-none space-y-5">
      {/* Top Toolbar */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)]">
            출력센터
          </h1>
          <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
            {room.academicYear}학년도 {getGradeLabel(room.grade)} ·{' '}
            {activePlan
              ? activePlan.label.includes('학급')
                ? activePlan.label
                : `${activePlan.label} (${room.nextClassCount}학급)`
              : `기본안 (${room.nextClassCount}학급)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exportingExcel !== null}
            onClick={() => void handleExcelDownload(activeForm)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-50 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--color-success)]" />
            {exportingExcel === 'single' ? '생성 중...' : '엑셀(.xlsx)'}
          </button>

          <button
            type="button"
            disabled={exportingWord}
            onClick={() => void handleWordDownload()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] disabled:opacity-50 text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            {exportingWord ? '생성 중...' : '워드(.docx)'}
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)] text-xs font-medium text-[var(--color-text-primary)] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[var(--color-text-secondary)]" />
            PDF 인쇄
          </button>

          <span
            className="hidden sm:block w-px h-5 bg-[var(--color-border)] mx-0.5"
            aria-hidden="true"
          />

          <button
            type="button"
            disabled={exportingExcel !== null}
            onClick={() => void handleExcelDownload('all')}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] disabled:opacity-50 text-white text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            {exportingExcel === 'all' ? '생성 중...' : '전체 통합 엑셀'}
          </button>
        </div>
      </div>

      {/* Multi-Plan Switcher */}
      <div className="no-print">
        <AssignmentPlanBar
          compact
          plans={plans}
          activePlanId={activePlanId}
          defaultNextClassCount={defaultNextClassCount}
          defaultMaxStudentsPerClass={defaultMaxStudentsPerClass}
          onSelectPlan={onSelectPlan}
          onRequestCreate={onRequestCreatePlan}
          onRequestEdit={onRequestEditPlan}
          onRequestDelete={onRequestDeletePlan}
        />
      </div>

      {/* Compact Form Selector + Filter & Collapsible Column Editor Bar */}
      <div className="no-print bg-[var(--color-surface)] p-2.5 rounded-xl border border-[var(--color-border)] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
            {orderedFormSpecs.map((spec, idx) => {
              const selected = activeForm === spec.id;
              const isMoveSource = isReorderActive && moveSourceFormId === spec.id;
              const isMoveTarget =
                isReorderActive && moveSourceFormId !== null && moveSourceFormId !== spec.id;
              const isDragging = draggingFormId === spec.id;
              const isDragOver = dragOverFormId === spec.id && draggingFormId !== spec.id;

              return (
                <button
                  key={spec.id}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', spec.id);
                    setDraggingFormId(spec.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverFormId !== spec.id) {
                      setDragOverFormId(spec.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverFormId === spec.id) {
                      setDragOverFormId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const rawSrc = draggingFormId ?? e.dataTransfer.getData('text/plain');
                    const src = rawSrc as ExportFormType;
                    if (src && DEFAULT_FORM_ORDER.includes(src)) {
                      reorderFormIds(src, spec.id);
                    }
                    setDraggingFormId(null);
                    setDragOverFormId(null);
                  }}
                  onDragEnd={() => {
                    setDraggingFormId(null);
                    setDragOverFormId(null);
                  }}
                  onClick={() => {
                    if (isReorderActive) {
                      if (moveSourceFormId === null) {
                        setMoveSourceFormId(spec.id);
                      } else if (moveSourceFormId === spec.id) {
                        setMoveSourceFormId(null);
                      } else {
                        reorderFormIds(moveSourceFormId, spec.id);
                        setMoveSourceFormId(null);
                      }
                      return;
                    }
                    setActiveForm(spec.id);
                    if (isRenameActive) {
                      focusRenameInput(spec.id);
                    }
                  }}
                  onDoubleClick={() => {
                    if (formSettingsOpen) {
                      openFormSettings('rename', spec.id);
                    }
                  }}
                  title={
                    isReorderActive
                      ? '클릭하여 순서 변경 · 드래그하여 이동'
                      : isRenameActive
                        ? '클릭하여 아래에서 명칭 수정'
                        : '클릭하여 서류 보기 · 드래그하여 순서 변경'
                  }
                  className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap flex items-center justify-center sm:justify-start gap-1.5 select-none ${
                    isDragging ? 'opacity-45' : ''
                  } ${
                    isDragOver ? 'ring-2 ring-[var(--color-primary)] ring-offset-1' : ''
                  } ${
                    isReorderActive
                      ? isMoveSource
                        ? 'bg-[var(--color-primary-solid)] text-white ring-2 ring-[var(--color-primary)]/30'
                        : isMoveTarget
                          ? 'border border-dashed border-[var(--color-primary)]/50 bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] hover:bg-[var(--color-primary-soft)] hover:text-[var(--color-primary)]'
                          : 'border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] hover:border-[var(--color-primary)]/50'
                      : selected
                        ? 'bg-[var(--color-primary-solid)] text-white font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {isReorderActive && (
                    <>
                      <GripVertical
                        className={`w-3 h-3 shrink-0 ${
                          isMoveSource ? 'text-white/80' : 'text-[var(--color-text-muted)]'
                        }`}
                      />
                      <span
                        className={`font-mono-num text-2xs ${
                          isMoveSource ? 'text-white/85' : 'text-[var(--color-text-muted)]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                    </>
                  )}
                  {isRenameActive && selected && <Pencil className="w-3 h-3 shrink-0" />}
                  <span>{spec.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (formSettingsOpen) {
                  closeFormSettings();
                } else {
                  openFormSettings(formSettingsTab);
                }
              }}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                formSettingsOpen || isFormLabelsModified || isFormOrderModified
                  ? 'border-[var(--color-primary)]/40 bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                  : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              서류 설정
              {formSettingsOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {isCustomizableForm(activeForm) && (
              <>
                <button
                  type="button"
                  onClick={() => setColumnEditorOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                    columnEditorOpen || isColumnsModified
                      ? 'border-[var(--color-primary)]/40 bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                      : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  열 편집 ({activeColumns.length}/{totalDefaultColCount})
                  {columnEditorOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {isColumnsModified && (
                  <button
                    type="button"
                    onClick={handleResetColumns}
                    title="기본 열 복원"
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] whitespace-nowrap transition-colors duration-150 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    복원
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Unified Form Settings Panel ([명칭 수정 | 순서 변경]) */}
        {formSettingsOpen && (
          <div className="pt-2.5 border-t border-[var(--color-border-subtle)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <div className="h-8 inline-flex items-center p-0.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] shrink-0">
                  <button
                    type="button"
                    onClick={() => switchFormSettingsTab('rename')}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                      formSettingsTab === 'rename'
                        ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    명칭 수정
                  </button>
                  <button
                    type="button"
                    onClick={() => switchFormSettingsTab('reorder')}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                      formSettingsTab === 'reorder'
                        ? 'bg-[var(--color-surface)] text-[var(--color-text-primary)] shadow-xs'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    순서 변경
                  </button>
                </div>

                {formSettingsTab === 'rename' ? (
                  <span className="text-xs text-[var(--color-text-secondary)]">
                    각 서류의 탭·파일·미리보기 명칭을 수정합니다.
                  </span>
                ) : moveSourceFormId ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="h-7 inline-flex items-center px-2.5 rounded-md bg-[var(--color-primary-soft)] text-xs font-semibold text-[var(--color-primary)] whitespace-nowrap">
                      선택: {resolvedFormLabels[moveSourceFormId]}
                    </span>
                    <div className="h-7 inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5">
                      <button
                        type="button"
                        disabled={formOrder.indexOf(moveSourceFormId) <= 0}
                        onClick={() => handleMoveFormStep(moveSourceFormId, -1)}
                        className="h-6 inline-flex items-center gap-0.5 px-2 rounded-md text-xs font-medium text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        앞으로
                      </button>
                      <span className="w-px h-3 bg-[var(--color-border)] mx-0.5" />
                      <button
                        type="button"
                        disabled={formOrder.indexOf(moveSourceFormId) >= formOrder.length - 1}
                        onClick={() => handleMoveFormStep(moveSourceFormId, 1)}
                        className="h-6 inline-flex items-center gap-0.5 px-2 rounded-md text-xs font-medium text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                      >
                        뒤로
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <span className="text-xs text-[var(--color-text-secondary)]">
                    항목을 드래그하거나 두 탭을 차례로 클릭해 순서를 바꿉니다.
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {formSettingsTab === 'rename' && isFormLabelsModified && (
                  <button
                    type="button"
                    onClick={handleResetAllFormLabels}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] whitespace-nowrap transition-colors duration-150 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    기본 명칭
                  </button>
                )}
                {formSettingsTab === 'reorder' && isFormOrderModified && (
                  <button
                    type="button"
                    onClick={handleResetFormOrder}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium border border-[var(--color-border)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] whitespace-nowrap transition-colors duration-150 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    기본 순서
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeFormSettings}
                  className="inline-flex items-center h-7 px-2.5 rounded-lg text-xs font-semibold bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white whitespace-nowrap transition-colors duration-150 cursor-pointer"
                >
                  완료
                </button>
              </div>
            </div>

            {formSettingsTab === 'rename' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {orderedFormSpecs.map((spec, idx) => {
                  const defaultLabel = DEFAULT_EXPORT_FORM_LABELS[spec.id];
                  const isModified = spec.label !== defaultLabel;
                  const isFocusedForm = activeForm === spec.id;
                  return (
                    <div
                      key={spec.id}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
                        isFocusedForm
                          ? 'border-[var(--color-primary)]/55 bg-[var(--color-primary-soft)]/40'
                          : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)]/60'
                      }`}
                    >
                      <span className="font-mono-num text-2xs text-[var(--color-text-muted)] w-3.5 shrink-0 text-center">
                        {idx + 1}
                      </span>
                      <input
                        ref={(el) => {
                          renameInputRefs.current[spec.id] = el;
                        }}
                        type="text"
                        maxLength={30}
                        value={renameDrafts[spec.id] ?? spec.label}
                        placeholder={defaultLabel}
                        aria-label={`${defaultLabel} 명칭`}
                        onFocus={() => setActiveForm(spec.id)}
                        onChange={(e) => handleRenameInputChange(spec.id, e.target.value)}
                        onBlur={(e) => commitSingleFormLabel(spec.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            commitSingleFormLabel(spec.id, e.currentTarget.value);
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            closeFormSettings();
                          }
                        }}
                        className="min-w-0 flex-1 h-7 px-2 rounded-md bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                      />
                      {isModified && (
                        <button
                          type="button"
                          onClick={() => handleResetSingleFormLabel(spec.id)}
                          title={`기본 명칭(${defaultLabel})으로 복원`}
                          aria-label={`${defaultLabel} 기본 명칭 복원`}
                          className="p-1 rounded-md text-[var(--color-text-muted)] hover:text-[var(--color-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] cursor-pointer shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Sub-filter bar for Form 4, Roster, and Submitted Forms */}
        {(activeForm === 'form4' ||
          activeForm === 'roster' ||
          activeForm === 'subForm2' ||
          activeForm === 'subForm3' ||
          activeForm === 'subForm4') && (
          <div className="flex flex-col gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
            {(activeForm === 'form4' || activeForm === 'roster') && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--color-text-secondary)] whitespace-nowrap">
                  {activeForm === 'form4' ? '배정반' : '기존반'}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {activeForm === 'form4' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setForm4ClassFilter(0)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                          form4ClassFilter === 0
                            ? 'bg-[var(--color-primary-solid)] text-white'
                            : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        전체
                      </button>
                      {Array.from({ length: room.nextClassCount }, (_, i) => (
                        <button
                          key={i + 1}
                          type="button"
                          onClick={() => setForm4ClassFilter(i + 1)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-medium font-mono-num transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                            form4ClassFilter === i + 1
                              ? 'bg-[var(--color-primary-solid)] text-white'
                              : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                          }`}
                        >
                          {getNewClassLabel(i + 1)}
                        </button>
                      ))}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setRosterClassFilter(0)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                          rosterClassFilter === 0
                            ? 'bg-[var(--color-primary-solid)] text-white'
                            : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        전체
                      </button>
                      {Array.from({ length: room.classCount }, (_, i) => (
                        <button
                          key={i + 1}
                          type="button"
                          onClick={() => setRosterClassFilter(i + 1)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-medium font-mono-num transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                            rosterClassFilter === i + 1
                              ? 'bg-[var(--color-primary-solid)] text-white'
                              : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                          }`}
                        >
                          {i + 1}반
                        </button>
                      ))}
                    </>
                  )}
                </div>
              </div>
            )}

            {activeForm === 'subForm2' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-xs font-medium text-[var(--color-text-secondary)] mr-1.5 whitespace-nowrap">
                      배정반
                    </span>
                    <button
                      type="button"
                      onClick={() => setSubForm2ClassFilter(0)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                        subForm2ClassFilter === 0
                          ? 'bg-[var(--color-primary-solid)] text-white'
                          : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      전체
                    </button>
                    {Array.from({ length: room.nextClassCount }, (_, i) => (
                      <button
                        key={i + 1}
                        type="button"
                        onClick={() => setSubForm2ClassFilter(i + 1)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium font-mono-num transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                          subForm2ClassFilter === i + 1
                            ? 'bg-[var(--color-primary-solid)] text-white'
                            : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        {getNewClassLabel(i + 1)}
                      </button>
                    ))}
                  </div>

                  <div className="relative flex-1 min-w-[12rem] max-w-xs">
                    <Search className="w-3.5 h-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={subForm2SearchQuery}
                      onChange={(e) => setSubForm2SearchQuery(e.target.value)}
                      placeholder="가/나/다 · 이름 · 기존반 · 비고 검색"
                      className="w-full h-8 pl-8 pr-7 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                    />
                    {subForm2SearchQuery && (
                      <button
                        type="button"
                        onClick={() => setSubForm2SearchQuery('')}
                        aria-label="검색어 지우기"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-medium text-[var(--color-text-secondary)] whitespace-nowrap">
                      비고 표시
                    </span>
                    <div className="h-8 inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5">
                      {(
                        [
                          { id: 'all', label: '참고사항+비고' },
                          { id: 'noteOnly', label: '비고만' },
                          { id: 'empty', label: '비우기(제출용)' },
                        ] as { id: SubForm2NoteMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSubForm2NoteMode(opt.id)}
                          className={`h-7 px-2.5 inline-flex items-center rounded-md text-2xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                            subForm2NoteMode === opt.id
                              ? 'bg-[var(--color-primary-solid)] text-white'
                              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <label className="h-8 inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] cursor-pointer select-none whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={subFormExcludeTransferOut}
                        onChange={(e) => setSubFormExcludeTransferOut(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                      />
                      전출예정 제외
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                      <span>작성자</span>
                      <input
                        type="text"
                        value={subFormAuthorName}
                        onChange={(e) => setSubFormAuthorName(e.target.value)}
                        placeholder="교사명"
                        className="h-8 w-24 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                      <span>확인자</span>
                      <input
                        type="text"
                        value={subFormConfirmerName}
                        onChange={(e) => setSubFormConfirmerName(e.target.value)}
                        placeholder="학년부장"
                        className="h-8 w-24 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                      <span>확정반</span>
                      <input
                        type="text"
                        value={subFormConfirmedClass}
                        onChange={(e) => setSubFormConfirmedClass(e.target.value)}
                        placeholder="예: 1"
                        className="h-8 w-16 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-center font-mono-num text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                      />
                    </label>
                  </div>
                </div>
              </>
            )}

            {(activeForm === 'subForm3' || activeForm === 'subForm4') && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  {activeForm === 'subForm4' && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-[var(--color-text-secondary)] whitespace-nowrap">
                        행 표시
                      </span>
                      <div className="h-8 inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5">
                        <button
                          type="button"
                          onClick={() => setSubForm4ShowGenderRows(true)}
                          className={`h-7 px-2.5 inline-flex items-center rounded-md text-2xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                            subForm4ShowGenderRows
                              ? 'bg-[var(--color-primary-solid)] text-white'
                              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                          }`}
                        >
                          남·여·계
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubForm4ShowGenderRows(false)}
                          className={`h-7 px-2.5 inline-flex items-center rounded-md text-2xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                            !subForm4ShowGenderRows
                              ? 'bg-[var(--color-primary-solid)] text-white'
                              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                          }`}
                        >
                          계만 보기
                        </button>
                      </div>
                    </div>
                  )}

                  <label className="h-8 inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={subFormTransferInParens}
                      onChange={(e) => setSubFormTransferInParens(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                    />
                    전출예정 () 괄호 표기 ({analysis.transferredStudents.length}명)
                  </label>

                  <label className="h-8 inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={subFormExcludeTransferOut}
                      onChange={(e) => setSubFormExcludeTransferOut(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-[var(--color-border)] accent-[var(--color-primary-solid)]"
                    />
                    본수에서 전출 제외
                  </label>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                  <span className="font-medium">작성자(학년부장)</span>
                  <input
                    type="text"
                    value={subFormAuthorName}
                    onChange={(e) => setSubFormAuthorName(e.target.value)}
                    placeholder="성명 입력"
                    className="h-8 w-28 px-2.5 rounded-lg bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40"
                  />
                </label>
              </div>
            )}
          </div>
        )}

        {/* Collapsible Interactive Column List */}
        {isCustomizableForm(activeForm) && columnEditorOpen && (
          <div className="pt-2.5 border-t border-[var(--color-border-subtle)] space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {activeColumns.map((col, idx) => {
                const isSelected = selectedColumnId === col.id;
                return (
                  <div
                    key={col.id}
                    className={`inline-flex items-center rounded-lg border text-xs transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[var(--color-primary-solid)] text-white border-[var(--color-primary-solid)]'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] border-[var(--color-border)] hover:border-[var(--color-primary)]/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedColumnId((prev) => (prev === col.id ? null : col.id))}
                      className="px-2.5 py-1 font-medium cursor-pointer"
                    >
                      <span
                        className={`font-mono-num mr-1 text-2xs ${
                          isSelected ? 'text-white/80' : 'text-[var(--color-text-muted)]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      {col.chipLabel}
                    </button>
                  </div>
                );
              })}
            </div>

            {hiddenColumns.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--color-border-subtle)]">
                <span className="text-2xs font-medium text-[var(--color-text-secondary)] mr-1">
                  숨긴 열:
                </span>
                {hiddenColumns.map((col) => (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => handleRestoreColumn(col.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-dashed border-[var(--color-border)] text-2xs font-medium text-[var(--color-text-secondary)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] transition-colors duration-150 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {col.chipLabel}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dedicated Non-Shifting Selected-Column Control Bar */}
      {isCustomizableForm(activeForm) && selectedColumnDef && (
        <div className="no-print bg-[var(--color-surface)] rounded-xl border border-[var(--color-primary)]/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="h-8 inline-flex items-center text-2xs font-semibold text-[var(--color-primary)] bg-[var(--color-primary-soft)] px-2.5 rounded-lg whitespace-nowrap">
              선택된 열: {selectedColumnDef.chipLabel}
            </span>

            <div className="h-8 inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5">
              <button
                type="button"
                disabled={selectedColIndex <= 0}
                onClick={() => handleMoveColumn(selectedColumnDef.id, -1)}
                title="왼쪽으로 이동"
                className="h-7 inline-flex items-center gap-0.5 px-2 rounded-md text-xs font-medium text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap transition-colors duration-150 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                이동
              </button>
              <span className="w-px h-3.5 bg-[var(--color-border)] mx-0.5" />
              <button
                type="button"
                disabled={selectedColIndex < 0 || selectedColIndex >= activeColumns.length - 1}
                onClick={() => handleMoveColumn(selectedColumnDef.id, 1)}
                title="오른쪽으로 이동"
                className="h-7 inline-flex items-center gap-0.5 px-2 rounded-md text-xs font-medium text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap transition-colors duration-150 cursor-pointer"
              >
                이동
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              role="group"
              aria-label="열 정렬 방식"
              className="h-8 inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5"
            >
              {(['left', 'center', 'right'] as ColumnAlign[]).map((align) => {
                const active = selectedColumnDef.align === align;
                const Icon =
                  align === 'left'
                    ? AlignLeft
                    : align === 'center'
                      ? AlignCenter
                      : AlignRight;
                return (
                  <button
                    key={align}
                    type="button"
                    onClick={() => handleSetColumnAlign(selectedColumnDef.id, align)}
                    title={`${selectedColumnDef.chipLabel} ${ALIGN_LABELS[align]} 정렬`}
                    className={`h-7 inline-flex items-center gap-1 px-2 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[var(--color-primary-solid)] text-white'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {ALIGN_LABELS[align]}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={activeColumns.length <= 1}
              onClick={() => handleRemoveColumn(selectedColumnDef.id)}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-500/25 disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap transition-colors duration-150 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              열 삭제
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSelectedColumnId(null)}
            aria-label="열 선택 해제"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* A4 Official Document Preview Paper (1:1 with Excel & Word) */}
      <div
        className={`print-only-container export-doc-paper rounded-xl border border-[var(--color-border)] shadow-md overflow-x-auto ${
          isPortraitForm ? 'export-doc-portrait max-w-[60rem] mx-auto' : ''
        }`}
      >
        {/* Official Document Header + Approval Stamp Table */}
        <div className="export-doc-header flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 mb-5">
          <div>
            <div className="export-doc-meta text-xs font-medium text-[#4B5563]">
              {room.schoolName} · {headerMeta.formBadge}
            </div>
            <h2 className="text-xl font-bold text-[#111827] mt-1">
              {headerMeta.title}
            </h2>
            <div className="export-doc-meta mt-2 flex flex-wrap items-center gap-3 text-xs text-[#4B5563] font-mono-num">
              <span>작성일: {todayStr}</span>
              <span>·</span>
              <span>학급당 최대정원: {room.maxStudentsPerClass}명</span>
              <span>·</span>
              <span>{headerMeta.targetCountText}</span>
            </div>
          </div>

          <table className="export-doc-approval text-2xs shrink-0">
            <tbody>
              <tr>
                <th className="px-3 py-1 w-14 text-center">담임</th>
                <th className="px-3 py-1 w-16 text-center">학년부장</th>
                <th className="px-3 py-1 w-14 text-center">교감</th>
                <th className="px-3 py-1 w-14 text-center">교장</th>
              </tr>
              <tr>
                <td className="h-10" />
                <td className="h-10" />
                <td className="h-10" />
                <td className="h-10" />
              </tr>
            </tbody>
          </table>
        </div>

        {/* FORM 2 PREVIEW */}
        {activeForm === 'form2' && (
          <table
            className={`export-doc-table table-fixed ${
              activeColumns.length > 10 ? 'export-doc-compact' : ''
            } ${adaptiveTableSizeClass}`}
          >
            <colgroup>
              {activeColumns.map((col, idx) => (
                <col key={col.id} width={activeColWidths[idx]} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {activeColumns.map((col) => renderInteractiveHeaderCell(col))}
              </tr>
            </thead>
            <tbody>
              {specialStudents.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeColumns.length}
                    className="py-8 text-center text-[#4B5563]"
                  >
                    <p>등록된 배정참고사항 대상 학생이 없습니다.</p>
                    <button
                      type="button"
                      onClick={() => onGoToTab('input')}
                      className="no-print mt-3 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
                    >
                      자료 입력으로 이동
                    </button>
                  </td>
                </tr>
              ) : (
                specialStudents.map((s, idx) => (
                  <tr key={s.id} className={isTransferStudent(s) ? 'export-doc-transfer' : ''}>
                    {activeColumns.map((col) => {
                      const isSelected = selectedColumnId === col.id;
                      return (
                        <td
                          key={col.id}
                          className={`px-[var(--cell-px)] py-[var(--cell-py)] break-words ${getTextAlignClass(
                            col.align,
                          )} ${col.mono ? 'font-mono-num' : ''} ${
                            col.bold ? 'font-semibold' : ''
                          } ${col.nowrap ? 'whitespace-nowrap' : ''} ${
                            isSelected ? '!bg-blue-50/60 print:!bg-transparent' : ''
                          }`}
                        >
                          {getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {/* FORM 3 PREVIEW */}
        {activeForm === 'form3' && (
          <div className="space-y-8">
            <div>
              <h3 className="text-sm font-bold text-[#111827] mb-2">
                1. 기존반 × 편성반 인원 교차 집계표
              </h3>
              <table className="export-doc-table table-fixed min-w-[56rem] text-xs">
                <colgroup>
                  <col className="w-12" />
                  <col className="w-16" />
                  {Array.from({ length: room.nextClassCount * 3 + 5 }, (_, i) => (
                    <col key={`num-col-${i}`} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    <th rowSpan={2} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center whitespace-nowrap">
                      기존반
                    </th>
                    <th rowSpan={2} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center whitespace-nowrap">
                      담임교사
                    </th>
                    {Array.from({ length: room.nextClassCount }, (_, i) => (
                      <th
                        key={i + 1}
                        colSpan={3}
                        className="px-[var(--cell-px)] py-[var(--cell-py)] text-center whitespace-nowrap"
                      >
                        {getNewClassLabel(i + 1)}
                      </th>
                    ))}
                    <th rowSpan={2} className="px-1 py-[var(--cell-py)] text-center whitespace-nowrap">
                      미배정
                    </th>
                    <th rowSpan={2} className="px-1 py-[var(--cell-py)] text-center whitespace-nowrap">
                      전출
                    </th>
                    <th colSpan={3} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center whitespace-nowrap">
                      재적 합계
                    </th>
                  </tr>
                  <tr className="export-doc-subheader text-2xs">
                    {Array.from({ length: room.nextClassCount }, (_, i) => (
                      <React.Fragment key={i}>
                        <th className="px-[var(--cell-px)] py-[var(--cell-py)] text-center font-normal">
                          남
                        </th>
                        <th className="px-[var(--cell-px)] py-[var(--cell-py)] text-center font-normal">
                          여
                        </th>
                        <th className="px-[var(--cell-px)] py-[var(--cell-py)] text-center font-bold">
                          계
                        </th>
                      </React.Fragment>
                    ))}
                    <th className="px-[var(--cell-px)] py-[var(--cell-py)] text-center font-normal">
                      남
                    </th>
                    <th className="px-[var(--cell-px)] py-[var(--cell-py)] text-center font-normal">
                      여
                    </th>
                    <th className="px-[var(--cell-px)] py-[var(--cell-py)] text-center font-bold">
                      계
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono-num">
                  {analysis.crossTab.map((row) => (
                    <tr key={row.fromClass}>
                      <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center font-semibold">
                        {row.fromClass}반
                      </td>
                      <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                        {row.teacherName || '-'}
                      </td>
                      {Array.from({ length: room.nextClassCount }, (_, i) => {
                        const b = row.byNextClass[i + 1] || { male: 0, female: 0, total: 0 };
                        return (
                          <React.Fragment key={i}>
                            <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                              {b.male}
                            </td>
                            <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                              {b.female}
                            </td>
                            <td className="export-doc-cell-sub px-[var(--cell-px)] py-[var(--cell-py)] text-center font-semibold">
                              {b.total}
                            </td>
                          </React.Fragment>
                        );
                      })}
                      <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                        {row.unassigned}
                      </td>
                      <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                        {row.transferredOut}
                      </td>
                      <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                        {row.totalMale}
                      </td>
                      <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                        {row.totalFemale}
                      </td>
                      <td className="export-doc-cell-header px-[var(--cell-px)] py-[var(--cell-py)] text-center font-bold">
                        {row.totalActive}
                      </td>
                    </tr>
                  ))}
                  <tr className="export-doc-total">
                    <td colSpan={2} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      신학년도 학급 합계
                    </td>
                    {analysis.newClasses.map((nc) => (
                      <React.Fragment key={nc.classNumber}>
                        <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                          {nc.male}
                        </td>
                        <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                          {nc.female}
                        </td>
                        <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                          {nc.total}
                        </td>
                      </React.Fragment>
                    ))}
                    <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      {analysis.unassignedStudents.length}
                    </td>
                    <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      {analysis.transferredStudents.length}
                    </td>
                    <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      {analysis.totalMale}
                    </td>
                    <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      {analysis.totalFemale}
                    </td>
                    <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      {analysis.totalActive}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#111827] mb-2">
                2. 배정참고사항 항목별 신학년도 학급 분포 현황
              </h3>
              <table className="export-doc-table table-fixed text-xs">
                <colgroup>
                  <col className="w-44" />
                  {analysis.newClasses.map((nc) => (
                    <col key={`t2-col-${nc.classNumber}`} />
                  ))}
                  <col className="w-20" />
                </colgroup>
                <thead>
                  <tr>
                    <th className="px-3 py-[var(--cell-py)] text-left">
                      배정참고사항 항목
                    </th>
                    {analysis.newClasses.map((nc) => (
                      <th
                        key={nc.classNumber}
                        className="px-[var(--cell-px)] py-[var(--cell-py)] text-center"
                      >
                        {getNewClassLabel(nc.classNumber)}
                      </th>
                    ))}
                    <th className="export-doc-cell-accent px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      합계
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono-num">
                  {room.considerationTags.map((tag) => {
                    const counts = analysis.newClasses.map((nc) => nc.tagCounts[tag] || 0);
                    const total = counts.reduce((a, b) => a + b, 0);
                    return (
                      <tr key={tag}>
                        <td className="px-3 py-[var(--cell-py)] font-semibold">
                          {tag}
                        </td>
                        {counts.map((val, idx) => (
                          <td
                            key={idx}
                            className={`px-[var(--cell-px)] py-[var(--cell-py)] text-center ${
                              val > 0 ? 'font-semibold text-[#111827]' : 'text-[#6B7280]'
                            }`}
                          >
                            {val}
                          </td>
                        ))}
                        <td className="export-doc-cell-sub px-[var(--cell-px)] py-[var(--cell-py)] text-center font-bold">
                          {total}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {Boolean(room.useAcademicLevel) && (() => {
              const highCounts = analysis.newClasses.map((nc) => nc.academicCounts.high);
              const midCounts = analysis.newClasses.map((nc) => nc.academicCounts.mid);
              const lowCounts = analysis.newClasses.map((nc) => nc.academicCounts.low);
              const unsetCounts = analysis.newClasses.map((nc) => nc.academicCounts.unset);
              const totalUnset = unsetCounts.reduce((a, b) => a + b, 0);
              const acRows = [
                { label: '상', counts: highCounts, total: highCounts.reduce((a, b) => a + b, 0) },
                { label: '중', counts: midCounts, total: midCounts.reduce((a, b) => a + b, 0) },
                { label: '하', counts: lowCounts, total: lowCounts.reduce((a, b) => a + b, 0) },
                ...(totalUnset > 0
                  ? [{ label: '미입력', counts: unsetCounts, total: totalUnset }]
                  : []),
              ];
              const colTotals = analysis.newClasses.map(
                (nc) =>
                  nc.academicCounts.high +
                  nc.academicCounts.mid +
                  nc.academicCounts.low +
                  nc.academicCounts.unset,
              );
              const grandTotal = colTotals.reduce((a, b) => a + b, 0);

              return (
                <div>
                  <h3 className="text-sm font-bold text-[#111827] mb-2">
                    3. 신학년도 학급별 학업수준(상·중·하) 분포 현황
                  </h3>
                  <table className="export-doc-table table-fixed text-xs">
                    <colgroup>
                      <col className="w-44" />
                      {analysis.newClasses.map((nc) => (
                        <col key={`t3-col-${nc.classNumber}`} />
                      ))}
                      <col className="w-20" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="px-3 py-[var(--cell-py)] text-left">
                          학업수준
                        </th>
                        {analysis.newClasses.map((nc) => (
                          <th
                            key={nc.classNumber}
                            className="px-[var(--cell-px)] py-[var(--cell-py)] text-center"
                          >
                            {getNewClassLabel(nc.classNumber)}
                          </th>
                        ))}
                        <th className="export-doc-cell-accent px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                          합계
                        </th>
                      </tr>
                    </thead>
                    <tbody className="font-mono-num">
                      {acRows.map((row) => (
                        <tr key={row.label}>
                          <td className="px-3 py-[var(--cell-py)] font-semibold">
                            {row.label}
                          </td>
                          {row.counts.map((val, idx) => (
                            <td
                              key={idx}
                              className={`px-[var(--cell-px)] py-[var(--cell-py)] text-center ${
                                val > 0 ? 'font-semibold text-[#111827]' : 'text-[#6B7280]'
                              }`}
                            >
                              {val}
                            </td>
                          ))}
                          <td className="export-doc-cell-sub px-[var(--cell-px)] py-[var(--cell-py)] text-center font-bold">
                            {row.total}
                          </td>
                        </tr>
                      ))}
                      <tr className="export-doc-total">
                        <td className="px-3 py-[var(--cell-py)] font-bold">
                          계
                        </td>
                        {colTotals.map((val, idx) => (
                          <td key={idx} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                            {val}
                          </td>
                        ))}
                        <td className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                          {grandTotal}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        )}

        {/* FORM 4 PREVIEW */}
        {activeForm === 'form4' && (
          <div className="space-y-8">
            {analysis.newClasses
              .filter((nc) => form4ClassFilter === 0 || nc.classNumber === form4ClassFilter)
              .map((nc, sectionIdx) => (
                <div
                  key={nc.classNumber}
                  className={sectionIdx > 0 && form4ClassFilter === 0 ? 'print-page-break' : ''}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-sm font-bold text-[#111827]">
                      {nextGradeLabel} {getNewClassLabel(nc.classNumber)} 편성 명단
                    </h3>
                    <span className="export-doc-meta text-xs font-mono-num text-[#4B5563] whitespace-nowrap">
                      {formatClassSummary(nc)}
                    </span>
                  </div>
                  <table
                    className={`export-doc-table table-fixed ${
                      activeColumns.length > 10 ? 'export-doc-compact' : ''
                    } ${adaptiveTableSizeClass}`}
                  >
                    <colgroup>
                      {activeColumns.map((col, idx) => (
                        <col key={col.id} width={activeColWidths[idx]} />
                      ))}
                    </colgroup>
                    <thead>
                      <tr>
                        {activeColumns.map((col) => renderInteractiveHeaderCell(col))}
                      </tr>
                    </thead>
                    <tbody>
                      {nc.students.length === 0 ? (
                        <tr>
                          <td
                            colSpan={activeColumns.length}
                            className="py-6 text-center text-[#4B5563]"
                          >
                            <p>{getNewClassLabel(nc.classNumber)}에 배정된 학생이 없습니다.</p>
                            <button
                              type="button"
                              onClick={() => onGoToTab('dashboard')}
                              className="no-print mt-2.5 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
                            >
                              현황판에서 배정하기
                            </button>
                          </td>
                        </tr>
                      ) : (
                        nc.students.map((s, idx) => (
                          <tr key={s.id} className={isTransferStudent(s) ? 'export-doc-transfer' : ''}>
                            {activeColumns.map((col) => {
                              const isSelected = selectedColumnId === col.id;
                              return (
                                <td
                                  key={col.id}
                                  className={`px-[var(--cell-px)] py-[var(--cell-py)] break-words ${getTextAlignClass(
                                    col.align,
                                  )} ${col.mono ? 'font-mono-num' : ''} ${
                                    col.bold ? 'font-semibold' : ''
                                  } ${col.nowrap ? 'whitespace-nowrap' : ''} ${
                                    isSelected ? '!bg-blue-50/60 print:!bg-transparent' : ''
                                  }`}
                                >
                                  {getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId)}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        )}

        {/* ROSTER PREVIEW */}
        {activeForm === 'roster' && (
          <table
            className={`export-doc-table table-fixed ${
              activeColumns.length > 10 ? 'export-doc-compact' : ''
            } ${adaptiveTableSizeClass}`}
          >
            <colgroup>
              {activeColumns.map((col, idx) => (
                <col key={col.id} width={activeColWidths[idx]} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {activeColumns.map((col) => renderInteractiveHeaderCell(col))}
              </tr>
            </thead>
            <tbody>
              {(() => {
                const list = sheets
                  .filter((sh) => rosterClassFilter === 0 || sh.classNumber === rosterClassFilter)
                  .flatMap((sh) => sh.students.map((s) => ({ ...s, currentClass: sh.classNumber })));

                if (list.length === 0) {
                  return (
                    <tr>
                      <td
                        colSpan={activeColumns.length}
                        className="py-8 text-center text-[#4B5563]"
                      >
                        <p>출력할 학생 명부가 없습니다.</p>
                        <button
                          type="button"
                          onClick={() => onGoToTab('input')}
                          className="no-print mt-3 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
                        >
                          자료 입력으로 이동
                        </button>
                      </td>
                    </tr>
                  );
                }

                return list.map((s, idx) => (
                  <tr key={s.id} className={isTransferStudent(s) ? 'export-doc-transfer' : ''}>
                    {activeColumns.map((col) => {
                      const isSelected = selectedColumnId === col.id;
                      return (
                        <td
                          key={col.id}
                          className={`px-[var(--cell-px)] py-[var(--cell-py)] break-words ${getTextAlignClass(
                            col.align,
                          )} ${col.mono ? 'font-mono-num' : ''} ${
                            col.bold ? 'font-semibold' : ''
                          } ${col.nowrap ? 'whitespace-nowrap' : ''} ${
                            isSelected ? '!bg-blue-50/60 print:!bg-transparent' : ''
                          }`}
                        >
                          {getExportCellValue(col.id, s, idx, analysis.homonymNames, analysis.togetherPartnersByStudentId)}
                        </td>
                      );
                    })}
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        )}

        {/* SUBMITTED FORM 2 PREVIEW (남/여 2단 학급편성 명단) */}
        {activeForm === 'subForm2' && (
          <div className="space-y-8">
            {subForm2Pages.length === 0 ? (
              <div className="py-10 text-center text-[#4B5563]">
                <p>검색 조건에 해당하는 편성 명단이 없습니다.</p>
                {subForm2ClassFilter > 0 && subForm2SearchQuery && (
                  <button
                    type="button"
                    onClick={() => setSubForm2ClassFilter(0)}
                    className="no-print mt-3 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--color-primary-solid)] hover:bg-[var(--color-primary-solid-hover)] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
                  >
                    전체 반에서 검색 결과 보기
                  </button>
                )}
              </div>
            ) : (
              subForm2Pages.map((page, pageIdx) => {
                const halfColCount = activeColumns.length;
                const halfWidths = activeColWidths.map((w) => `${(parseFloat(w) / 2).toFixed(2)}%`);
                const hasQuery = subForm2SearchQuery.trim().length > 0;
                return (
                  <div
                    key={page.classNumber}
                    className={pageIdx > 0 ? 'print-page-break' : ''}
                  >
                    {subForm2ClassFilter === 0 && (
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <h3 className="text-sm font-bold text-[#111827]">
                          {room.academicYear + 1}학년도 학급편성 명단({page.classLetter})
                        </h3>
                        <span className="export-doc-meta text-xs font-mono-num text-[#4B5563]">
                          남 {page.maleRows.length}명 / 여 {page.femaleRows.length}명
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs font-semibold text-[#111827] mb-3 items-baseline">
                      <div className="space-y-1">
                        <div className="flex items-baseline gap-2">
                          <span className="w-11 shrink-0">임시 :</span>
                          <span>
                            {room.academicYear}학년도 {getGradeLabel(room.grade)}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="w-11 shrink-0">확정 :</span>
                          <span>
                            제 {getNextGradeNumberLabel(room)}{' '}
                            <span className="inline-block min-w-[2.5rem] border-b border-[#9CA3AF] text-center font-mono-num">
                              {subFormConfirmedClass.trim() || '\u00A0'}
                            </span>
                            반
                          </span>
                        </div>
                      </div>
                      <div className="sm:justify-self-end grid grid-cols-[auto_auto_auto] gap-x-2 gap-y-1 items-baseline">
                        <span>작성자 : 교사</span>
                        <span className="inline-block min-w-[4.5rem] border-b border-[#9CA3AF] text-center">
                          {subFormAuthorName.trim() || '\u00A0'}
                        </span>
                        <span>(서명)</span>
                        <span>확인자 : 학년부장</span>
                        <span className="inline-block min-w-[4.5rem] border-b border-[#9CA3AF] text-center">
                          {subFormConfirmerName.trim() || '\u00A0'}
                        </span>
                        <span>(서명)</span>
                      </div>
                    </div>

                    <table className="export-doc-table table-fixed text-xs">
                      <colgroup>
                        {activeColumns.map((col, idx) => (
                          <col key={`left-${col.id}`} width={halfWidths[idx]} />
                        ))}
                        {activeColumns.map((col, idx) => (
                          <col key={`right-${col.id}`} width={halfWidths[idx]} />
                        ))}
                      </colgroup>
                      <thead>
                        <tr>
                          {activeColumns.map((col, idx) =>
                            renderInteractiveHeaderCell(col, {
                              key: `left-h-${col.id}`,
                              extraClass:
                                idx === halfColCount - 1 ? 'export-doc-split-right' : '',
                            }),
                          )}
                          {activeColumns.map((col) =>
                            renderInteractiveHeaderCell(col, {
                              key: `right-h-${col.id}`,
                            }),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: page.rowCount }, (_, rowIdx) => {
                          const mStudent = page.maleRows[rowIdx];
                          const fStudent = page.femaleRows[rowIdx];
                          const mMatch =
                            hasQuery && mStudent && page.matchedStudentIds.has(mStudent.id);
                          const fMatch =
                            hasQuery && fStudent && page.matchedStudentIds.has(fStudent.id);

                          return (
                            <tr key={rowIdx}>
                              {activeColumns.map((col, cIdx) => {
                                const isSelected = selectedColumnId === col.id;
                                return (
                                  <td
                                    key={`l-${col.id}`}
                                    className={`px-[var(--cell-px)] py-[var(--cell-py)] break-words ${getTextAlignClass(
                                      col.align,
                                    )} ${col.mono ? 'font-mono-num' : ''} ${
                                      col.bold ? 'font-semibold' : ''
                                    } ${col.nowrap ? 'whitespace-nowrap' : ''} ${
                                      cIdx === halfColCount - 1 ? 'export-doc-split-right' : ''
                                    } ${
                                      mMatch
                                        ? '!bg-amber-100/80 print:!bg-transparent'
                                        : isSelected
                                          ? '!bg-blue-50/60 print:!bg-transparent'
                                          : ''
                                    }`}
                                  >
                                    {getSubForm2CellValue(
                                      col.id,
                                      mStudent,
                                      rowIdx,
                                      subForm2NoteMode,
                                    )}
                                  </td>
                                );
                              })}
                              {activeColumns.map((col) => {
                                const isSelected = selectedColumnId === col.id;
                                return (
                                  <td
                                    key={`r-${col.id}`}
                                    className={`px-[var(--cell-px)] py-[var(--cell-py)] break-words ${getTextAlignClass(
                                      col.align,
                                    )} ${col.mono ? 'font-mono-num' : ''} ${
                                      col.bold ? 'font-semibold' : ''
                                    } ${col.nowrap ? 'whitespace-nowrap' : ''} ${
                                      fMatch
                                        ? '!bg-amber-100/80 print:!bg-transparent'
                                        : isSelected
                                          ? '!bg-blue-50/60 print:!bg-transparent'
                                          : ''
                                    }`}
                                  >
                                    {getSubForm2CellValue(
                                      col.id,
                                      fStudent,
                                      rowIdx,
                                      subForm2NoteMode,
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                        <tr className="export-doc-total font-mono-num">
                          <td
                            colSpan={halfColCount}
                            className="px-[var(--cell-px)] py-[var(--cell-py)] text-center export-doc-split-right"
                          >
                            남 {page.maleRows.length}
                          </td>
                          <td
                            colSpan={halfColCount}
                            className="px-[var(--cell-px)] py-[var(--cell-py)] text-center"
                          >
                            여 {page.femaleRows.length}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div className="mt-4 text-xs text-[#4B5563] space-y-1">
                      <p className="font-bold text-[#111827] mb-1.5">□ 기재요령 □</p>
                      <div className="flex items-start gap-1.5">
                        <span className="font-mono-num shrink-0">1.</span>
                        <p className="flex-1">
                          &lsquo;순&rsquo;란에는 {room.academicYear}학년도말 편성된 학생수를
                          남녀별로 기재하되, 실제 번호는 전출입생을 포함하여 {room.academicYear}
                          학년도 담임교사가 부여하고 남녀 구분 없이 가,나,다 순으로 작성
                        </p>
                      </div>
                      <div className="flex items-start gap-1.5">
                        <span className="font-mono-num shrink-0">2.</span>
                        <p className="flex-1">비고란은 학교생활 등의 특기사항을 기재</p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* SUBMITTED FORM 3 PREVIEW (학급편성 인원 현황) */}
        {activeForm === 'subForm3' && subForm3Data && (
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs font-semibold text-[#111827] mb-3">
              <span>제 {getNextGradeNumberLabel(room)}</span>
              <div className="inline-flex items-baseline gap-2">
                <span>작성자: {getGradeLeaderLabel(room.grade)}</span>
                <span className="inline-block min-w-[4.5rem] border-b border-[#9CA3AF] text-center">
                  {subFormAuthorName.trim() || '\u00A0'}
                </span>
                <span>(서명)</span>
              </div>
            </div>

            <table className="export-doc-table table-fixed text-xs">
              <colgroup>
                {activeColumns.map((col, idx) => (
                  <col key={col.id} width={activeColWidths[idx]} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {subForm3Segments.map((seg, idx) =>
                    seg.type === 'single' && seg.col ? (
                      <th
                        key={seg.col.id}
                        rowSpan={subForm3Segments.some((s) => s.type === 'group') ? 2 : 1}
                        onClick={() =>
                          setSelectedColumnId((prev) =>
                            prev === seg.col!.id ? null : seg.col!.id,
                          )
                        }
                        title="클릭하여 열 이동 · 정렬 · 삭제"
                        className={`px-[var(--cell-px)] py-[var(--cell-py)] text-center whitespace-nowrap cursor-pointer select-none transition-colors duration-150 ${
                          selectedColumnId === seg.col.id
                            ? '!bg-[var(--color-primary-soft)] !text-[var(--color-primary-hover)] ring-2 ring-inset ring-[var(--color-primary-solid)] print:!bg-[#f3f4f6] print:!text-[#111827] print:ring-0'
                            : 'hover:!bg-blue-50/70'
                        }`}
                      >
                        {seg.col.header}
                      </th>
                    ) : (
                      <th
                        key={`grp-${idx}`}
                        colSpan={seg.cols?.length ?? 1}
                        className="px-[var(--cell-px)] py-[var(--cell-py)] text-center"
                      >
                        {seg.label}
                      </th>
                    ),
                  )}
                </tr>
                {subForm3Segments.some((s) => s.type === 'group') && (
                  <tr className="export-doc-subheader text-2xs">
                    {subForm3Segments.flatMap((seg) =>
                      seg.type === 'group' && seg.cols
                        ? seg.cols.map((col) => renderInteractiveHeaderCell(col))
                        : [],
                    )}
                  </tr>
                )}
              </thead>
              <tbody className="font-mono-num">
                {subForm3Data.rows.map((row) => (
                  <tr key={row.index}>
                    {activeColumns.map((col) => {
                      const isSelected = selectedColumnId === col.id;
                      const isSumCol = col.id === 'prevTotal' || col.id === 'nextTotal';
                      return (
                        <td
                          key={col.id}
                          className={`px-[var(--cell-px)] py-[var(--cell-py)] ${getTextAlignClass(
                            col.align,
                          )} ${col.bold ? 'font-semibold' : ''} ${
                            isSumCol ? 'export-doc-cell-sub' : ''
                          } ${isSelected ? '!bg-blue-50/60 print:!bg-transparent' : ''}`}
                        >
                          {getSubForm3CellValue(col.id, row, subFormTransferInParens)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="export-doc-total">
                  {activeColumns.map((col) => (
                    <td
                      key={col.id}
                      className={`px-[var(--cell-px)] py-[var(--cell-py)] ${getTextAlignClass(
                        col.align,
                      )} font-bold`}
                    >
                      {getSubForm3CellValue(col.id, subForm3Data.totalRow, subFormTransferInParens)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>

            <p className="mt-2.5 text-right text-xs text-[#4B5563]">
              {getSubFormTransferFootnote(
                analysis.transferredStudents.length,
                subFormTransferInParens,
                subFormExcludeTransferOut,
                true,
              )}
            </p>
          </div>
        )}

        {/* SUBMITTED FORM 4 PREVIEW (반별 학생수 배정현황 - 세로 블록형) */}
        {activeForm === 'subForm4' && (
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs font-semibold text-[#111827] mb-3">
              <span>
                {room.academicYear + 1}학년도 {getNextGradeNumberLabel(room)}
              </span>
              <div className="inline-flex items-baseline gap-2">
                <span>작성자: {getGradeLeaderLabel(room.grade)}</span>
                <span className="inline-block min-w-[4.5rem] border-b border-[#9CA3AF] text-center">
                  {subFormAuthorName.trim() || '\u00A0'}
                </span>
                <span>(서명)</span>
              </div>
            </div>

            <table className="export-doc-table table-fixed text-xs">
              <colgroup>
                {activeColumns.map((col, idx) => (
                  <col key={col.id} width={activeColWidths[idx]} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {activeColumns.map((col) => renderInteractiveHeaderCell(col))}
                </tr>
              </thead>
              <tbody className="font-mono-num">
                {subForm4Blocks.map((block, blockIdx) =>
                  block.subRows.map((subRow, sIdx) => {
                    const isSumLine = subRow.genderLabel === '계';
                    const isTotalStart = block.isTotal && sIdx === 0;
                    const isBlockStart = blockIdx > 0 && !block.isTotal && sIdx === 0;
                    return (
                      <tr
                        key={`${block.blockLabel}-${subRow.genderLabel}`}
                        className={
                          isTotalStart
                            ? 'export-doc-total'
                            : isBlockStart
                              ? 'export-doc-block-start'
                              : ''
                        }
                      >
                        {activeColumns.map((col) => {
                          if (col.id === 'fromClass') {
                            if (sIdx > 0) return null;
                            const isSelected = selectedColumnId === col.id;
                            return (
                              <td
                                key={col.id}
                                rowSpan={block.subRows.length}
                                className={`px-[var(--cell-px)] py-[var(--cell-py)] font-bold ${getTextAlignClass(
                                  col.align,
                                )} ${
                                  block.isTotal ? 'export-doc-cell-header' : ''
                                } ${isSelected ? '!bg-blue-50/60 print:!bg-transparent' : ''}`}
                              >
                                {block.blockLabel}
                              </td>
                            );
                          }
                          const isSelected = selectedColumnId === col.id;
                          return (
                            <td
                              key={col.id}
                              className={`px-[var(--cell-px)] py-[var(--cell-py)] ${getTextAlignClass(
                                col.align,
                              )} ${col.bold || block.isTotal || isSumLine ? 'font-semibold' : ''} ${
                                block.isTotal
                                  ? isSumLine
                                    ? 'export-doc-cell-header'
                                    : 'export-doc-cell-sub'
                                  : isSumLine || col.id === 'rowTotal'
                                    ? 'export-doc-cell-sub'
                                    : ''
                              } ${isSelected ? '!bg-blue-50/60 print:!bg-transparent' : ''}`}
                            >
                              {getSubForm4CellValue(col.id, block, subRow, subFormTransferInParens)}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>

            {(() => {
              const footnote = getSubFormTransferFootnote(
                analysis.transferredStudents.length,
                subFormTransferInParens,
                subFormExcludeTransferOut,
                false,
              );
              return footnote ? (
                <p className="mt-2.5 text-right text-xs text-[#4B5563]">{footnote}</p>
              ) : null;
            })()}
          </div>
        )}
      </div>
    </div>
  );
}
