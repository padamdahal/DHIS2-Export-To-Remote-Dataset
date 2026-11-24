import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  Database,
  Globe,
  History,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Unplug,
  User,
  X,
} from 'lucide-react';
import {
  autocorrectHmisUrl,
  getLastUsedHmisUrl,
  loadSavedHmisUrls,
  rememberHmisUrl,
  removeSavedHmisUrl,
} from '../lib/urlAutocorrect';
import { useDhis2Engine } from '../services/dhis2Runtime';
import {
  fetchTargetHmisDatasetCatalog,
  fetchTargetHmisDatasetForm,
} from '../services/hmisTargetClient';
import {
  deleteTemplateFromDataStore,
  savePulledTemplateToDataStore,
  saveTemplateIndexMetadata,
} from '../services/templateLoader';
import type {
  DatasetTemplateEntry,
  DataStoreTemplateIndex,
  FormFillMode,
  HmisAuthMethod,
  HmisCredentials,
  RemoteHmisDatasetSummary,
} from '../types/hmis';

interface TemplateManagerProps {
  templates: DatasetTemplateEntry[];
  formFillMode: FormFillMode;
  lastSourceUrl?: string;
  updatedAt?: string;
  updatedBy?: string;
  loading: boolean;
  error: string | null;
  onTemplatesChanged: (nextIndex: DataStoreTemplateIndex) => void;
  onReloadIndex: () => Promise<void>;
  onBack?: () => void;
}

interface PullProgressState {
  active: boolean;
  total: number;
  completed: number;
  currentLabel: string;
}

interface PullOutcome {
  succeeded: number;
  failed: Array<{ id: string; name: string; error: string }>;
  stoppedEarly: boolean;
}

type RemoteFilterMode = 'all' | 'unsynced' | 'synced';

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export function TemplateManager({
  templates,
  formFillMode,
  lastSourceUrl,
  updatedAt,
  updatedBy,
  loading,
  error,
  onTemplatesChanged,
  onReloadIndex,
  onBack,
}: TemplateManagerProps) {
  const engine = useDhis2Engine();

  // Synced templates table controls
  const [syncedSearch, setSyncedSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingMetaId, setSavingMetaId] = useState<string | null>(null);
  const [savingFillMode, setSavingFillMode] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [tableNotice, setTableNotice] = useState<{
    tone: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);

  // Target HMIS connection state (credentials kept in memory only)
  const connectSectionRef = useRef<HTMLDivElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const [urlInput, setUrlInput] = useState<string>(() => lastSourceUrl || getLastUsedHmisUrl());
  const [savedUrls, setSavedUrls] = useState<string[]>(() => loadSavedHmisUrls());
  const [showUrlHistory, setShowUrlHistory] = useState(false);

  const [authMethod, setAuthMethod] = useState<HmisAuthMethod>('basic');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pat, setPat] = useState('');

  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectedServer, setConnectedServer] = useState<{
    url: string;
    user: string;
  } | null>(null);

  // Remote datasets catalog & selection state
  const [remoteDatasets, setRemoteDatasets] = useState<RemoteHmisDatasetSummary[]>([]);
  const [remoteSearch, setRemoteSearch] = useState('');
  const [remoteFilter, setRemoteFilter] = useState<RemoteFilterMode>('all');
  const [selectedRemoteIds, setSelectedRemoteIds] = useState<Set<string>>(new Set());

  // Sequential pull progress & results
  const [pullProgress, setPullProgress] = useState<PullProgressState>({
    active: false,
    total: 0,
    completed: 0,
    currentLabel: '',
  });
  const [pullOutcome, setPullOutcome] = useState<PullOutcome | null>(null);
  const stopPullRef = useRef(false);

  // Sync default URL if lastSourceUrl arrives after initial render and user hasn't connected
  useEffect(() => {
    if (lastSourceUrl && !connectedServer) {
      setUrlInput((prev) => prev || lastSourceUrl);
    }
  }, [lastSourceUrl, connectedServer]);

  // Clear credentials from memory on unmount
  useEffect(() => {
    return () => {
      stopPullRef.current = true;
      setUsername('');
      setPassword('');
      setPat('');
    };
  }, []);

  const urlCheck = useMemo(() => autocorrectHmisUrl(urlInput), [urlInput]);

  const syncedIdSet = useMemo(() => new Set(templates.map((t) => t.id)), [templates]);

  const filteredSyncedTemplates = useMemo(() => {
    const q = syncedSearch.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q)
    );
  }, [templates, syncedSearch]);

  const filteredRemoteDatasets = useMemo(() => {
    const q = remoteSearch.trim().toLowerCase();
    return remoteDatasets.filter((ds) => {
      const isSynced = syncedIdSet.has(ds.id);
      if (remoteFilter === 'synced' && !isSynced) return false;
      if (remoteFilter === 'unsynced' && isSynced) return false;
      if (!q) return true;
      return (
        ds.name.toLowerCase().includes(q) ||
        ds.id.toLowerCase().includes(q) ||
        (ds.code && ds.code.toLowerCase().includes(q)) ||
        (ds.dataEntryForm?.name && ds.dataEntryForm.name.toLowerCase().includes(q))
      );
    });
  }, [remoteDatasets, remoteSearch, remoteFilter, syncedIdSet]);

  const currentCredentials = (): HmisCredentials => ({
    method: authMethod,
    username,
    password,
    pat,
  });

  // --- Synced Templates Actions ---

  const handleStartRename = (tpl: DatasetTemplateEntry) => {
    setConfirmDeleteId(null);
    setEditingId(tpl.id);
    setEditingName(tpl.name);
    setTableNotice(null);
  };

  const handleCommitRename = async (tplId: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setTableNotice({ tone: 'error', text: 'Template display name cannot be empty.' });
      return;
    }
    setSavingMetaId(tplId);
    setTableNotice(null);
    try {
      const updated = templates.map((t) => (t.id === tplId ? { ...t, name: trimmed } : t));
      const nextIndex = await saveTemplateIndexMetadata(
        engine,
        updated,
        lastSourceUrl,
        formFillMode
      );
      onTemplatesChanged(nextIndex);
      setEditingId(null);
      setEditingName('');
    } catch (err) {
      setTableNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to save template name.',
      });
    } finally {
      setSavingMetaId(null);
    }
  };

  const handleChangeFillMode = async (nextMode: FormFillMode) => {
    if (nextMode === formFillMode || savingFillMode) return;
    setSavingFillMode(true);
    setTableNotice(null);
    try {
      const nextIndex = await saveTemplateIndexMetadata(
        engine,
        templates,
        lastSourceUrl,
        nextMode
      );
      onTemplatesChanged(nextIndex);
    } catch (err) {
      setTableNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to save form fill preference.',
      });
    } finally {
      setSavingFillMode(false);
    }
  };

  const handleMoveTemplate = async (indexInFullList: number, direction: -1 | 1) => {
    const targetIdx = indexInFullList + direction;
    if (targetIdx < 0 || targetIdx >= templates.length) return;

    const reordered = [...templates];
    const [moved] = reordered.splice(indexInFullList, 1);
    reordered.splice(targetIdx, 0, moved);

    setSavingMetaId(moved.id);
    setTableNotice(null);
    try {
      const nextIndex = await saveTemplateIndexMetadata(
        engine,
        reordered,
        lastSourceUrl,
        formFillMode
      );
      onTemplatesChanged(nextIndex);
    } catch (err) {
      setTableNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to update template order.',
      });
    } finally {
      setSavingMetaId(null);
    }
  };

  const handleDeleteTemplate = async (datasetId: string) => {
    setDeletingId(datasetId);
    setTableNotice(null);
    try {
      const nextIndex = await deleteTemplateFromDataStore(engine, {
        datasetId,
        existingTemplates: templates,
        lastSourceUrl,
        formFillMode,
      });
      onTemplatesChanged(nextIndex);
      setConfirmDeleteId(null);
      setTableNotice({ tone: 'success', text: 'Template removed from DHIS2 DataStore.' });
    } catch (err) {
      setTableNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete template from DataStore.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  // --- Target HMIS Connection & Pull Actions ---

  const handleConnectTarget = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setConnectError(null);
    setPullOutcome(null);

    if (!urlCheck.isValid) {
      setConnectError(urlCheck.error || 'Enter a valid target HMIS URL.');
      return;
    }

    const cleanUrl = urlCheck.normalized;
    setUrlInput(cleanUrl);
    setConnecting(true);

    try {
      const result = await fetchTargetHmisDatasetCatalog({
        targetBaseUrl: cleanUrl,
        credentials: currentCredentials(),
      });
      setSavedUrls(rememberHmisUrl(cleanUrl));
      setConnectedServer({ url: cleanUrl, user: result.authenticatedUser });
      setRemoteDatasets(result.datasets);
      setSelectedRemoteIds(new Set());
      setShowUrlHistory(false);
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to connect to target HMIS server.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectTarget = () => {
    stopPullRef.current = true;
    setConnectedServer(null);
    setRemoteDatasets([]);
    setSelectedRemoteIds(new Set());
    setConnectError(null);
    setPullOutcome(null);
    setUsername('');
    setPassword('');
    setPat('');
  };

  const runSequentialPull = async (
    items: Array<{ id: string; name: string }>,
    sourceServerUrl: string
  ) => {
    if (items.length === 0) return;

    stopPullRef.current = false;
    setPullOutcome(null);
    setTableNotice(null);
    setPullProgress({
      active: true,
      total: items.length,
      completed: 0,
      currentLabel: items[0].name,
    });

    const creds = currentCredentials();
    let workingTemplates = [...templates];
    let succeeded = 0;
    const failed: Array<{ id: string; name: string; error: string }> = [];
    let stoppedEarly = false;

    for (let i = 0; i < items.length; i++) {
      if (stopPullRef.current) {
        stoppedEarly = true;
        break;
      }

      const item = items[i];
      setPullProgress({
        active: true,
        total: items.length,
        completed: i,
        currentLabel: item.name,
      });

      await yieldFrame();

      try {
        const detail = await fetchTargetHmisDatasetForm({
          targetBaseUrl: sourceServerUrl,
          credentials: creds,
          datasetId: item.id,
        });

        const { nextIndex } = await savePulledTemplateToDataStore(engine, {
          detail,
          sourceUrl: sourceServerUrl,
          existingTemplates: workingTemplates,
          formFillMode,
        });

        workingTemplates = nextIndex.templates;
        onTemplatesChanged(nextIndex);
        succeeded++;
      } catch (err) {
        failed.push({
          id: item.id,
          name: item.name,
          error: err instanceof Error ? err.message : 'Failed to sync template.',
        });
      }

      setPullProgress({
        active: true,
        total: items.length,
        completed: i + 1,
        currentLabel: item.name,
      });
    }

    setPullProgress({
      active: false,
      total: items.length,
      completed: items.length,
      currentLabel: '',
    });

    setPullOutcome({ succeeded, failed, stoppedEarly });
    if (succeeded > 0) {
      setSelectedRemoteIds(new Set());
    }
  };

  const handleRefreshAll = async () => {
    if (templates.length === 0) return;
    if (!connectedServer) {
      const preferredUrl = lastSourceUrl || templates.find((t) => t.sourceUrl)?.sourceUrl;
      if (preferredUrl) {
        setUrlInput(preferredUrl);
      }
      setTableNotice({
        tone: 'info',
        text: 'Connect to your target HMIS server below to refresh all templates.',
      });
      connectSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      urlInputRef.current?.focus();
      return;
    }

    await runSequentialPull(
      templates.map((t) => ({ id: t.id, name: t.name })),
      connectedServer.url
    );
  };

  const handlePullSelected = async () => {
    if (!connectedServer || selectedRemoteIds.size === 0) return;
    const targets = remoteDatasets
      .filter((ds) => selectedRemoteIds.has(ds.id))
      .map((ds) => ({ id: ds.id, name: ds.name }));
    await runSequentialPull(targets, connectedServer.url);
  };

  const toggleRemoteSelection = (datasetId: string) => {
    setSelectedRemoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(datasetId)) next.delete(datasetId);
      else next.add(datasetId);
      return next;
    });
  };

  const visibleSelectedCount = useMemo(
    () => filteredRemoteDatasets.filter((ds) => selectedRemoteIds.has(ds.id)).length,
    [filteredRemoteDatasets, selectedRemoteIds]
  );

  const allVisibleSelected =
    filteredRemoteDatasets.length > 0 && visibleSelectedCount === filteredRemoteDatasets.length;

  const toggleSelectAllVisible = () => {
    setSelectedRemoteIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const ds of filteredRemoteDatasets) next.delete(ds.id);
      } else {
        for (const ds of filteredRemoteDatasets) next.add(ds.id);
      }
      return next;
    });
  };

  const canConnect =
    urlCheck.isValid &&
    (authMethod === 'pat' ? pat.trim().length > 0 : username.trim().length > 0 && password.length > 0);

  return (
    <div className="max-w-5xl space-y-6">
      {/* Section 1: Synced Templates in DHIS2 DataStore */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2.5">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              )}
              <h1 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                <Database className="w-4 h-4 text-[#147CD7] shrink-0" />
                Report Templates
              </h1>
            </div>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 tabular-nums">
              <span>
                {templates.length} {templates.length === 1 ? 'template' : 'templates'} in DHIS2 DataStore
              </span>
              {updatedAt && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    Updated {formatShortDate(updatedAt)}
                    {updatedBy ? ` by ${updatedBy}` : ''}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {templates.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={syncedSearch}
                  onChange={(e) => setSyncedSearch(e.target.value)}
                  placeholder="Search templates…"
                  className="h-8 w-44 pl-8 pr-2.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#147CD7]"
                />
              </div>
            )}

            <button
              type="button"
              disabled={loading || pullProgress.active}
              onClick={() => void onReloadIndex()}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              title="Reload template list from DHIS2 DataStore"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Reload
            </button>

            {templates.length > 0 && (
              <button
                type="button"
                disabled={pullProgress.active}
                onClick={() => void handleRefreshAll()}
                className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <CloudDownload className="w-3.5 h-3.5" />
                Refresh All ({templates.length})
              </button>
            )}
          </div>
        </div>

        {/* Form Fill Mode Preference Bar */}
        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-semibold text-slate-800">Form Fill Mode</div>
            <p className="text-[11px] text-slate-500">
              Requests and Process Audit logging always run field by field. Fill at once is the default; use Cell by cell for debugging.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {savingFillMode && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400 shrink-0" />
            )}
            <div
              role="radiogroup"
              aria-label="Form fill mode"
              className="inline-flex p-0.5 bg-slate-200/70 rounded-md border border-slate-200 text-xs"
            >
              <button
                type="button"
                role="radio"
                aria-checked={formFillMode === 'at-once'}
                disabled={savingFillMode}
                onClick={() => void handleChangeFillMode('at-once')}
                className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                  formFillMode === 'at-once'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fill at once
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={formFillMode === 'cell-by-cell'}
                disabled={savingFillMode}
                onClick={() => void handleChangeFillMode('cell-by-cell')}
                className={`px-3 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                  formFillMode === 'cell-by-cell'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cell by cell
              </button>
            </div>
          </div>
        </div>

        {/* Status / Notice Banners */}
        {error && (
          <div className="px-5 py-3 bg-red-50 border-b border-red-200 flex items-center justify-between gap-3 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void onReloadIndex()}
              className="font-semibold text-red-700 hover:underline whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {tableNotice && (
          <div
            className={`px-5 py-2.5 border-b flex items-center justify-between gap-3 text-xs ${
              tableNotice.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : tableNotice.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-blue-50 border-blue-200 text-[#0D5FA8]'
            }`}
          >
            <span>{tableNotice.text}</span>
            <button
              type="button"
              onClick={() => setTableNotice(null)}
              className="p-0.5 rounded hover:bg-black/5 shrink-0"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Sync Progress Strip */}
        {pullProgress.active && (
          <div className="px-5 py-3 bg-blue-50/70 border-b border-blue-200 space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-[#0D5FA8] font-medium min-w-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate">
                  Syncing {Math.min(pullProgress.completed + 1, pullProgress.total)} of{' '}
                  {pullProgress.total}: {pullProgress.currentLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopPullRef.current = true;
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3" />
                Stop
              </button>
            </div>
            <div className="h-1.5 w-full bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#147CD7] transition-all duration-200"
                style={{
                  width: `${
                    pullProgress.total > 0
                      ? Math.round((pullProgress.completed / pullProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Sync Completion Summary */}
        {pullOutcome && !pullProgress.active && (
          <div
            className={`px-5 py-3 border-b text-xs space-y-2 ${
              pullOutcome.failed.length > 0
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {pullOutcome.failed.length > 0 ? (
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <span>
                  {pullOutcome.stoppedEarly ? 'Sync stopped — ' : 'Sync complete — '}
                  {pullOutcome.succeeded} saved
                  {pullOutcome.failed.length > 0 ? `, ${pullOutcome.failed.length} failed` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPullOutcome(null)}
                className="p-0.5 rounded hover:bg-black/5 shrink-0"
                aria-label="Dismiss sync summary"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {pullOutcome.failed.length > 0 && (
              <ul className="list-disc pl-5 space-y-0.5 text-amber-900">
                {pullOutcome.failed.map((f) => (
                  <li key={f.id}>
                    <span className="font-medium">{f.name}</span> ({f.id}): {f.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Templates Table / Loading / Empty State */}
        {loading && templates.length === 0 ? (
          <div className="p-6 space-y-2.5">
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : templates.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-2">
            <Database className="w-7 h-7 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              No report templates in DHIS2 DataStore yet
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Connect to your target HMIS server below to browse available custom-form datasets and
              pull them directly into your local DHIS2 DataStore.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-2.5 pl-5 pr-2 w-20">Order</th>
                  <th className="py-2.5 px-3">Dataset Name</th>
                  <th className="py-2.5 px-3">UID &amp; Code</th>
                  <th className="py-2.5 px-3 text-right">Fields</th>
                  <th className="py-2.5 px-3">Last Synced</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSyncedTemplates.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No templates match "{syncedSearch}".
                    </td>
                  </tr>
                ) : (
                  filteredSyncedTemplates.map((tpl) => {
                    const fullIdx = templates.findIndex((t) => t.id === tpl.id);
                    const isEditing = editingId === tpl.id;
                    const isSaving = savingMetaId === tpl.id;
                    const isConfirmDelete = confirmDeleteId === tpl.id;
                    const isDeleting = deletingId === tpl.id;

                    return (
                      <tr key={tpl.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 pl-5 pr-2 whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            <span className="w-5 text-slate-400 font-mono tabular-nums">
                              {fullIdx + 1}
                            </span>
                            <button
                              type="button"
                              disabled={
                                fullIdx <= 0 ||
                                Boolean(syncedSearch.trim()) ||
                                Boolean(savingMetaId) ||
                                pullProgress.active
                              }
                              onClick={() => void handleMoveTemplate(fullIdx, -1)}
                              title="Move up"
                              aria-label={`Move ${tpl.name} up`}
                              className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded disabled:opacity-30"
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={
                                fullIdx >= templates.length - 1 ||
                                Boolean(syncedSearch.trim()) ||
                                Boolean(savingMetaId) ||
                                pullProgress.active
                              }
                              onClick={() => void handleMoveTemplate(fullIdx, 1)}
                              title="Move down"
                              aria-label={`Move ${tpl.name} down`}
                              className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded disabled:opacity-30"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 min-w-[220px]">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleCommitRename(tpl.id);
                                  if (e.key === 'Escape') {
                                    setEditingId(null);
                                    setEditingName('');
                                  }
                                }}
                                autoFocus
                                className="h-7 flex-1 min-w-0 px-2 text-xs bg-white border border-[#147CD7] rounded text-slate-900 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleCommitRename(tpl.id)}
                                className="p-1 text-emerald-700 hover:bg-emerald-50 rounded shrink-0"
                                title="Save name"
                              >
                                {isSaving ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => {
                                  setEditingId(null);
                                  setEditingName('');
                                }}
                                className="p-1 text-slate-500 hover:bg-slate-100 rounded shrink-0"
                                title="Cancel rename"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 group">
                              <span className="font-medium text-slate-900">{tpl.name}</span>
                              <button
                                type="button"
                                disabled={pullProgress.active}
                                onClick={() => handleStartRename(tpl)}
                                title="Rename display label"
                                aria-label={`Rename ${tpl.name}`}
                                className="p-1 text-slate-400 hover:text-slate-700 opacity-60 group-hover:opacity-100 rounded shrink-0"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          <div>{tpl.id}</div>
                          {tpl.code && tpl.code !== tpl.id && (
                            <div className="text-[11px] text-slate-400">{tpl.code}</div>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {tpl.fieldCount}
                        </td>

                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap tabular-nums">
                          <div>{formatShortDate(tpl.syncedAt)}</div>
                          {tpl.syncedBy && (
                            <div className="text-[11px] text-slate-400">{tpl.syncedBy}</div>
                          )}
                        </td>

                        <td className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
                          {isConfirmDelete ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span className="text-[11px] text-red-700 font-medium mr-1">
                                Remove?
                              </span>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => void handleDeleteTemplate(tpl.id)}
                                className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                {isDeleting ? 'Removing…' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap shrink-0"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={pullProgress.active || isSaving}
                              onClick={() => {
                                setEditingId(null);
                                setConfirmDeleteId(tpl.id);
                              }}
                              title="Remove template from DHIS2 DataStore"
                              className="px-2 py-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-40 whitespace-nowrap shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 2: Pull Templates from Target HMIS */}
      <section
        ref={connectSectionRef}
        className="bg-white border border-slate-200 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CloudDownload className="w-4 h-4 text-[#147CD7] shrink-0" />
              Pull Templates from Target HMIS
            </h2>
            <p className="text-xs text-slate-500">
              Connect to the national or target DHIS2 HMIS instance to browse custom-form datasets
              and save sanitized copies into your local DataStore. Credentials stay in memory only.
            </p>
          </div>

          {connectedServer && (
            <button
              type="button"
              disabled={pullProgress.active}
              onClick={handleDisconnectTarget}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Unplug className="w-3.5 h-3.5" />
              Disconnect
            </button>
          )}
        </div>

        <div className="p-5 space-y-5">
          {!connectedServer ? (
            <form onSubmit={handleConnectTarget} className="space-y-4 max-w-2xl">
              {/* Target URL Field with Autocorrect + History */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="tpl-target-hmis-url"
                    className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                  >
                    <Globe className="w-3.5 h-3.5 text-slate-400" />
                    Target HMIS Server URL
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowUrlHistory((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0D5FA8] hover:underline"
                  >
                    <History className="w-3 h-3" />
                    Saved URLs ({savedUrls.length})
                  </button>
                </div>

                <div className="relative">
                  <input
                    ref={urlInputRef}
                    id="tpl-target-hmis-url"
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://hmis.gov.np/hmis"
                    autoComplete="url"
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#147CD7]"
                  />

                  {showUrlHistory && savedUrls.length > 0 && (
                    <div className="mt-1.5 bg-white border border-slate-200 rounded-md divide-y divide-slate-100">
                      {savedUrls.map((url) => (
                        <div
                          key={url}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-slate-50"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setUrlInput(url);
                              setShowUrlHistory(false);
                            }}
                            className="flex-1 text-left font-mono text-slate-700 truncate"
                          >
                            {url}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSavedUrls(removeSavedHmisUrl(url))}
                            className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0"
                            title="Remove saved URL"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {urlInput.trim() && urlCheck.wasCorrected && urlCheck.isValid && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded text-xs text-[#0D5FA8]">
                    <span>
                      Suggested URL:{' '}
                      <code className="font-mono font-semibold">{urlCheck.normalized}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() => setUrlInput(urlCheck.normalized)}
                      className="font-semibold underline whitespace-nowrap shrink-0"
                    >
                      Use suggested
                    </button>
                  </div>
                )}

                {urlInput.trim() && !urlCheck.isValid && urlCheck.error && (
                  <p className="text-xs text-red-600">{urlCheck.error}</p>
                )}
              </div>

              {/* Auth Method Switcher */}
              <div className="space-y-3">
                <div className="inline-flex p-0.5 bg-slate-100 rounded-md border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setAuthMethod('basic')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors inline-flex items-center gap-1.5 ${
                      authMethod === 'basic'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    Username &amp; Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMethod('pat')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors inline-flex items-center gap-1.5 ${
                      authMethod === 'pat'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Personal Access Token (PAT)
                  </button>
                </div>

                {authMethod === 'basic' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="tpl-hmis-username"
                        className="text-xs font-medium text-slate-700"
                      >
                        HMIS Username
                      </label>
                      <input
                        id="tpl-hmis-username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        autoComplete="username"
                        placeholder="Enter username"
                        className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="tpl-hmis-password"
                        className="text-xs font-medium text-slate-700"
                      >
                        HMIS Password
                      </label>
                      <input
                        id="tpl-hmis-password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        placeholder="Enter password"
                        className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label
                      htmlFor="tpl-hmis-pat"
                      className="text-xs font-medium text-slate-700"
                    >
                      Personal Access Token
                    </label>
                    <input
                      id="tpl-hmis-pat"
                      type="password"
                      value={pat}
                      onChange={(e) => setPat(e.target.value)}
                      autoComplete="off"
                      placeholder="d2pat_..."
                      className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                    />
                  </div>
                )}
              </div>

              {connectError && (
                <div className="flex items-start gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{connectError}</span>
                </div>
              )}

              <div>
                <button
                  type="submit"
                  disabled={!canConnect || connecting}
                  className="h-9 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {connecting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Connecting…
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      Connect &amp; Browse Datasets
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Connected Server Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md text-xs">
                <div className="flex flex-wrap items-center gap-2 text-slate-700 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-slate-900">{connectedServer.user}</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="font-mono text-slate-600 truncate">{connectedServer.url}</span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-slate-500 tabular-nums">
                    {remoteDatasets.length} custom-form datasets available
                  </span>
                </div>

                <button
                  type="button"
                  disabled={connecting || pullProgress.active}
                  onClick={() => void handleConnectTarget()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0D5FA8] hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${connecting ? 'animate-spin' : ''}`} />
                  Refresh catalog
                </button>
              </div>

              {/* Filter & Search Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={remoteSearch}
                      onChange={(e) => setRemoteSearch(e.target.value)}
                      placeholder="Filter remote datasets…"
                      className="h-8 w-56 pl-8 pr-2.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#147CD7]"
                    />
                  </div>

                  <div className="inline-flex p-0.5 bg-slate-100 rounded-md border border-slate-200 text-xs">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'unsynced', label: 'Not Synced' },
                        { id: 'synced', label: 'Synced' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRemoteFilter(tab.id)}
                        className={`px-2.5 py-1 font-medium rounded transition-colors whitespace-nowrap ${
                          remoteFilter === tab.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-500 tabular-nums">
                    {selectedRemoteIds.size} selected
                  </span>
                  <button
                    type="button"
                    disabled={selectedRemoteIds.size === 0 || pullProgress.active}
                    onClick={() => void handlePullSelected()}
                    className="h-8 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <CloudDownload className="w-3.5 h-3.5" />
                    Pull &amp; Save Selected ({selectedRemoteIds.size})
                  </button>
                </div>
              </div>

              {/* Remote Dataset Checklist Table */}
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="max-h-[380px] overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold z-10">
                      <tr>
                        <th className="py-2 pl-3.5 pr-2 w-10">
                          <input
                            type="checkbox"
                            checked={allVisibleSelected}
                            disabled={filteredRemoteDatasets.length === 0 || pullProgress.active}
                            onChange={toggleSelectAllVisible}
                            aria-label="Select all visible datasets"
                            className="rounded border-slate-300 text-[#147CD7] focus:ring-[#147CD7]"
                          />
                        </th>
                        <th className="py-2 px-3">Dataset Name</th>
                        <th className="py-2 px-3">UID &amp; Code</th>
                        <th className="py-2 pl-3 pr-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRemoteDatasets.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-slate-500">
                            {remoteDatasets.length === 0
                              ? 'No datasets with custom HTML data entry forms were returned by this HMIS server.'
                              : 'No datasets match the current filter.'}
                          </td>
                        </tr>
                      ) : (
                        filteredRemoteDatasets.map((ds) => {
                          const isChecked = selectedRemoteIds.has(ds.id);
                          const isSynced = syncedIdSet.has(ds.id);
                          return (
                            <tr
                              key={ds.id}
                              onClick={() => {
                                if (!pullProgress.active) toggleRemoteSelection(ds.id);
                              }}
                              className={`cursor-pointer transition-colors ${
                                isChecked ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                              }`}
                            >
                              <td className="py-2 pl-3.5 pr-2">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={pullProgress.active}
                                  onChange={() => toggleRemoteSelection(ds.id)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`Select ${ds.name}`}
                                  className="rounded border-slate-300 text-[#147CD7] focus:ring-[#147CD7]"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-medium text-slate-900">{ds.name}</div>
                                {ds.dataEntryForm?.name && ds.dataEntryForm.name !== ds.name && (
                                  <div className="text-[11px] text-slate-400">
                                    Form: {ds.dataEntryForm.name}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                                <span>{ds.id}</span>
                                {ds.code && ds.code !== ds.id && (
                                  <span className="text-slate-400"> · {ds.code}</span>
                                )}
                              </td>
                              <td className="py-2 pl-3 pr-4 text-right whitespace-nowrap font-medium">
                                {isSynced ? (
                                  <span className="text-emerald-700">Synced</span>
                                ) : (
                                  <span className="text-slate-400">New</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
