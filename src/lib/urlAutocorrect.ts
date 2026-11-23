const HISTORY_STORAGE_KEY = 'hmis_target_url_history_v1';
const LAST_URL_STORAGE_KEY = 'hmis_target_url_last_v1';

export const PRESET_HMIS_URLS = [
  'https://hmis.gov.np/hmis',
  'https://hmis.gov.np/hmisdemo',
];

export interface UrlAutocorrectResult {
  normalized: string;
  wasCorrected: boolean;
  reasons: string[];
  isValid: boolean;
  error?: string;
}

const KNOWN_TYPO_REPLACEMENTS: Array<{
  pattern: RegExp;
  replacement: string;
  reason: string;
}> = [
  {
    pattern: /^htp:\/\//i,
    replacement: 'https://',
    reason: 'Fixed protocol typo "htp://" to "https://"',
  },
  {
    pattern: /^htps:\/\//i,
    replacement: 'https://',
    reason: 'Fixed protocol typo "htps://" to "https://"',
  },
  {
    pattern: /^https?:\/(?!\/)/i,
    replacement: 'https://',
    reason: 'Added missing slash in protocol',
  },
  {
    pattern: /hmis\.gov\.np\/hims(\/|$)/i,
    replacement: 'hmis.gov.np/hmis$1',
    reason: 'Corrected "/hims" path typo to "/hmis"',
  },
  {
    pattern: /hmis\.gov\.np\/himsdemo(\/|$)/i,
    replacement: 'hmis.gov.np/hmisdemo$1',
    reason: 'Corrected "/himsdemo" path typo to "/hmisdemo"',
  },
  {
    pattern: /hims\.gov\.np/i,
    replacement: 'hmis.gov.np',
    reason: 'Corrected host typo "hims.gov.np" to "hmis.gov.np"',
  },
  {
    pattern: /hmis\.gov\.pn/i,
    replacement: 'hmis.gov.np',
    reason: 'Corrected TLD typo ".pn" to ".np"',
  },
];

export function autocorrectHmisUrl(input: string): UrlAutocorrectResult {
  const original = input.trim();
  if (!original) {
    return {
      normalized: '',
      wasCorrected: false,
      reasons: [],
      isValid: false,
      error: 'Enter the target HMIS server URL (e.g. https://hmis.gov.np/hmisdemo).',
    };
  }

  let candidate = original.replace(/\s+/g, '');
  const reasons: string[] = [];

  if (candidate !== original) {
    reasons.push('Removed whitespace');
  }

  for (const rule of KNOWN_TYPO_REPLACEMENTS) {
    if (rule.pattern.test(candidate)) {
      candidate = candidate.replace(rule.pattern, rule.replacement);
      reasons.push(rule.reason);
    }
  }

  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
    reasons.push('Prepended "https://"');
  }

  // Upgrade plain http:// on official hmis.gov.np to https://
  if (/^http:\/\/([a-z0-9-]+\.)*hmis\.gov\.np/i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
    reasons.push('Upgraded hmis.gov.np to HTTPS');
  }

  // Strip accidental trailing /api/... or /dhis-web-... paths
  if (/\/api(\/.*)?$/i.test(candidate)) {
    candidate = candidate.replace(/\/api(\/.*)?$/i, '');
    reasons.push('Trimmed trailing "/api" suffix to base instance URL');
  }

  if (/\/dhis-web-[^/]+(\/.*)?$/i.test(candidate)) {
    candidate = candidate.replace(/\/dhis-web-[^/]+(\/.*)?$/i, '');
    reasons.push('Trimmed DHIS2 web module path to base instance URL');
  }

  // Strip trailing slashes
  if (/\/+$/.test(candidate)) {
    candidate = candidate.replace(/\/+$/, '');
    reasons.push('Removed trailing slash');
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        normalized: candidate,
        wasCorrected: reasons.length > 0,
        reasons,
        isValid: false,
        error: 'URL must start with https:// or http://.',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        normalized: candidate,
        wasCorrected: reasons.length > 0,
        reasons,
        isValid: false,
        error: 'Enter a complete domain name (e.g. https://hmis.gov.np/hmis).',
      };
    }
    const cleanUrl = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    return {
      normalized: cleanUrl,
      wasCorrected: cleanUrl !== original,
      reasons: reasons.length > 0 ? reasons : cleanUrl !== original ? ['Normalized URL casing/format'] : [],
      isValid: true,
    };
  } catch {
    return {
      normalized: candidate,
      wasCorrected: reasons.length > 0,
      reasons,
      isValid: false,
      error: 'URL format is invalid. Example: https://hmis.gov.np/hmisdemo',
    };
  }
}

export function loadSavedHmisUrls(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [...PRESET_HMIS_URLS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...PRESET_HMIS_URLS];
    const combined = [...parsed.filter((u): u is string => typeof u === 'string'), ...PRESET_HMIS_URLS];
    return Array.from(new Set(combined)).slice(0, 10);
  } catch {
    return [...PRESET_HMIS_URLS];
  }
}

export function getLastUsedHmisUrl(): string {
  try {
    const saved = localStorage.getItem(LAST_URL_STORAGE_KEY);
    if (saved) return saved;
  } catch {
    // ignore storage read error
  }
  return PRESET_HMIS_URLS[1]; // default to hmisdemo
}

export function rememberHmisUrl(url: string): string[] {
  const { normalized, isValid } = autocorrectHmisUrl(url);
  if (!isValid) return loadSavedHmisUrls();
  const existing = loadSavedHmisUrls().filter((item) => item !== normalized);
  const updated = [normalized, ...existing].slice(0, 10);
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
    localStorage.setItem(LAST_URL_STORAGE_KEY, normalized);
  } catch {
    // ignore storage write error
  }
  return updated;
}

export function removeSavedHmisUrl(url: string): string[] {
  const updated = loadSavedHmisUrls().filter((item) => item !== url);
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage error
  }
  return updated;
}
