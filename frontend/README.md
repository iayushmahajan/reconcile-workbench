# Dashboard frontend

React + TypeScript + Vite + Tailwind dashboard for the File Intake & Data Quality Platform.

See the [repository README](../README.md) for architecture, configuration, backend setup and scoring semantics.

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm test
pnpm build
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/existing/chromium pnpm test:browser
pnpm test:e2e
```

See the [testing guide](../docs/TESTING.md) for test groups, known regressions and full commands.

`test:browser` uses intercepted fictional APIs and an existing Chromium browser; it needs no backend or Docker. `test:e2e` uses real persistence and additionally requires `backend/.venv`, Docker and cached `redis:7-alpine`. Its runner starts only owned Redis/API/worker/dispatcher processes with temporary SQLite/storage and dynamic loopback ports. Neither command installs dependencies or pulls images. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` for either command when using an existing system browser. No AI key is required.

`VITE_API_BASE_URL` configures the application API. Shared types live in `src/types/jobs.ts`; `src/lib/api.ts` centralizes HTTP configuration. Papa Parse handles quoted multiline CSV previews.
