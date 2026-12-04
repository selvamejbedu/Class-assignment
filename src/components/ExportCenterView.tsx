import React, { useEffect, useMemo, useState } from 'react';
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
  Layers,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  getNewClassLabel,
  isTransferStudent,
  type ClassSheet,
  type ExportFormType,
  type GradeAnalysis,
  type GradeRoom,
  type WorkspaceTab,
} from '../types/classAssignment';
import {
  DEFAULT_EXPORT_COLUMNS,
  exportFormToExcel,
  exportFormToWord,
  formatClassSummary,
  getDocumentHeaderMeta,
  getExportCellValue,
  getNextGradeLabel,
  getResolvedColumns,
  getSpecialStudents,
  type ColumnAlign,
  type CustomizableExportForm,
  type ExportColumnAlignConfig,
  type ExportColumnConfig,
  type ExportColumnDef,
} from '../lib/exporters';

interface ExportCenterViewProps {
  room: GradeRoom;
  sheets: ClassSheet[];
  analysis: GradeAnalysis;
  onNotify: (msg: string) => void;
  onGoToTab: (tab: WorkspaceTab) => void;
}

const STORAGE_KEY_EXPORT_COLUMNS = 'sindong_export_columns_v1';
const STORAGE_KEY_EXPORT_ALIGN = 'sindong_export_column_align_v1';

const FORM_SPECS: {
  id: ExportFormType;
  label: string;
  shortTitle: string;
}[] = [
  { id: 'form2', label: '양식 2', shortTitle: '기초자료 (배정참고)' },
  { id: 'form3', label: '양식 3', shortTitle: '학급편성 집계표' },
  { id: 'form4', label: '양식 4', shortTitle: '신학년도 편성 명단' },
  { id: 'roster', label: '학생명부', shortTitle: '통합 학생명부' },
];

function isCustomizableForm(form: ExportFormType): form is CustomizableExportForm {
  return form === 'form2' || form === 'form4' || form === 'roster';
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
  onNotify,
  onGoToTab,
}: ExportCenterViewProps) {
  const [activeForm, setActiveForm] = useState<ExportFormType>('form2');
  const [form4ClassFilter, setForm4ClassFilter] = useState<number>(0);
  const [rosterClassFilter, setRosterClassFilter] = useState<number>(0);
  const [customColumns, setCustomColumns] = useState<ExportColumnConfig>(loadSavedColumnConfig);
  const [customAlignments, setCustomAlignments] =
    useState<ExportColumnAlignConfig>(loadSavedAlignConfig);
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

  // Clear column selection when switching forms
  useEffect(() => {
    setSelectedColumnId(null);
  }, [activeForm]);

  const specialStudents = useMemo(() => getSpecialStudents(analysis), [analysis]);

  const activeColumns = useMemo<ExportColumnDef[]>(() => {
    if (!isCustomizableForm(activeForm)) return [];
    return getResolvedColumns(activeForm, customColumns, customAlignments);
  }, [activeForm, customColumns, customAlignments]);

  const totalDefaultColCount = isCustomizableForm(activeForm)
    ? DEFAULT_EXPORT_COLUMNS[activeForm].length
    : 0;

  const hiddenColumns = useMemo<ExportColumnDef[]>(() => {
    if (!isCustomizableForm(activeForm)) return [];
    const activeIds = new Set(activeColumns.map((c) => c.id));
    return DEFAULT_EXPORT_COLUMNS[activeForm].filter((c) => !activeIds.has(c.id));
  }, [activeForm, activeColumns]);

  const isColumnsModified = useMemo(() => {
    if (!isCustomizableForm(activeForm)) return false;
    const defaults = DEFAULT_EXPORT_COLUMNS[activeForm];
    if (activeColumns.length !== defaults.length) return true;
    return activeColumns.some(
      (col, idx) => col.id !== defaults[idx].id || col.align !== defaults[idx].align,
    );
  }, [activeForm, activeColumns]);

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
    const defaultCol = DEFAULT_EXPORT_COLUMNS[activeForm].find((c) => c.id === colId);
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
    const defaults = DEFAULT_EXPORT_COLUMNS[activeForm];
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
      `${FORM_SPECS.find((f) => f.id === activeForm)?.label} 열 구성을 기본값으로 복원했습니다.`,
    );
  };

  const currentExportOptions = useMemo(
    () => ({
      form4ClassFilter,
      rosterClassFilter,
      customColumns,
      customAlignments,
    }),
    [form4ClassFilter, rosterClassFilter, customColumns, customAlignments],
  );

  const headerMeta = useMemo(
    () => getDocumentHeaderMeta(activeForm, room, analysis, currentExportOptions, sheets),
    [activeForm, room, analysis, currentExportOptions, sheets],
  );

  const handleExcelDownload = async (target: ExportFormType | 'all') => {
    setExportingExcel(target === 'all' ? 'all' : 'single');
    try {
      await exportFormToExcel(
        target,
        room,
        sheets,
        analysis,
        target === 'all' ? { customColumns, customAlignments } : currentExportOptions,
      );
      onNotify(
        target === 'all'
          ? '통합 엑셀(.xlsx) 파일을 다운로드했습니다.'
          : `${FORM_SPECS.find((f) => f.id === target)?.label} 엑셀(.xlsx) 파일을 다운로드했습니다.`,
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
        `${FORM_SPECS.find((f) => f.id === activeForm)?.label} 워드(.docx) 문서를 다운로드했습니다.`,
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

  const activeSpec = FORM_SPECS.find((f) => f.id === activeForm)!;

  const renderInteractiveHeaderCell = (col: ExportColumnDef) => {
    const isSelected = selectedColumnId === col.id;

    return (
      <th
        key={col.id}
        onClick={() => setSelectedColumnId((prev) => (prev === col.id ? null : col.id))}
        title="클릭하여 열 이동 · 정렬 · 삭제"
        className={`px-[var(--cell-px)] py-[var(--cell-py)] text-center whitespace-nowrap cursor-pointer select-none transition-colors duration-150 ${
          isSelected
            ? '!bg-blue-100 !text-[#004FA6] ring-2 ring-inset ring-[#0062CC] print:!bg-[#f3f4f6] print:!text-[#111827] print:ring-0'
            : 'hover:!bg-blue-50/70'
        }`}
      >
        <span>{col.header}</span>
      </th>
    );
  };

  return (
    <div className="w-full max-w-none space-y-5">
      {/* Top Toolbar */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <h1 className="font-display text-xl font-bold tracking-tight text-[var(--color-text-primary)]">
          제출서류 출력센터
        </h1>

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
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0062CC] hover:bg-[#004FA6] disabled:opacity-50 text-white text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            {exportingExcel === 'all' ? '생성 중...' : '전체 통합 엑셀'}
          </button>
        </div>
      </div>

      {/* Compact Form Selector + Filter & Collapsible Column Editor Bar */}
      <div className="no-print bg-[var(--color-surface)] p-2.5 rounded-xl border border-[var(--color-border)] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
            {FORM_SPECS.map((spec) => {
              const selected = activeForm === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => setActiveForm(spec.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap flex items-center justify-center sm:justify-start gap-1.5 ${
                    selected
                      ? 'bg-[#0062CC] text-white'
                      : 'text-[var(--color-text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <span className="font-bold">{spec.label}</span>
                  <span className={selected ? 'text-white/90' : 'text-[var(--color-text-secondary)]'}>
                    {spec.shortTitle}
                  </span>
                </button>
              );
            })}
          </div>

          {isCustomizableForm(activeForm) && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setColumnEditorOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                  columnEditorOpen || isColumnsModified
                    ? 'border-[#0062CC]/40 bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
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
            </div>
          )}
        </div>

        {/* Sub-filter bar for Form 4 & Roster */}
        {(activeForm === 'form4' || activeForm === 'roster') && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
            <span className="text-xs font-medium text-[var(--color-text-secondary)]">
              {activeForm === 'form4' ? '신배정반 선택' : '기존반 선택'}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {activeForm === 'form4' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setForm4ClassFilter(0)}
                    className={`h-7 px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer ${
                      form4ClassFilter === 0
                        ? 'bg-[#0062CC] text-white'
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
                      className={`h-7 px-2.5 rounded-lg text-xs font-medium font-mono-num transition-colors duration-150 cursor-pointer ${
                        form4ClassFilter === i + 1
                          ? 'bg-[#0062CC] text-white'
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
                    className={`h-7 px-2.5 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer ${
                      rosterClassFilter === 0
                        ? 'bg-[#0062CC] text-white'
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
                      className={`h-7 px-2.5 rounded-lg text-xs font-medium font-mono-num transition-colors duration-150 cursor-pointer ${
                        rosterClassFilter === i + 1
                          ? 'bg-[#0062CC] text-white'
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
                        ? 'bg-[#0062CC] text-white border-[#0062CC]'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-primary)] border-[var(--color-border)] hover:border-[#0062CC]/50'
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
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-dashed border-[var(--color-border)] text-2xs font-medium text-[var(--color-text-secondary)] hover:border-[#0062CC] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] transition-colors duration-150 cursor-pointer"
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
        <div className="no-print bg-[var(--color-surface)] rounded-xl border border-[#0062CC]/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-2xs font-semibold text-[var(--color-primary)] bg-[var(--color-primary-soft)] px-2.5 py-1 rounded-lg whitespace-nowrap">
              선택된 열: {selectedColumnDef.chipLabel}
            </span>

            <div className="inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5">
              <button
                type="button"
                disabled={selectedColIndex <= 0}
                onClick={() => handleMoveColumn(selectedColumnDef.id, -1)}
                title="왼쪽으로 이동"
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-xs font-medium text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap transition-colors duration-150 cursor-pointer"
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
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-xs font-medium text-[var(--color-text-primary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap transition-colors duration-150 cursor-pointer"
              >
                이동
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              role="group"
              aria-label="열 정렬 방식"
              className="inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5"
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
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#0062CC] text-white'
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
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-500/25 disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap transition-colors duration-150 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              열 삭제
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSelectedColumnId(null)}
            aria-label="열 선택 해제"
            className="p-1.5 rounded-lg text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-subtle)] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* A4 Official Document Preview Paper (1:1 with Excel & Word) */}
      <div className="print-only-container export-doc-paper rounded-xl border border-black/[0.1] shadow-sm overflow-x-auto">
        {/* Official Document Header + Approval Stamp Table */}
        <div className="export-doc-header flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 mb-5">
          <div>
            <div className="export-doc-meta text-xs font-medium text-[#4B5563]">
              {room.schoolName} · {activeSpec.label}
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
                      className="no-print mt-3 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0062CC] hover:bg-[#004FA6] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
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
                1. 기존반 × 신배정반 인원 교차 집계표
              </h3>
              <table className="export-doc-table text-xs">
                <thead>
                  <tr>
                    <th rowSpan={2} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      기존반
                    </th>
                    <th rowSpan={2} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      담임교사
                    </th>
                    {Array.from({ length: room.nextClassCount }, (_, i) => (
                      <th
                        key={i + 1}
                        colSpan={3}
                        className="px-[var(--cell-px)] py-[var(--cell-py)] text-center"
                      >
                        {getNewClassLabel(i + 1)}
                      </th>
                    ))}
                    <th rowSpan={2} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      미배정
                    </th>
                    <th rowSpan={2} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
                      전출
                    </th>
                    <th colSpan={3} className="px-[var(--cell-px)] py-[var(--cell-py)] text-center">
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
              <table className="export-doc-table text-xs">
                <thead>
                  <tr>
                    <th className="px-3 py-[var(--cell-py)] text-left w-44">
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
                              className="no-print mt-2.5 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0062CC] hover:bg-[#004FA6] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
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
                          className="no-print mt-3 inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0062CC] hover:bg-[#004FA6] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer"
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
      </div>
    </div>
  );
}
