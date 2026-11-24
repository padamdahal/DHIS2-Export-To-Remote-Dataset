import type {
  CompletenessRegistration,
  DataValueSetPayload,
  Dhis2ImportConflict,
  Dhis2ImportCount,
  HmisCredentials,
  RemoteHmisDatasetDetail,
  RemoteHmisDatasetSummary,
  SubmissionResult,
} from '../types/hmis';

export function buildDhis2AuthHeader(creds: HmisCredentials): string {
  if (creds.method === 'pat') {
    const token = creds.pat.trim();
    if (!token) throw new Error('Personal Access Token is required.');
    const cleanToken = token.replace(/^ApiToken\s+/i, '');
    return `ApiToken ${cleanToken}`;
  }

  const user = creds.username.trim();
  const pass = creds.password;
  if (!user || !pass) {
    throw new Error('Username and password are required.');
  }
  const utf8Bytes = new TextEncoder().encode(`${user}:${pass}`);
  let binary = '';
  utf8Bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return `Basic ${btoa(binary)}`;
}

interface TargetApiResponse {
  ok: boolean;
  status: number;
  statusText: string;
  data: unknown;
}

/**
 * Direct HTTP transport to the user-entered target HMIS server URL.
 * Isolated here so it can later be switched to a DHIS2 Route
 * (e.g. /api/routes/<code-or-id>/run/...) without changing callers.
 */
async function callTargetHmisApi({
  targetBaseUrl,
  endpoint,
  method = 'GET',
  authHeader,
  body,
}: {
  targetBaseUrl: string;
  endpoint: string;
  method?: 'GET' | 'POST';
  authHeader: string;
  body?: unknown;
}): Promise<TargetApiResponse> {
  const cleanBase = targetBaseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(cleanBase)) {
    throw new Error('Target HMIS URL must start with http:// or https://.');
  }

  const targetUrl = `${cleanBase}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  let res: Response;
  try {
    res = await fetch(targetUrl, {
      method,
      credentials: 'omit',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network error';
    throw new Error(
      `Direct request to ${targetUrl} failed (${detail}). Ensure the target HMIS server is reachable and allows CORS requests from this origin.`
    );
  }

  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  return {
    ok: res.ok,
    status: res.status,
    statusText: res.statusText,
    data: parsed,
  };
}

export interface TargetPreflightResult {
  authenticatedUser: string;
  remoteOrgUnitId: string;
  remoteOrgUnitName: string;
  existingRegistration: CompletenessRegistration | null;
}

export async function runTargetPreflightCheck(params: {
  targetBaseUrl: string;
  credentials: HmisCredentials;
  datasetId: string;
  period: string;
  localOrgUnitCode: string;
}): Promise<TargetPreflightResult> {
  const { targetBaseUrl, credentials, datasetId, period, localOrgUnitCode } = params;
  const authHeader = buildDhis2AuthHeader(credentials);

  // Step 1: Verify authentication on target HMIS
  const meRes = await callTargetHmisApi({
    targetBaseUrl,
    endpoint: '/api/me.json?fields=id,username,displayName',
    method: 'GET',
    authHeader,
  });

  if (!meRes.ok) {
    if (meRes.status === 401 || meRes.status === 403) {
      throw new Error(
        `Authentication failed (HTTP ${meRes.status}). Verify your ${
          credentials.method === 'pat' ? 'Personal Access Token' : 'username and password'
        }.`
      );
    }
    throw new Error(`Target HMIS server returned HTTP ${meRes.status} (${meRes.statusText}).`);
  }

  const meData = meRes.data as { displayName?: string; username?: string } | null;
  const authenticatedUser = meData?.displayName || meData?.username || 'Authenticated HMIS User';

  // Step 2: Resolve remote HMIS OrgUnit ID by OrgUnit code
  const ouRes = await callTargetHmisApi({
    targetBaseUrl,
    endpoint: `/api/organisationUnits?filter=code:eq:${encodeURIComponent(localOrgUnitCode)}&fields=id,name,code`,
    method: 'GET',
    authHeader,
  });

  if (!ouRes.ok) {
    throw new Error(
      `Failed to resolve OrgUnit code "${localOrgUnitCode}" on target HMIS (HTTP ${ouRes.status}).`
    );
  }

  const ouData = ouRes.data as {
    organisationUnits?: Array<{ id: string; name: string; code: string }>;
  } | null;
  const remoteOu = ouData?.organisationUnits?.[0];
  if (!remoteOu) {
    throw new Error(
      `Target HMIS does not contain an Organisation Unit with code "${localOrgUnitCode}".`
    );
  }

  // Step 3: Check dataset completeness registration
  const compRes = await callTargetHmisApi({
    targetBaseUrl,
    endpoint: `/api/completeDataSetRegistrations?dataSet=${encodeURIComponent(datasetId)}&period=${encodeURIComponent(period)}&orgUnit=${encodeURIComponent(remoteOu.id)}`,
    method: 'GET',
    authHeader,
  });

  let existingRegistration: CompletenessRegistration | null = null;
  if (compRes.ok) {
    const compData = compRes.data as {
      completeDataSetRegistrations?: CompletenessRegistration[];
    } | null;
    if (compData?.completeDataSetRegistrations && compData.completeDataSetRegistrations.length > 0) {
      existingRegistration = compData.completeDataSetRegistrations[0];
    }
  }

  return {
    authenticatedUser,
    remoteOrgUnitId: remoteOu.id,
    remoteOrgUnitName: remoteOu.name,
    existingRegistration,
  };
}

function parseDhis2SubmissionResponse(
  res: TargetApiResponse,
  targetBaseUrl: string
): SubmissionResult {
  const submittedAt = new Date().toISOString();
  const raw = res.data as Record<string, unknown> | null;
  const body =
    raw && typeof raw === 'object' && 'response' in raw && raw.response && typeof raw.response === 'object'
      ? (raw.response as Record<string, unknown>)
      : raw;

  const rawImportCount = body?.importCount as Partial<Dhis2ImportCount> | undefined;
  const importCount: Dhis2ImportCount | undefined = rawImportCount
    ? {
        imported: Number(rawImportCount.imported ?? 0),
        updated: Number(rawImportCount.updated ?? 0),
        ignored: Number(rawImportCount.ignored ?? 0),
        deleted: Number(rawImportCount.deleted ?? 0),
      }
    : undefined;

  const rawConflicts = Array.isArray(body?.conflicts) ? body.conflicts : [];
  const conflicts: Dhis2ImportConflict[] = rawConflicts.map((c: Record<string, unknown>) => ({
    object: typeof c?.object === 'string' ? c.object : undefined,
    value: typeof c?.value === 'string' ? c.value : undefined,
    property: typeof c?.property === 'string' ? c.property : undefined,
    errorCode: typeof c?.errorCode === 'string' ? c.errorCode : undefined,
    message:
      typeof c?.message === 'string'
        ? c.message
        : typeof c?.value === 'string'
          ? c.value
          : 'DHIS2 validation conflict',
  }));

  const rawStatus = typeof body?.status === 'string' ? body.status.toUpperCase() : '';
  let status: SubmissionResult['status'] = res.ok ? 'SUCCESS' : 'ERROR';
  if (rawStatus === 'SUCCESS' || rawStatus === 'WARNING' || rawStatus === 'ERROR') {
    status = rawStatus;
  } else if (conflicts.length > 0 && res.ok) {
    status = 'WARNING';
  }

  const description =
    (typeof body?.description === 'string' && body.description) ||
    (typeof raw?.message === 'string' && raw.message) ||
    (status === 'SUCCESS'
      ? 'Data value set imported into target HMIS successfully.'
      : status === 'WARNING'
        ? 'Data value set processed with validation warnings.'
        : `Target HMIS rejected the submission (HTTP ${res.status}).`);

  return {
    ok: res.ok && status !== 'ERROR',
    httpStatus: res.status,
    status,
    description,
    importCount,
    conflicts,
    submittedAt,
    targetUrl: targetBaseUrl,
    rawResponse: res.data,
  };
}

export async function submitDatasetToTargetHmis(params: {
  targetBaseUrl: string;
  credentials: HmisCredentials;
  payload: DataValueSetPayload;
}): Promise<SubmissionResult> {
  const { targetBaseUrl, credentials, payload } = params;
  const authHeader = buildDhis2AuthHeader(credentials);

  const res = await callTargetHmisApi({
    targetBaseUrl,
    endpoint: '/api/dataValueSets',
    method: 'POST',
    authHeader,
    body: payload,
  });

  return parseDhis2SubmissionResponse(res, targetBaseUrl);
}

const DHIS2_UID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;

export async function fetchTargetHmisDatasetCatalog(params: {
  targetBaseUrl: string;
  credentials: HmisCredentials;
}): Promise<{
  authenticatedUser: string;
  datasets: RemoteHmisDatasetSummary[];
}> {
  const { targetBaseUrl, credentials } = params;
  const authHeader = buildDhis2AuthHeader(credentials);

  const meRes = await callTargetHmisApi({
    targetBaseUrl,
    endpoint: '/api/me.json?fields=id,username,displayName',
    method: 'GET',
    authHeader,
  });

  if (!meRes.ok) {
    if (meRes.status === 401 || meRes.status === 403) {
      throw new Error(
        `Authentication failed (HTTP ${meRes.status}). Verify your ${
          credentials.method === 'pat' ? 'Personal Access Token' : 'username and password'
        }.`
      );
    }
    throw new Error(`Target HMIS returned HTTP ${meRes.status} (${meRes.statusText}).`);
  }

  const meData = meRes.data as { displayName?: string; username?: string } | null;
  const authenticatedUser = meData?.displayName || meData?.username || 'Authenticated HMIS User';

  const dsRes = await callTargetHmisApi({
    targetBaseUrl,
    endpoint:
      '/api/dataSets.json?fields=id,code,name,displayName,dataEntryForm[id,name]&paging=false',
    method: 'GET',
    authHeader,
  });

  if (!dsRes.ok) {
    throw new Error(
      `Failed to list datasets from target HMIS (HTTP ${dsRes.status} ${dsRes.statusText}).`
    );
  }

  const rawData = dsRes.data as {
    dataSets?: Array<{
      id: string;
      code?: string;
      name?: string;
      displayName?: string;
      dataEntryForm?: { id?: string; name?: string };
    }>;
  } | null;

  const datasets: RemoteHmisDatasetSummary[] = (Array.isArray(rawData?.dataSets)
    ? rawData.dataSets
    : []
  )
    .filter((ds) => Boolean(ds?.id && ds?.dataEntryForm?.id))
    .map((ds) => ({
      id: ds.id,
      code: ds.code || undefined,
      name: ds.displayName || ds.name || ds.id,
      dataEntryForm: ds.dataEntryForm?.id
        ? { id: ds.dataEntryForm.id, name: ds.dataEntryForm.name }
        : undefined,
    }))
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

  return { authenticatedUser, datasets };
}

export async function fetchTargetHmisDatasetForm(params: {
  targetBaseUrl: string;
  credentials: HmisCredentials;
  datasetId: string;
}): Promise<RemoteHmisDatasetDetail> {
  const { targetBaseUrl, credentials, datasetId } = params;
  if (!DHIS2_UID_PATTERN.test(datasetId)) {
    throw new Error(`Invalid dataset UID "${datasetId}".`);
  }

  const authHeader = buildDhis2AuthHeader(credentials);
  const res = await callTargetHmisApi({
    targetBaseUrl,
    endpoint: `/api/dataSets/${encodeURIComponent(datasetId)}.json?fields=id,code,name,displayName,dataEntryForm[id,name,htmlCode]`,
    method: 'GET',
    authHeader,
  });

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Authentication expired or unauthorized (HTTP ${res.status}).`);
    }
    throw new Error(`Failed to fetch dataset ${datasetId} (HTTP ${res.status} ${res.statusText}).`);
  }

  const ds = res.data as {
    id?: string;
    code?: string;
    name?: string;
    displayName?: string;
    dataEntryForm?: { id?: string; name?: string; htmlCode?: string };
  } | null;

  if (!ds?.id || !ds.dataEntryForm?.htmlCode) {
    throw new Error(
      `Dataset "${ds?.displayName || ds?.name || datasetId}" does not contain custom HTML form markup.`
    );
  }

  return {
    id: ds.id,
    code: ds.code || undefined,
    name: ds.displayName || ds.name || ds.id,
    dataEntryForm: {
      id: ds.dataEntryForm.id || '',
      name: ds.dataEntryForm.name,
      htmlCode: ds.dataEntryForm.htmlCode,
    },
  };
}
