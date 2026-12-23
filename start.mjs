import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const APP = import.meta.dirname;
const DATA = path.join(APP, "data");
const PORT = process.env.PORT || "4340";
const ADMIN_PORT = "4320";
const ADMIN = `http://127.0.0.1:${ADMIN_PORT}`;

const ok = (url) => fetch(url, { signal: AbortSignal.timeout(4000), redirect: "manual" }).then((r) => r.status < 500, () => false);

if (process.argv[2] === "check") {
  const up = await Promise.all([ok(`http://127.0.0.1:${PORT}/sys-admin`), ok(`${ADMIN}/api/panel/setup`)]);
  process.exit(up.every(Boolean) ? 0 : 1);
}
if (process.argv[2] === "reset-password") {
  const done = await ok(`${ADMIN}/octo-emergency-reset-xK9mP2qL`);
  console.log(done ? "Giriş: admin / admin. Dərhal /sys-admin ünvanına daxil olun, panel yeni şifrə istəyəcək." : "Admin server cavab vermir.");
  process.exit(done ? 0 : 1);
}

for (const dir of ["db", "uploads/inclo"]) fs.mkdirSync(path.join(DATA, dir), { recursive: true });

const secretFile = path.join(DATA, "jwt-secret");
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(48).toString("base64url"), { mode: 0o600 });
const secret = process.env.JWT_SECRET || fs.readFileSync(secretFile, "utf8");

const user = process.getuid() === 0 ? { uid: 1000, gid: 1000 } : {};
if (user.uid) for (const f of ["", ...fs.readdirSync(DATA, { recursive: true })]) fs.lchownSync(path.join(DATA, f), user.uid, user.gid);

const children = [];
let stopping = false;
function run(name, file, env) {
  const cwd = path.join(APP, name);
  const child = spawn(process.execPath, [file], { cwd, stdio: "inherit", ...user, env: { ...process.env, NODE_ENV: "production", HOME: "/tmp", ...env } });
  children.push(child);
  child.on("exit", (code) => {
    if (!stopping) console.error(`[${name}] stopped (${code}), restarting the container`);
    stop(stopping ? 0 : 1);
  });
}
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 1500);
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));

run("admin", "dist/server.js", { PORT: ADMIN_PORT, HOST: "127.0.0.1", JWT_SECRET: secret });
for (let i = 0; i < 60 && !stopping && !(await ok(`${ADMIN}/api/panel/setup`)); i++) await new Promise((r) => setTimeout(r, 250));
if (!stopping) run("web", "server.js", { PORT, HOSTNAME: "0.0.0.0", INCLO_ADMIN_URL: ADMIN });
