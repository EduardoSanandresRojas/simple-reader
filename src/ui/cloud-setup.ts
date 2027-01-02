// The cloud backup setup: paste the code of another device, or pick a service and follow its steps. It saves nothing until
// the bucket has answered.
import { openExternal } from '../native/open-url';
import { saveR2 } from '../sync/config';
import { PROVIDERS, type Provider, providerOf, readEndpoint, readSetup } from '../sync/providers';
import { checkBucket, describeCors } from '../sync/r2';
import type { R2Config } from '../types';
import { h, icon, iconButton, sheet, toast } from './dom';

const FIELDS = [
  ['endpoint', 'Endpoint, account ID or region'],
  ['bucket', 'Bucket'],
  ['accessKeyId', 'Access key ID'],
  ['secretAccessKey', 'Secret access key'],
] as const;

export function openCloudSetup(host: HTMLElement, current: R2Config, onDone: () => void): void {
  const dlg = sheet('sheet-settings', 'Cloud backup setup');
  dlg.addEventListener('close', () => dlg.remove());
  let provider: Provider = providerOf(current) ?? PROVIDERS[0]!;

  const inputs = Object.fromEntries(FIELDS.map(([key, label]) => [key, h('input', {
    type: key === 'secretAccessKey' ? 'password' : 'text', value: current[key] || (key === 'endpoint' && current.accountId) || null,
    'aria-label': label, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false',
  })])) as Record<(typeof FIELDS)[number][0], HTMLInputElement>;

  const paste = h('textarea', { class: 'paste', rows: 3, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', oninput: () => {
    const found = readSetup(paste.value);
    const filled = FIELDS.filter(([key]) => found[key]);
    for (const [key] of filled) inputs[key].value = found[key]!;
    const at = found.endpoint && readEndpoint(found.endpoint)?.id;
    if (at && at !== provider.id) choose(PROVIDERS.find((p) => p.id === at)!, false);
    if (!filled.length && paste.value.includes('simple-reader:')) say('That code is not complete. Copy it again on the other device.', true);
    else if (filled.length === FIELDS.length) {
      paste.value = ''; // the keys do not stay in sight
      void connect();
    } else if (filled.length) say(`Filled in: ${filled.map(([, label]) => label.toLowerCase()).join('; ')}.`);
  } });

  const radios = PROVIDERS.map((p) => h('input', { type: 'radio', name: 'provider', onchange: () => choose(p, true) }));
  const steps = h('ol', { class: 'steps' });
  const status = h('p', { class: 'status', role: 'status' });
  const connectBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Connect');

  function say(text: string, isError = false) {
    status.textContent = text;
    status.classList.toggle('err', isError);
  }

  const copyRule = () => h('button', { class: 'btn small', type: 'button', onclick: () =>
    void navigator.clipboard.writeText(provider.id === 'b2' ? `{ "CORSRules": ${describeCors()} }` : describeCors()).then(() => toast('Rule copied'), () => toast("Couldn't copy the rule.", 'error')) }, icon('copy'), 'Copy the rule');

  function choose(p: Provider, byHand: boolean) {
    // The address of another service does not fit this one; what the user pasted does.
    if (byHand) inputs.endpoint.value = p.endpoint ?? '';
    provider = p;
    radios.forEach((r, i) => (r.checked = PROVIDERS[i] === p));
    steps.replaceChildren(
      h('li', {}, p.steps[0]!, h('br'), h('button', { class: 'btn small', type: 'button', onclick: () => openExternal(p.url).catch(() => toast(`Couldn't open ${p.url}`, 'error')) }, `Open ${p.name}`)),
      ...p.steps.slice(1).map((s) => h('li', {}, s)),
      p.cors ? h('li', {}, p.cors, h('br'), copyRule()) : '');
  }

  async function connect() {
    if (connectBtn.disabled) return;
    const place = readEndpoint(inputs.endpoint.value);
    if (!place) return say('That endpoint is not one of these services.', true);
    const cfg: R2Config = {
      endpoint: place.endpoint, bucket: inputs.bucket.value.trim() || place.bucket || '',
      accessKeyId: inputs.accessKeyId.value.trim(), secretAccessKey: inputs.secretAccessKey.value.trim(),
    };
    const missing = FIELDS.find(([key]) => !cfg[key]);
    if (missing) return say(`${missing[1]} is missing.`, true);
    if (!/^[\w.-]+$/.test(cfg.bucket)) return say('That is not the name of a bucket.', true); // it becomes part of the address
    connectBtn.disabled = true;
    say('Checking the bucket...');
    try {
      await checkBucket(cfg);
      if (!dlg.open) return; // closed meanwhile: they changed their mind
      saveR2(cfg);
      onDone();
      dlg.close();
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not connect.', true);
    } finally {
      connectBtn.disabled = false;
    }
  }

  dlg.append(h('form', { class: 'set', novalidate: true, onsubmit: (e: Event) => { e.preventDefault(); void connect(); } },
    h('div', { class: 'set-head' }, h('h2', {}, 'Cloud backup setup'), iconButton('close', 'Close cloud setup', () => dlg.close())),
    h('section', {}, h('h3', {}, 'Paste'),
      h('label', { class: 'field' },
        h('span', {}, 'The code from your other device, or what you copy from the steps below. It fills in the fields by itself.'), paste)),
    h('section', {}, h('h3', {}, 'Where to keep it'),
      h('div', { class: 'options', role: 'radiogroup', 'aria-label': 'Storage service' }, ...PROVIDERS.map((p, i) =>
        h('label', { class: 'option' }, radios[i]!, h('span', {}, p.name, h('small', {}, p.cost)))))),
    h('section', {}, h('h3', {}, 'Steps'), steps,
      h('div', { class: 'fields' }, ...FIELDS.map(([key, label]) => h('label', { class: 'field' }, h('span', {}, label), inputs[key]))),
      h('p', { class: 'note' }, 'The keys stay on this device and are only sent to that service.'),
      h('div', { class: 'row' }, connectBtn), status)));
  choose(provider, false);
  if (!inputs.endpoint.value) inputs.endpoint.value = provider.endpoint ?? '';
  host.append(dlg);
  dlg.showModal();
}
