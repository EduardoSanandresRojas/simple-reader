import { afterEach, describe, expect, it } from 'vitest';
import capabilities from '../../src-tauri/capabilities/default.json';
import { PROVIDERS } from '../sync/providers';
import { openExternal } from './open-url';
import { newestRelease } from './release-check';

const URL = 'https://github.com/EduardoSanandresRojas/simple-reader/releases/tag/v0.8.0';
type Call = [string, Record<string, unknown> | undefined];

/** A window with just the two things openExternal looks at; `invoke` stands where the native bridge would. */
function fakeWindow(invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>) {
  const opened: string[][] = [];
  (globalThis as { window?: unknown }).window = {
    open: (...a: string[]) => opened.push(a),
    ...(invoke ? { __TAURI_INTERNALS__: { invoke } } : {}),
  };
  return opened;
}
afterEach(() => delete (globalThis as { window?: unknown }).window);

describe('openExternal', () => {
  it('in the native app asks the opener plugin for the system browser, and opens no tab', () => {
    const calls: Call[] = [];
    const opened = fakeWindow(async (c, a) => void calls.push([c, a]));
    openExternal(URL);
    expect(calls).toEqual([['plugin:opener|open_url', { url: URL }]]);
    expect(opened).toEqual([]);
  });

  it('in a browser opens a tab that cannot reach back into the app', () => {
    const opened = fakeWindow();
    openExternal(URL);
    expect(opened).toEqual([[URL, '_blank', 'noopener,noreferrer']]);
  });

  it('reports that the native app refused, and every address the app opens is allowed there', async () => {
    fakeWindow(async () => { throw new Error('not allowed'); });
    await expect(openExternal(URL)).rejects.toThrow('not allowed');
    const allowed = (capabilities.permissions[1] as { allow: { url: string }[] }).allow.map((a) => a.url.replace('**', ''));
    const release = newestRelease([{ tag_name: 'v9.0.0', assets: [{ name: 'simple-reader-v9.0.0-android-debug.apk' }] }], '0.1.0')!;
    for (const url of [release.url, release.apk!, ...PROVIDERS.map((p) => p.url)]) expect(allowed.some((a) => url.startsWith(a)), url).toBe(true);
  });
});
