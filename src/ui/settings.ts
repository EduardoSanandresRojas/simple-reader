import type { BookFormat, FontChoice, FuriganaMode, Margins, PageLayout, ReaderSettings, TextDirection, Theme } from '../types';
import { storage } from '../storage/index';
import { autoSyncOn, isConfigured, loadR2, setAutoSync } from '../sync/config';
import { setupCode } from '../sync/providers'; // not on demand: Safari only copies right after the tap
import { h, iconButton, icon, sheet, toast } from './dom';
import { MAX_FONT, MIN_FONT, stepFontSize } from './reading';

/** Shared app state: one settings object, changed only through `update`. */
export interface App {
  settings: ReaderSettings;
  update(patch: Partial<ReaderSettings>, remember?: boolean): void;
  subscribe(cb: (s: ReaderSettings) => void): () => void;
}

const THEMES: [Theme, string][] = [['light', 'Light'], ['dark', 'Dark'], ['sepia', 'Sepia']];
const LAYOUTS: [PageLayout, string][] = [['auto', 'Auto'], ['single', 'One page']];
const FONTS: [FontChoice, string][] = [['book', "Book's"], ['serif', 'Serif'], ['sans', 'Sans']];
const SPACINGS: [number, string][] = [[0, "Book's"], [150, '1.5'], [180, '1.8'], [210, '2.1']];
const MARGINS: [Margins, string][] = [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']];
const FLOWS: [boolean, string][] = [[false, 'Pages'], [true, 'Scroll']];
const MODES: [FuriganaMode, string][] = [['off', 'Off'], ['furigana', 'Furigana'], ['romaji', 'Romaji']];

const WRITINGS: [TextDirection, string][] = [['book', 'As in the book'], ['horizontal', 'Horizontal (left to right)']];

export function createSettings(
  app: App,
  opts: { onRestored?: () => void; /** The open book's; absent in the library, which shows every setting. */ format?: BookFormat; writing?: { value: TextDirection; onChange: (w: TextDirection) => void } } = {},
) {
  const dlg = sheet('sheet-settings', 'Settings');

  // --- appearance ---
  const themeBtns = THEMES.map(([t, name]) =>
    h('button', { class: `swatch sw-${t}`, type: 'button', 'aria-label': `${name} theme`, onclick: () => app.update({ theme: t }) },
      h('span', { class: 'aa' }, 'Aa'), h('small', {}, name)),
  );

  const sizeLabel = h('output', { class: 'size-val', 'aria-live': 'polite' });
  const step = (d: 1 | -1) => () => app.update({ fontSize: stepFontSize(app.settings.fontSize, d) });
  const smaller = h('button', { class: 'btn', type: 'button', 'aria-label': 'Smaller text', onclick: step(-1) }, h('span', { class: 'a-sm' }, 'A'));
  const larger = h('button', { class: 'btn', type: 'button', 'aria-label': 'Larger text', onclick: step(1) }, h('span', { class: 'a-lg' }, 'A'));

  /** A row of buttons for one setting. */
  function choice<K extends keyof ReaderSettings>(key: K, label: string, options: [ReaderSettings[K], string][]) {
    const btns = options.map(([v, name]) => h('button', { type: 'button', onclick: () => app.update({ [key]: v } as Partial<ReaderSettings>) }, name));
    return {
      el: h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...btns),
      show: (s: ReaderSettings) => options.forEach(([v], i) => btns[i]!.setAttribute('aria-pressed', String(s[key] === v))),
    };
  }
  const layout = choice('layout', 'Page layout', LAYOUTS);
  const flow = choice('scrolled', 'Reading mode', FLOWS);
  const font = choice('font', 'Typeface', FONTS);
  const spacing = choice('lineHeight', 'Line spacing', SPACINGS);
  const margins = choice('margins', 'Margins', MARGINS);
  const furigana = choice('furigana', 'Japanese reading', MODES);
  const choices = [layout, flow, font, spacing, margins, furigana];
  const layoutSection = h('section', {}, h('h3', {}, 'Page layout'), layout.el,
    h('p', { class: 'note' }, 'Auto shows two pages side by side on a wide window. PDFs always show one page.'));
  const rtlBox = h('input', { type: 'checkbox', onchange: (e: Event) => app.update({ rtl: (e.target as HTMLInputElement).checked }) });
  const rtlLabel = h('label', { class: 'check' }, rtlBox, 'Right to left');
  const webtoonBox = h('input', { type: 'checkbox', onchange: (e: Event) => app.update({ webtoon: (e.target as HTMLInputElement).checked }) });
  const writingBtns = WRITINGS.map(([w, name]) =>
    h('button', { type: 'button', onclick: () => opts.writing?.onChange(w) }, name),
  );

  // --- backup ---
  let cfg = loadR2();
  const status = h('p', { class: 'status', role: 'status' });
  const where = h('p', {});
  const setupBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const { openCloudSetup } = await import('./cloud-setup');
    openCloudSetup(dlg, cfg, () => {
      cfg = loadR2();
      showCloud();
      say('Connected.');
    });
  } });
  const codeBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    try {
      await navigator.clipboard.writeText(setupCode(cfg));
      say('Code copied. Paste it on the other device, in Settings, Set up cloud backup. It holds your keys: do not share it, and delete the message you send it in.');
    } catch {
      say("Couldn't copy the code.", true);
    }
  } }, icon('copy'), 'Set up another device');
  const pushBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => run('push') }, 'Back up now');
  const pullBtn = h('button', { class: 'btn', type: 'button', onclick: () => run('pull') }, 'Restore');
  const importBtn = h('button', { class: 'btn', type: 'button', onclick: () => run('import') }, 'Import folders');
  const busyBtns = [pushBtn, pullBtn, importBtn];
  const autoBox = h('input', { type: 'checkbox', checked: autoSyncOn(), onchange: (e: Event) => setAutoSync((e.target as HTMLInputElement).checked) });

  const cloud = h('div', { class: 'cloud' },
    h('div', { class: 'row' }, pushBtn, pullBtn, importBtn),
    h('p', { class: 'note' }, 'Import folders reads folders of books in the bucket, such as Series name/Vol 1.epub, and adds each one as a series.'),
    h('label', { class: 'check' }, autoBox, 'Sync position, notes and saved words when you open and leave a book'),
    h('div', { class: 'row' }, codeBtn));

  function showCloud() {
    const on = isConfigured(cfg);
    cloud.hidden = !on;
    setupBtn.textContent = on ? 'Change storage' : 'Set up cloud backup';
    setupBtn.classList.toggle('primary', !on);
    where.className = on ? 'cloud-on' : 'note';
    where.replaceChildren(...(on
      ? [icon('check'), `Connected to ${cfg.bucket}`]
      : ['Keeps a copy of your library, positions, notes and words in storage you own, and brings them to your other devices.']));
  }
  showCloud();

  function say(text: string, isError = false) {
    status.textContent = text;
    status.classList.toggle('err', isError);
  }

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  async function run(kind: 'push' | 'pull' | 'import') {
    busyBtns.forEach((b) => (b.disabled = true));
    say(kind === 'push' ? 'Backing up...' : kind === 'pull' ? 'Restoring...' : 'Importing...');
    try {
      const r2 = await import('../sync/r2');
      if (kind === 'push') {
        const { uploaded } = await r2.pushToR2(cfg, storage);
        say(uploaded ? `Backed up ${plural(uploaded, 'file')}.` : 'Everything is already backed up.');
      } else if (kind === 'pull') {
        const { downloaded } = await r2.pullFromR2(cfg, storage);
        say(downloaded ? `Restored ${plural(downloaded, 'file')}.` : 'Nothing new to restore.');
        if (downloaded) opts.onRestored?.();
      } else {
        const { addBook } = await import('../storage/library');
        const { books, series, failed } = await r2.importSeriesFolders(
          cfg,
          (file, name) => addBook(file, { series: name, fromCloud: true }),
          (done, total) => say(`Importing ${done} / ${total}...`),
        );
        if (books + failed.length === 0) say('Nothing to import.');
        else {
          const text = `Imported ${plural(books, 'book')} in ${plural(series, 'series')}.`;
          say(failed.length ? `${text} ${failed.length} failed, first: ${failed[0]}.` : text, failed.length > 0);
        }
        if (books) opts.onRestored?.();
      }
    } catch (e) {
      const label = kind === 'push' ? 'Backup' : kind === 'pull' ? 'Restore' : 'Import';
      say(`${label} failed: ${e instanceof Error ? e.message : 'unknown error'}`, true);
    } finally {
      busyBtns.forEach((b) => (b.disabled = false));
    }
  }

  dlg.append(
    h('div', { class: 'set' },
      h('div', { class: 'set-head' }, h('h2', {}, 'Settings'), iconButton('close', 'Close settings', () => dlg.close())),
      h('section', {}, h('h3', {}, 'Theme'), h('div', { class: 'swatches' }, ...themeBtns)),
      h('section', {}, h('h3', {}, 'Text size'), h('div', { class: 'size-row' }, smaller, sizeLabel, larger)),
      h('section', { class: 'choices', hidden: opts.format && opts.format !== 'epub' },
        h('h3', {}, 'Typeface'), font.el,
        h('h3', {}, 'Line spacing'), spacing.el,
        h('h3', {}, 'Margins'), margins.el,
        h('h3', {}, 'Reading mode'), flow.el,
        h('p', { class: 'note' }, 'These four are for EPUB. Scroll shows a chapter as one long page; vertical Japanese keeps its pages.')),
      layoutSection,
      h('section', { hidden: opts.format !== 'cbz' }, h('h3', {}, 'Comics'),
        rtlLabel,
        h('label', { class: 'check' }, webtoonBox, 'Vertical scroll (webtoon)')),
      h('section', { hidden: !opts.writing }, h('h3', {}, 'Text direction'),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Text direction' }, ...writingBtns),
        h('p', { class: 'note' }, 'Applies to this book only. Vertical books keep their direction unless you choose horizontal.')),
      h('section', {}, h('h3', {}, 'Japanese reading'), furigana.el),
      h('section', {},
        h('h3', {}, 'Cloud backup'),
        where,
        cloud,
        h('div', { class: 'row' }, setupBtn),
        status),
    ),
  );

  function showWriting(w: TextDirection) {
    WRITINGS.forEach(([v], i) => writingBtns[i]!.setAttribute('aria-pressed', String(w === v)));
  }
  if (opts.writing) showWriting(opts.writing.value);

  function sync(s: ReaderSettings) {
    THEMES.forEach(([t], i) => themeBtns[i]!.setAttribute('aria-pressed', String(s.theme === t)));
    choices.forEach((c) => c.show(s));
    rtlBox.checked = s.rtl;
    webtoonBox.checked = s.webtoon;
    // A webtoon strip or a scrolled chapter has no pages to lay out or turn over, so those settings are hidden.
    const paged = !(opts.format === 'cbz' && s.webtoon) && !(opts.format === 'epub' && s.scrolled);
    layoutSection.hidden = !paged;
    rtlLabel.hidden = !paged;
    sizeLabel.textContent = `${s.fontSize}%`;
    smaller.disabled = s.fontSize <= MIN_FONT;
    larger.disabled = s.fontSize >= MAX_FONT;
  }
  sync(app.settings);
  const unsub = app.subscribe(sync);

  return {
    el: dlg,
    open: () => dlg.showModal(),
    showWriting,
    dispose() {
      unsub();
      dlg.remove();
    },
  };
}
