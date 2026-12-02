// Chromium UI checks with fictional intercepted APIs. This is not persisted E2E.
import {spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
import {resolve} from "node:path";
const root = resolve(import.meta.dirname, "..");
if (!existsSync(resolve(root, "dist/index.html"))) throw new Error("Build first: pnpm build (export recovery tests the built frontend).");
const full = process.argv.includes("--full");
const scripts = full
  ? ["verify-foundation.mjs", "verify-home.mjs", "verify-datasets-overview.mjs", "verify-cases-navigation.mjs", "verify-focused-investigation.mjs", "verify-export-recovery.mjs", "verify-shared-shell.mjs"]
  : ["verify-foundation.mjs", "verify-export-recovery.mjs"];
let failed = false;
for (const script of scripts) {
  console.log(`Mocked browser check: ${script}`);
  const result = spawnSync(process.execPath, [resolve(root, "scripts", script)], {
    cwd: root, stdio: "inherit", env: {...process.env, BROWSER_SMOKE: full ? "" : "1"},
  });
  if (result.status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
