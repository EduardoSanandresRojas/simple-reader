// The user's bucket settings (Cloudflare R2 or another S3 service: the names with "R2" are from when it was the only one) and the automatic-sync switch. They live only in localStorage; the keys are never logged
// or put in error text.
import type { R2Config } from '../types';

const R2_KEY = 'sr.r2';
const AUTOSYNC_KEY = 'sr.autosync';
const EMPTY_R2: R2Config = { bucket: '', accessKeyId: '', secretAccessKey: '' };

export function loadR2(): R2Config {
  try {
    return { ...EMPTY_R2, ...JSON.parse(localStorage.getItem(R2_KEY) ?? '{}') };
  } catch {
    return { ...EMPTY_R2 };
  }
}

/** Throws when the browser does not let the app store it. */
export const saveR2 = (c: R2Config) => localStorage.setItem(R2_KEY, JSON.stringify(c));

export const isConfigured = (c: R2Config) => !!((c.endpoint || c.accountId) && c.bucket && c.accessKeyId && c.secretAccessKey);

/** On unless the user turned it off: with a bucket set up, the position and notes follow the user between devices. */
export function autoSyncOn(): boolean {
  try {
    return localStorage.getItem(AUTOSYNC_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setAutoSync(on: boolean) {
  try {
    localStorage.setItem(AUTOSYNC_KEY, on ? 'on' : 'off');
  } catch {
    /* the choice just won't survive a restart */
  }
}
