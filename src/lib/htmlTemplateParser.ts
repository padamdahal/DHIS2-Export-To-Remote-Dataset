import DOMPurify from 'dompurify';
import type { FieldFetchRecord, ProgramIndicator } from '../types/hmis';

const CUSTOM_DE_ATTRIBUTE_ID = 'b8KbU93phhz';

export interface ParsedTemplateResult {
  sanitizedHtml: string;
  fields: FieldFetchRecord[];
}

const DOMPURIFY_CONFIG = {
  USE_PROFILES: { html: true },
  ADD_TAGS: ['input', 'select', 'textarea', 'option', 'label'],
  ADD_ATTR: [
    'id',
    'name',
    'type',
    'value',
    'title',
    'colspan',
    'rowspan',
    'class',
    'style',
    'align',
    'border',
    'cellpadding',
    'cellspacing',
  ],
  FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link'],
  FORBID_ATTR: [
    'onerror',
    'onload',
    'onclick',
    'onmouseover',
    'onfocus',
    'oninput',
    'onchange',
    'disabled',
  ],
};

/**
 * Sanitizes raw DHIS2 custom form HTML prior to saving in DataStore and counts
 * unique `<dataElementUid>-<categoryOptionComboUid>-val` inputs.
 */
export function sanitizeDatasetHtmlForStorage(rawHtml: string): {
  sanitizedHtml: string;
  fieldCount: number;
} {
  const sanitized = DOMPurify.sanitize(rawHtml, DOMPURIFY_CONFIG);
  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitized, 'text/html');

  const inputNodes = Array.from(
    doc.body.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input[id], select[id], textarea[id]'
    )
  );

  const seen = new Set<string>();
  for (const el of inputNodes) {
    el.removeAttribute('disabled');
    el.setAttribute('readonly', 'true');
    const domId = el.getAttribute('id') || '';
    if (domId && domId.split('-').length === 3) {
      seen.add(domId);
    }
  }

  return {
    sanitizedHtml: doc.body.innerHTML,
    fieldCount: seen.size,
  };
}

/**
 * Sanitizes a DHIS2 dataset template using DOMPurify (stripping scripts,
 * global style blocks, iframes, inline event handlers, and unsafe URLs)
 * and parses every `<dataElementUid>-<categoryOptionComboUid>-val` field, matching
 * it against local Program Indicators using the two-tier mapping rule.
 */
export function sanitizeAndParseDatasetHtml(
  rawHtml: string,
  programIndicators: ProgramIndicator[]
): ParsedTemplateResult {
  const sanitized = DOMPurify.sanitize(rawHtml, DOMPURIFY_CONFIG);

  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitized, 'text/html');

  const inputNodes = Array.from(
    doc.body.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input[id], select[id], textarea[id]'
    )
  );

  const fields: FieldFetchRecord[] = [];
  const seenDomIds = new Set<string>();

  for (const el of inputNodes) {
    // Keep inputs read-only (not disabled) so click-to-inspect works cleanly
    el.removeAttribute('disabled');
    el.setAttribute('readonly', 'true');
    el.setAttribute('tabindex', '0');

    const domId = el.getAttribute('id') || '';
    if (!domId || seenDomIds.has(domId)) continue;

    const idParts = domId.split('-');
    if (idParts.length !== 3) continue;

    seenDomIds.add(domId);

    const dataElementId = idParts[0];
    const categoryOptionComboId = idParts[1];
    const compositeTarget = `${dataElementId}-${categoryOptionComboId}`;

    // Resolve matching Program Indicator (exact 2-tier priority from original repo)
    let matchedPi: ProgramIndicator | undefined;
    let mappingStrategy: FieldFetchRecord['mappingStrategy'];

    // Priority 1: aggregateExportCategoryOptionCombo === "deId-cocId"
    matchedPi = programIndicators.find(
      (pi) => pi.aggregateExportCategoryOptionCombo === compositeTarget
    );
    if (matchedPi) {
      mappingStrategy = 'priority1_export_coc';
    } else {
      // Priority 2: fallback custom attribute b8KbU93phhz === deId AND aggregateExportCategoryOptionCombo === cocId
      matchedPi = programIndicators.find((pi) => {
        const attrMatch = (pi.attributeValues || []).some(
          (av) => av.attribute?.id === CUSTOM_DE_ATTRIBUTE_ID && av.value === dataElementId
        );
        return attrMatch && pi.aggregateExportCategoryOptionCombo === categoryOptionComboId;
      });
      if (matchedPi) {
        mappingStrategy = 'priority2_attribute_fallback';
      }
    }

    const label = matchedPi?.name || inferFieldLabel(el, domId);
    const section = inferFieldSection(el);

    el.setAttribute('data-fetch-state', matchedPi ? 'queued' : 'unmapped');
    el.setAttribute('aria-label', `${label} (${domId})`);

    fields.push({
      domId,
      dataElementId,
      categoryOptionComboId,
      label,
      section,
      programIndicatorId: matchedPi?.id,
      programIndicatorName: matchedPi?.name,
      mappingStrategy,
      status: matchedPi ? 'queued' : 'unmapped',
      value: null,
      attempts: 0,
    });
  }

  return {
    sanitizedHtml: doc.body.innerHTML,
    fields,
  };
}

function inferFieldLabel(el: Element, fallbackId: string): string {
  const titleAttr = el.getAttribute('title')?.trim();
  if (titleAttr) return titleAttr;

  const row = el.closest('tr');
  if (row) {
    const cells = Array.from(row.querySelectorAll('td, th'));
    const textParts = cells
      .filter((c) => !c.contains(el))
      .map((c) => c.textContent?.replace(/\s+/g, ' ').trim() || '')
      .filter((t) => t.length > 0 && !/^\d+(\.\d+)?$/.test(t));

    const inputCells = cells.filter((c) => c.querySelector('input[id], select[id], textarea[id]'));
    const colIdx = inputCells.findIndex((c) => c.contains(el));

    if (textParts.length > 0) {
      return inputCells.length > 1 && colIdx >= 0
        ? `${textParts[0]} (Col ${colIdx + 1})`
        : textParts[0];
    }
  }

  return fallbackId;
}

function inferFieldSection(el: Element): string | undefined {
  const table = el.closest('table');
  if (!table) return undefined;
  let prev = table.previousElementSibling;
  while (prev) {
    if (/^H[1-6]$/.test(prev.tagName)) {
      return prev.textContent?.trim() || undefined;
    }
    prev = prev.previousElementSibling;
  }
  const firstHeaderCell = table.querySelector('tr:first-child td strong, tr:first-child th');
  if (firstHeaderCell?.textContent?.trim()) {
    return firstHeaderCell.textContent.replace(/\s+/g, ' ').trim();
  }
  return undefined;
}
