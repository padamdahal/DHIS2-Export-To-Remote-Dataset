import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { buildDhis2AuthHeader } from './hmisTargetClient';
import type { HmisCredentials, OrgUnitNode, ProgramIndicator } from '../types/hmis';

export const TEMPLATE_DATASTORE_NAMESPACE = 'hmis-reporting-templates';
const DATASTORE_KEY_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

const TEMPLATE_ADMIN_AUTHORITIES = new Set([
  'ALL',
  'F_DATASTORE_ADD',
  'F_HMIS_TEMPLATE_ADMIN',
  'M_dhis-web-datastore',
]);

export function hasTemplateAdminAuthority(authorities: string[]): boolean {
  return authorities.some((auth) => TEMPLATE_ADMIN_AUTHORITIES.has(auth));
}

export interface SingleFieldAnalyticsResult {
  value: number;
  rawRow?: [string, string];
  durationMs: number;
}

export interface DevShellConnection {
  serverUrl: string;
  authHeader: string;
  connectedUser: string;
  authorities: string[];
  dhis2Version?: string;
  systemName?: string;
}

export type RuntimeAuthState = 'checking' | 'needs_login' | 'ready';

export interface Dhis2Engine {
  authState: RuntimeAuthState;
  isNativeHost: boolean;
  activeServerUrl: string;
  connectedUser: string;
  authorities: string[];
  canManageTemplates: boolean;
  dhis2Version?: string;
  systemName?: string;
  connectDevShell: (serverUrl: string, credentials: HmisCredentials) => Promise<DevShellConnection>;
  disconnectDevShell: () => void;
  fetchUserOrgUnits: () => Promise<{ userDisplayName: string; orgUnits: OrgUnitNode[] }>;
  fetchOrgUnitChildren: (parentId: string) => Promise<OrgUnitNode[]>;
  fetchProgramIndicators: () => Promise<ProgramIndicator[]>;
  fetchSingleProgramIndicatorValue: (params: {
    programIndicatorId: string;
    orgUnitId: string;
    startDate: string;
    endDate: string;
    attempt: number;
    signal?: AbortSignal;
  }) => Promise<SingleFieldAnalyticsResult>;
  dataStoreGet: <T>(key: string) => Promise<T | null>;
  dataStoreSave: <T>(key: string, value: T) => Promise<void>;
  dataStoreDelete: (key: string) => Promise<void>;
}

/**
 * Resolves the active DHIS2 instance root URL when running inside DHIS2 App Management
 * (e.g. https://koshi.hmis.gov.np/api/apps/hmis-reporting/index.html -> https://koshi.hmis.gov.np
 *  or  https://hmis.gov.np/ephc/api/apps/hmis-reporting/index.html -> https://hmis.gov.np/ephc)
 * or inside external d2-app-scripts --proxy.
 */
function detectLocalDhis2BaseUrl(): string {
  const { origin, pathname } = window.location;
  const apiAppsIdx = pathname.indexOf('/api/apps/');
  if (apiAppsIdx !== -1) {
    return `${origin}${pathname.slice(0, apiAppsIdx)}`;
  }
  const appsIdx = pathname.indexOf('/apps/');
  if (appsIdx !== -1) {
    return `${origin}${pathname.slice(0, appsIdx)}`;
  }
  const segments = pathname.split('/').filter(Boolean);
  const firstSegment = segments[0];
  if (
    firstSegment &&
    firstSegment !== 'api' &&
    firstSegment !== 'dhis-web-apps' &&
    firstSegment !== 'templates' &&
    !firstSegment.endsWith('.html')
  ) {
    return `${origin}/${firstSegment}`;
  }
  return origin;
}

type Dhis2HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface Dhis2RawResponse {
  ok: boolean;
  status: number;
  statusText: string;
  data: unknown;
}

async function fetchViaDevShellProxy(params: {
  serverUrl: string;
  authHeader: string;
  endpoint: string;
  method?: Dhis2HttpMethod;
  body?: unknown;
  signal?: AbortSignal;
}): Promise<Dhis2RawResponse> {
  const { serverUrl, authHeader, endpoint, method = 'GET', body, signal } = params;
  const res = await fetch('/api/d2-shell-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetBaseUrl: serverUrl, endpoint, method, authHeader, body }),
    signal,
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(json?.error || `DHIS2 App Shell proxy error (HTTP ${res.status}).`);
  }
  return json as Dhis2RawResponse;
}

function validateDataStoreKey(key: string): string {
  if (!DATASTORE_KEY_PATTERN.test(key)) {
    throw new Error(`Invalid DHIS2 DataStore key "${key}".`);
  }
  return key;
}

function extractDhis2ErrorMessage(status: number, statusText: string, data: unknown): string {
  if (data && typeof data === 'object' && 'message' in data && typeof (data as { message?: unknown }).message === 'string') {
    return `HTTP ${status}: ${(data as { message: string }).message}`;
  }
  return `HTTP ${status} ${statusText}`;
}

const Dhis2EngineContext = createContext<Dhis2Engine | null>(null);

export function Dhis2DataProvider({ children }: { children: React.ReactNode }) {
  const [authState, setAuthState] = useState<RuntimeAuthState>('checking');
  const [isNativeHost, setIsNativeHost] = useState(false);
  const [nativeUser, setNativeUser] = useState('');
  const [nativeAuthorities, setNativeAuthorities] = useState<string[]>([]);
  const [nativeVersion, setNativeVersion] = useState<string | undefined>(undefined);
  const [nativeSystemName, setNativeSystemName] = useState<string | undefined>(undefined);
  const [devShellConnection, setDevShellConnection] = useState<DevShellConnection | null>(null);

  const localBaseUrl = useMemo(() => detectLocalDhis2BaseUrl(), []);

  // Detect whether the app is running natively inside a DHIS2 instance (or d2-app-scripts proxy)
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);

    fetch(`${localBaseUrl}/api/me.json?fields=id,username,displayName,authorities`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          if (active) setAuthState('needs_login');
          return;
        }
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          if (active) setAuthState('needs_login');
          return;
        }
        const data = await res.json();
        if (active && data && typeof data.id === 'string') {
          setIsNativeHost(true);
          setNativeUser(data.displayName || data.username || 'DHIS2 User');
          setNativeAuthorities(
            Array.isArray(data.authorities)
              ? data.authorities.filter((a: unknown): a is string => typeof a === 'string')
              : []
          );
          setAuthState('ready');
          // Optionally read system info
          fetch(`${localBaseUrl}/api/system/info.json`, {
            credentials: 'include',
            headers: { Accept: 'application/json' },
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((info) => {
              if (active && info) {
                if (typeof info.version === 'string') setNativeVersion(info.version);
                if (typeof info.systemName === 'string') setNativeSystemName(info.systemName);
              }
            })
            .catch(() => {});
        } else if (active) {
          setAuthState('needs_login');
        }
      })
      .catch(() => {
        if (active) setAuthState('needs_login');
      })
      .finally(() => clearTimeout(timer));

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [localBaseUrl]);

  const connectDevShell = useCallback(
    async (serverUrl: string, credentials: HmisCredentials): Promise<DevShellConnection> => {
      const authHeader = buildDhis2AuthHeader(credentials);
      const meRes = await fetchViaDevShellProxy({
        serverUrl,
        authHeader,
        endpoint: '/api/me.json?fields=id,displayName,username,authorities',
      });

      if (!meRes.ok) {
        if (meRes.status === 401 || meRes.status === 403) {
          throw new Error(
            `Authentication failed (HTTP ${meRes.status}). Check your DHIS2 username/password or Personal Access Token.`
          );
        }
        throw new Error(`DHIS2 server returned HTTP ${meRes.status} (${meRes.statusText}).`);
      }

      const meData = meRes.data as {
        id?: string;
        displayName?: string;
        username?: string;
        authorities?: unknown[];
      } | null;
      if (!meData || typeof meData.id !== 'string') {
        throw new Error(
          'Connected server did not return a valid DHIS2 /api/me.json user response. Verify the server URL.'
        );
      }

      const authorities = Array.isArray(meData.authorities)
        ? meData.authorities.filter((a): a is string => typeof a === 'string')
        : [];

      let dhis2Version: string | undefined;
      let systemName: string | undefined;
      try {
        const infoRes = await fetchViaDevShellProxy({
          serverUrl,
          authHeader,
          endpoint: '/api/system/info.json',
        });
        if (infoRes.ok && infoRes.data && typeof infoRes.data === 'object') {
          const info = infoRes.data as { version?: string; systemName?: string };
          dhis2Version = info.version;
          systemName = info.systemName;
        }
      } catch {
        // system/info is optional
      }

      const conn: DevShellConnection = {
        serverUrl,
        authHeader,
        connectedUser: meData.displayName || meData.username || 'DHIS2 User',
        authorities,
        dhis2Version,
        systemName,
      };
      setDevShellConnection(conn);
      setAuthState('ready');
      return conn;
    },
    []
  );

  const disconnectDevShell = useCallback(() => {
    setDevShellConnection(null);
    if (!isNativeHost) {
      setAuthState('needs_login');
    }
  }, [isNativeHost]);

  const dhis2Request = useCallback(
    async (
      endpoint: string,
      options?: { method?: Dhis2HttpMethod; body?: unknown; signal?: AbortSignal }
    ): Promise<Dhis2RawResponse> => {
      const method = options?.method ?? 'GET';
      if (devShellConnection) {
        return await fetchViaDevShellProxy({
          serverUrl: devShellConnection.serverUrl,
          authHeader: devShellConnection.authHeader,
          endpoint,
          method,
          body: options?.body,
          signal: options?.signal,
        });
      }

      const hasBody = method === 'POST' || method === 'PUT';
      const res = await fetch(`${localBaseUrl}${endpoint}`, {
        method,
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        },
        body: hasBody ? JSON.stringify(options?.body ?? {}) : undefined,
        signal: options?.signal,
      });

      const rawText = await res.text();
      let parsed: unknown = rawText;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = rawText;
      }

      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        data: parsed,
      };
    },
    [devShellConnection, localBaseUrl]
  );

  const dhis2GetJson = useCallback(
    async (endpoint: string, signal?: AbortSignal): Promise<Record<string, unknown>> => {
      const res = await dhis2Request(endpoint, { method: 'GET', signal });
      if (!res.ok) {
        throw new Error(extractDhis2ErrorMessage(res.status, res.statusText, res.data));
      }
      return (res.data ?? {}) as Record<string, unknown>;
    },
    [dhis2Request]
  );

  const dataStoreGet = useCallback(
    async <T,>(key: string): Promise<T | null> => {
      const safeKey = validateDataStoreKey(key);
      const res = await dhis2Request(
        `/api/dataStore/${TEMPLATE_DATASTORE_NAMESPACE}/${safeKey}`,
        { method: 'GET' }
      );
      if (res.status === 404) {
        return null;
      }
      if (!res.ok) {
        throw new Error(extractDhis2ErrorMessage(res.status, res.statusText, res.data));
      }
      return res.data as T;
    },
    [dhis2Request]
  );

  const dataStoreSave = useCallback(
    async <T,>(key: string, value: T): Promise<void> => {
      const safeKey = validateDataStoreKey(key);
      const endpoint = `/api/dataStore/${TEMPLATE_DATASTORE_NAMESPACE}/${safeKey}`;

      // Try updating existing key first; if not found (404), create it with POST
      const putRes = await dhis2Request(endpoint, { method: 'PUT', body: value });
      if (putRes.ok) return;

      if (putRes.status === 404) {
        const postRes = await dhis2Request(endpoint, { method: 'POST', body: value });
        if (postRes.ok) return;
        throw new Error(extractDhis2ErrorMessage(postRes.status, postRes.statusText, postRes.data));
      }

      if (putRes.status === 401 || putRes.status === 403) {
        throw new Error(
          `Permission denied writing to DHIS2 DataStore (HTTP ${putRes.status}). Ensure your DHIS2 account has DataStore write authority.`
        );
      }

      throw new Error(extractDhis2ErrorMessage(putRes.status, putRes.statusText, putRes.data));
    },
    [dhis2Request]
  );

  const dataStoreDelete = useCallback(
    async (key: string): Promise<void> => {
      const safeKey = validateDataStoreKey(key);
      const res = await dhis2Request(
        `/api/dataStore/${TEMPLATE_DATASTORE_NAMESPACE}/${safeKey}`,
        { method: 'DELETE' }
      );
      if (res.ok || res.status === 404) return;
      throw new Error(extractDhis2ErrorMessage(res.status, res.statusText, res.data));
    },
    [dhis2Request]
  );

  const fetchUserOrgUnits = useCallback(async () => {
    const data = await dhis2GetJson(
      '/api/me.json?fields=id,displayName,username,organisationUnits[id,name,displayName,code,children::isNotEmpty]'
    );

    const rawOus = Array.isArray(data.organisationUnits) ? data.organisationUnits : [];
    const orgUnits: OrgUnitNode[] = rawOus.map(
      (ou: { id: string; displayName?: string; name?: string; code?: string; children?: boolean }) => ({
        id: ou.id,
        displayName: ou.displayName || ou.name || ou.id,
        code: ou.code || undefined,
        hasChildren: Boolean(ou.children),
      })
    );
    return {
      userDisplayName:
        (typeof data.displayName === 'string' && data.displayName) ||
        (typeof data.username === 'string' && data.username) ||
        'DHIS2 User',
      orgUnits,
    };
  }, [dhis2GetJson]);

  const fetchOrgUnitChildren = useCallback(
    async (parentId: string): Promise<OrgUnitNode[]> => {
      const data = await dhis2GetJson(
        `/api/organisationUnits/${encodeURIComponent(parentId)}.json?fields=id,displayName,code,children[id,displayName,code,children::isNotEmpty]&paging=false`
      );
      const rawChildren = Array.isArray(data.children) ? data.children : [];
      return rawChildren
        .map(
          (ou: { id: string; displayName?: string; name?: string; code?: string; children?: boolean }) => ({
            id: ou.id,
            displayName: ou.displayName || ou.name || ou.id,
            code: ou.code || undefined,
            hasChildren: Boolean(ou.children),
          })
        )
        .sort((a: OrgUnitNode, b: OrgUnitNode) =>
          a.displayName.localeCompare(b.displayName, undefined, { numeric: true })
        );
    },
    [dhis2GetJson]
  );

  const fetchProgramIndicators = useCallback(async (): Promise<ProgramIndicator[]> => {
    const data = await dhis2GetJson(
      '/api/programIndicators.json?fields=id,name,attributeValues[value,attribute[id,name]],aggregateExportCategoryOptionCombo&paging=false'
    );
    return Array.isArray(data.programIndicators)
      ? (data.programIndicators as ProgramIndicator[])
      : [];
  }, [dhis2GetJson]);

  const fetchSingleProgramIndicatorValue = useCallback(
    async ({
      programIndicatorId,
      orgUnitId,
      startDate,
      endDate,
      signal,
    }: {
      programIndicatorId: string;
      orgUnitId: string;
      startDate: string;
      endDate: string;
      attempt: number;
      signal?: AbortSignal;
    }): Promise<SingleFieldAnalyticsResult> => {
      const started = performance.now();

      const endpoint =
        `/api/analytics.json?dimension=dx:${encodeURIComponent(programIndicatorId)}` +
        `&filter=ou:${encodeURIComponent(orgUnitId)}` +
        `&startDate=${encodeURIComponent(startDate)}` +
        `&endDate=${encodeURIComponent(endDate)}` +
        `&outputIdScheme=UID`;

      const json = await dhis2GetJson(endpoint, signal);
      const durationMs = Math.round(performance.now() - started);

      const rows: Array<[string, string]> = Array.isArray(json?.rows)
        ? (json.rows as Array<[string, string]>)
        : [];
      const matchingRow = rows.find((r) => r[0] === programIndicatorId) || rows[0];

      if (!matchingRow) {
        return { value: 0, durationMs };
      }

      const parsed = Number.parseInt(matchingRow[1], 10);
      return {
        value: Number.isNaN(parsed) ? 0 : parsed,
        rawRow: matchingRow,
        durationMs,
      };
    },
    [dhis2GetJson]
  );

  const activeAuthorities = devShellConnection?.authorities ?? nativeAuthorities;
  const canManageTemplates = useMemo(
    () => hasTemplateAdminAuthority(activeAuthorities),
    [activeAuthorities]
  );

  const engine = useMemo<Dhis2Engine>(
    () => ({
      authState,
      isNativeHost,
      activeServerUrl: devShellConnection?.serverUrl || localBaseUrl,
      connectedUser: devShellConnection?.connectedUser || nativeUser,
      authorities: activeAuthorities,
      canManageTemplates,
      dhis2Version: devShellConnection?.dhis2Version || nativeVersion,
      systemName: devShellConnection?.systemName || nativeSystemName,
      connectDevShell,
      disconnectDevShell,
      fetchUserOrgUnits,
      fetchOrgUnitChildren,
      fetchProgramIndicators,
      fetchSingleProgramIndicatorValue,
      dataStoreGet,
      dataStoreSave,
      dataStoreDelete,
    }),
    [
      authState,
      isNativeHost,
      devShellConnection,
      localBaseUrl,
      nativeUser,
      activeAuthorities,
      canManageTemplates,
      nativeVersion,
      nativeSystemName,
      connectDevShell,
      disconnectDevShell,
      fetchUserOrgUnits,
      fetchOrgUnitChildren,
      fetchProgramIndicators,
      fetchSingleProgramIndicatorValue,
      dataStoreGet,
      dataStoreSave,
      dataStoreDelete,
    ]
  );

  return <Dhis2EngineContext.Provider value={engine}>{children}</Dhis2EngineContext.Provider>;
}

export function useDhis2Engine(): Dhis2Engine {
  const ctx = useContext(Dhis2EngineContext);
  if (!ctx) {
    throw new Error('useDhis2Engine must be used inside Dhis2DataProvider');
  }
  return ctx;
}
