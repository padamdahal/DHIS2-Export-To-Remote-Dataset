import React from 'react';
import { AlertCircle, CheckCircle2, Database, Play } from 'lucide-react';
import type { BsPeriodOption, DatasetTemplateEntry, OrgUnitNode } from '../types/hmis';

interface SelectionSummaryPanelProps {
  selectedDataset: DatasetTemplateEntry | null;
  selectedOrgUnit: OrgUnitNode | null;
  selectedPeriod: BsPeriodOption | null;
  canLoad: boolean;
  canManageTemplates: boolean;
  hasTemplates: boolean;
  onQuickLoad: () => void;
  onOpenTemplateManager: () => void;
}

export function SelectionSummaryPanel({
  selectedDataset,
  selectedOrgUnit,
  selectedPeriod,
  canLoad,
  canManageTemplates,
  hasTemplates,
  onQuickLoad,
  onOpenTemplateManager,
}: SelectionSummaryPanelProps) {
  const datasetMissing = !selectedDataset;
  const orgUnitMissing = !selectedOrgUnit;
  const periodMissing = !selectedPeriod;

  return (
    <div className="max-w-3xl">
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {/* Dataset Block */}
          <div
            className={`rounded-md border p-3.5 space-y-1 transition-colors ${
              datasetMissing
                ? 'border-amber-300 bg-amber-50/70 ring-1 ring-amber-200/70'
                : 'border-slate-200 bg-slate-50/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-medium ${
                  datasetMissing ? 'text-amber-900' : 'text-slate-500'
                }`}
              >
                Dataset
              </span>
              {datasetMissing ? (
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
            </div>
            <div
              className={`text-sm font-semibold truncate ${
                datasetMissing ? 'text-amber-950' : 'text-slate-900'
              }`}
            >
              {selectedDataset ? selectedDataset.name : hasTemplates ? 'Not selected' : 'None synced'}
            </div>
            <div
              className={`text-xs truncate tabular-nums ${
                datasetMissing ? 'text-amber-800' : 'font-mono text-slate-500'
              }`}
            >
              {selectedDataset
                ? `${selectedDataset.fieldCount} fields · ${selectedDataset.id}`
                : hasTemplates
                  ? 'Select a dataset on the left'
                  : 'Sync templates to begin'}
            </div>
          </div>

          {/* Organisation Unit Block */}
          <div
            className={`rounded-md border p-3.5 space-y-1 transition-colors ${
              orgUnitMissing
                ? 'border-amber-300 bg-amber-50/70 ring-1 ring-amber-200/70'
                : 'border-slate-200 bg-slate-50/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-medium ${
                  orgUnitMissing ? 'text-amber-900' : 'text-slate-500'
                }`}
              >
                Organisation Unit
              </span>
              {orgUnitMissing ? (
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
            </div>
            <div
              className={`text-sm font-semibold truncate ${
                orgUnitMissing ? 'text-amber-950' : 'text-slate-900'
              }`}
            >
              {selectedOrgUnit ? selectedOrgUnit.displayName : 'Not selected'}
            </div>
            <div
              className={`text-xs truncate tabular-nums ${
                orgUnitMissing ? 'text-amber-800' : 'font-mono text-slate-500'
              }`}
            >
              {selectedOrgUnit
                ? selectedOrgUnit.code
                  ? `Code: ${selectedOrgUnit.code}`
                  : 'No HMIS code'
                : 'Select a facility on the left'}
            </div>
          </div>

          {/* Reporting Period (BS) Block */}
          <div
            className={`rounded-md border p-3.5 space-y-1 transition-colors ${
              periodMissing
                ? 'border-amber-300 bg-amber-50/70 ring-1 ring-amber-200/70'
                : 'border-slate-200 bg-slate-50/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-xs font-medium ${
                  periodMissing ? 'text-amber-900' : 'text-slate-500'
                }`}
              >
                Reporting Period (BS)
              </span>
              {periodMissing ? (
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
            </div>
            <div
              className={`text-sm font-semibold truncate ${
                periodMissing ? 'text-amber-950' : 'text-slate-900'
              }`}
            >
              {selectedPeriod ? selectedPeriod.label : 'Not selected'}
            </div>
            <div
              className={`text-xs truncate ${
                periodMissing ? 'text-amber-800' : 'text-slate-500'
              }`}
            >
              {selectedPeriod
                ? selectedPeriod.isCurrent
                  ? 'Current month · Verification only'
                  : 'Past month · Submittable'
                : 'Select a month on the left'}
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3">
          {hasTemplates ? (
            <button
              type="button"
              disabled={!canLoad}
              onClick={onQuickLoad}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" />
              Load Data
            </button>
          ) : canManageTemplates ? (
            <button
              type="button"
              onClick={onOpenTemplateManager}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-4 h-4" />
              Sync Report Templates from HMIS
            </button>
          ) : (
            <span className="text-xs text-slate-600">
              No report templates synced yet. Ask your DHIS2 administrator to sync templates.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
