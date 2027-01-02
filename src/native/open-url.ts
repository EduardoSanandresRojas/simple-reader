// Opens a web page outside the app. The desktop and Android webviews ignore target="_blank" links, so the native app asks
// its opener plugin (the system browser) to do it; a plain browser opens a tab.

/** Rejects when the native app is not allowed to open `url` (src-tauri/capabilities): the caller has to say so. */
export async function openExternal(url: string): Promise<void> {
  const tauri = (window as { __TAURI_INTERNALS__?: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__;
  if (tauri) await tauri.invoke('plugin:opener|open_url', { url });
  else window.open(url, '_blank', 'noopener,noreferrer');
}
