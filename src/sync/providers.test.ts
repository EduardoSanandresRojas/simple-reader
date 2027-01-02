import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROVIDERS, readEndpoint, readSetup, regionOf, setupCode } from './providers';
import { bucketUrl } from './r2';

// Made-up keys with the shape of the real ones.
const hex = (n: number) => 'a1b2c3d4e5f60718'.repeat(4).slice(0, n);
const R2 = `https://${hex(32)}.r2.cloudflarestorage.com`;
const b2Key = `00${hex(23)}`;
const b2Secret = `K005${'aB3/'.repeat(7).slice(0, 27)}`;
const awsSecret = 'aB3/'.repeat(10);

describe('readEndpoint', () => {
  it.each([
    [hex(32), 'r2', R2, undefined, 'auto'],
    [`${R2}/books`, 'r2', R2, 'books', 'auto'],
    [`https://${hex(32)}.eu.r2.cloudflarestorage.com`, 'r2', `https://${hex(32)}.eu.r2.cloudflarestorage.com`, undefined, 'auto'],
    ['s3.us-west-004.backblazeb2.com', 'b2', 'https://s3.us-west-004.backblazeb2.com', undefined, 'us-west-004'],
    ['https://mine.s3.eu-west-1.amazonaws.com/', 'aws', 'https://s3.eu-west-1.amazonaws.com', 'mine', 'eu-west-1'],
    ['us-gov-east-1', 'aws', 'https://s3.us-gov-east-1.amazonaws.com', undefined, 'us-gov-east-1'],
    ['https://t3.storage.dev', 'tigris', 'https://t3.storage.dev', undefined, 'auto'],
    ['https://gateway.storjshare.io', 'storj', 'https://gateway.storjshare.io', undefined, 'us-east-1'],
  ])('%s', (text, id, endpoint, bucket, region) => {
    expect(readEndpoint(text)).toEqual({ id, endpoint, bucket });
    expect(regionOf(endpoint)).toBe(region);
  });

  it.each(['', 'nonsense', 'https://evil.example/r2.cloudflarestorage.com', `https://${hex(32)}.r2.cloudflarestorage.com.evil.example`, 'https://evilamazonaws.com'])(
    'refuses a host that is not one of the services: %s', (text) => expect(readEndpoint(text)).toBeUndefined());
});

describe('readSetup: what the user copied', () => {
  it.each([
    ['the page R2 shows after making a token', `Access Key ID\n${hex(32)}\nSecret Access Key\n${hex(64)}\nEndpoint\n${R2}\n`, { endpoint: R2, accessKeyId: hex(32), secretAccessKey: hex(64) }],
    ['Backblaze', `bucket: my-books\nkeyID: ${b2Key}\napplicationKey: ${b2Secret}\ns3.us-west-004.backblazeb2.com`, { endpoint: 'https://s3.us-west-004.backblazeb2.com', bucket: 'my-books', accessKeyId: b2Key, secretAccessKey: b2Secret }],
    ['the AWS keys alone', `AKIAABCDEFGHIJKLMNOP,${awsSecret}`, { accessKeyId: 'AKIAABCDEFGHIJKLMNOP', secretAccessKey: awsSecret }],
    ['the Tigris variables', 'AWS_ACCESS_KEY_ID=tid_abc_DEF\nAWS_SECRET_ACCESS_KEY=tsec_x+y/z\nBUCKET_NAME=books', { endpoint: 'https://t3.storage.dev', bucket: 'books', accessKeyId: 'tid_abc_DEF', secretAccessKey: 'tsec_x+y/z' }],
    ['keys beside an address with a stray %', `https://example.com/50%off AKIAABCDEFGHIJKLMNOP`, { accessKeyId: 'AKIAABCDEFGHIJKLMNOP' }],
    ['something else', 'hello, this is not a key', {}],
  ])('%s', (_n, text, want) => expect(readSetup(text)).toEqual(want));

  it('a setup code carries everything, also from a set-up that still has the account ID', () => {
    const keys = { bucket: 'libros-ñ', accessKeyId: hex(32), secretAccessKey: hex(64) };
    expect(readSetup(`Here: ${setupCode({ accountId: hex(32), ...keys })} bye`)).toEqual({ endpoint: R2, ...keys });
    expect(readSetup('simple-reader:bm90IGpzb24')).toEqual({});
    expect(readSetup(setupCode({ endpoint: 'https://evil.example', ...keys })).endpoint).toBeUndefined();
  });
});

it('the page may connect to every service on offer', () => {
  const allowed = fs.readFileSync('index.html', 'utf8').match(/connect-src([^"]*)/)![1]!.trim().split(/\s+/);
  const endpoints = { r2: R2, b2: 'https://s3.us-west-004.backblazeb2.com', aws: 'https://s3.eu-west-1.amazonaws.com', tigris: 'https://t3.storage.dev', storj: 'https://gateway.storjshare.io' };
  for (const { id } of PROVIDERS) {
    const { origin } = new URL(bucketUrl({ endpoint: endpoints[id], bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' }));
    expect(allowed.some((a) => (a.includes('*.') ? origin.endsWith(a.split('*')[1]!) : a === origin)), origin).toBe(true);
  }
});
