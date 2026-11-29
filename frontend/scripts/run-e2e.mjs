// Owns temporary SQLite/files and one disposable Redis container. No live URLs accepted.
import {mkdtempSync, openSync, closeSync, readFileSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {spawn, spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {createServer} from "node:net";
import {randomUUID} from "node:crypto";
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, "../..");
const directory = mkdtempSync(join(tmpdir(), "reconcile-e2e-"));
const owner = randomUUID();
const children = [], descriptors = [];
let redis;
const pause = ms => new Promise(done => setTimeout(done, ms));
const dockerEnv = {...process.env};
for (const key of ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete dockerEnv[key];
function docker(...args) {
  const result = spawnSync("docker", ["--host=unix:///var/run/docker.sock", ...args], {encoding: "utf8", env: dockerEnv});
  if (result.status !== 0) throw new Error(result.stderr || "Docker command failed");
  return result.stdout.trim();
}
async function freePort() {
  const probe = createServer();
  await new Promise((done, fail) => {probe.once("error", fail); probe.listen(0, "127.0.0.1", done);});
  const port = probe.address().port;
  await new Promise(done => probe.close(done));
  return port;
}
function start(name, args, env) {
  const log = openSync(join(directory, `${name}.log`), "w"); descriptors.push(log);
  const child = spawn(join(root, "backend/.venv/bin/python"), args, {cwd: join(root, "backend"), env, stdio: ["ignore", log, log], detached: true});
  children.push(child); return child;
}
try {
  docker("image", "inspect", "redis:7-alpine"); // Never pull or install implicitly.
  const apiPort = await freePort(), frontendPort = await freePort();
  redis = docker("run", "--rm", "--pull=never", "-d", "--label", `reconcile.test-owner=${owner}`,
    "--name", `reconcile-e2e-${owner}`, "-p", "127.0.0.1::6379", "redis:7-alpine");
  const redisPort = docker("port", redis, "6379/tcp").split(":").at(-1);
  let redisReady = false;
  for (let i = 0; i < 50; i++) {
    try {redisReady = docker("exec", redis, "redis-cli", "ping") === "PONG";} catch {}
    if (redisReady) break;
    await pause(100);
  }
  if (!redisReady) throw new Error("Disposable Redis did not become ready");
  const env = {...process.env, E2E_WORKSPACE: directory, E2E_OWNER: owner,
    E2E_API_URL: `http://127.0.0.1:${apiPort}`, E2E_FRONTEND_URL: `http://127.0.0.1:${frontendPort}`,
    DATABASE_URL: `sqlite:///${directory}/e2e.db`, DATA_DIR: `${directory}/files`,
    OPENAI_API_KEY: "", OPENAI_BASE_URL: "https://fake.invalid/v1", OPENAI_MODEL: "test-model",
    CORS_ORIGINS: `http://127.0.0.1:${frontendPort}`, CELERY_BROKER_URL: `redis://127.0.0.1:${redisPort}/0`,
    CELERY_QUEUE: `reconcile-e2e-${owner}`, DISPATCH_INTERVAL_SECONDS: "0.25", PYTHONDONTWRITEBYTECODE: "1"};
  writeFileSync(join(directory, "owner.json"), JSON.stringify({owner, database: env.DATABASE_URL, redis}));
  const api = start("api", ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(apiPort)], env);
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (api.exitCode !== null) throw new Error("Isolated API exited during startup");
    try {ready = (await fetch(`${env.E2E_API_URL}/health`)).ok;} catch {}
    if (ready) break;
    await pause(100);
  }
  if (!ready) throw new Error("Isolated API failed to start");
  start("worker", ["-m", "celery", "-A", "app.core.celery_app:celery_app", "worker", "--loglevel=INFO", "--concurrency=1"], env);
  start("dispatcher", ["-m", "app.dispatcher"], env);
  const result = spawn(process.execPath, [require.resolve("@playwright/test/cli"), "test", ...process.argv.slice(2)], {cwd: join(root, "frontend"), stdio: "inherit", env});
  process.exitCode = await new Promise(done => {result.once("error", () => done(1)); result.once("exit", code => done(code ?? 1));});
} catch (error) {console.error(error); process.exitCode = 1;}
finally {
  for (const child of children) {try {process.kill(-child.pid, "SIGTERM");} catch {}}
  for (let i = 0; i < 50 && children.some(c => c.exitCode === null && c.signalCode === null); i++) await pause(100);
  for (const child of children) {if (child.exitCode === null && child.signalCode === null) {try {process.kill(-child.pid, "SIGKILL");} catch {}}}
  if (redis) {
    try {
      if (docker("inspect", "--format", '{{index .Config.Labels "reconcile.test-owner"}}', redis) !== owner) throw new Error("Redis ownership mismatch; refusing cleanup");
      docker("stop", redis); // --rm removes only this runner's ephemeral container.
    } catch (error) {console.error(error.message); process.exitCode = 1;}
  }
  for (const descriptor of descriptors) closeSync(descriptor);
  if (process.exitCode) for (const name of ["api", "worker", "dispatcher"]) {
    try {console.error(readFileSync(join(directory, `${name}.log`), "utf8").slice(-6000));} catch {}
  }
  console.log(`Isolated test evidence retained at ${directory}`);
}
