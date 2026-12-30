# End-to-End & Responsive Testing (Planned Playwright Setup)

Playwright is not yet installed in this repository (see `DEVELOPMENT_ROADMAP.md` Phase 10).

When Playwright is configured, add automated tests covering:

1. **Responsive Viewports:** `320x568`, `375x667`, `425x812`, `768x1024`, `1024x768`, and `1440x900` across `/`, `/login`, and `/design-system` asserting zero horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`).
2. **Navigation & Drawer Accessibility:** Mobile hamburger menu toggle, Escape-to-close focus restore, bottom quick navigation strictly limited to authorized role items, and sidebar collapse/expand on desktop.
3. **PWA Checks:** Valid `/manifest.webmanifest` fetch, icon responses (`200 OK`), Service Worker activation in production preview, offline fallback rendering `/offline.html` on navigation when network is disabled, and zero caching of `/api/` or `/auth/` requests.
4. **Installability Flow:** Handling of `beforeinstallprompt` (Chromium) and manual installation instructions modal fallback (iOS Safari / unsupported browsers).

For current build-time PWA artifact checks, run:

```bash
npm run build
npm run verify:pwa
```
