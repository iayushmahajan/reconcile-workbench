# Production UI showcase

Captured on 2026-12-02 from the actual production Vite build of Reconcile Workbench's Atmospheric Navy frontend. No prototype or injected design stylesheet is used.

The API responses are intercepted synthetic demonstration fixtures based on `frontend/scripts/fixtures/investigation.json`. Flight `ZZ-1-AAA-BBB`, source records, import metadata and review states are examples, not personal data, benchmark observations, real flight facts or live AI results. The Cases examples show independent finding/review states; the focused case is unreviewed and has no requested AI assessment. These screenshots illustrate UI behavior, not persisted-write or provider-quality verification.

| Screen | Screenshot |
|---|---|
| Home | [Desktop](home-desktop.png) |
| Datasets | [Desktop](datasets-desktop.png) |
| Dataset Overview | [Desktop](overview-desktop.png) |
| Cases and review filters | [Desktop](cases-desktop.png) · [Mobile](cases-mobile.png) |
| Focused Investigation | [Desktop](investigation-desktop.png) · [Mobile](investigation-mobile.png) |
| Import History | [Desktop](history-desktop.png) |

Desktop viewport: 1440×1000. Mobile viewport: 390×844; full-page images retain all content. Original resolution is preserved. PNG compression was optimized losslessly; decoded pixel data was checked unchanged. No screenshots were retouched.

To reproduce with existing frontend dependencies and a provisioned Chromium executable:

```sh
pnpm --dir frontend build
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium node frontend/scripts/capture-showcase.mjs
```

The capture script starts its own loopback Vite preview server, blocks backend writes/external requests, checks production assets, waits for content/images/fonts and closes its browser/server. It asserts no error notices, accidental dialogs or horizontal overflow in showcase states. It does not install dependencies or contact the development database. If recapturing, browser PNG output is valid without the optional lossless recompression used for this checkpoint.

`product/` and the other older images in this directory are retained historical documentation. `docs/ui-review/` galleries are separate local design/review artifacts and are not dependencies of the production UI or this capture command. Alternative Home and liquid-glass concepts are not implemented in the screenshots above.
