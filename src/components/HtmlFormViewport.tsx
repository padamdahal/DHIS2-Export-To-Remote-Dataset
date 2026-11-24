import React, { useEffect, useRef } from 'react';
import type { FieldFetchRecord, FormFillMode } from '../types/hmis';

interface HtmlFormViewportProps {
  sanitizedHtml: string;
  fields: FieldFetchRecord[];
  selectedFieldId: string | null;
  fillMode: FormFillMode;
  isFetchingQueue: boolean;
  resetVersion: number;
  onSelectField: (domId: string) => void;
}

/**
 * Renders the sanitized plain-HTML DHIS2 dataset template into an isolated
 * container and updates `<input id="de-coc-val">` nodes either live cell-by-cell
 * or in a single DOM pass after all sequential field requests finish.
 */
export function HtmlFormViewport({
  sanitizedHtml,
  fields,
  selectedFieldId,
  fillMode,
  isFetchingQueue,
  resetVersion,
  onSelectField,
}: HtmlFormViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Mount sanitized HTML only when the template itself changes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.innerHTML = sanitizedHtml;

    // Enforce read-only state on every form control
    const controls = container.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >('input, select, textarea');
    controls.forEach((ctrl) => {
      ctrl.setAttribute('readonly', 'true');
      if (ctrl.tagName === 'SELECT') {
        ctrl.setAttribute('disabled', 'true');
      }
    });
  }, [sanitizedHtml]);

  // Clear previous values immediately when a fresh dataset load begins
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const controls = container.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >('input[id], select[id], textarea[id]');
    controls.forEach((ctrl) => {
      ctrl.value = '';
      ctrl.removeAttribute('data-fetch-state');
      ctrl.removeAttribute('data-field-selected');
      ctrl.removeAttribute('data-is-zero');
      ctrl.title = '';
    });
  }, [resetVersion]);

  // Synchronize field fetch states and values onto DOM inputs
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // In "at-once" mode, defer filling form inputs until the batch fetch queue completes
    if (fillMode === 'at-once' && isFetchingQueue) {
      return;
    }

    for (const field of fields) {
      const el = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        `#${CSS.escape(field.domId)}`
      );
      if (!el) continue;

      el.setAttribute('data-fetch-state', field.status);
      el.setAttribute('data-field-selected', field.domId === selectedFieldId ? 'true' : 'false');

      if (field.status === 'fetching') {
        el.value = '…';
        el.removeAttribute('data-is-zero');
        el.title = `Fetching ${field.label} (${field.programIndicatorName || field.programIndicatorId})…`;
      } else if (field.status === 'success') {
        const displayVal = field.value === null ? '' : String(field.value);
        el.value = displayVal;
        el.setAttribute('data-is-zero', field.value === 0 ? 'true' : 'false');
        el.title = `${field.label} · Value: ${displayVal} · PI: ${field.programIndicatorName || field.programIndicatorId} (${field.durationMs ?? 0}ms)`;
      } else if (field.status === 'error') {
        el.value = 'ERR';
        el.removeAttribute('data-is-zero');
        el.title = `FAILED: ${field.label} — ${field.errorMessage || 'Request failed'}. Click to inspect or retry.`;
      } else if (field.status === 'unmapped') {
        el.value = '—';
        el.removeAttribute('data-is-zero');
        el.title = `Unmapped field (${field.domId}): No matching local Program Indicator found.`;
      } else {
        el.value = '';
        el.removeAttribute('data-is-zero');
        el.title = `Queued: ${field.label}`;
      }
    }
  }, [fields, selectedFieldId, fillMode, isFetchingQueue, sanitizedHtml, resetVersion]);

  // Delegate clicks on any form input to highlight & inspect in Field Audit Panel
  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const inputEl = target.closest('input[id], select[id], textarea[id]');
    if (inputEl && inputEl.id) {
      onSelectField(inputEl.id);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-700">
            Dataset Template Preview (Read-Only)
          </span>
          {fillMode === 'at-once' && isFetchingQueue && (
            <>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-[#0D5FA8] font-medium">
                Fetching fields — form will fill all at once
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs border border-emerald-400 bg-emerald-50 inline-block" />
            Loaded
          </span>
          {fillMode === 'cell-by-cell' && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs border border-[#147CD7] bg-blue-50 inline-block" />
              Fetching
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs border border-red-500 bg-red-50 inline-block" />
            Failed (click to retry)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs border border-dashed border-slate-400 bg-slate-50 inline-block" />
            Unmapped
          </span>
        </div>
      </div>

      <div
        ref={containerRef}
        onClick={handleContainerClick}
        className="hmis-template-viewport p-5 overflow-x-auto"
      />
    </div>
  );
}
