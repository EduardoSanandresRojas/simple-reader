// The storage services the setup knows, and how to read what their dashboards give the user to copy. Pure, no DOM.
// A new service also needs its host in the Content-Security-Policy of index.html.
import type { R2Config } from '../types';

export type ProviderId = 'r2' | 'tigris' | 'storj' | 'b2' | 'aws';
export interface Provider {
  id: ProviderId;
  name: string;
  /** What it costs, checked in January 2027. */
  cost: string;
  url: string;
  /** What to do in its dashboard, in order. */
  steps: string[];
  /** The step where the cross-origin rule is pasted; absent when the service needs none. */
  cors?: string;
  endpoint?: string;
}

export const PROVIDERS: Provider[] = [
  {
    id: 'r2', name: 'Cloudflare R2', cost: '10 GB free. Asks for a card.', url: 'https://dash.cloudflare.com/?to=/:account/r2/overview',
    steps: [
      'Create a bucket.',
      'Under Account Details, open Manage beside API Tokens. Create a token with Object Read & Write and copy everything it shows.',
    ],
    cors: 'In the bucket, open Settings, CORS Policy, and paste the rule.',
  },
  {
    id: 'tigris', name: 'Tigris', cost: '5 GB free, no card.', url: 'https://console.storage.dev/', endpoint: 'https://t3.storage.dev',
    steps: ['Create a bucket.', 'Open Access Keys and create one with the Editor role for that bucket. Copy both keys.'],
    cors: "In the bucket's settings, add a CORS rule with the values of this one.",
  },
  {
    id: 'storj', name: 'Storj', cost: 'Paid, with a free trial. The shortest setup.', url: 'https://storj.io/', endpoint: 'https://gateway.storjshare.io',
    steps: ['Create a bucket.', 'Open Access Keys, New Access Key, S3 Credentials, with every permission for that bucket. Copy both keys.'],
  },
  {
    id: 'b2', name: 'Backblaze B2', cost: '10 GB free. Needs the AWS command-line tool.', url: 'https://secure.backblaze.com/b2_buckets.htm',
    steps: [
      'Create a private bucket and copy its endpoint.',
      'Open Application Keys and add one with Read and Write access to that bucket; the master key does not work here. Copy both keys.',
    ],
    cors: 'Save the rule as cors.json and apply it with "aws s3api put-bucket-cors", as the Backblaze guide on CORS and the S3-compatible API explains.',
  },
  {
    id: 'aws', name: 'Amazon S3', cost: 'Paid by use.', url: 'https://console.aws.amazon.com/s3/',
    steps: ['Create a bucket and note its region.', 'In IAM, create an access key for a user who can list, read and write that bucket. Copy both keys.'],
    cors: 'In the bucket, open Permissions, Cross-origin resource sharing (CORS), Edit, and paste the rule.',
  },
];

/** Where a bucket lives: the service, the endpoint to call, and the bucket when the address names it. */
interface Place { id: ProviderId; endpoint: string; bucket?: string }

const HOSTS: [ProviderId, RegExp, (m: RegExpMatchArray) => { host: string; bucket?: string }][] = [
  ['r2', /^([0-9a-f]{32}(?:\.[a-z]+)?\.r2\.cloudflarestorage\.com)$/, (m) => ({ host: m[1]! })],
  ['b2', /^(?:([a-z0-9][a-z0-9.-]*)\.)?(s3\.[a-z]{2}-[a-z]+-\d{3}\.backblazeb2\.com)$/, (m) => ({ host: m[2]!, bucket: m[1] })],
  ['aws', /^(?:([a-z0-9][a-z0-9.-]*)\.)?s3[.-]([a-z]{2}(?:-[a-z]+)+-\d)\.amazonaws\.com$/, (m) => ({ host: `s3.${m[2]}.amazonaws.com`, bucket: m[1] })],
  ['tigris', /^(?:([a-z0-9][a-z0-9.-]*)\.)?(?:t3\.storage\.dev|fly\.storage\.tigris\.dev)$/, (m) => ({ host: 't3.storage.dev', bucket: m[1] })],
  ['storj', /^gateway\.(?:[a-z0-9]+\.)?storjshare\.io$/, () => ({ host: 'gateway.storjshare.io' })],
];

/**
 * An endpoint as people have it at hand: an address with or without the bucket, a host, an R2 account ID, or a region.
 * Undefined when it is none of the known services: the app may not connect to any other host.
 */
export function readEndpoint(text: string): Place | undefined {
  let s = text.trim().replace(/[.,;]+$/, '');
  if (/^[0-9a-f]{32}$/i.test(s)) s += '.r2.cloudflarestorage.com';
  else if (/^[a-z]{2}-[a-z]+-\d{3}$/.test(s)) s = `s3.${s}.backblazeb2.com`;
  else if (/^[a-z]{2}(-[a-z]+)+-\d$/.test(s)) s = `s3.${s}.amazonaws.com`;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return undefined;
  }
  const inPath = url.pathname.split('/')[1] || undefined; // as it is: a bucket's name needs no escapes
  for (const [id, pattern, read] of HOSTS) {
    const m = url.hostname.match(pattern);
    if (!m) continue;
    const { host, bucket } = read(m);
    return { id, endpoint: `https://${host}`, bucket: bucket ?? inPath };
  }
  return undefined;
}

export const providerOf = (cfg: R2Config): Provider | undefined => {
  const id = cfg.endpoint ? readEndpoint(cfg.endpoint)?.id : 'r2';
  return PROVIDERS.find((p) => p.id === id);
};

/** The region that goes in the signature: services that have none take "auto", the others refuse a wrong one. */
export function regionOf(endpoint: string | undefined): string {
  const host = endpoint ?? '';
  return host.match(/s3\.([a-z0-9-]+)\.(?:backblazeb2|amazonaws)\.com/)?.[1] ?? (host.includes('storjshare.io') ? 'us-east-1' : 'auto');
}

// Key formats of each service, so a pasted page can be read whatever labels it has: [access key ID, secret].
const edge = (body: string) => new RegExp(`(?<![A-Za-z0-9+/_-])${body}(?![A-Za-z0-9+/=_-])`);
const KEYS: [ProviderId, RegExp, RegExp][] = [
  ['tigris', edge('tid_[\\w-]+'), edge('tsec_[\\w+/=-]+')],
  ['aws', edge('AKIA[A-Z0-9]{16}'), edge('[A-Za-z0-9+/]{40}')],
  ['b2', edge('00[0-9a-f]{23}'), edge('K\\d{3}[A-Za-z0-9+/]{27}')],
  ['r2', edge('[0-9a-f]{32}'), edge('[0-9a-f]{64}')],
  ['storj', edge('j[a-z0-9]{27}'), edge('j[a-z0-9]{52}')],
];

const CODE = 'simple-reader:';

/** Everything another device needs, in one piece of text. It holds the keys: whoever has it can read and write the bucket. */
export function setupCode({ accountId, endpoint, bucket, accessKeyId, secretAccessKey }: R2Config): string {
  const json = JSON.stringify({ accountId, endpoint, bucket, accessKeyId, secretAccessKey });
  return CODE + btoa(String.fromCharCode(...new TextEncoder().encode(json))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function readCode(text: string): Partial<R2Config> | undefined {
  const code = text.match(/simple-reader:([\w-]+)/)?.[1];
  if (!code) return undefined;
  try {
    const bytes = Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    const c = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const place = readEndpoint(String(c.endpoint || c.accountId || ''));
    if (!place) return undefined;
    const field = (k: string) => (typeof c[k] === 'string' ? (c[k] as string) : '');
    return { endpoint: place.endpoint, bucket: field('bucket'), accessKeyId: field('accessKeyId'), secretAccessKey: field('secretAccessKey') };
  } catch {
    return undefined;
  }
}

/** What can be told from a pasted text: a setup code, or whatever the user copied from the dashboard. Only what was found. */
export function readSetup(text: string): Partial<R2Config> {
  const code = readCode(text);
  if (code) return code;
  const out: Partial<R2Config> = {};
  const addresses = text.match(/(?:https?:\/\/)?[a-z0-9][a-z0-9.-]*\.(?:com|dev|io)(?:\/[^\s"'<>]*)?/gi) ?? [];
  let rest = text;
  for (const address of addresses) {
    const place = readEndpoint(address);
    if (!place) continue;
    rest = rest.replace(address, ' ');
    out.endpoint ??= place.endpoint;
    if (place.bucket) out.bucket ??= place.bucket;
  }
  const label = rest.match(/\bbucket(?:[ _-]?name)?["']?[ \t]*[:=\t][ \t]*["']?([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])\b/i)?.[1];
  if (label) out.bucket ??= label;
  const known = out.endpoint && readEndpoint(out.endpoint)?.id;
  for (const [id, keyId, secret] of KEYS) {
    if (known && id !== known) continue;
    const [k, s] = [rest.match(keyId)?.[0], rest.match(secret)?.[0]];
    if (!k && !s) continue;
    if (k) out.accessKeyId = k;
    if (s) out.secretAccessKey = s;
    const fixed = PROVIDERS.find((p) => p.id === id)!.endpoint;
    if (fixed) out.endpoint ??= fixed;
    break;
  }
  return out;
}
