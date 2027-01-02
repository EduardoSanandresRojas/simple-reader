# simple-reader

Local-first EPUB/PDF/comic reader. TypeScript + Vite, no UI framework; PWA plus Windows and Android apps with Tauri v2. Code and comments in English, few comments.
Read the Architecture, Security and Contributing sections of `README.md` first; Contributing lists what is out of scope on purpose.

Done means all pass: `npm run typecheck && npm test && npm run build && npm run budget && npm run e2e`

- Tests avoid mocks. The sync tests need the S3 server and `S3_TEST_*` variables from `.github/workflows/ci.yml`.
- Books are untrusted input. Never commit real books.
- Rust is not installed on this machine: the native apps build in CI (`tauri.yml`).
- graft does not index `.kt` files here: read `src-tauri/android-patches` directly.
- Work on `work/*` branches; ask before push, release or deploy.
- Verify the real thing (run it, read the value); "it compiles" does not count. A mistake that repeats becomes a test, not another note.

Save tokens: answer briefly (caveman lite), read only what the task needs.
