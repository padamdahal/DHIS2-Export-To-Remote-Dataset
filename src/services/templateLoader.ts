import type { DatasetTemplateEntry, TemplateRegistry } from '../types/hmis';

function resolveTemplateUrl(relativePath: string): string {
  return new URL(relativePath, window.location.href).toString();
}

export async function loadLocalTemplateRegistry(): Promise<DatasetTemplateEntry[]> {
  // In local Express dev server, prefer live directory discovery merged with registry.json
  try {
    const liveRes = await fetch('/api/local-templates', {
      headers: { Accept: 'application/json' },
      cache: 'no-cache',
    });
    if (liveRes.ok) {
      const contentType = liveRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await liveRes.json()) as TemplateRegistry;
        if (Array.isArray(data?.templates) && data.templates.length > 0) {
          return data.templates;
        }
      }
    }
  } catch {
    // Fallback to static registry.json (used inside packaged DHIS2 App Management ZIP)
  }

  const res = await fetch(resolveTemplateUrl('./templates/registry.json'), {
    headers: { Accept: 'application/json' },
    cache: 'no-cache',
  });
  if (!res.ok) {
    throw new Error(`Could not load local template registry (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as TemplateRegistry;
  if (!Array.isArray(data?.templates)) {
    throw new Error('Local template registry format is invalid.');
  }
  return data.templates;
}

export async function loadLocalTemplateHtml(entry: DatasetTemplateEntry): Promise<string> {
  // Guard against path traversal in registry filenames
  const safeFile = entry.file.replace(/^\/+/, '');
  if (safeFile.includes('..') || safeFile.includes('\\')) {
    throw new Error('Invalid local template filename.');
  }
  const encodedPath = safeFile
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const res = await fetch(resolveTemplateUrl(`./templates/${encodedPath}`), {
    headers: { Accept: 'text/html' },
    cache: 'no-cache',
  });
  if (!res.ok) {
    throw new Error(`Could not load HTML template "${safeFile}" (HTTP ${res.status}).`);
  }
  return await res.text();
}
