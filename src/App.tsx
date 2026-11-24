import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCode2,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCw,
  Send,
  Square,
  XCircle,
} from 'lucide-react';
import { Dhis2AppShell } from './components/Dhis2AppShell';
import { FieldAuditPanel } from './components/FieldAuditPanel';
import { HtmlFormViewport } from './components/HtmlFormViewport';
import { OrgUnitTree } from './components/OrgUnitTree';
import { SelectionSummaryPanel } from './components/SelectionSummaryPanel';
import { SubmitHmisModal } from './components/SubmitHmisModal';
import { TemplateManager } from './components/TemplateManager';
import {
  BS_MIN_YEAR,
  getBsPeriodOptionsForYear,
  getCurrentBsDate,
} from './lib/bsCalendar';
import { sanitizeAndParseDatasetHtml } from './lib/htmlTemplateParser';
import { Dhis2DataProvider, useDhis2Engine } from './services/dhis2Runtime';
import {
  loadDataStoreTemplateHtml,
  loadDataStoreTemplateIndex,
} from './services/templateLoader';
import type {
  DatasetTemplateEntry,
  DataStoreTemplateIndex,
  DataValueItem,
  FieldFetchRecord,
  OrgUnitNode,
  ProgramIndicator,
  SubmissionResult,
} from './types/hmis';

type WorkspaceTab = 'form' | 'templates';

function updateNodeChildren(
  nodes: OrgUnitNode[],
  targetId: string,
  updater: (node: OrgUnitNode) => OrgUnitNode
): OrgUnitNode[] {
  return nodes.map((node) => {
    if (node.id === targetId) {
      return updater(node);
    }
    if (node.children && node.children.length > 0) {
      return {
        ...node,
        children: updateNodeChildren(node.children, targetId, updater),
      };
    }
    return node;
  });
}

function yieldToBrowserFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function HmisReportingWorkspace() {
  const engine = useDhis2Engine();

  // Navigation tab & collapsible audit panel state
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('form');
  const [auditExpanded, setAuditExpanded] = useState(false);
  const auditSectionRef = useRef<HTMLDivElement | null>(null);

  // DHIS2 DataStore dataset templates catalog
  const [templateIndexMeta, setTemplateIndexMeta] = useState<DataStoreTemplateIndex | null>(null);
  const [templates, setTemplates] = useState<DatasetTemplateEntry[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
  const [templateRegistryError, setTemplateRegistryError] = useState<string | null>(null);

  // Local OrgUnit tree & Program Indicators
  const [orgUnitRoots, setOrgUnitRoots] = useState<OrgUnitNode[]>([]);
  const [loadingOrgUnits, setLoadingOrgUnits] = useState(true);
  const [orgUnitsError, setOrgUnitsError] = useState<string | null>(null);
  const [selectedOrgUnit, setSelectedOrgUnit] = useState<OrgUnitNode | null>(null);
  const [programIndicators, setProgramIndicators] = useState<ProgramIndicator[]>([]);

  // Bikram Sambat (BS) period state — includes current month!
  const currentBs = useMemo(() => getCurrentBsDate(), []);
  const [selectedBsYear, setSelectedBsYear] = useState<number>(currentBs.year);
  const periodOptions = useMemo(
    () => getBsPeriodOptionsForYear(selectedBsYear, currentBs),
    [selectedBsYear, currentBs]
  );
  const [selectedPeriodCode, setSelectedPeriodCode] = useState<string>(
    () => getBsPeriodOptionsForYear(currentBs.year, currentBs)[0]?.value ?? ''
  );

  // Keep selectedPeriodCode aligned when changing BS year
  useEffect(() => {
    if (!periodOptions.some((p) => p.value === selectedPeriodCode)) {
      setSelectedPeriodCode(periodOptions[0]?.value ?? '');
    }
  }, [periodOptions, selectedPeriodCode]);

  const selectedPeriod = useMemo(
    () => periodOptions.find((p) => p.value === selectedPeriodCode) ?? periodOptions[0] ?? null,
    [periodOptions, selectedPeriodCode]
  );

  const selectedDataset = useMemo(
    () => templates.find((t) => t.id === selectedDatasetId) ?? null,
    [templates, selectedDatasetId]
  );

  // Loaded dataset form & granular field fetching state
  const [loadedContext, setLoadedContext] = useState<{
    dataset: DatasetTemplateEntry;
    orgUnit: OrgUnitNode;
    period: typeof selectedPeriod;
  } | null>(null);
  const [sanitizedHtml, setSanitizedHtml] = useState<string>('');
  const [fields, setFields] = useState<FieldFetchRecord[]>([]);
  const [formResetVersion, setFormResetVersion] = useState<number>(0);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [loadTemplateError, setLoadTemplateError] = useState<string | null>(null);

  const formFillMode = templateIndexMeta?.formFillMode ?? 'at-once';

  // One-by-one async queue execution state (non-blocking UI)
  const [isFetchingQueue, setIsFetchingQueue] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [activeFieldLabel, setActiveFieldLabel] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pausedRef = useRef<boolean>(false);
  const runIdRef = useRef<number>(0);

  // Submission modal & latest submission status banner
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [latestSubmission, setLatestSubmission] = useState<SubmissionResult | null>(null);

  // Load report templates catalog from local DHIS2 DataStore (no target HMIS login required)
  const loadTemplatesFromDataStore = useCallback(async () => {
    setLoadingTemplates(true);
    setTemplateRegistryError(null);
    try {
      const { index, templates: list } = await loadDataStoreTemplateIndex(engine);
      setTemplateIndexMeta(index);
      setTemplates(list);
      setSelectedDatasetId((prev) => {
        if (prev && list.some((item) => item.id === prev)) return prev;
        return list[0]?.id ?? '';
      });
    } catch (err) {
      setTemplateRegistryError(
        err instanceof Error
          ? err.message
          : 'Unable to load report templates from DHIS2 DataStore.'
      );
    } finally {
      setLoadingTemplates(false);
    }
  }, [engine]);

  useEffect(() => {
    void loadTemplatesFromDataStore();
  }, [loadTemplatesFromDataStore]);

  const handleTemplatesChanged = useCallback((nextIndex: DataStoreTemplateIndex) => {
    setTemplateIndexMeta(nextIndex);
    setTemplates(nextIndex.templates);
    setTemplateRegistryError(null);
    setSelectedDatasetId((prev) => {
      if (prev && nextIndex.templates.some((item) => item.id === prev)) return prev;
      return nextIndex.templates[0]?.id ?? '';
    });
    setLoadedContext((prev) => {
      if (!prev) return prev;
      const updated = nextIndex.templates.find((t) => t.id === prev.dataset.id);
      return updated ? { ...prev, dataset: updated } : prev;
    });
  }, []);

  useEffect(() => {
    if (!engine.canManageTemplates && activeTab === 'templates') {
      setActiveTab('form');
    }
  }, [engine.canManageTemplates, activeTab]);

  // Load local DHIS2 OrgUnits & Program Indicators whenever runtime mode changes
  const bootstrapLocalDhis2Metadata = useCallback(async () => {
    setLoadingOrgUnits(true);
    setOrgUnitsError(null);
    try {
      const [{ orgUnits }, indicators] = await Promise.all([
        engine.fetchUserOrgUnits(),
        engine.fetchProgramIndicators(),
      ]);
      setProgramIndicators(indicators);
      setOrgUnitRoots(orgUnits);
      setSelectedOrgUnit(orgUnits.length === 1 && !orgUnits[0].hasChildren ? orgUnits[0] : null);
    } catch (err) {
      setOrgUnitsError(
        err instanceof Error ? err.message : 'Failed to load local DHIS2 metadata.'
      );
      setOrgUnitRoots([]);
    } finally {
      setLoadingOrgUnits(false);
    }
  }, [engine]);

  useEffect(() => {
    bootstrapLocalDhis2Metadata();
  }, [bootstrapLocalDhis2Metadata]);

  const handleLoadOrgUnitChildren = useCallback(
    async (parentId: string) => {
      setOrgUnitRoots((prev) =>
        updateNodeChildren(prev, parentId, (node) => ({
          ...node,
          isLoading: true,
          loadError: undefined,
        }))
      );
      try {
        const children = await engine.fetchOrgUnitChildren(parentId);
        setOrgUnitRoots((prev) =>
          updateNodeChildren(prev, parentId, (node) => ({
            ...node,
            children,
            isLoaded: true,
            isLoading: false,
          }))
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load child units.';
        setOrgUnitRoots((prev) =>
          updateNodeChildren(prev, parentId, (node) => ({
            ...node,
            isLoading: false,
            loadError: msg,
          }))
        );
      }
    },
    [engine]
  );

  const handleInspectAudit = useCallback(() => {
    setActiveTab('form');
    setAuditExpanded(true);
    window.requestAnimationFrame(() => {
      auditSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  // Pause / Resume / Cancel helpers for the one-by-one field fetch loop
  const togglePause = () => {
    pausedRef.current = !pausedRef.current;
    setIsPaused(pausedRef.current);
  };

  const cancelFetching = () => {
    runIdRef.current += 1;
    pausedRef.current = false;
    setIsPaused(false);
    abortControllerRef.current?.abort();
    setIsFetchingQueue(false);
    setActiveFieldLabel(null);
  };

  // Core one-by-one field fetcher (processes a list of fields sequentially without blocking UI)
  const runFieldQueue = useCallback(
    async (
      targetFields: FieldFetchRecord[],
      orgUnitId: string,
      adStartDate: string,
      adEndDate: string
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const currentRunId = ++runIdRef.current;
      pausedRef.current = false;
      setIsPaused(false);
      setIsFetchingQueue(true);

      try {
        for (const item of targetFields) {
          if (controller.signal.aborted || runIdRef.current !== currentRunId) break;
          if (!item.programIndicatorId) continue;

          // Respect user pause without blocking the main thread
          while (pausedRef.current && !controller.signal.aborted && runIdRef.current === currentRunId) {
            await new Promise((r) => setTimeout(r, 120));
          }
          if (controller.signal.aborted || runIdRef.current !== currentRunId) break;

          const nextAttempt = item.attempts + 1;
          setActiveFieldLabel(item.label);

          setFields((prev) =>
            prev.map((f) =>
              f.domId === item.domId
                ? { ...f, status: 'fetching', errorMessage: undefined, attempts: nextAttempt }
                : f
            )
          );

          // Yield a frame so DOM highlights and user clicks remain crisp
          await yieldToBrowserFrame();

          try {
            const result = await engine.fetchSingleProgramIndicatorValue({
              programIndicatorId: item.programIndicatorId,
              orgUnitId,
              startDate: adStartDate,
              endDate: adEndDate,
              attempt: nextAttempt,
              signal: controller.signal,
            });

            if (controller.signal.aborted || runIdRef.current !== currentRunId) break;

            setFields((prev) =>
              prev.map((f) =>
                f.domId === item.domId
                  ? {
                      ...f,
                      status: 'success',
                      value: result.value,
                      durationMs: result.durationMs,
                      errorMessage: undefined,
                    }
                  : f
              )
            );
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') break;
            if (runIdRef.current !== currentRunId) break;

            const errorMsg =
              err instanceof Error ? err.message : 'Analytics request failed for this field.';

            setFields((prev) =>
              prev.map((f) =>
                f.domId === item.domId
                  ? {
                      ...f,
                      status: 'error',
                      value: null,
                      errorMessage: errorMsg,
                    }
                  : f
              )
            );
          }
        }
      } finally {
        if (runIdRef.current === currentRunId) {
          setIsFetchingQueue(false);
          setIsPaused(false);
          setActiveFieldLabel(null);
        }
      }
    },
    [engine]
  );

  // Load selected HTML dataset template from DHIS2 DataStore and begin one-by-one field fetching
  const handleLoadAndVerify = useCallback(async () => {
    if (!selectedDataset || !selectedOrgUnit || !selectedPeriod) return;

    cancelFetching();
    setLoadTemplateError(null);
    setLatestSubmission(null);
    setSelectedFieldId(null);
    setAuditExpanded(false);

    try {
      const rawHtml = await loadDataStoreTemplateHtml(engine, selectedDataset.id);
      const parsed = sanitizeAndParseDatasetHtml(rawHtml, programIndicators);

      setSanitizedHtml(parsed.sanitizedHtml);
      setFields(parsed.fields);
      setFormResetVersion((prev) => prev + 1);
      setLoadedContext({
        dataset: selectedDataset,
        orgUnit: selectedOrgUnit,
        period: selectedPeriod,
      });
      setActiveTab('form');

      const mappedFields = parsed.fields.filter((f) => Boolean(f.programIndicatorId));
      if (mappedFields.length > 0) {
        await runFieldQueue(
          mappedFields,
          selectedOrgUnit.id,
          selectedPeriod.adStartDate,
          selectedPeriod.adEndDate
        );
      }
    } catch (err) {
      setLoadTemplateError(
        err instanceof Error ? err.message : 'Failed to load dataset template from DHIS2 DataStore.'
      );
    }
  }, [engine, selectedDataset, selectedOrgUnit, selectedPeriod, programIndicators, runFieldQueue]);

  // Retry a single field directly without disturbing other loaded values
  const handleRetrySingleField = useCallback(
    async (domId: string) => {
      if (!loadedContext || !loadedContext.period) return;
      const target = fields.find((f) => f.domId === domId);
      if (!target || !target.programIndicatorId) return;

      const nextAttempt = target.attempts + 1;
      setFields((prev) =>
        prev.map((f) =>
          f.domId === domId
            ? { ...f, status: 'fetching', errorMessage: undefined, attempts: nextAttempt }
            : f
        )
      );

      try {
        const result = await engine.fetchSingleProgramIndicatorValue({
          programIndicatorId: target.programIndicatorId,
          orgUnitId: loadedContext.orgUnit.id,
          startDate: loadedContext.period.adStartDate,
          endDate: loadedContext.period.adEndDate,
          attempt: nextAttempt,
        });

        setFields((prev) =>
          prev.map((f) =>
            f.domId === domId
              ? {
                  ...f,
                  status: 'success',
                  value: result.value,
                  durationMs: result.durationMs,
                  errorMessage: undefined,
                }
              : f
          )
        );
      } catch (err) {
        setFields((prev) =>
          prev.map((f) =>
            f.domId === domId
              ? {
                  ...f,
                  status: 'error',
                  value: null,
                  errorMessage:
                    err instanceof Error ? err.message : 'Retry failed for this indicator.',
                }
              : f
          )
        );
      }
    },
    [engine, fields, loadedContext]
  );

  const handleRetryAllFailed = useCallback(async () => {
    if (!loadedContext || !loadedContext.period) return;
    const failedFields = fields.filter((f) => f.status === 'error' && f.programIndicatorId);
    if (failedFields.length === 0) return;
    await runFieldQueue(
      failedFields,
      loadedContext.orgUnit.id,
      loadedContext.period.adStartDate,
      loadedContext.period.adEndDate
    );
  }, [fields, loadedContext, runFieldQueue]);

  // Derived granular metrics
  const stats = useMemo(() => {
    let mappedTotal = 0;
    let processed = 0;
    let loaded = 0;
    let failed = 0;
    let unmapped = 0;
    let nonZeroCount = 0;

    for (const f of fields) {
      if (f.status === 'unmapped') {
        unmapped++;
      } else {
        mappedTotal++;
        if (f.status === 'success') {
          processed++;
          loaded++;
          if (f.value !== null && f.value !== 0) {
            nonZeroCount++;
          }
        } else if (f.status === 'error') {
          processed++;
          failed++;
        }
      }
    }

    const percent = mappedTotal === 0 ? 0 : Math.round((processed / mappedTotal) * 100);
    return { total: fields.length, mappedTotal, processed, loaded, failed, unmapped, nonZeroCount, percent };
  }, [fields]);

  // Assemble DHIS2 non-zero dataValues[] (matching original repo's rule: !isNaN && !== 0)
  const validDataValues = useMemo<DataValueItem[]>(() => {
    return fields
      .filter((f) => f.status === 'success' && f.value !== null && !Number.isNaN(f.value) && f.value !== 0)
      .map((f) => ({
        dataElement: f.dataElementId,
        categoryOptionCombo: f.categoryOptionComboId,
        value: f.value as number,
      }));
  }, [fields]);

  const canOpenSubmitModal =
    Boolean(loadedContext && loadedContext.period) &&
    !loadedContext?.period?.isCurrent &&
    !isFetchingQueue &&
    Boolean(loadedContext?.orgUnit.code);

  const submitDisabledReason = useMemo(() => {
    if (!loadedContext) return 'Load a dataset first to submit to HMIS.';
    if (loadedContext.period?.isCurrent) {
      return 'Current BS month is locked to verification only. Choose a past month to submit.';
    }
    if (isFetchingQueue) return 'Wait for field fetching to finish or cancel before submitting.';
    if (!loadedContext.orgUnit.code) {
      return 'Selected Organisation Unit is missing an HMIS code.';
    }
    return '';
  }, [loadedContext, isFetchingQueue]);

  return (
    <div className="flex-1 flex flex-col bg-[#F8FAFC] text-slate-900 min-h-0">
      {/* Main Split Workspace: Sticky Card Sidebar + Dataset Verification Canvas */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 items-start p-5 lg:p-6 gap-5 lg:gap-6">
        {/* Left Configuration Sidebar (Card style matching main blocks, content height, sticky on scroll) */}
        <aside
          className={`w-full md:w-[296px] lg:w-[312px] md:shrink-0 bg-white border border-slate-200 rounded-lg p-5 space-y-5 md:sticky md:overflow-y-auto ${
            engine.isNativeHost
              ? 'md:top-5 lg:top-6 md:max-h-[calc(100vh-2.5rem)] lg:max-h-[calc(100vh-3rem)]'
              : 'md:top-14 lg:top-15 md:max-h-[calc(100vh-4.75rem)] lg:max-h-[calc(100vh-5.25rem)]'
          }`}
        >
          {/* 1. Dataset Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="dataset-template-select"
                className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                Datasets
              </label>
              {engine.canManageTemplates && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveTab((prev) => (prev === 'templates' ? 'form' : 'templates'))
                  }
                  className={`text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'templates'
                      ? 'text-slate-700 hover:text-slate-900'
                      : 'text-[#0D5FA8] hover:underline'
                  }`}
                >
                  {activeTab === 'templates' ? '← Back to Form' : 'Manage Templates'}
                </button>
              )}
            </div>

            {loadingTemplates ? (
              <div className="h-9 px-3 flex items-center gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-md">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400 shrink-0" />
                <span>Loading templates…</span>
              </div>
            ) : templateRegistryError ? (
              <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md space-y-1.5">
                <p>{templateRegistryError}</p>
                <button
                  type="button"
                  onClick={() => void loadTemplatesFromDataStore()}
                  className="font-semibold text-red-800 hover:underline"
                >
                  Retry
                </button>
              </div>
            ) : templates.length === 0 ? (
              <div className="p-3 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                <p>
                  {engine.canManageTemplates
                    ? 'No report templates synced yet.'
                    : 'No report templates configured yet. Contact your DHIS2 administrator.'}
                </p>
                {engine.canManageTemplates && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('templates')}
                    className="inline-flex items-center justify-center px-2.5 py-1.5 text-xs font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors whitespace-nowrap"
                  >
                    Manage Templates
                  </button>
                )}
              </div>
            ) : (
              <select
                id="dataset-template-select"
                value={selectedDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                className="w-full h-9 px-2.5 text-[13px] bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
              >
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* 2. Organisation Unit Tree */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Organisation Unit</span>
              {selectedOrgUnit && (
                <span className="text-[11px] text-[#0D5FA8] font-medium truncate max-w-[140px]">
                  {selectedOrgUnit.displayName}
                </span>
              )}
            </div>
            <OrgUnitTree
              roots={orgUnitRoots}
              selectedOrgUnit={selectedOrgUnit}
              loadingRoots={loadingOrgUnits}
              rootsError={orgUnitsError}
              onSelect={setSelectedOrgUnit}
              onLoadChildren={handleLoadOrgUnitChildren}
              onRetryRoots={bootstrapLocalDhis2Metadata}
            />
          </div>

          {/* 3. Bikram Sambat Reporting Period (Includes Current Month) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="bs-period-select"
                className="font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                Reporting Period (BS)
              </label>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                BS {selectedBsYear}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={selectedBsYear <= BS_MIN_YEAR}
                onClick={() => setSelectedBsYear((y) => Math.max(BS_MIN_YEAR, y - 1))}
                className="h-9 w-9 flex items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 shrink-0"
                title="Previous BS Year"
                aria-label="Previous BS Year"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <select
                id="bs-period-select"
                value={selectedPeriodCode}
                onChange={(e) => setSelectedPeriodCode(e.target.value)}
                className="flex-1 min-w-0 h-9 px-2.5 text-[13px] bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
              >
                {periodOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                    {opt.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={selectedBsYear >= currentBs.year}
                onClick={() => setSelectedBsYear((y) => Math.min(currentBs.year, y + 1))}
                className="h-9 w-9 flex items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 shrink-0"
                title="Next BS Year"
                aria-label="Next BS Year"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {selectedPeriod && (
              <div className="text-[11px] space-y-1">
                <div className="text-slate-500 font-mono tabular-nums">
                  AD Range: {selectedPeriod.adStartDate} → {selectedPeriod.adEndDate}
                </div>
                {selectedPeriod.isCurrent && (
                  <div className="text-amber-700 font-medium">
                    Current month — local verification only (submission disabled)
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary Sidebar Load CTA */}
          <div className="pt-2 space-y-2">
            <button
              type="button"
              disabled={!selectedDataset || !selectedOrgUnit || !selectedPeriod}
              onClick={handleLoadAndVerify}
              className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {isFetchingQueue ? 'Restart Field Fetch' : 'Load Data'}
            </button>

            {!engine.isNativeHost && (
              <div className="pt-3 border-t border-slate-100">
                <a
                  href="./hmis-reporting-capture-to-aggregate.zip"
                  download="hmis-reporting-capture-to-aggregate.zip"
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#2C6693]" />
                  Download DHIS2 App (.zip)
                </a>
              </div>
            )}
          </div>
        </aside>

        {/* Main Right Dataset Verification Canvas */}
        <main className="flex-1 w-full min-w-0 space-y-5">
          {loadTemplateError && (
            <div className="flex items-start gap-2.5 p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{loadTemplateError}</span>
            </div>
          )}

          {activeTab === 'templates' && engine.canManageTemplates ? (
            <TemplateManager
              templates={templates}
              formFillMode={formFillMode}
              lastSourceUrl={templateIndexMeta?.lastSourceUrl}
              updatedAt={templateIndexMeta?.updatedAt}
              updatedBy={templateIndexMeta?.updatedBy}
              loading={loadingTemplates}
              error={templateRegistryError}
              onTemplatesChanged={handleTemplatesChanged}
              onReloadIndex={loadTemplatesFromDataStore}
              onBack={() => setActiveTab('form')}
            />
          ) : !loadedContext ? (
            <SelectionSummaryPanel
              selectedDataset={selectedDataset}
              selectedOrgUnit={selectedOrgUnit}
              selectedPeriod={selectedPeriod}
              canLoad={Boolean(selectedDataset && selectedOrgUnit && selectedPeriod)}
              canManageTemplates={engine.canManageTemplates}
              hasTemplates={templates.length > 0}
              onQuickLoad={handleLoadAndVerify}
              onOpenTemplateManager={() => setActiveTab('templates')}
            />
          ) : (
            <div className="space-y-5">
              {/* Active Dataset Context & Non-Blocking Progress Bar */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <h1 className="text-lg font-bold text-slate-900 tracking-tight leading-snug">
                      {loadedContext.dataset.name}
                    </h1>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                      <span className="font-medium text-slate-900">
                        {loadedContext.orgUnit.displayName}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono">
                        Code: {loadedContext.orgUnit.code || 'Missing'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-medium text-slate-900">
                        {loadedContext.period?.label}
                      </span>
                      <button
                        type="button"
                        onClick={handleInspectAudit}
                        title={
                          isFetchingQueue
                            ? activeFieldLabel
                              ? `Fetching: ${activeFieldLabel}`
                              : 'Fetching indicator values…'
                            : 'Open Process Audit details'
                        }
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          isFetchingQueue
                            ? isPaused
                              ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                              : 'bg-blue-50 border-blue-200 text-[#0D5FA8] hover:bg-blue-100'
                            : stats.failed > 0
                              ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {isFetchingQueue ? (
                          isPaused ? (
                            <>
                              <Pause className="w-3 h-3 shrink-0" />
                              <span>
                                Paused {stats.processed}/{stats.mappedTotal} ({stats.percent}%)
                              </span>
                            </>
                          ) : (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                              <span>
                                Loading {stats.processed}/{stats.mappedTotal} ({stats.percent}%)
                              </span>
                            </>
                          )
                        ) : stats.failed > 0 ? (
                          <>
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>Completed · {stats.failed} failed</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>Completed</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Queue Controls + Secondary Submit Action */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isFetchingQueue && (
                      <>
                        <button
                          type="button"
                          onClick={togglePause}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          {isPaused ? (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              Pause
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={cancelFetching}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap shrink-0"
                        >
                          <Square className="w-3.5 h-3.5" />
                          Stop
                        </button>
                      </>
                    )}

                    {!isFetchingQueue && stats.failed > 0 && (
                      <button
                        type="button"
                        onClick={handleRetryAllFailed}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 whitespace-nowrap shrink-0"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        Retry Failed ({stats.failed})
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canOpenSubmitModal}
                      title={submitDisabledReason || 'Submit aggregate JSON to target HMIS'}
                      onClick={() => setSubmitModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {loadedContext.period?.isCurrent ? (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          Verification Only (Current Month)
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          Submit to HMIS ({validDataValues.length} values)
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Non-Blocking Failure Warning */}
                {stats.failed > 0 && !isFetchingQueue && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-900">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>
                          {stats.failed} field{stats.failed === 1 ? '' : 's'} failed to fetch
                        </strong>{' '}
                        and are highlighted in red below. You can retry failed fields individually or
                        proceed with submitting the {validDataValues.length} valid non-zero values.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleInspectAudit}
                      className="font-semibold text-red-700 hover:underline whitespace-nowrap shrink-0"
                    >
                      Inspect failed fields
                    </button>
                  </div>
                )}
              </div>

              {/* Persistent Post-Submission Result Summary */}
              {latestSubmission && (
                <div
                  className={`rounded-lg border p-4 space-y-3 ${
                    latestSubmission.status === 'SUCCESS'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : latestSubmission.status === 'WARNING'
                        ? 'border-amber-300 bg-amber-50 text-amber-950'
                        : 'border-red-200 bg-red-50 text-red-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {latestSubmission.status === 'SUCCESS' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : latestSubmission.status === 'WARNING' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-600" />
                      )}
                      Latest HMIS Submission: {latestSubmission.status}
                    </div>
                    <div className="text-xs font-mono tabular-nums opacity-80">
                      {latestSubmission.targetUrl} · HTTP {latestSubmission.httpStatus || 'ERR'}
                    </div>
                  </div>

                  {latestSubmission.description && (
                    <p className="text-xs">{latestSubmission.description}</p>
                  )}

                  {latestSubmission.importCount && (
                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                      <span>Imported: <strong>{latestSubmission.importCount.imported}</strong></span>
                      <span>Updated: <strong>{latestSubmission.importCount.updated}</strong></span>
                      <span>Ignored: <strong>{latestSubmission.importCount.ignored}</strong></span>
                      <span>Deleted: <strong>{latestSubmission.importCount.deleted}</strong></span>
                    </div>
                  )}

                  {latestSubmission.conflicts.length > 0 && (
                    <div className="text-xs space-y-1 pt-1 border-t border-current/15">
                      <div className="font-semibold">
                        Error / Conflict Details ({latestSubmission.conflicts.length}):
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {latestSubmission.conflicts.slice(0, 5).map((c, idx) => (
                          <li key={idx}>
                            {c.object ? `[${c.object}] ` : ''}
                            {c.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-5">
                <HtmlFormViewport
                  sanitizedHtml={sanitizedHtml}
                  fields={fields}
                  selectedFieldId={selectedFieldId}
                  fillMode={formFillMode}
                  isFetchingQueue={isFetchingQueue}
                  resetVersion={formResetVersion}
                  onSelectField={setSelectedFieldId}
                />

                <div ref={auditSectionRef}>
                  <FieldAuditPanel
                    fields={fields}
                    selectedFieldId={selectedFieldId}
                    isFetchingAll={isFetchingQueue}
                    isPaused={isPaused}
                    activeFieldLabel={activeFieldLabel}
                    isExpanded={auditExpanded}
                    onToggleExpand={() => setAuditExpanded((prev) => !prev)}
                    onSelectField={setSelectedFieldId}
                    onRetrySingleField={handleRetrySingleField}
                    onRetryAllFailed={handleRetryAllFailed}
                  />
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Target HMIS Credentials / PAT & Completeness Submission Modal */}
      {loadedContext && loadedContext.period && (
        <SubmitHmisModal
          open={submitModalOpen}
          dataset={loadedContext.dataset}
          orgUnit={loadedContext.orgUnit}
          period={loadedContext.period}
          dataValues={validDataValues}
          failedFieldCount={stats.failed}
          unmappedFieldCount={stats.unmapped}
          onClose={() => setSubmitModalOpen(false)}
          onSubmitted={(result) => setLatestSubmission(result)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <Dhis2DataProvider>
      <Dhis2AppShell>
        <HmisReportingWorkspace />
      </Dhis2AppShell>
    </Dhis2DataProvider>
  );
}
