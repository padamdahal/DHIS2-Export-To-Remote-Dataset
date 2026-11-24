import React, { useMemo, useState } from 'react';
import {
  Download,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Server,
  Trash2,
  XCircle,
} from 'lucide-react';
import { autocorrectHmisUrl } from '../lib/urlAutocorrect';
import { useDhis2Engine } from '../services/dhis2Runtime';
import type { HmisAuthMethod } from '../types/hmis';

const DEV_SHELL_HISTORY_KEY = 'dhis2_app_shell_servers_v1';
const DEV_SHELL_LAST_KEY = 'dhis2_app_shell_last_server_v1';

const DEFAULT_DHIS2_SERVERS = [
  'https://koshi.hmis.gov.np',
  'https://hmis.gov.np/hmisdemo',
  'https://play.dhis2.org/dev',
];

function loadDevServerHistory(): string[] {
  try {
    const raw = localStorage.getItem(DEV_SHELL_HISTORY_KEY);
    if (!raw) return [...DEFAULT_DHIS2_SERVERS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_DHIS2_SERVERS];
    return Array.from(
      new Set([...parsed.filter((u): u is string => typeof u === 'string'), ...DEFAULT_DHIS2_SERVERS])
    ).slice(0, 10);
  } catch {
    return [...DEFAULT_DHIS2_SERVERS];
  }
}

function getLastDevServer(): string {
  try {
    const saved = localStorage.getItem(DEV_SHELL_LAST_KEY);
    if (saved) return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_DHIS2_SERVERS[0];
}

function saveDevServerHistory(url: string): string[] {
  const existing = loadDevServerHistory().filter((u) => u !== url);
  const next = [url, ...existing].slice(0, 10);
  try {
    localStorage.setItem(DEV_SHELL_HISTORY_KEY, JSON.stringify(next));
    localStorage.setItem(DEV_SHELL_LAST_KEY, url);
  } catch {
    // ignore storage errors
  }
  return next;
}

function removeDevServerFromHistory(url: string): string[] {
  const next = loadDevServerHistory().filter((u) => u !== url);
  try {
    localStorage.setItem(DEV_SHELL_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

/**
 * DHIS2 App Shell wrapper:
 * - When deployed inside a DHIS2 instance (App Management .zip or external d2-app-scripts proxy),
 *   it detects the active host DHIS2 session automatically and renders the app directly.
 * - During standalone development preview, it presents the DHIS2 App Shell server selection &
 *   sign-in screen so you choose which DHIS2 instance to run the app against.
 */
export function Dhis2AppShell({ children }: { children: React.ReactNode }) {
  const engine = useDhis2Engine();

  const [serverInput, setServerInput] = useState<string>(() => getLastDevServer());
  const [savedServers, setSavedServers] = useState<string[]>(() => loadDevServerHistory());
  const [showServerMenu, setShowServerMenu] = useState(false);

  const [authMethod, setAuthMethod] = useState<HmisAuthMethod>('basic');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pat, setPat] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const urlCheck = useMemo(() => autocorrectHmisUrl(serverInput), [serverInput]);

  // 1. Checking if hosted natively on a DHIS2 server
  if (engine.authState === 'checking') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-6 text-slate-600">
        <Loader2 className="w-7 h-7 animate-spin text-[#2C6693]" />
        <p className="mt-3 text-sm font-medium text-slate-700">
          Connecting to DHIS2 App Shell…
        </p>
      </div>
    );
  }

  // 2. Standalone Development Preview: DHIS2 App Shell Server Selector & Sign-In
  if (engine.authState === 'needs_login') {
    const handleSignIn = async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);

      if (!urlCheck.isValid) {
        setError(urlCheck.error || 'Enter a valid DHIS2 server URL.');
        return;
      }

      if (authMethod === 'basic' && (!username.trim() || !password)) {
        setError('Enter both your DHIS2 username and password.');
        return;
      }
      if (authMethod === 'pat' && !pat.trim()) {
        setError('Enter your DHIS2 Personal Access Token.');
        return;
      }

      const normalizedUrl = urlCheck.normalized;
      setServerInput(normalizedUrl);
      setSavedServers(saveDevServerHistory(normalizedUrl));

      setConnecting(true);
      try {
        await engine.connectDevShell(normalizedUrl, {
          method: authMethod,
          username,
          password,
          pat,
        });
        setPassword('');
        setPat('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to sign in to DHIS2 server.');
      } finally {
        setConnecting(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F3F5F7] flex flex-col">
        {/* DHIS2 App Shell Header */}
        <header className="h-12 bg-[#2C6693] text-white px-6 flex items-center justify-between border-b border-[#215075]">
          <span className="text-sm font-bold tracking-tight whitespace-nowrap shrink-0">
            DHIS2 App Shell
          </span>
          <a
            href="./hmis-reporting-capture-to-aggregate.zip"
            download="hmis-reporting-capture-to-aggregate.zip"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download DHIS2 App (.zip)
          </a>
        </header>

        {/* Centered DHIS2 Login Card */}
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-7 space-y-6">
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Sign in to DHIS2 Server
              </h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                Select which DHIS2 instance to run <strong>HMIS Reporting</strong> against during
                development. When uploaded as a <code className="font-mono">.zip</code> to DHIS2
                App Management, this screen is skipped automatically.
              </p>
            </div>

            <form onSubmit={handleSignIn} className="space-y-4">
              {/* DHIS2 Server URL */}
              <div className="space-y-1.5">
                <label htmlFor="d2-shell-server" className="block text-xs font-semibold text-slate-700">
                  Server
                </label>
                <div className="relative">
                  <Server className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="d2-shell-server"
                    type="text"
                    value={serverInput}
                    onChange={(e) => setServerInput(e.target.value)}
                    onFocus={() => setShowServerMenu(true)}
                    onBlur={() => setTimeout(() => setShowServerMenu(false), 160)}
                    placeholder="https://koshi.hmis.gov.np"
                    autoComplete="off"
                    className="w-full h-10 pl-9 pr-3 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#147CD7] focus:ring-2 focus:ring-[#147CD7]/15"
                  />

                  {showServerMenu && savedServers.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg z-20 py-1 max-h-48 overflow-y-auto">
                      <div className="px-3 py-1 text-[11px] font-medium text-slate-400">
                        Recent DHIS2 Servers
                      </div>
                      {savedServers.map((url) => (
                        <div
                          key={url}
                          className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-slate-50"
                        >
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setServerInput(url);
                              setShowServerMenu(false);
                            }}
                            className="flex-1 text-left font-mono text-slate-700 hover:text-[#147CD7] truncate"
                          >
                            {url}
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSavedServers(removeDevServerFromHistory(url));
                            }}
                            className="ml-2 text-slate-400 hover:text-red-600 p-0.5"
                            title="Remove server"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {urlCheck.wasCorrected && urlCheck.isValid && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-blue-200 bg-blue-50/70 text-[11px] text-slate-700">
                    <span className="truncate">
                      Autocorrect: <code className="font-mono text-slate-900">{urlCheck.normalized}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() => setServerInput(urlCheck.normalized)}
                      className="font-semibold text-[#147CD7] hover:underline shrink-0"
                    >
                      Apply
                    </button>
                  </div>
                )}

                {!urlCheck.isValid && serverInput.trim() && (
                  <p className="text-xs text-red-600">{urlCheck.error}</p>
                )}
              </div>

              {/* Auth Method Toggle */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setAuthMethod('basic')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded transition-colors ${
                    authMethod === 'basic'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  Username &amp; Password
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMethod('pat')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded transition-colors ${
                    authMethod === 'pat'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Personal Access Token
                </button>
              </div>

              {authMethod === 'basic' ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label htmlFor="d2-shell-user" className="block text-xs font-medium text-slate-700">
                      Username
                    </label>
                    <input
                      id="d2-shell-user"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Enter DHIS2 username"
                      autoComplete="username"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="d2-shell-pass" className="block text-xs font-medium text-slate-700">
                      Password
                    </label>
                    <input
                      id="d2-shell-pass"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter DHIS2 password"
                      autoComplete="current-password"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <label htmlFor="d2-shell-pat" className="block text-xs font-medium text-slate-700">
                    Personal Access Token (PAT)
                  </label>
                  <input
                    id="d2-shell-pat"
                    type="password"
                    value={pat}
                    onChange={(e) => setPat(e.target.value)}
                    placeholder="d2pat_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    autoComplete="off"
                    className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-[#147CD7]"
                  />
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">
                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={connecting || !urlCheck.isValid}
                className="w-full h-10 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50"
              >
                {connecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in to DHIS2…
                  </>
                ) : (
                  'Sign in'
                )}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // 3. Authenticated & Ready
  return (
    <div className="min-h-screen flex flex-col">
      {/* In dev App Shell mode only, show compact DHIS2 server switcher strip above the app */}
      {!engine.isNativeHost && (
        <div className="sticky top-0 z-30 h-9 bg-[#1E4768] text-white/90 px-5 flex items-center justify-between gap-4 text-xs border-b border-[#163650]">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-semibold text-white shrink-0">DHIS2 App Shell</span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span className="font-mono text-[11px] truncate">{engine.activeServerUrl}</span>
            {engine.dhis2Version && (
              <>
                <span aria-hidden="true" className="text-white/40 hidden sm:inline">·</span>
                <span className="text-[11px] text-white/75 hidden sm:inline tabular-nums">
                  v{engine.dhis2Version}
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-white/40 hidden md:inline">·</span>
            <span className="text-[11px] text-white/80 hidden md:inline truncate">
              {engine.connectedUser}
            </span>
          </div>

          <button
            type="button"
            onClick={() => engine.disconnectDevShell()}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-white/90 hover:text-white whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3 h-3" />
            Switch Server
          </button>
        </div>
      )}
      <div className="flex-1 flex flex-col">{children}</div>
    </div>
  );
}
