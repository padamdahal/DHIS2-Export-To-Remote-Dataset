import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Lock,
  Send,
  Server,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  autocorrectHmisUrl,
  getLastUsedHmisUrl,
  loadSavedHmisUrls,
  rememberHmisUrl,
  removeSavedHmisUrl,
} from '../lib/urlAutocorrect';
import {
  runTargetPreflightCheck,
  submitDatasetToTargetHmis,
  type TargetPreflightResult,
} from '../services/hmisTargetClient';
import type {
  BsPeriodOption,
  DatasetTemplateEntry,
  DataValueItem,
  DataValueSetPayload,
  HmisAuthMethod,
  HmisCredentials,
  OrgUnitNode,
  SubmissionResult,
} from '../types/hmis';

interface SubmitHmisModalProps {
  open: boolean;
  dataset: DatasetTemplateEntry;
  orgUnit: OrgUnitNode;
  period: BsPeriodOption;
  dataValues: DataValueItem[];
  failedFieldCount: number;
  unmappedFieldCount: number;
  onClose: () => void;
  onSubmitted: (result: SubmissionResult) => void;
}

type ModalStep = 'credentials' | 'confirm' | 'result';

export function SubmitHmisModal({
  open,
  dataset,
  orgUnit,
  period,
  dataValues,
  failedFieldCount,
  unmappedFieldCount,
  onClose,
  onSubmitted,
}: SubmitHmisModalProps) {
  const [step, setStep] = useState<ModalStep>('credentials');
  const [targetUrlInput, setTargetUrlInput] = useState<string>(() => getLastUsedHmisUrl());
  const [savedUrls, setSavedUrls] = useState<string[]>(() => loadSavedHmisUrls());
  const [showUrlHistory, setShowUrlHistory] = useState(false);

  const [authMethod, setAuthMethod] = useState<HmisAuthMethod>('basic');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pat, setPat] = useState('');

  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<TargetPreflightResult | null>(null);

  const [showJsonPreview, setShowJsonPreview] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null);

  const urlCheck = useMemo(() => autocorrectHmisUrl(targetUrlInput), [targetUrlInput]);

  const assembledPayload = useMemo<DataValueSetPayload>(() => {
    return {
      dataSet: dataset.id,
      orgUnit: preflight?.remoteOrgUnitId || orgUnit.id,
      period: period.value,
      completeDate: new Date().toISOString().slice(0, 10),
      dataValues,
    };
  }, [dataset.id, preflight?.remoteOrgUnitId, orgUnit.id, period.value, dataValues]);

  if (!open) return null;

  const handleApplyAutocorrect = () => {
    if (urlCheck.normalized) {
      setTargetUrlInput(urlCheck.normalized);
    }
  };

  const handleCloseClean = () => {
    // Clear sensitive credentials from React memory upon closing modal
    setPassword('');
    setPat('');
    setCheckError(null);
    setStep('credentials');
    setPreflight(null);
    setSubmissionResult(null);
    onClose();
  };

  const handleVerifyAndCheckCompleteness = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckError(null);

    if (!orgUnit.code) {
      setCheckError(
        `Organisation unit "${orgUnit.displayName}" does not have an HMIS code configured and cannot be matched on the target HMIS.`
      );
      return;
    }

    if (!urlCheck.isValid) {
      setCheckError(urlCheck.error || 'Please enter a valid target HMIS URL.');
      return;
    }

    // Apply autocorrected normalized URL automatically & persist to URL history
    const normalizedUrl = urlCheck.normalized;
    setTargetUrlInput(normalizedUrl);
    setSavedUrls(rememberHmisUrl(normalizedUrl));

    const credentials: HmisCredentials = {
      method: authMethod,
      username,
      password,
      pat,
    };

    if (authMethod === 'basic' && (!username.trim() || !password)) {
      setCheckError('Enter both your target HMIS username and password.');
      return;
    }
    if (authMethod === 'pat' && !pat.trim()) {
      setCheckError('Enter your DHIS2 Personal Access Token (e.g. d2pat_...).');
      return;
    }

    setIsChecking(true);
    try {
      const result = await runTargetPreflightCheck({
        targetBaseUrl: normalizedUrl,
        credentials,
        datasetId: dataset.id,
        period: period.value,
        localOrgUnitCode: orgUnit.code,
      });
      setPreflight(result);
      setStep('confirm');
    } catch (err) {
      setCheckError(
        err instanceof Error ? err.message : 'Unable to connect to the target HMIS server.'
      );
    } finally {
      setIsChecking(false);
    }
  };

  const handleSubmitDataset = async () => {
    if (!preflight) return;
    setIsSubmitting(true);
    setCheckError(null);

    const credentials: HmisCredentials = {
      method: authMethod,
      username,
      password,
      pat,
    };

    try {
      const res = await submitDatasetToTargetHmis({
        targetBaseUrl: urlCheck.normalized,
        credentials,
        payload: assembledPayload,
      });
      setSubmissionResult(res);
      setStep('result');
      onSubmitted(res);
      // Wipe secrets from memory immediately after submission finishes
      setPassword('');
      setPat('');
    } catch (err) {
      const fallbackResult: SubmissionResult = {
        ok: false,
        httpStatus: 0,
        status: 'ERROR',
        description:
          err instanceof Error
            ? err.message
            : 'Network failure while submitting dataset JSON to target HMIS.',
        conflicts: [],
        submittedAt: new Date().toISOString(),
        targetUrl: urlCheck.normalized,
      };
      setSubmissionResult(fallbackResult);
      setStep('result');
      onSubmitted(fallbackResult);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(assembledPayload, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleDownloadJson = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submit-hmis-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-2xl overflow-hidden my-auto">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="submit-hmis-modal-title" className="text-base font-semibold text-slate-900">
              Submit Aggregate Dataset to Target HMIS
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {dataset.name} · {orgUnit.displayName} · {period.label}
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleCloseClean}
            className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-6 text-xs">
          <span
            className={`font-medium ${step === 'credentials' ? 'text-[#147CD7]' : 'text-slate-500'}`}
          >
            1. Target Server &amp; Auth
          </span>
          <span className="text-slate-300">/</span>
          <span
            className={`font-medium ${step === 'confirm' ? 'text-[#147CD7]' : 'text-slate-500'}`}
          >
            2. Completeness &amp; JSON Check
          </span>
          <span className="text-slate-300">/</span>
          <span
            className={`font-medium ${step === 'result' ? 'text-[#147CD7]' : 'text-slate-500'}`}
          >
            3. Import Status
          </span>
        </div>

        <div className="p-6 max-h-[72vh] overflow-y-auto space-y-5">
          {/* STEP 1: CREDENTIALS / PAT & TARGET URL WITH AUTOCORRECT */}
          {step === 'credentials' && (
            <form id="hmis-preflight-form" onSubmit={handleVerifyAndCheckCompleteness} className="space-y-4">
              {failedFieldCount > 0 && (
                <div className="flex items-start gap-2.5 p-3 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">
                      {failedFieldCount} field{failedFieldCount === 1 ? '' : 's'} failed during local fetch.
                    </span>{' '}
                    Submission is not blocked — only the{' '}
                    <span className="font-mono font-semibold tabular-nums">{dataValues.length}</span>{' '}
                    valid non-zero values will be included in the DHIS2 JSON payload.
                  </div>
                </div>
              )}

              {/* Target HMIS URL with Smart Autocorrect & Remembered History */}
              <div className="space-y-1.5">
                <label
                  htmlFor="target-hmis-url"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Target HMIS Server URL
                </label>
                <div className="relative">
                  <Server className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="target-hmis-url"
                    type="text"
                    value={targetUrlInput}
                    onChange={(e) => setTargetUrlInput(e.target.value)}
                    onFocus={() => setShowUrlHistory(true)}
                    onBlur={() => {
                      setTimeout(() => setShowUrlHistory(false), 160);
                    }}
                    placeholder="https://hmis.gov.np/hmis"
                    autoComplete="off"
                    className="w-full h-10 pl-9 pr-3 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#147CD7] focus:ring-2 focus:ring-[#147CD7]/15"
                  />

                  {showUrlHistory && savedUrls.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg z-20 py-1 max-h-48 overflow-y-auto">
                      <div className="px-3 py-1 text-[11px] font-medium text-slate-400">
                        Remembered &amp; Preset HMIS Servers
                      </div>
                      {savedUrls.map((url) => (
                        <div
                          key={url}
                          className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-slate-50"
                        >
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setTargetUrlInput(url);
                              setShowUrlHistory(false);
                            }}
                            className="flex-1 text-left font-mono text-slate-700 hover:text-[#147CD7] truncate"
                          >
                            {url}
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSavedUrls(removeSavedHmisUrl(url));
                            }}
                            className="ml-2 text-slate-400 hover:text-red-600 p-0.5"
                            title="Remove from history"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live Autocorrect Suggestion */}
                {urlCheck.wasCorrected && urlCheck.isValid && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border border-blue-200 bg-blue-50/70 text-xs text-slate-700">
                    <div>
                      <span className="font-medium text-[#0D5FA8]">Autocorrect:</span>{' '}
                      <code className="font-mono text-slate-900">{urlCheck.normalized}</code>
                      {urlCheck.reasons.length > 0 && (
                        <span className="text-slate-500"> ({urlCheck.reasons.join('; ')})</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyAutocorrect}
                      className="text-xs font-semibold text-[#147CD7] hover:underline whitespace-nowrap shrink-0"
                    >
                      Apply now
                    </button>
                  </div>
                )}

                {!urlCheck.isValid && targetUrlInput.trim() && (
                  <p className="text-xs text-red-600">{urlCheck.error}</p>
                )}
              </div>

              {/* Auth Method Toggle */}
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  Authentication Method
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    onClick={() => setAuthMethod('basic')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded transition-colors ${
                      authMethod === 'basic'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Username &amp; Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMethod('pat')}
                    className={`flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded transition-colors ${
                      authMethod === 'pat'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Personal Access Token (PAT)
                  </button>
                </div>
              </div>

              {authMethod === 'basic' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="hmis-username" className="block text-xs font-medium text-slate-700">
                      HMIS Username
                    </label>
                    <input
                      id="hmis-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. morang.hmis"
                      autoComplete="username"
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="hmis-password" className="block text-xs font-medium text-slate-700">
                      HMIS Password
                    </label>
                    <input
                      id="hmis-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      autoComplete="current-password"
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <label htmlFor="hmis-pat" className="block text-xs font-medium text-slate-700">
                    DHIS2 Personal Access Token
                  </label>
                  <input
                    id="hmis-pat"
                    type="password"
                    value={pat}
                    onChange={(e) => setPat(e.target.value)}
                    placeholder="d2pat_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    autoComplete="off"
                    className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                  />
                  <p className="text-[11px] text-slate-500">
                    Sent using standard DHIS2 <code className="font-mono">Authorization: ApiToken &lt;token&gt;</code> header. Held in memory only and cleared after submission.
                  </p>
                </div>
              )}

              {checkError && (
                <div className="flex items-start gap-2 p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{checkError}</span>
                </div>
              )}
            </form>
          )}

          {/* STEP 2: COMPLETENESS CHECK & PAYLOAD CONFIRMATION */}
          {step === 'confirm' && preflight && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-md border border-slate-200 bg-slate-50 text-xs">
                <div>
                  <span className="text-slate-500 block">Authenticated Account</span>
                  <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5 mt-0.5">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                    {preflight.authenticatedUser}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Resolved Target HMIS OrgUnit</span>
                  <span className="font-semibold text-slate-900 block mt-0.5">
                    {preflight.remoteOrgUnitName}{' '}
                    <code className="font-mono font-normal text-slate-500">
                      ({preflight.remoteOrgUnitId})
                    </code>
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Target Server</span>
                  <code className="font-mono text-slate-800 block mt-0.5 truncate">
                    {urlCheck.normalized}
                  </code>
                </div>
                <div>
                  <span className="text-slate-500 block">Payload Summary</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums block mt-0.5">
                    {assembledPayload.dataValues.length} non-zero values · Period {assembledPayload.period}
                  </span>
                </div>
              </div>

              {/* Completeness Check Warning or Ready Notice */}
              {preflight.existingRegistration ? (
                <div className="p-4 rounded-md border border-amber-300 bg-amber-50 space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    Dataset Already Submitted on Target HMIS
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    This dataset was already marked complete on{' '}
                    <strong className="font-mono tabular-nums">
                      {preflight.existingRegistration.date || 'NA'}
                    </strong>{' '}
                    by <strong>{preflight.existingRegistration.storedBy || 'NA'}</strong>.
                    Re-submitting will overwrite existing non-zero values on the target HMIS.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-md border border-emerald-200 bg-emerald-50 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    Not Yet Submitted — Ready to Upload
                  </div>
                  <p className="text-xs text-emerald-800">
                    No prior complete dataset registration was found for this period and facility on the target HMIS.
                  </p>
                </div>
              )}

              {(failedFieldCount > 0 || unmappedFieldCount > 0) && (
                <div className="text-xs text-slate-600 px-1">
                  Note: {failedFieldCount} failed and {unmappedFieldCount} unmapped fields are
                  excluded from <code className="font-mono">dataValues[]</code>. Zero-value counts
                  are also omitted per DHIS2 submission convention.
                </div>
              )}

              {/* Collapsible Full DHIS2 JSON Payload Inspector */}
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowJsonPreview((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900"
                  >
                    {showJsonPreview ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    Inspect Complete DHIS2 dataValueSets JSON ({assembledPayload.dataValues.length} values)
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyPayload}
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-[#147CD7]"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedJson ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadJson(
                          assembledPayload,
                          `hmis-${dataset.code}-${period.value}-${orgUnit.code || orgUnit.id}.json`
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-[#147CD7]"
                    >
                      <Download className="w-3 h-3" />
                      JSON
                    </button>
                  </div>
                </div>
                {showJsonPreview && (
                  <pre className="p-3.5 bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-56 leading-relaxed">
                    {JSON.stringify(assembledPayload, null, 2)}
                  </pre>
                )}
              </div>

              {isSubmitting && (
                <div className="p-3 rounded-md border border-blue-200 bg-blue-50 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#0D5FA8]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Uploading dataset JSON payload to {urlCheck.normalized}/api/dataValueSets…
                  </div>
                  <div className="w-full h-1.5 bg-blue-200/70 rounded-full overflow-hidden">
                    <div className="h-full bg-[#147CD7] w-2/3 animate-pulse rounded-full" />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: SUBMISSION RESULT & DIAGNOSTICS */}
          {step === 'result' && submissionResult && (
            <div className="space-y-4">
              <div
                className={`p-4 rounded-md border space-y-1.5 ${
                  submissionResult.status === 'SUCCESS'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : submissionResult.status === 'WARNING'
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-red-200 bg-red-50 text-red-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {submissionResult.status === 'SUCCESS' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : submissionResult.status === 'WARNING' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    {submissionResult.status === 'SUCCESS'
                      ? 'Dataset Submitted Successfully'
                      : submissionResult.status === 'WARNING'
                        ? 'Submitted with DHIS2 Warnings'
                        : 'Submission Failed'}
                  </div>
                  <span className="text-xs font-mono tabular-nums opacity-75">
                    HTTP {submissionResult.httpStatus || 'ERR'} · {submissionResult.status}
                  </span>
                </div>
                {submissionResult.description && (
                  <p className="text-xs leading-relaxed">{submissionResult.description}</p>
                )}
              </div>

              {submissionResult.importCount && (
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: 'Imported', value: submissionResult.importCount.imported, cls: 'text-emerald-700' },
                    { label: 'Updated', value: submissionResult.importCount.updated, cls: 'text-[#147CD7]' },
                    { label: 'Ignored', value: submissionResult.importCount.ignored, cls: 'text-amber-700' },
                    { label: 'Deleted', value: submissionResult.importCount.deleted, cls: 'text-slate-700' },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="p-3 rounded-md border border-slate-200 bg-white text-center"
                    >
                      <div className={`text-lg font-mono font-semibold tabular-nums ${stat.cls}`}>
                        {stat.value}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{stat.label}</div>
                    </div>
                  ))}
                </div>
              )}

              {submissionResult.conflicts.length > 0 && (
                <div className="border border-red-200 rounded-md overflow-hidden">
                  <div className="px-3.5 py-2 bg-red-50 border-b border-red-200 text-xs font-semibold text-red-900">
                    DHIS2 Import Conflicts &amp; Error Details ({submissionResult.conflicts.length})
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                        <tr>
                          <th className="py-2 px-3">Object</th>
                          <th className="py-2 px-3">Value</th>
                          <th className="py-2 px-3">Message</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {submissionResult.conflicts.map((conflict, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-700">
                              {conflict.object || '—'}
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-700">
                              {conflict.value || '—'}
                            </td>
                            <td className="py-2 px-3 text-red-700">{conflict.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          {step === 'credentials' && (
            <>
              <button
                type="button"
                onClick={handleCloseClean}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="hmis-preflight-form"
                disabled={isChecking || !urlCheck.isValid}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isChecking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Verifying &amp; Checking Completeness…
                  </>
                ) : (
                  'Verify & Check Submission Status'
                )}
              </button>
            </>
          )}

          {step === 'confirm' && (
            <>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setStep('credentials')}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Back
              </button>
              <button
                type="button"
                disabled={isSubmitting || assembledPayload.dataValues.length === 0}
                onClick={handleSubmitDataset}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  preflight?.existingRegistration
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-[#147CD7] hover:bg-[#0D5FA8]'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Submitting JSON…
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    {preflight?.existingRegistration
                      ? 'Confirm & Re-submit Dataset'
                      : 'Submit Dataset to HMIS'}
                  </>
                )}
              </button>
            </>
          )}

          {step === 'result' && submissionResult && (
            <>
              <button
                type="button"
                onClick={() =>
                  handleDownloadJson(
                    {
                      payload: assembledPayload,
                      result: submissionResult,
                    },
                    `hmis-receipt-${dataset.code}-${period.value}.json`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Receipt JSON
              </button>
              <button
                type="button"
                onClick={handleCloseClean}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md whitespace-nowrap shrink-0"
              >
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
