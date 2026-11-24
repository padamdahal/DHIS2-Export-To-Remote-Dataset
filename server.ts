import express from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_SHELL_GET_ENDPOINTS: RegExp[] = [
  /^\/api\/me\.json(\?.*)?$/,
  /^\/api\/system\/info(\.json)?(\?.*)?$/,
  /^\/api\/organisationUnits\/[A-Za-z0-9_-]+\.json(\?.*)?$/,
  /^\/api\/programIndicators(\.json)?(\?.*)?$/,
  /^\/api\/analytics\.json(\?.*)?$/,
  /^\/api\/dataStore\/hmis-reporting-templates(\/[A-Za-z0-9_-]+)?(\?.*)?$/,
];

const ALLOWED_SHELL_DATASTORE_WRITE_PATTERN =
  /^\/api\/dataStore\/hmis-reporting-templates\/[A-Za-z0-9_-]+$/;

function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    const normalized = ip.toLowerCase();
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.') ||
      normalized.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function validateTargetBaseUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0 || rawUrl.length > 512) {
    throw new Error('A valid DHIS2 server URL is required.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('DHIS2 server URL is not a valid URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('DHIS2 server URL must use https:// or http://.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Do not embed credentials inside the server URL.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or internal hostnames are not permitted.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or loopback IP addresses are not permitted.');
    }
  } else {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(host, { all: true });
    } catch {
      throw new Error(`Unable to resolve server host "${host}". Check the URL or network connectivity.`);
    }
    if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
      throw new Error('Server host resolves to a restricted network address.');
    }
  }

  return parsed;
}

type ShellHttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

function validateShellRequest(
  rawMethod: unknown,
  endpoint: unknown
): { method: ShellHttpMethod; cleanEndpoint: string } {
  const method = (typeof rawMethod === 'string' ? rawMethod.toUpperCase() : 'GET') as ShellHttpMethod;
  if (method !== 'GET' && method !== 'POST' && method !== 'PUT' && method !== 'DELETE') {
    throw new Error('Unsupported HTTP method for DHIS2 App Shell proxy.');
  }
  if (
    typeof endpoint !== 'string' ||
    !endpoint.startsWith('/api/') ||
    endpoint.includes('..') ||
    endpoint.includes('\\')
  ) {
    throw new Error('Invalid DHIS2 App Shell API endpoint path.');
  }

  if (method === 'GET') {
    const matched = ALLOWED_SHELL_GET_ENDPOINTS.some((pattern) => pattern.test(endpoint));
    if (!matched) {
      throw new Error('Requested DHIS2 endpoint is not permitted by the dev shell proxy.');
    }
    return { method, cleanEndpoint: endpoint };
  }

  // Only allow DataStore writes inside the dedicated hmis-reporting-templates namespace
  if (!ALLOWED_SHELL_DATASTORE_WRITE_PATTERN.test(endpoint)) {
    throw new Error('Write operations are only permitted on the hmis-reporting-templates DataStore namespace.');
  }
  return { method, cleanEndpoint: endpoint };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  app.post('/api/d2-shell-proxy', async (req, res) => {
    try {
      const { targetBaseUrl, endpoint, method = 'GET', authHeader, body } = req.body ?? {};

      const baseUrl = await validateTargetBaseUrl(targetBaseUrl);
      const { method: safeMethod, cleanEndpoint } = validateShellRequest(method, endpoint);

      if (
        typeof authHeader !== 'string' ||
        (!authHeader.startsWith('Basic ') && !authHeader.startsWith('ApiToken '))
      ) {
        res.status(400).json({
          error: 'Valid Basic or ApiToken authorization header is required.',
        });
        return;
      }

      const basePath = baseUrl.pathname.replace(/\/+$/, '');
      const fullUrl = `${baseUrl.origin}${basePath}${cleanEndpoint}`;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);

      try {
        const hasBody = safeMethod === 'POST' || safeMethod === 'PUT';
        const upstreamRes = await fetch(fullUrl, {
          method: safeMethod,
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
            ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          },
          body: hasBody ? JSON.stringify(body ?? {}) : undefined,
          signal: controller.signal,
          redirect: 'manual',
        });

        const rawText = await upstreamRes.text();
        let parsedBody: unknown = rawText;
        try {
          parsedBody = rawText ? JSON.parse(rawText) : null;
        } catch {
          parsedBody = rawText;
        }

        res.status(200).json({
          ok: upstreamRes.ok,
          status: upstreamRes.status,
          statusText: upstreamRes.statusText,
          data: parsedBody,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const message = isAbort
        ? 'DHIS2 App Shell dev proxy request timed out.'
        : err instanceof Error
          ? err.message
          : 'Failed to connect to DHIS2 server.';
      res.status(isAbort ? 504 : 400).json({ error: message });
    }
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HMIS Reporting server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
