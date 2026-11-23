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

const ALLOWED_ENDPOINTS: Array<{ method: 'GET' | 'POST'; pattern: RegExp }> = [
  { method: 'GET', pattern: /^\/api\/me\.json(\?.*)?$/ },
  { method: 'GET', pattern: /^\/api\/organisationUnits(\?.*)?$/ },
  { method: 'GET', pattern: /^\/api\/completeDataSetRegistrations(\?.*)?$/ },
  { method: 'POST', pattern: /^\/api\/dataValueSets(\?.*)?$/ },
];

const ALLOWED_SHELL_ENDPOINTS: RegExp[] = [
  /^\/api\/me\.json(\?.*)?$/,
  /^\/api\/system\/info(\.json)?(\?.*)?$/,
  /^\/api\/organisationUnits\/[A-Za-z0-9_-]+\.json(\?.*)?$/,
  /^\/api\/programIndicators(\.json)?(\?.*)?$/,
  /^\/api\/analytics\.json(\?.*)?$/,
];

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
    throw new Error('A valid target HMIS URL is required.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Target HMIS URL is not a valid URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Target HMIS URL must use https:// or http://.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Do not embed credentials inside the target URL.');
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
      throw new Error(`Unable to resolve target host "${host}". Check the URL or network connectivity.`);
    }
    if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
      throw new Error('Target host resolves to a restricted network address.');
    }
  }

  return parsed;
}

function validateEndpoint(method: string, endpoint: string): { method: 'GET' | 'POST'; cleanEndpoint: string } {
  if (method !== 'GET' && method !== 'POST') {
    throw new Error('Only GET and POST DHIS2 endpoints are supported.');
  }
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/api/') || endpoint.includes('..') || endpoint.includes('\\')) {
    throw new Error('Invalid DHIS2 API endpoint path.');
  }
  const matched = ALLOWED_ENDPOINTS.some((rule) => rule.method === method && rule.pattern.test(endpoint));
  if (!matched) {
    throw new Error('Requested DHIS2 endpoint is not permitted by this proxy.');
  }
  return { method, cleanEndpoint: endpoint };
}

function validateShellEndpoint(endpoint: string): string {
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/api/') || endpoint.includes('..') || endpoint.includes('\\')) {
    throw new Error('Invalid DHIS2 App Shell API endpoint path.');
  }
  const matched = ALLOWED_SHELL_ENDPOINTS.some((pattern) => pattern.test(endpoint));
  if (!matched) {
    throw new Error('Requested DHIS2 endpoint is not permitted by the dev shell proxy.');
  }
  return endpoint;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  app.post('/api/hmis-proxy', async (req, res) => {
    try {
      const { targetBaseUrl, endpoint, method = 'GET', authHeader, body } = req.body ?? {};

      const baseUrl = await validateTargetBaseUrl(targetBaseUrl);
      const { method: safeMethod, cleanEndpoint } = validateEndpoint(method, endpoint);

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
      const timeoutMs = safeMethod === 'POST' ? 60000 : 20000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const upstreamRes = await fetch(fullUrl, {
          method: safeMethod,
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
            ...(safeMethod === 'POST' ? { 'Content-Type': 'application/json' } : {}),
          },
          body: safeMethod === 'POST' ? JSON.stringify(body ?? {}) : undefined,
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
        ? 'Request to target HMIS server timed out.'
        : err instanceof Error
          ? err.message
          : 'Failed to reach target HMIS server.';
      res.status(isAbort ? 504 : 400).json({ error: message });
    }
  });

  app.post('/api/d2-shell-proxy', async (req, res) => {
    try {
      const { targetBaseUrl, endpoint, authHeader } = req.body ?? {};

      const baseUrl = await validateTargetBaseUrl(targetBaseUrl);
      const cleanEndpoint = validateShellEndpoint(endpoint);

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
        const upstreamRes = await fetch(fullUrl, {
          method: 'GET',
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
          },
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

  app.get('/api/local-templates', async (_req, res) => {
    try {
      const templatesDir = path.resolve(__dirname, 'public', 'templates');
      const fsPromises = await import('node:fs/promises');
      let registered: Array<{
        id: string;
        code: string;
        name: string;
        file: string;
        description: string;
      }> = [];

      try {
        const regRaw = await fsPromises.readFile(path.join(templatesDir, 'registry.json'), 'utf8');
        const parsed = JSON.parse(regRaw);
        if (Array.isArray(parsed?.templates)) {
          registered = parsed.templates;
        }
      } catch {
        // registry.json optional when auto-discovering
      }

      const entries = await fsPromises.readdir(templatesDir, { withFileTypes: true });
      const htmlFiles = entries
        .filter((e) => e.isFile() && /\.html?$/i.test(e.name))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b));

      const existingFiles = new Set(htmlFiles);
      const validRegistered = registered.filter((t) => existingFiles.has(t.file));
      const registeredFiles = new Set(validRegistered.map((t) => t.file));

      const autoDiscovered = htmlFiles
        .filter((file) => !registeredFiles.has(file))
        .map((file) => {
          const cleanName = file.replace(/\.html?$/i, '');
          const slugId = cleanName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 11) || 'localDs0001';
          return {
            id: slugId,
            code: 'LOCAL-HTML',
            name: cleanName,
            file,
            description: `Auto-discovered local plain-HTML dataset template (${file}).`,
          };
        });

      res.status(200).json({
        version: '1.0',
        templates: [...validRegistered, ...autoDiscovered],
      });
    } catch {
      res.status(500).json({ error: 'Unable to read local templates directory.' });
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
