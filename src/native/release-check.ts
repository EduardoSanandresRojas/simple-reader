// Asks GitHub whether a newer build of the desktop/Android app exists. Only the native app calls this; the PWA has its own update flow.

const REPO = 'EduardoSanandresRojas/simple-reader';
export const DEFAULT_ENDPOINT = `https://api.github.com/repos/${REPO}/releases?per_page=10`;
/**
 * Links are built from our own name, not taken from the answer: the app may only open this address (capabilities/default.json),
 * and after the account was renamed the answer came with the new one, so the phone refused it. GitHub redirects old names.
 */
const RELEASES = `https://github.com/${REPO}/releases`;

export interface Release {
  tag_name: string;
  draft?: boolean;
  assets?: { name?: string }[];
}

export type Version = [number, number, number];

/** Only plain x.y.z, with or without a leading v. Pre-release tags such as v1.2.3-rc.1 do not parse, so they never count as newer. */
export function parseVersion(tag: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewer(current: string, latest: string): boolean {
  const a = parseVersion(current);
  const b = parseVersion(latest);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (b[i] !== a[i]) return b[i]! > a[i]!;
  return false;
}

export interface NewRelease {
  version: string;
  /** The release page. */
  url: string;
  /** The Android APK attached to it, when there is one. */
  apk?: string;
}

const apkOf = (r: Release): { apk?: string } => {
  const apk = r.assets?.find((a) => a.name?.endsWith('-android-debug.apk'))?.name;
  return apk ? { apk: `${RELEASES}/download/${r.tag_name}/${encodeURIComponent(apk)}` } : {};
};

export function newestRelease(releases: Release[], current: string): NewRelease | null {
  if (!Array.isArray(releases)) return null;
  let best: NewRelease | null = null;
  for (const r of releases) {
    if (r.draft || !parseVersion(r.tag_name)) continue;
    if (!best || isNewer(best.version, r.tag_name)) best = { version: r.tag_name.replace(/^v/, ''), url: `${RELEASES}/tag/${r.tag_name}`, ...apkOf(r) };
  }
  return best && isNewer(current, best.version) ? best : null;
}

/** Never throws: an update check must not bother the user or break startup. Offline, rate limited or garbled answers all mean "no news". */
export async function checkForUpdate(current: string, endpoint = DEFAULT_ENDPOINT): Promise<NewRelease | null> {
  try {
    const res = await fetch(endpoint, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return newestRelease(await res.json(), current);
  } catch {
    return null;
  }
}
