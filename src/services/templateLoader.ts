import { sanitizeDatasetHtmlForStorage } from '../lib/htmlTemplateParser';
import type { Dhis2Engine } from './dhis2Runtime';
import type {
  DatasetTemplateEntry,
  DataStoreTemplateDocument,
  DataStoreTemplateIndex,
  FormFillMode,
  RemoteHmisDatasetDetail,
} from '../types/hmis';

const DATASTORE_INDEX_KEY = '_index';
const TEMPLATE_KEY_PREFIX = 'tpl_';
const VALID_DATASET_UID = /^[A-Za-z0-9_-]{4,64}$/;

export function templateKeyForDatasetId(datasetId: string): string {
  if (!VALID_DATASET_UID.test(datasetId)) {
    throw new Error(`Invalid dataset UID "${datasetId}".`);
  }
  return `${TEMPLATE_KEY_PREFIX}${datasetId}`;
}

export async function loadDataStoreTemplateIndex(engine: Dhis2Engine): Promise<{
  index: DataStoreTemplateIndex | null;
  templates: DatasetTemplateEntry[];
}> {
  const index = await engine.dataStoreGet<DataStoreTemplateIndex>(DATASTORE_INDEX_KEY);
  if (!index || !Array.isArray(index.templates)) {
    return { index: null, templates: [] };
  }

  const sorted = [...index.templates].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return { index, templates: sorted };
}

export async function loadDataStoreTemplateHtml(
  engine: Dhis2Engine,
  datasetId: string
): Promise<string> {
  const key = templateKeyForDatasetId(datasetId);
  const doc = await engine.dataStoreGet<DataStoreTemplateDocument>(key);
  if (!doc || typeof doc.htmlCode !== 'string' || !doc.htmlCode.trim()) {
    throw new Error(
      `Template markup for dataset "${datasetId}" was not found in DHIS2 DataStore. Ask an administrator to re-sync it.`
    );
  }
  return doc.htmlCode;
}

export async function savePulledTemplateToDataStore(
  engine: Dhis2Engine,
  params: {
    detail: RemoteHmisDatasetDetail;
    sourceUrl: string;
    existingTemplates: DatasetTemplateEntry[];
    formFillMode?: FormFillMode;
  }
): Promise<{
  savedEntry: DatasetTemplateEntry;
  nextIndex: DataStoreTemplateIndex;
}> {
  const { detail, sourceUrl, existingTemplates, formFillMode } = params;
  const rawHtml = detail.dataEntryForm?.htmlCode || '';
  if (!rawHtml.trim()) {
    throw new Error(`Dataset "${detail.name}" does not have custom HTML form content.`);
  }

  const { sanitizedHtml, fieldCount } = sanitizeDatasetHtmlForStorage(rawHtml);
  const now = new Date().toISOString();
  const actor = engine.connectedUser || 'DHIS2 Admin';

  const existing = existingTemplates.find((t) => t.id === detail.id);
  const displayName = existing ? existing.name : detail.name;
  const order = existing ? existing.order : existingTemplates.length;
  const code = detail.code || existing?.code || detail.id;

  const doc: DataStoreTemplateDocument = {
    id: detail.id,
    code,
    name: displayName,
    htmlCode: sanitizedHtml,
    fieldCount,
    sourceUrl,
    syncedAt: now,
    syncedBy: actor,
  };

  await engine.dataStoreSave(templateKeyForDatasetId(detail.id), doc);

  const savedEntry: DatasetTemplateEntry = {
    id: detail.id,
    code,
    name: displayName,
    order,
    fieldCount,
    sourceUrl,
    syncedAt: now,
    syncedBy: actor,
  };

  const nextTemplates = existing
    ? existingTemplates.map((t) => (t.id === detail.id ? savedEntry : t))
    : [...existingTemplates, savedEntry];

  const normalizedTemplates = nextTemplates
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((t, idx) => ({ ...t, order: idx }));

  const nextIndex: DataStoreTemplateIndex = {
    version: '2.0',
    lastSourceUrl: sourceUrl,
    formFillMode: formFillMode ?? 'at-once',
    updatedAt: now,
    updatedBy: actor,
    templates: normalizedTemplates,
  };

  await engine.dataStoreSave(DATASTORE_INDEX_KEY, nextIndex);
  return { savedEntry, nextIndex };
}

export async function saveTemplateIndexMetadata(
  engine: Dhis2Engine,
  templates: DatasetTemplateEntry[],
  lastSourceUrl?: string,
  formFillMode?: FormFillMode
): Promise<DataStoreTemplateIndex> {
  const now = new Date().toISOString();
  const actor = engine.connectedUser || 'DHIS2 Admin';

  const normalizedTemplates = templates.map((t, idx) => ({
    ...t,
    order: idx,
  }));

  const nextIndex: DataStoreTemplateIndex = {
    version: '2.0',
    lastSourceUrl,
    formFillMode: formFillMode ?? 'at-once',
    updatedAt: now,
    updatedBy: actor,
    templates: normalizedTemplates,
  };

  await engine.dataStoreSave(DATASTORE_INDEX_KEY, nextIndex);
  return nextIndex;
}

export async function deleteTemplateFromDataStore(
  engine: Dhis2Engine,
  params: {
    datasetId: string;
    existingTemplates: DatasetTemplateEntry[];
    lastSourceUrl?: string;
    formFillMode?: FormFillMode;
  }
): Promise<DataStoreTemplateIndex> {
  const { datasetId, existingTemplates, lastSourceUrl, formFillMode } = params;
  await engine.dataStoreDelete(templateKeyForDatasetId(datasetId));

  const remaining = existingTemplates
    .filter((t) => t.id !== datasetId)
    .map((t, idx) => ({ ...t, order: idx }));

  return await saveTemplateIndexMetadata(engine, remaining, lastSourceUrl, formFillMode);
}
