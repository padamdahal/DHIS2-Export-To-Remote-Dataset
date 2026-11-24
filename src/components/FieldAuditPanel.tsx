import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  MinusCircle,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import type { FieldFetchRecord, FieldFetchStatus } from '../types/hmis';

interface FieldAuditPanelProps {
  fields: FieldFetchRecord[];
  selectedFieldId: string | null;
  isFetchingAll: boolean;
  isPaused?: boolean;
  activeFieldLabel?: string | null;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onSelectField: (domId: string) => void;
  onRetrySingleField: (domId: string) => void;
  onRetryAllFailed: () => void;
}

type FilterTab = 'all' | 'error' | 'success' | 'queued' | 'unmapped';

function statusMeta(status: FieldFetchStatus): {
  label: string;
  textClass: string;
  icon: React.ReactNode;
} {
  switch (status) {
    case 'fetching':
      return {
        label: 'Fetching',
        textClass: 'text-[#147CD7]',
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin text-[#147CD7] shrink-0" />,
      };
    case 'success':
      return {
        label: 'Loaded',
        textClass: 'text-emerald-700',
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
      };
    case 'error':
      return {
        label: 'Failed',
        textClass: 'text-red-700',
        icon: <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />,
      };
    case 'unmapped':
      return {
        label: 'Unmapped',
        textClass: 'text-slate-500',
        icon: <MinusCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />,
      };
    default:
      return {
        label: 'Queued',
        textClass: 'text-slate-500',
        icon: <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />,
      };
  }
}

export function FieldAuditPanel({
  fields,
  selectedFieldId,
  isFetchingAll,
  isPaused = false,
  activeFieldLabel = null,
  isExpanded: controlledExpanded,
  onToggleExpand,
  onSelectField,
  onRetrySingleField,
  onRetryAllFailed,
}: FieldAuditPanelProps) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');

  const expanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const handleToggleExpand = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setInternalExpanded((prev) => !prev);
    }
  };

  const counts = useMemo(() => {
    let success = 0;
    let error = 0;
    let queued = 0;
    let unmapped = 0;
    for (const f of fields) {
      if (f.status === 'success') success++;
      else if (f.status === 'error') error++;
      else if (f.status === 'unmapped') unmapped++;
      else queued++;
    }
    const mappedTotal = fields.length - unmapped;
    const processed = success + error;
    const percent = mappedTotal === 0 ? 0 : Math.round((processed / mappedTotal) * 100);
    return { all: fields.length, success, error, queued, unmapped, mappedTotal, processed, percent };
  }, [fields]);

  const filteredFields = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fields.filter((f) => {
      if (filter === 'queued') {
        if (f.status !== 'queued' && f.status !== 'fetching') return false;
      } else if (filter !== 'all' && f.status !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        f.label.toLowerCase().includes(q) ||
        f.domId.toLowerCase().includes(q) ||
        (f.programIndicatorName || '').toLowerCase().includes(q) ||
        (f.programIndicatorId || '').toLowerCase().includes(q) ||
        (f.errorMessage || '').toLowerCase().includes(q)
      );
    });
  }, [fields, filter, search]);

  const tabs: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'error', label: 'Failed', count: counts.error },
    { id: 'success', label: 'Loaded', count: counts.success },
    { id: 'queued', label: 'Pending', count: counts.queued },
    { id: 'unmapped', label: 'Unmapped', count: counts.unmapped },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div
        className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
          expanded ? 'border-b border-slate-200' : ''
        }`}
      >
        <button
          type="button"
          onClick={handleToggleExpand}
          aria-expanded={expanded}
          className="flex items-center gap-2 text-left group focus-visible:outline-2 focus-visible:outline-[#147CD7] rounded"
        >
          <span className="text-slate-400 group-hover:text-slate-700 transition-colors shrink-0">
            {expanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Process Audit
            </h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              ({counts.all} fields · {counts.success} loaded
              {counts.error > 0 ? ` · ${counts.error} failed` : ''}
              {counts.unmapped > 0 ? ` · ${counts.unmapped} unmapped` : ''})
            </span>
          </div>
        </button>

        {counts.error > 0 && (
          <button
            type="button"
            disabled={isFetchingAll}
            onClick={(e) => {
              e.stopPropagation();
              onRetryAllFailed();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Retry All Failed ({counts.error})
          </button>
        )}
      </div>

      {expanded && (
        <>
          <div className="px-5 py-3 border-b border-slate-200 bg-white space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 truncate">
                {isFetchingAll ? (
                  isPaused ? (
                    <span className="text-amber-700 font-medium">
                      Paused at {counts.processed} of {counts.mappedTotal} mapped fields
                    </span>
                  ) : (
                    <span>
                      Fetching one-by-one:{' '}
                      <strong className="text-slate-900 font-medium">
                        {activeFieldLabel || 'Preparing…'}
                      </strong>
                    </span>
                  )
                ) : (
                  <span className="text-slate-700 font-medium">
                    Fetch complete — {counts.success} loaded, {counts.error} failed,{' '}
                    {counts.unmapped} unmapped
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                <span className="text-emerald-700">{counts.success} OK</span>
                <span className={counts.error > 0 ? 'text-red-600 font-semibold' : 'text-slate-400'}>
                  {counts.error} Failed
                </span>
                <span className="text-slate-500">{counts.unmapped} Unmapped</span>
                <span className="text-slate-900 font-semibold">
                  {counts.processed}/{counts.mappedTotal} ({counts.percent}%)
                </span>
              </div>
            </div>

            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  counts.error > 0 && !isFetchingAll
                    ? 'bg-amber-500'
                    : isFetchingAll
                      ? 'bg-[#147CD7]'
                      : 'bg-emerald-600'
                }`}
                style={{ width: `${counts.percent}%` }}
              />
            </div>
          </div>

          <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md overflow-x-auto">
          {tabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search field, UID, or error..."
            className="w-full h-8 pl-8 pr-7 text-xs bg-white border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#147CD7]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label="Clear field search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
            <tr className="text-[11px] font-semibold text-slate-500">
              <th className="py-2.5 pl-5 pr-3">Field / Indicator</th>
              <th className="py-2.5 px-3">DHIS2 Binding (DE · COC · PI)</th>
              <th className="py-2.5 px-3 text-right">Value</th>
              <th className="py-2.5 px-3">Status &amp; Diagnostics</th>
              <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[13px]">
            {filteredFields.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                  No fields match the selected filter.
                </td>
              </tr>
            ) : (
              filteredFields.map((field) => {
                const meta = statusMeta(field.status);
                const isSelected = field.domId === selectedFieldId;
                return (
                  <tr
                    key={field.domId}
                    onClick={() => onSelectField(field.domId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70'
                        : field.status === 'error'
                          ? 'bg-red-50/35 hover:bg-red-50/60'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 pl-5 pr-3 align-top">
                      <div className="font-medium text-slate-900 leading-snug">{field.label}</div>
                      {field.section && (
                        <div className="text-[11px] text-slate-500 mt-0.5">{field.section}</div>
                      )}
                    </td>

                    <td className="py-2.5 px-3 align-top font-mono text-[11px] text-slate-600 tabular-nums">
                      <div>
                        {field.dataElementId} · {field.categoryOptionComboId}
                      </div>
                      <div className="text-slate-400 mt-0.5">
                        {field.programIndicatorId ? (
                          <>
                            PI: {field.programIndicatorId}
                            {field.mappingStrategy === 'priority2_attribute_fallback'
                              ? ' (attr fallback)'
                              : ''}
                          </>
                        ) : (
                          'No matching Program Indicator'
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 align-top text-right font-mono text-[13px] font-semibold tabular-nums">
                      {field.status === 'success' ? (
                        <span className={field.value === 0 ? 'text-slate-400' : 'text-slate-900'}>
                          {field.value}
                        </span>
                      ) : field.status === 'error' ? (
                        <span className="text-red-600">ERR</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 align-top max-w-xs">
                      <div className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}>
                        {meta.icon}
                        <span>{meta.label}</span>
                        {field.durationMs !== undefined && field.status === 'success' && (
                          <span className="text-[11px] font-mono text-slate-400 font-normal tabular-nums">
                            · {field.durationMs}ms
                          </span>
                        )}
                      </div>
                      {field.errorMessage && (
                        <p className="text-[11px] text-red-700 mt-1 leading-snug">
                          {field.errorMessage}
                        </p>
                      )}
                    </td>

                    <td className="py-2.5 pl-3 pr-5 align-top text-right">
                      {field.programIndicatorId && (
                        <button
                          type="button"
                          disabled={field.status === 'fetching'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRetrySingleField(field.domId);
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                            field.status === 'error'
                              ? 'text-red-700 bg-white border-red-300 hover:bg-red-50'
                              : 'text-slate-600 bg-white border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          <RotateCw
                            className={`w-3 h-3 ${field.status === 'fetching' ? 'animate-spin' : ''}`}
                          />
                          Retry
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
        </>
      )}
    </section>
  );
}
