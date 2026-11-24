export interface DatasetTemplateEntry {
  id: string;
  code: string;
  name: string;
  description?: string;
  order: number;
  fieldCount: number;
  sourceUrl?: string;
  syncedAt: string;
  syncedBy: string;
}

export type FormFillMode = 'cell-by-cell' | 'at-once';

export interface DataStoreTemplateIndex {
  version: string;
  lastSourceUrl?: string;
  formFillMode?: FormFillMode;
  updatedAt: string;
  updatedBy: string;
  templates: DatasetTemplateEntry[];
}

export interface DataStoreTemplateDocument {
  id: string;
  code: string;
  name: string;
  htmlCode: string;
  fieldCount: number;
  sourceUrl?: string;
  syncedAt: string;
  syncedBy: string;
}

export interface RemoteHmisDatasetSummary {
  id: string;
  code?: string;
  name: string;
  dataEntryForm?: {
    id: string;
    name?: string;
  };
}

export interface RemoteHmisDatasetDetail extends RemoteHmisDatasetSummary {
  dataEntryForm?: {
    id: string;
    name?: string;
    htmlCode?: string;
  };
}

export interface OrgUnitNode {
  id: string;
  displayName: string;
  code?: string;
  hasChildren: boolean;
  children?: OrgUnitNode[];
  isLoaded?: boolean;
  isLoading?: boolean;
  loadError?: string;
}

export interface ProgramIndicatorAttributeValue {
  value: string;
  attribute: {
    id: string;
    name?: string;
  };
}

export interface ProgramIndicator {
  id: string;
  name: string;
  aggregateExportCategoryOptionCombo?: string;
  attributeValues?: ProgramIndicatorAttributeValue[];
}

export type FieldFetchStatus =
  | 'unmapped'
  | 'queued'
  | 'fetching'
  | 'success'
  | 'error';

export interface FieldFetchRecord {
  domId: string;
  dataElementId: string;
  categoryOptionComboId: string;
  label: string;
  section?: string;
  programIndicatorId?: string;
  programIndicatorName?: string;
  mappingStrategy?: 'priority1_export_coc' | 'priority2_attribute_fallback';
  status: FieldFetchStatus;
  value: number | null;
  errorMessage?: string;
  durationMs?: number;
  attempts: number;
}

export interface DataValueItem {
  dataElement: string;
  categoryOptionCombo: string;
  value: number;
}

export interface DataValueSetPayload {
  dataSet: string;
  orgUnit: string;
  period: string;
  completeDate: string;
  dataValues: DataValueItem[];
}

export interface CompletenessRegistration {
  dataSet: string;
  period: string;
  organisationUnit: string;
  date?: string;
  storedBy?: string;
  completed?: boolean;
}

export type HmisAuthMethod = 'basic' | 'pat';

export interface HmisCredentials {
  method: HmisAuthMethod;
  username: string;
  password: string;
  pat: string;
}

export interface Dhis2ImportConflict {
  object?: string;
  value?: string;
  property?: string;
  errorCode?: string;
  message: string;
}

export interface Dhis2ImportCount {
  imported: number;
  updated: number;
  ignored: number;
  deleted: number;
}

export interface SubmissionResult {
  ok: boolean;
  httpStatus: number;
  status: 'SUCCESS' | 'WARNING' | 'ERROR';
  description?: string;
  importCount?: Dhis2ImportCount;
  conflicts: Dhis2ImportConflict[];
  submittedAt: string;
  targetUrl: string;
  rawResponse?: unknown;
}

export interface BsPeriodOption {
  value: string; // e.g. "208308"
  year: number;
  month: number; // 1-12
  monthName: string;
  label: string; // e.g. "Mangsir 2083"
  isCurrent: boolean;
  adStartDate: string;
  adEndDate: string;
}
