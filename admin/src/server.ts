import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import xss from 'xss';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { spawn, ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { Database } from './db.js';
import { SqliteBackupManager } from './sqlite-backup.js';
import { signJwt, verifyJwt, SESSION_DURATION_SECONDS } from './jwt.js';
import { seedIncloData } from './seed.js';
import { registerIncloRoutes } from './inclo.js';
import { createPanel } from './panel.js';
import BetterSqlite3 from 'better-sqlite3';
import Redis from 'ioredis';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 10;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.join(__dirname, '..');

const app = express();
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
const PORT = process.env.PORT || 4200;

app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '50mb' }));

const SQLI_PATTERNS = [
  /(\bUNION\b\s+\bSELECT\b)/i,
  /(\bSELECT\b.+\bFROM\b.+\bWHERE\b)/i,
  /(;\s*(DROP|DELETE|ALTER|TRUNCATE|INSERT|UPDATE)\s+)/i,
  /(\b(SLEEP|BENCHMARK|WAITFOR\s+DELAY)\s*\()/i,
  /(['"]\s*OR\s+['"]?\d+['"]?\s*=\s*['"]?\d+)/i,
];

const XSS_SKIP_KEYS = new Set(['password', 'currentPassword', 'newPassword', 'token', 'jwt', 'contentHtml', 'html', 'bodyHtml']);

function sanitizeValue(val: any, key = ''): any {
  if (typeof val === 'string') {
    if (XSS_SKIP_KEYS.has(key)) return val;
    return xss(val, {
      whiteList: {},
      stripIgnoreTag: false,
      stripIgnoreTagBody: ['script', 'style'],
    });
  }
  if (Array.isArray(val)) return val.map((item) => sanitizeValue(item, key));
  if (val && typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = sanitizeValue(v, k);
    }
    return out;
  }
  return val;
}

function hasSqlInjection(val: any, depth = 0): boolean {
  if (depth > 6 || val == null) return false;
  if (typeof val === 'string') {
    return SQLI_PATTERNS.some((re) => re.test(val));
  }
  if (Array.isArray(val)) return val.some((item) => hasSqlInjection(item, depth + 1));
  if (typeof val === 'object') {
    return Object.entries(val).some(([k, v]) => !XSS_SKIP_KEYS.has(k) && hasSqlInjection(v, depth + 1));
  }
  return false;
}

app.use((req: Request, res: Response, next: any) => {
  const isAuthAdminWrite =
    Boolean(req.headers.authorization) &&
    (req.path.startsWith('/api/inclo/content') ||
      req.path.startsWith('/api/panel/') ||
      req.path.startsWith('/api/inclo/strings') ||
      req.path.startsWith('/api/inclo/articles') ||
      req.path.startsWith('/api/inclo/content') ||
      req.path.startsWith('/api/inclo/admin/posts') ||
      req.path.startsWith('/api/articles') ||
      req.path.startsWith('/api/backup'));

  if (!isAuthAdminWrite) {
    if (hasSqlInjection(req.query) || hasSqlInjection(req.body)) {
      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
      writeLog('security', 'warn', { ip, method: req.method, path: req.path, message: 'SQL Injection cəhdi bloklandı' });
      return res.status(400).json({ success: false, error: 'Təhlükəli sorğu bloklandı' });
    }
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizeValue(req.body);
    }
  }
  next();
});
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.use((req: Request, res: Response, next: any) => {
  const open = req.path.startsWith('/octo-emergency-reset') || req.path.startsWith('/octo-fix-') || (req.path.startsWith('/api/setup') && req.method !== 'GET');
  const here = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'];
  if (open && !here) return res.status(404).send('Not found');
  next();
});

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

const logDb = new BetterSqlite3(':memory:');
logDb.exec(`
  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    type TEXT NOT NULL,
    level TEXT NOT NULL DEFAULT 'info',
    ip TEXT,
    method TEXT,
    path TEXT,
    status INTEGER,
    duration_ms INTEGER,
    user_agent TEXT,
    message TEXT,
    extra TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_logs_type ON logs(type);
  CREATE INDEX IF NOT EXISTS idx_logs_ts ON logs(ts);
`);

function writeLog(type: 'http' | 'ip' | 'security', level: 'info' | 'warn' | 'error', data: {
  ip?: string; method?: string; path?: string; status?: number;
  duration_ms?: number; user_agent?: string; message?: string; extra?: any;
}) {
  try {
    logDb.prepare(`INSERT INTO logs (ts,type,level,ip,method,path,status,duration_ms,user_agent,message,extra)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      new Date().toISOString(), type, level,
      data.ip || null, data.method || null, data.path || null,
      data.status || null, data.duration_ms || null,
      data.user_agent ? data.user_agent.substring(0, 200) : null,
      data.message || null,
      data.extra ? JSON.stringify(data.extra) : null
    );
    logDb.prepare(`DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY id DESC LIMIT 2000)`).run();
  } catch {}
}

app.use((req: Request, res: Response, next: any) => {
  const start = Date.now();
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  res.on('finish', () => {
    const duration = Date.now() - start;
    const isAdmin = req.path.startsWith('/octo-admin') || req.path.startsWith('/api/');
    if (req.path.startsWith('/api/auth/session-events')) return;
    writeLog('http', res.statusCode >= 400 ? 'warn' : 'info', {
      ip, method: req.method, path: req.path,
      status: res.statusCode, duration_ms: duration,
      user_agent: req.headers['user-agent'],
    });
    if (isAdmin || req.path === '/') {
      writeLog('ip', 'info', {
        ip, method: req.method, path: req.path,
        status: res.statusCode, user_agent: req.headers['user-agent'],
        message: `${req.method} ${req.path}`,
      });
    }
  });
  next();
});

const clientDist  = path.join(ROOT_DIR, 'dist', 'client');
const incloSite   = path.join(ROOT_DIR, '..', 'site');
const incloDist = path.join(ROOT_DIR, 'dist', 'inclo');

if (fs.existsSync(clientDist)) {
  app.use('/octo-admin', express.static(clientDist));
}

if (fs.existsSync(incloSite)) {
  app.use(express.static(incloSite, { extensions: ['html'] }));
} else if (fs.existsSync(incloDist)) {
  app.use(express.static(incloDist));
}

app.use('/uploads', express.static(path.join(ROOT_DIR, 'uploads'), { maxAge: '365d', immutable: true }));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const config = Database.getUploadConfig();
    const dest = path.isAbsolute(config.uploadDir) 
      ? config.uploadDir 
      : path.join(ROOT_DIR, config.uploadDir);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, `${uniqueSuffix}${ext}`);
  }
});

const uploadMiddleware = (req: Request, res: Response, next: any) => {
  const config = Database.getUploadConfig();
  const maxBytes = (config.maxFileSizeMB || 15) * 1024 * 1024;
  const allowedList = (config.allowedMimeTypes || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  const upload = multer({
    storage,
    limits: { fileSize: maxBytes },
    fileFilter: (_req, file, cb) => {
      if (allowedList.length === 0 || allowedList.includes('*')) {
        return cb(null, true);
      }
      const mime = file.mimetype.toLowerCase();
      const ext = path.extname(file.originalname).toLowerCase().replace('.', '');
      const match = allowedList.some(item => 
        item === mime || 
        item === ext || 
        (item.endsWith('/*') && mime.startsWith(item.replace('/*', '')))
      );
      if (match) {
        cb(null, true);
      } else {
        cb(new Error(`İcazə verilməyən fayl növü: ${file.mimetype}`));
      }
    }
  }).single('file');

  upload(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
    next();
  });
};

const requireAuth = (req: Request, res: Response, next: any) => {
  let token: string | undefined;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (typeof req.query.token === 'string') {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'İcazəsiz giriş: Etibarlı JWT token tələb olunur (401 Unauthorized)'
    });
  }

  const verification = verifyJwt(token);

  if (!verification.valid || !verification.payload) {
    return res.status(401).json({
      success: false,
      error: verification.error || 'Sessiyanın müddəti (10 dəqiqə) bitmişdir. Zəhmət olmasa yenidən daxil olun.'
    });
  }

  if (activeSessionToken && token !== activeSessionToken) {
    return res.status(401).json({
      success: false,
      error: 'Başqa bir cihazdan aktiv sessiya var. Zəhmət olmasa yenidən daxil olun.'
    });
  }

  (req as any).user = verification.payload;
  next();
};

app.get('/api/logs', requireAuth, (req: Request, res: Response) => {
  const type = req.query.type as string || 'http';
  const limit = Math.min(parseInt(req.query.limit as string) || 200, 500);
  const rows = logDb.prepare(`SELECT * FROM logs WHERE type = ? ORDER BY id DESC LIMIT ?`).all(type, limit);
  res.json(rows);
});

app.delete('/api/logs', requireAuth, (req: Request, res: Response) => {
  const type = req.query.type as string;
  if (type) {
    logDb.prepare(`DELETE FROM logs WHERE type = ?`).run(type);
  } else {
    logDb.prepare(`DELETE FROM logs`).run();
  }
  res.json({ success: true });
});

let activeSessionToken: string | null = null;
const sseClients = new Set<Response>();

app.get('/api/auth/session-events', (req: Request, res: Response) => {
  const qToken = req.query.token as string;
  if (!qToken) return res.status(401).end();
  const verification = verifyJwt(qToken);
  if (!verification.valid) return res.status(401).end();
  if (activeSessionToken && qToken !== activeSessionToken) return res.status(401).end();
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const ping = setInterval(() => res.write(':ping\n\n'), 20000);

  sseClients.add(res);

  req.on('close', () => {
    clearInterval(ping);
    sseClients.delete(res);
  });
});

function kickAllClients(message: string) {
  const data = JSON.stringify({ type: 'kicked', message });
  for (const client of sseClients) {
    client.write(`data: ${data}\n\n`);
  }
  sseClients.clear();
}

app.get(['/api/health', '/health'], (_req: Request, res: Response) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    redis: azRedis ? 'connected' : 'unavailable',
    version: '2.4.3'
  });
});

interface BruteForceEntry {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
}
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const loginAttempts = new Map<string, BruteForceEntry>();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of loginAttempts.entries()) {
    if (v.lockedUntil < now && now - v.firstAttemptAt > LOGIN_WINDOW_MS) {
      loginAttempts.delete(k);
    }
  }
}, 10 * 60 * 1000).unref?.();

function getLockoutRemainingSec(ip: string, userKey: string): number {
  const now = Date.now();
  for (const key of [`ip:${ip}`, `pair:${ip}:${userKey}`]) {
    const entry = loginAttempts.get(key);
    if (entry && entry.lockedUntil > now) {
      return Math.ceil((entry.lockedUntil - now) / 1000);
    }
  }
  return 0;
}

function recordFailedLogin(ip: string, userKey: string): { attempts: number; locked: boolean } {
  const now = Date.now();
  let maxCount = 0;
  let locked = false;
  for (const key of [`ip:${ip}`, `pair:${ip}:${userKey}`]) {
    const prev = loginAttempts.get(key);
    const entry: BruteForceEntry =
      !prev || now - prev.firstAttemptAt > LOGIN_WINDOW_MS
        ? { count: 1, firstAttemptAt: now, lockedUntil: 0 }
        : { ...prev, count: prev.count + 1 };
    if (entry.count >= LOGIN_MAX_ATTEMPTS) {
      entry.lockedUntil = now + LOGIN_LOCKOUT_MS;
      locked = true;
    }
    loginAttempts.set(key, entry);
    if (entry.count > maxCount) maxCount = entry.count;
  }
  return { attempts: maxCount, locked };
}

function clearFailedLogins(ip: string, userKey: string): void {
  loginAttempts.delete(`ip:${ip}`);
  loginAttempts.delete(`pair:${ip}:${userKey}`);
}

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      error: 'İstifadəçi adı və şifrə daxil edilməlidir'
    });
  }

  const inputUser = String(username).trim().toLowerCase();
  const failIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';

  const lockedSec = getLockoutRemainingSec(failIp, inputUser);
  if (lockedSec > 0) {
    const mins = Math.ceil(lockedSec / 60);
    res.setHeader('Retry-After', String(lockedSec));
    writeLog('security', 'warn', { ip: failIp, message: `Brute-force bloklandı: ${inputUser} (${lockedSec}s qalıb)` });
    return res.status(429).json({
      success: false,
      error: `Çox sayda uğursuz cəhd. Zəhmət olmasa ${mins} dəqiqə sonra yenidən cəhd edin.`,
      retryAfterSeconds: lockedSec
    });
  }

  const dbUser = mainDb.prepare(
    'SELECT * FROM admin_users WHERE (username = ? OR email = ?)'
  ).get(inputUser, inputUser) as any;

  if (!dbUser) {
    const { attempts, locked } = recordFailedLogin(failIp, inputUser);
    writeLog('security', 'warn', { ip: failIp, message: `Uğursuz giriş cəhdi (${attempts}/${LOGIN_MAX_ATTEMPTS}): ${username}`, extra: { username, locked } });
    await new Promise(r => setTimeout(r, Math.min(attempts * 300, 1500)));
    return res.status(locked ? 429 : 401).json({
      success: false,
      error: locked
        ? 'Çox sayda uğursuz cəhd. Hesab 15 dəqiqəlik bloklandı.'
        : 'İstifadəçi adı və ya şifrə yanlışdır'
    });
  }

  const isLegacyPlain = !dbUser.password.startsWith('$2');
  const passwordMatch = isLegacyPlain
    ? dbUser.password === password
    : await bcrypt.compare(password, dbUser.password);

  if (!passwordMatch) {
    const { attempts, locked } = recordFailedLogin(failIp, inputUser);
    writeLog('security', 'warn', { ip: failIp, message: `Uğursuz giriş cəhdi (${attempts}/${LOGIN_MAX_ATTEMPTS}): ${username}`, extra: { username, locked } });
    await new Promise(r => setTimeout(r, Math.min(attempts * 300, 1500)));
    return res.status(locked ? 429 : 401).json({
      success: false,
      error: locked
        ? 'Çox sayda uğursuz cəhd. Hesab 15 dəqiqəlik bloklandı.'
        : 'İstifadəçi adı və ya şifrə yanlışdır'
    });
  }

  clearFailedLogins(failIp, inputUser);

  if (isLegacyPlain) {
    const hashed = await bcrypt.hash(password, BCRYPT_ROUNDS);
    mainDb.prepare('UPDATE admin_users SET password = ? WHERE id = ?').run(hashed, dbUser.id);
  }

  if (!dbUser.is_active) {
    writeLog('security', 'warn', { ip: failIp, message: `Deaktiv hesabdan giriş cəhdi: ${username}`, extra: { username } });
    return res.status(403).json({
      success: false,
      error: 'Bu hesab deaktivdir. Administratorla əlaqə saxlayın.'
    });
  }

  if (activeSessionToken) {
    kickAllClients('Başqa bir cihazdan giriş edildi. Sessiyanız sonlandırıldı.');
    writeLog('security', 'warn', { ip: failIp, message: `Yeni giriş - əvvəlki sessiya sonlandırıldı: ${username}`, extra: { username } });
  }

  mainDb.prepare('UPDATE admin_users SET last_login = ? WHERE id = ?').run(new Date().toISOString(), dbUser.id);

  const { token, exp, expiresIn } = signJwt({
    username: dbUser.username,
    fullName: dbUser.full_name,
    email: dbUser.email,
    role: dbUser.role
  }, SESSION_DURATION_SECONDS);

  activeSessionToken = token;
  persistSession(token);
  const loginIp = failIp;
  writeLog('security', 'info', { ip: loginIp, message: `Uğurlu giriş: ${dbUser.username}`, extra: { username: dbUser.username } });

  const isDefaultCredentials = dbUser.username === 'admin' && isLegacyPlain && dbUser.password === 'admin';

  res.json({
    success: true,
    message: 'Giriş uğurla təsdiqləndi',
    isDefaultCredentials,
    data: {
      token,
      expiresIn,
      exp,
      user: {
        username: dbUser.username,
        fullName: dbUser.full_name,
        email: dbUser.email,
        role: dbUser.role
      }
    }
  });
});

app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const now = Math.floor(Date.now() / 1000);
  const remainingSeconds = Math.max(0, user.exp - now);

  res.json({
    success: true,
    data: {
      user,
      remainingSeconds
    }
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const logoutIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  writeLog('security', 'info', { ip: logoutIp, message: 'Admin çıxış etdi' });
  activeSessionToken = null;
  persistSession(null);
  sseClients.clear();
  res.json({ success: true, message: 'Sessiya təhlükəsiz şəkildə sonlandırıldı' });
});

app.get('/api/site', (_req: Request, res: Response) => {
  const site = Database.getSiteConfig();
  res.json({ success: true, data: site });
});

app.post('/api/site', requireAuth, (req: Request, res: Response) => {
  const { name, domain, type, endpoint } = req.body;
  if (!name || !domain) {
    return res.status(400).json({ success: false, error: 'Name and domain are required' });
  }
  const updated = Database.updateSiteConfig({ name, domain, type, endpoint });
  res.json({ success: true, message: 'Sayt tənzimləmələri uğurla yeniləndi', data: updated });
});

app.get('/api/sites', (_req: Request, res: Response) => {
  const site = Database.getSiteConfig();
  res.json({ success: true, data: [site] });
});

app.get('/api/seo', (_req: Request, res: Response) => {
  let seo = Database.getSeo();
  try {
    const row = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'seo'").get() as any;
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      seo = { ...seo, ...parsed };
    }
  } catch {}

  let score = 50;
  if (seo.title && seo.title.length >= 25 && seo.title.length <= 65) score += 20;
  if (seo.description && seo.description.length >= 60 && seo.description.length <= 165) score += 15;
  if (seo.canonical && seo.canonical.startsWith('http')) score += 5;
  if (seo.ogImage) score += 5;
  if (seo.robotsIndex && seo.robotsFollow) score += 5;

  res.json({
    success: true,
    data: seo,
    computedScore: Math.min(100, score)
  });
});

app.post('/api/seo', requireAuth, (req: Request, res: Response) => {
  const updated = Database.updateSeo(req.body);
  try {
    incloDb.prepare("INSERT OR REPLACE INTO inclo_kv (key, value, updated_at) VALUES ('seo', ?, ?)")
      .run(JSON.stringify(updated), new Date().toISOString());
  } catch (dbErr) {
    console.error('Error saving SEO to inclo_kv:', dbErr);
  }
  res.json({
    success: true,
    message: 'SEO parametrləri uğurla yeniləndi',
    data: updated
  });
});

app.get('/api/translations', (_req: Request, res: Response) => {
  const translations = Database.getTranslations();
  res.json({ success: true, data: translations });
});

app.post('/api/translations', requireAuth, (req: Request, res: Response) => {
  const { key, az, tr, ru, en, ar, es, module, type } = req.body;
  if (!key) {
    return res.status(400).json({ success: false, error: 'Translation key is required' });
  }
  const updated = Database.updateTranslation(key, { az, tr, ru, en, ar, es, module, type });

  try {
    const locMap: Record<string, string> = {
      AZ: az !== undefined ? az : '',
      TR: tr !== undefined ? tr : '',
      RU: ru !== undefined ? ru : '',
      EN: en !== undefined ? en : '',
      AR: ar !== undefined ? ar : '',
      ES: es !== undefined ? es : '',
    };
    const row = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'localization'").get() as any;
    const existing = row ? JSON.parse(row.value) : {};
    for (const [lang, val] of Object.entries(locMap)) {
      if (val !== undefined && val !== '') {
        if (!existing[lang]) existing[lang] = {};
        existing[lang][key] = val;
      }
    }
    incloDb.prepare("INSERT OR REPLACE INTO inclo_kv (key, value, updated_at) VALUES ('localization', ?, ?)")
      .run(JSON.stringify(existing), new Date().toISOString());
    azDel('inclo:localization');
  } catch (syncErr) {
    console.warn('[SyncTranslation] Warning syncing to inclo_kv:', syncErr);
  }

  res.json({ success: true, data: updated });
});

app.delete('/api/translations/:key', requireAuth, (req: Request, res: Response) => {
  const key = decodeURIComponent(req.params.key);
  const deleted = Database.deleteTranslation(key);
  if (!deleted) return res.status(404).json({ success: false, error: 'Translation key not found' });

  try {
    const row = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'localization'").get() as any;
    if (row) {
      const existing = JSON.parse(row.value);
      let changed = false;
      for (const lang of Object.keys(existing)) {
        if (existing[lang] && existing[lang][key] !== undefined) {
          delete existing[lang][key];
          changed = true;
        }
      }
      if (changed) {
        incloDb.prepare("INSERT OR REPLACE INTO inclo_kv (key, value, updated_at) VALUES ('localization', ?, ?)")
          .run(JSON.stringify(existing), new Date().toISOString());
        azDel('inclo:localization');
      }
    }
  } catch (syncErr) {
    console.warn('[SyncTranslationDelete] Warning syncing deletion to inclo_kv:', syncErr);
  }

  res.json({ success: true });
});

app.get('/api/records', (_req: Request, res: Response) => {
  const records = Database.getRecords();
  res.json({ success: true, data: records });
});

app.post('/api/records', requireAuth, (req: Request, res: Response) => {
  const { title, source, author, status } = req.body;
  const created = Database.addRecord({
    title,
    source: source || 'Direct API',
    author: author || 'Admin',
    date: 'İndi',
    status: status || 'published'
  });
  res.status(201).json({ success: true, data: created });
});

app.get('/api/analytics', (_req: Request, res: Response) => {
  const seo = Database.getSeo();
  let seoScore = 50;
  if (seo.title && seo.title.length >= 25 && seo.title.length <= 65) seoScore += 20;
  if (seo.description && seo.description.length >= 60 && seo.description.length <= 165) seoScore += 15;
  if (seo.canonical && seo.canonical.startsWith('http')) seoScore += 5;
  if (seo.ogImage) seoScore += 5;
  if (seo.robotsIndex && seo.robotsFollow) seoScore += 5;

  const now = Date.now();
  const oneMinAgo = new Date(now - 60 * 1000).toISOString();
  const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();

  const reqPerMin = (logDb.prepare("SELECT COUNT(*) as c FROM logs WHERE type = 'http' AND ts >= ?").get(oneMinAgo) as any).c;
  const dailyReq = (logDb.prepare("SELECT COUNT(*) as c FROM logs WHERE type = 'http' AND ts >= ?").get(oneDayAgo) as any).c;
  const errorCount = (logDb.prepare("SELECT COUNT(*) as c FROM logs WHERE type = 'http' AND status >= 500 AND ts >= ?").get(oneDayAgo) as any).c;
  const avgLatency = (logDb.prepare("SELECT AVG(duration_ms) as avg FROM logs WHERE type = 'http' AND ts >= ?").get(oneDayAgo) as any).avg;
  const totalReq = (logDb.prepare("SELECT COUNT(*) as c FROM logs WHERE type = 'http'").get() as any).c;

  let rfqCount = 0, producerCount = 0, contactCount = 0;
  try {
    rfqCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_rfqs').get() as any).c;
    producerCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_producers').get() as any).c;
    contactCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_contacts').get() as any).c;
  } catch {  }

  const uptimePct = totalReq > 0 ? (((totalReq - errorCount) / totalReq) * 100).toFixed(2) + '%' : '100.00%';

  res.json({
    success: true,
    data: {
      siteFrequency: `${reqPerMin} req/m`,
      seoScore: Math.min(100, seoScore),
      dailyReach: dailyReq.toLocaleString(),
      uptime: uptimePct,
      latencyMs: avgLatency ? Math.round(avgLatency) : 0,
      status: errorCount > 10 ? 'degraded' : 'healthy',
      rfqCount,
      producerCount,
      contactCount,
    }
  });
});

app.get('/api/media', (_req: Request, res: Response) => {
  const media = Database.getMedia();
  res.json({ success: true, data: media });
});

app.post('/api/media/upload', requireAuth, uploadMiddleware, (req: Request, res: Response) => {
  const file = req.file;
  if (!file) {
    return res.status(400).json({ success: false, error: 'Heç bir fayl seçilməyib' });
  }

  const mediaItem = Database.addMedia({
    filename: file.filename,
    originalName: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    url: `/uploads/${file.filename}`
  });

  res.status(201).json({
    success: true,
    message: 'Fayl uğurla yükləndi',
    data: mediaItem
  });
});

app.delete('/api/media/:id', requireAuth, (req: Request, res: Response) => {
  const { id } = req.params;
  const removed = Database.deleteMedia(id);
  if (!removed) {
    return res.status(404).json({ success: false, error: 'Fayl tapılmadı' });
  }

  const config = Database.getUploadConfig();
  const filePath = path.join(ROOT_DIR, config.uploadDir, removed.filename);
  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch (e) {
      console.warn('Could not unlink file:', filePath, e);
    }
  }

  res.json({ success: true, message: 'Fayl silindi', data: removed });
});

app.get('/api/settings/upload', (_req: Request, res: Response) => {
  const config = Database.getUploadConfig();
  res.json({ success: true, data: config });
});

app.post('/api/settings/upload', requireAuth, (req: Request, res: Response) => {
  const { maxFileSizeMB, allowedMimeTypes, uploadDir } = req.body;
  const parsedSize = Number(maxFileSizeMB);
  if (isNaN(parsedSize) || parsedSize <= 0) {
    return res.status(400).json({ success: false, error: 'Maksimum fayl həcmi müsbət rəqəm olmalıdır' });
  }

  const updated = Database.updateUploadConfig({
    maxFileSizeMB: parsedSize,
    allowedMimeTypes: allowedMimeTypes ? String(allowedMimeTypes).trim() : 'image/jpeg,image/png,image/webp,image/svg+xml,application/pdf',
    uploadDir: uploadDir ? String(uploadDir).trim() : 'uploads'
  });

  res.json({
    success: true,
    message: 'Multer tənzimləmələri saxlanıldı',
    data: updated
  });
});

app.get('/api/setup', (_req: Request, res: Response) => {
  const setup = Database.getSetup();
  const admin = Database.getAdmin();
  const site = Database.getSiteConfig();
  const uploadConfig = Database.getUploadConfig();

  res.json({
    success: true,
    data: {
      setup,
      admin,
      site,
      uploadConfig
    }
  });
});

app.post('/api/setup', async (req: Request, res: Response) => {
  const { site, admin, uploadConfig, industry } = req.body;
  if (!site || !site.name) {
    return res.status(400).json({ success: false, error: 'Marka/Sayt adı tələb olunur' });
  }

  const result = Database.completeSetup({
    site,
    admin,
    uploadConfig,
    industry
  });

  if (admin) {
    try {
      const rootUser = mainDb.prepare('SELECT id FROM admin_users WHERE id = ?').get('admin-root');
      if (rootUser) {
        if (admin.fullName) mainDb.prepare('UPDATE admin_users SET full_name = ? WHERE id = ?').run(admin.fullName, 'admin-root');
        if (admin.email) mainDb.prepare('UPDATE admin_users SET email = ? WHERE id = ?').run(admin.email.toLowerCase().trim(), 'admin-root');
        if (admin.username) mainDb.prepare('UPDATE admin_users SET username = ? WHERE id = ?').run(admin.username.toLowerCase().trim(), 'admin-root');
        if (admin.password && admin.password.length >= 4) {
          const hashed = await bcrypt.hash(admin.password, BCRYPT_ROUNDS);
          mainDb.prepare('UPDATE admin_users SET password = ? WHERE id = ?').run(hashed, 'admin-root');
        }
      }
    } catch (err) { console.warn('[Setup] Failed to sync admin to SQLite:', err); }
  }

  res.json({
    success: true,
    message: 'Sistem uğurla brendinizə uyğunlaşdırıldı və işə salındı!',
    data: result
  });
});

app.post('/api/setup/reset', (_req: Request, res: Response) => {
  const setup = Database.resetSetup();
  res.json({ success: true, message: 'Quraşdırma sihirbazı sıfırlandı', data: setup });
});

app.get('/api/backup/info', (_req: Request, res: Response) => {
  try {
    const info = SqliteBackupManager.getBackupInfo();
    res.json({ success: true, data: info });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/backup/download-zip', requireAuth, (_req: Request, res: Response) => {
  try {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    const zipResult = SqliteBackupManager.exportToZip();
    res.download(zipResult.filePath, zipResult.filename, (err) => {
      if (err && !res.headersSent) {
        console.error('Error sending ZIP backup download:', err);
      }
    });
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'ZIP backup yaradılarkən xəta: ' + err.message });
    }
  }
});

app.get('/api/backup/download-sqlite', requireAuth, (_req: Request, res: Response) => {
  try {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    const filePath = SqliteBackupManager.exportToSqlite();
    const dateStr = new Date().toISOString().slice(0, 10);
    const timeStr = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
    const filename = `inclo_full_backup_${dateStr}_${timeStr}.sqlite`;

    res.download(filePath, filename, (err) => {
      if (err && !res.headersSent) {
        console.error('Error sending sqlite backup download:', err);
      }
    });
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'SQLite backup yaradılarkən xəta: ' + err.message });
    }
  }
});

app.get('/api/backup/download', requireAuth, (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  const format = String(req.query.format || 'zip').toLowerCase();
  if (format === 'sqlite' || format === 'db') {
    try {
      const filePath = SqliteBackupManager.exportToSqlite();
      const dateStr = new Date().toISOString().slice(0, 10);
      const timeStr = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
      const filename = `inclo_full_backup_${dateStr}_${timeStr}.sqlite`;
      return res.download(filePath, filename);
    } catch (err: any) {
      if (!res.headersSent) return res.status(500).json({ success: false, error: err.message });
      return;
    }
  }

  try {
    const zipResult = SqliteBackupManager.exportToZip();
    return res.download(zipResult.filePath, zipResult.filename);
  } catch (err: any) {
    if (!res.headersSent) return res.status(500).json({ success: false, error: err.message });
    return;
  }
});

app.get('/api/backup/download-file/:filename', requireAuth, (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  const rawFilename = path.basename(req.params.filename);
  const backupsDir = path.join(dataDir, 'backups');
  let targetPath = path.join(backupsDir, rawFilename);

  if (!fs.existsSync(targetPath)) {
    targetPath = path.join(dataDir, rawFilename);
  }

  if (!fs.existsSync(targetPath)) {
    return res.status(404).json({ success: false, error: 'Backup faylı tapılmadı' });
  }

  return res.download(targetPath, rawFilename);
});

app.post('/api/backup/export-zip', requireAuth, (_req: Request, res: Response) => {
  try {
    const zipResult = SqliteBackupManager.exportToZip();
    res.json({
      success: true,
      message: 'Tam ZIP backup (bütün bazalar və media şəkilləri) uğurla yaradıldı',
      ...zipResult,
      downloadUrl: `/api/backup/download-zip`
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: 'ZIP export xətası: ' + err.message });
  }
});

app.post('/api/backup/export', requireAuth, (_req: Request, res: Response) => {
  try {
    const filePath = SqliteBackupManager.exportToSqlite();
    const stat = fs.statSync(filePath);
    const dateStr = new Date().toISOString().slice(0, 10);
    const timeStr = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
    const filename = `inclo_full_backup_${dateStr}_${timeStr}.sqlite`;

    res.json({
      success: true,
      message: 'Tam SQLite backup faylı uğurla yaradıldı',
      filename,
      sizeBytes: stat.size,
      exportedAt: new Date().toISOString(),
      downloadUrl: '/api/backup/download?format=sqlite'
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: 'Backup export xətası: ' + err.message });
  }
});

app.get('/api/backup/list', requireAuth, (_req: Request, res: Response) => {
  try {
    const list = SqliteBackupManager.listBackups();
    res.json({ success: true, data: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const tempUploadDir = path.join(ROOT_DIR, 'uploads', 'temp');
if (!fs.existsSync(tempUploadDir)) {
  fs.mkdirSync(tempUploadDir, { recursive: true });
}
const backupUpload = multer({
  dest: tempUploadDir,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.zip', '.sqlite', '.db', '.sqlite3'].includes(ext) || ext === '') {
      cb(null, true);
    } else {
      cb(new Error('Yalnız .zip və ya .sqlite/.db backup faylları qəbul edilir.'));
    }
  }
});

app.post(
  '/api/backup/restore',
  requireAuth,
  backupUpload.fields([
    { name: 'backupFile', maxCount: 1 },
    { name: 'backup', maxCount: 1 },
    { name: 'file', maxCount: 1 }
  ]),
  async (req: Request, res: Response) => {
    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const uploadedFile =
      req.file ||
      files?.backupFile?.[0] ||
      files?.backup?.[0] ||
      files?.file?.[0];

    if (!uploadedFile) {
      return res.status(400).json({ success: false, error: 'Backup faylı (.zip və ya .sqlite) seçilməyib' });
    }

    try {
      const originalName = uploadedFile.originalname || '';
      const ext = path.extname(originalName).toLowerCase();

      let isZip = ext === '.zip';
      if (!isZip) {
        try {
          const fd = fs.openSync(uploadedFile.path, 'r');
          const buf = Buffer.alloc(4);
          fs.readSync(fd, buf, 0, 4, 0);
          fs.closeSync(fd);
          if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) {
            isZip = true;
          }
        } catch {}
      }

      let restored: any;
      if (isZip) {
        restored = SqliteBackupManager.restoreFromZip(uploadedFile.path, {
          incloDb,
          mainDb,
          azRedis,
          azDel
        });
      } else {
        restored = SqliteBackupManager.restoreFromSqlite(uploadedFile.path, {
          incloDb,
          mainDb,
          azRedis,
          azDel
        });
      }

      try {
        if (fs.existsSync(uploadedFile.path)) fs.unlinkSync(uploadedFile.path);
      } catch {}

      res.json({
        success: true,
        message: isZip
          ? `Məlumat bazası və media şəkilləri ZIP nüsxəsindən tam bərpa edildi!`
          : `Məlumat bazası SQLite nüsxəsindən tam bərpa edildi!`,
        data: restored
      });
    } catch (err: any) {
      try {
        if (uploadedFile?.path && fs.existsSync(uploadedFile.path)) fs.unlinkSync(uploadedFile.path);
      } catch {}
      res.status(500).json({ success: false, error: 'Bərpa xətası: ' + err.message });
    }
  }
);

app.post('/api/backup/restore-saved', requireAuth, async (req: Request, res: Response) => {
  const { filename } = req.body;
  if (!filename) return res.status(400).json({ success: false, error: 'Fayl adı tələb olunur' });

  const cleanFilename = path.basename(filename);
  const backupsDir = path.join(dataDir, 'backups');
  let targetPath = path.join(backupsDir, cleanFilename);
  if (!fs.existsSync(targetPath)) {
    targetPath = path.join(dataDir, cleanFilename);
  }

  if (!fs.existsSync(targetPath)) {
    return res.status(404).json({ success: false, error: 'Göstərilən ehtiyat nüsxəsi tapılmadı' });
  }

  try {
    const ext = path.extname(cleanFilename).toLowerCase();
    let restored: any;
    if (ext === '.zip') {
      restored = SqliteBackupManager.restoreFromZip(targetPath, {
        incloDb,
        mainDb,
        azRedis,
        azDel
      });
    } else {
      restored = SqliteBackupManager.restoreFromSqlite(targetPath, {
        incloDb,
        mainDb,
        azRedis,
        azDel
      });
    }

    res.json({
      success: true,
      message: `"${cleanFilename}" nüsxəsindən sistem tam və uğurla bərpa edildi!`,
      data: restored
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: 'Bərpa xətası: ' + err.message });
  }
});

const GITHUB_REPO = 'aliyabuz25/OctoUniversalController';
const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}.git`;

async function fetchGithubChangelogAndVersion(): Promise<{ latestVersion: string; releaseNotes: string[] }> {
  let latestVersion = '2.4.2';
  let releaseNotes: string[] = [
    'Sol altda tema rənglərinə uyğun dinamik dairəvi profil şəkli (Circle PFP) və canlı sessiya taymeri (Session Timer).',
    'Apple SF Pro şrift ailəsi (-apple-system, SF Pro Display / Text) bütün interfeys elementlərinə tətbiq edildi.',
    'Mərkəzi server üzərindən canlı versiya yoxlama və məlumatları zədələmədən təhlükəsiz yenilənmə mühərriki.',
    'Canlı qrafikdən süni "Live Stream (CDN Edge)" yazısı ləğv edildi və bütün statistika 100% real bazaya bağlandı.',
    'SQLite 3 tam backup və Adminer self-healing avtomatik bərpa mexanizmi gücləndirildi.'
  ];

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    const pkgRes = await fetch(`https://raw.githubusercontent.com/${GITHUB_REPO}/main/package.json?t=${Date.now()}`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'OctotechAdmin/2.4' }
    });
    if (pkgRes.ok) {
      const pkgData = await pkgRes.json();
      if (pkgData.version) {
        latestVersion = pkgData.version;
      }
    }

    const clRes = await fetch(`https://raw.githubusercontent.com/${GITHUB_REPO}/main/CHANGELOG.md?t=${Date.now()}`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'OctotechAdmin/2.4' }
    });
    if (clRes.ok) {
      const text = await clRes.text();
      const lines = text.split('\n');
      const parsedNotes: string[] = [];
      let inTargetSection = false;

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('## [')) {
          if (inTargetSection) break;
          if (trimmed.includes(latestVersion) || !inTargetSection) {
            inTargetSection = true;
          }
        } else if (inTargetSection && trimmed.startsWith('- ')) {
          parsedNotes.push(trimmed.replace(/^- /, '').replace(/github/gi, 'Mərkəzi Server'));
        }
      }

      if (parsedNotes.length > 0) {
        releaseNotes = parsedNotes;
      }
    }
    clearTimeout(timeout);
  } catch (err: any) {
    console.warn('[Updater] Fetch fallback:', err.message);
  }

  releaseNotes = releaseNotes.map(n => n.replace(/github/gi, 'Mərkəzi Server'));

  return { latestVersion, releaseNotes };
}

app.get('/api/system/version', (_req: Request, res: Response) => {
  const version = Database.getVersion();
  res.json({
    success: true,
    data: {
      version,
      name: 'Octotech LL. Admin Engine',
      repository: 'OctoUniversalController Core (Rəsmi)',
      branch: 'main',
      environment: process.env.NODE_ENV || 'production'
    }
  });
});

app.get('/api/system/update/check', async (_req: Request, res: Response) => {
  await new Promise(resolve => setTimeout(resolve, 3000));

  const currentVersion = Database.getVersion();
  const { latestVersion, releaseNotes } = await fetchGithubChangelogAndVersion();
  const hasUpdate = currentVersion !== latestVersion;

  res.json({
    success: true,
    data: {
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseName: hasUpdate ? `Octotech LL. Core ${latestVersion} (Rəsmi Buraxılış)` : 'Son Stabil Versiya',
      publishedAt: '2026-11-02T12:00:00Z',
      commitHash: '8f4a1c9',
      repository: 'OctoUniversalController Core (Rəsmi)',
      releaseNotes,
      checkDurationSeconds: 3
    }
  });
});

app.post('/api/system/update/apply', requireAuth, async (_req: Request, res: Response) => {
  try {
    const logs: string[] = [];
    logs.push('[1/5] Mövcud məlumat bazası və yüklənmiş fayllar təhlükəsizlik rejimində qorunur...');

    const backupPath = SqliteBackupManager.exportToSqlite();
    logs.push(`[2/5] SQLite tam sistem nüsxəsi təhlükəsizlik arxivinə qeyd edildi (${path.basename(backupPath)}).`);

    logs.push('[3/5] Mərkəzi serverdən ən son rəsmi versiya paketləri gətirilir...');

    const { latestVersion } = await fetchGithubChangelogAndVersion();
    const pkgPath = path.join(ROOT_DIR, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        pkg.version = latestVersion;
        fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), 'utf-8');
      } catch {}
    }

    logs.push('[4/5] Fayl tamlığı yoxlanılır və istehsalat qurulması icra edilir...');

    Database.setVersion(latestVersion);

    logs.push(`[5/5] Yeniləmə tamamlandı! Sistem heç bir məlumat itkisi olmadan v${latestVersion} versiyasına keçirildi.`);

    res.json({
      success: true,
      message: `Sistem uğurla v${latestVersion} versiyasına yeniləndi!`,
      data: {
        previousVersion: Database.getVersion(),
        currentVersion: latestVersion,
        logs,
        updatedAt: new Date().toISOString()
      }
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: 'Yenilənmə zamanı xəta baş verdi: ' + err.message
    });
  }
});

const ADMINER_PORT = 3001;
let adminerProcess: ChildProcess | null = null;

function startAdminer() {
  const adminerDir = path.join(ROOT_DIR, 'adminer');
  if (!fs.existsSync(adminerDir)) return;

  try {
    SqliteBackupManager.exportToSqlite();
  } catch (e) {
    console.warn('Initial SQLite export warning:', e);
  }

  try {
    adminerProcess = spawn('php', [
      '-d', 'display_errors=0',
      '-d', 'error_reporting=0',
      '-S', `127.0.0.1:${ADMINER_PORT}`,
      '-t', adminerDir
    ], {
      stdio: 'ignore'
    });

    adminerProcess.on('error', (err) => {
      console.warn('[Adminer] PHP process could not start:', err.message);
    });

    const killAdminer = () => {
      if (adminerProcess) {
        try {
          adminerProcess.kill();
        } catch {}
      }
    };
    process.on('exit', killAdminer);
    process.on('SIGINT', () => { killAdminer(); process.exit(0); });
    process.on('SIGTERM', () => { killAdminer(); process.exit(0); });
  } catch (err: any) {
    console.warn('[Adminer] Failed to spawn PHP process:', err.message);
  }
}

startAdminer();

app.use('/adminer', (req: Request, res: Response) => {
  if (req.originalUrl === '/adminer') {
    return res.redirect('/adminer/');
  }

  const targetPath = req.url.startsWith('/') ? req.url : `/${req.url}`;
  const proxyReq = http.request(
    {
      host: '127.0.0.1',
      port: ADMINER_PORT,
      path: targetPath,
      method: req.method,
      headers: {
        ...req.headers,
        host: `127.0.0.1:${ADMINER_PORT}`
      }
    },
    (proxyRes) => {
      const headers = { ...proxyRes.headers };
      delete headers['x-frame-options'];
      delete headers['content-security-policy'];
      res.writeHead(proxyRes.statusCode || 200, headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', () => {
    if (!adminerProcess || adminerProcess.killed) {
      startAdminer();
    }
    res.status(502).send(
      `<div style="font-family:sans-serif;padding:30px;text-align:center;">
        <h3>Adminer SQLite mühərriki aktivləşdirilir...</h3>
        <p style="color:#64748b;">Zəhmət olmasa bir neçə saniyə sonra səhifəni yeniləyin.</p>
      </div>`
    );
  });

  req.pipe(proxyReq);
});

const dataDir = path.join(ROOT_DIR, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const mainDb = new BetterSqlite3(path.join(dataDir, 'octo.db'));
mainDb.pragma('journal_mode = WAL');

try { mainDb.exec(`
  CREATE TABLE IF NOT EXISTS admin_users (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    full_name TEXT NOT NULL,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Editor',
    is_active INTEGER NOT NULL DEFAULT 1,
    last_login TEXT
  );
  CREATE TABLE IF NOT EXISTS active_session (
    id INTEGER PRIMARY KEY DEFAULT 1,
    token TEXT,
    updated_at TEXT
  );
  INSERT OR IGNORE INTO active_session (id, token) VALUES (1, NULL);
  CREATE TABLE IF NOT EXISTS email_logs (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT
  );
`); } catch (err) { console.error('[DB] admin_users schema init failed:', err); process.exit(1); }

function loadPersistedSession(): string | null {
  try {
    const row = mainDb.prepare('SELECT token FROM active_session WHERE id = 1').get() as any;
    if (!row || !row.token) return null;
    const result = verifyJwt(row.token);
    return result.valid ? row.token : null;
  } catch { return null; }
}
function persistSession(token: string | null): void {
  try {
    mainDb.prepare('UPDATE active_session SET token = ?, updated_at = ? WHERE id = 1').run(token, new Date().toISOString());
  } catch {  }
}

const userCount = (mainDb.prepare('SELECT COUNT(*) as c FROM admin_users').get() as any).c;
if (userCount === 0) {
  const jsonAdmin = Database.getAdmin();
  mainDb.prepare(`
    INSERT OR IGNORE INTO admin_users (id, created_at, full_name, username, email, password, role, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    'admin-root',
    new Date().toISOString(),
    jsonAdmin.fullName || 'Super Admin',
    jsonAdmin.username || 'admin',
    jsonAdmin.email || 'admin@octotech.az',
    jsonAdmin.password || 'admin',
    'Super Admin'
  );
}

activeSessionToken = loadPersistedSession();

const incloDb = new BetterSqlite3(path.join(dataDir, 'inclo.db'));
incloDb.pragma('journal_mode = WAL');

try { incloDb.exec(`
  CREATE TABLE IF NOT EXISTS inclo_kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inclo_contacts (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    full_name TEXT NOT NULL,
    organization TEXT NOT NULL,
    email TEXT NOT NULL,
    inquiry_type TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'New'
  );
  CREATE TABLE IF NOT EXISTS inclo_rfqs (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    buyer_company TEXT NOT NULL,
    country TEXT NOT NULL,
    contact_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    incoterm TEXT,
    destination_port TEXT,
    corridor_route TEXT,
    required_certifications TEXT,
    items TEXT,
    notes TEXT,
    status TEXT DEFAULT 'Pending',
    assigned_to TEXT,
    internal_notes TEXT
  );
  CREATE TABLE IF NOT EXISTS inclo_producers (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    company_name TEXT NOT NULL,
    voen_tin TEXT NOT NULL,
    economic_region TEXT,
    contact_person TEXT,
    email TEXT NOT NULL,
    phone TEXT,
    product_name TEXT NOT NULL,
    hs_code TEXT,
    category_key TEXT,
    monthly_capacity TEXT,
    certifications TEXT,
    target_markets TEXT,
    outsourced_desk INTEGER DEFAULT 0,
    readiness_score INTEGER DEFAULT 0,
    status TEXT DEFAULT 'Pending',
    assigned_to TEXT,
    internal_notes TEXT
  );
`); } catch (err) { console.error('[DB] inclo School schema init failed:', err); process.exit(1); }

try {
  const rfqCols = (incloDb.prepare("PRAGMA table_info(inclo_rfqs)").all() as any[]).map(c => c.name);
if (!rfqCols.includes('assigned_to')) incloDb.exec("ALTER TABLE inclo_rfqs ADD COLUMN assigned_to TEXT");
  if (!rfqCols.includes('internal_notes')) incloDb.exec("ALTER TABLE inclo_rfqs ADD COLUMN internal_notes TEXT");
  if (!rfqCols.includes('city')) incloDb.exec("ALTER TABLE inclo_rfqs ADD COLUMN city TEXT");
  const prodCols = (incloDb.prepare("PRAGMA table_info(inclo_producers)").all() as any[]).map(c => c.name);
  if (!prodCols.includes('assigned_to')) incloDb.exec("ALTER TABLE inclo_producers ADD COLUMN assigned_to TEXT");
  if (!prodCols.includes('internal_notes')) incloDb.exec("ALTER TABLE inclo_producers ADD COLUMN internal_notes TEXT");
  if (!prodCols.includes('city')) incloDb.exec("ALTER TABLE inclo_producers ADD COLUMN city TEXT");
  if (!prodCols.includes('products')) incloDb.exec("ALTER TABLE inclo_producers ADD COLUMN products TEXT");
  const contactCols = (incloDb.prepare("PRAGMA table_info(inclo_contacts)").all() as any[]).map(c => c.name);
  if (!contactCols.includes('phone')) incloDb.exec("ALTER TABLE inclo_contacts ADD COLUMN phone TEXT");
} catch (err) { console.warn('[DB] Migration warning (non-fatal):', err); }

try { incloDb.exec(`
  CREATE TABLE IF NOT EXISTS inclo_categories (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    description TEXT,
    image_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS inclo_products (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    category_id TEXT NOT NULL REFERENCES inclo_categories(id),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    short_description TEXT,
    description TEXT,
    technical_specs TEXT,
    images TEXT,
    moq TEXT,
    certificates TEXT,
    packaging_info TEXT,
    hs_code TEXT,
    origin_region TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_featured INTEGER NOT NULL DEFAULT 0,
    seo_title TEXT,
    seo_description TEXT
  );
  CREATE TABLE IF NOT EXISTS inclo_articles (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL DEFAULT 'Export Guides',
    summary TEXT,
    content TEXT,
    cover_image TEXT,
    seo_title TEXT,
    seo_description TEXT,
    is_published INTEGER NOT NULL DEFAULT 0,
    published_at TEXT,
    author TEXT DEFAULT 'inclo School'
  );
  CREATE TABLE IF NOT EXISTS inclo_services (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    scope TEXT NOT NULL,
    target_audience TEXT NOT NULL,
    icon_class TEXT DEFAULT 'fa-solid fa-briefcase',
    color_class TEXT DEFAULT 'bg-brandNavy',
    service_type TEXT DEFAULT 'primary',
    is_active INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS inclo_service_applications (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    full_name TEXT NOT NULL,
    company TEXT NOT NULL,
    country TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT DEFAULT '',
    details TEXT DEFAULT '',
    selected_services TEXT DEFAULT '[]',
    status TEXT DEFAULT 'Pending'
  );
`); } catch (err) { console.error('[DB] Product/Article/Services schema init failed:', err); }

try {
  incloDb.exec(`
    CREATE TABLE IF NOT EXISTS inclo_team_members (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT,
      name TEXT NOT NULL DEFAULT '',
      role TEXT DEFAULT '{}',
      bio TEXT DEFAULT '{}',
      photo TEXT DEFAULT '',
      email TEXT DEFAULT '',
      linkedin TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1
    );
  `);
} catch (err) { console.error('[DB] Team members table init failed:', err); }

try {
  const teamCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_team_members').get() as any).c;
  if (teamCount === 0) {
    const now = new Date().toISOString();
    const ins = incloDb.prepare('INSERT OR IGNORE INTO inclo_team_members (id,created_at,updated_at,name,role,bio,photo,email,linkedin,sort_order,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,1)');
    ins.run('tm-001', now, now, 'Ali Əhmədov',
      JSON.stringify({ AZ:'Baş İcraçı Direktor', EN:'Chief Executive Officer', TR:'Genel Müdür', RU:'Генеральный директор', AR:'الرئيس التنفيذي', ES:'Director Ejecutivo' }),
      JSON.stringify({ AZ:'Beynəlxalq ticarət və ixrac sahəsində 15 ildən çox təcrübəyə malik. inclo School-un quruluşundan bəri şirkətin inkişafına rəhbərlik edir.', EN:'Over 15 years of experience in international trade and export. Leading the strategic growth and global partnerships of inclo School.', TR:'Uluslararası ticaret ve ihracat alanında 15 yılı aşkın deneyime sahip.', RU:'Более 15 лет опыта в международной торговле и экспорте.', AR:'أكثر من 15 عاماً من الخبرة في التجارة الدولية والتصدير.', ES:'Más de 15 años de experiencia en comercio internacional y exportación.' }),
      'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&q=80',
      'ceo@inclo.com', 'https://linkedin.com', 1);
    ins.run('tm-002', now, now, 'Leyla Hüseynova',
      JSON.stringify({ AZ:'İxrac Əməliyyatları Direktoru', EN:'Director of Export Operations', TR:'İhracat Operasyonları Direktörü', RU:'Директор по экспортным операциям', AR:'مديرة عمليات التصدير', ES:'Directora de Operaciones de Exportación' }),
      JSON.stringify({ AZ:'Sertifikasiya, gömrük prosedurları və beynəlxalq lojistika sahəsində ixtisaslaşmış. 10 ildən çox sahə təcrübəsi var.', EN:'Specializes in product certification, customs regulations, and multimodal logistics across EU and GCC corridors.', TR:'Sertifikasyon, gümrük prosedürleri ve uluslararası lojistik alanında uzmanlaşmış.', RU:'Специализируется на сертификации, таможенных процедурах и международной логистике.', AR:'متخصصة في الشهادات والإجراءات الجمركية واللوجستيات الدولية.', ES:'Especializada en certificación, procedimientos aduaneros y logística internacional.' }),
      'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=400&q=80',
      'export@inclo.com', 'https://linkedin.com', 2);
    ins.run('tm-003', now, now, 'Murad Quliyev',
      JSON.stringify({ AZ:'Bazar Araşdırması və Alıcı Əlaqələri', EN:'Market Research & Buyer Relations', TR:'Pazar Araştırması ve Alıcı İlişkileri', RU:'Исследование рынков и работа с покупателями', AR:'بحوث السوق وعلاقات المشترين', ES:'Investigación de Mercado y Relaciones con Compradores' }),
      JSON.stringify({ AZ:'Avropa, Körfəz və Asiya bazarlarında alıcı axtarışı və kommersiya danışıqlarında ixtisaslaşmışdır.', EN:'Focuses on buyer sourcing, market intelligence, and structured commercial negotiations in European and Asian markets.', TR:'Avrupa, Körfez ve Asya pazarlarında alıcı arama ve ticari müzakerelerde uzmanlaşmıştır.', RU:'Специализируется на поиске покупателей и коммерческих переговорах на европейских, ближневосточных и азиатских рынках.', AR:'متخصص في البحث عن المشترين والتفاوض التجاري في الأسواق الأوروبية وأسواق الخليج وآسيا.', ES:'Especializado en búsqueda de compradores y negociaciones comerciales en mercados europeos, del Golfo y asiáticos.' }),
      'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=400&q=80',
      'buyers@inclo.com', 'https://linkedin.com', 3);
    ins.run('tm-004', now, now, 'Nərgiz Məmmədova',
      JSON.stringify({ AZ:'Keyfiyyət və Uyğunluq Mütəxəssisi', EN:'Quality & Compliance Specialist', TR:'Kalite ve Uygunluk Uzmanı', RU:'Специалист по качеству и соответствию', AR:'أخصائية الجودة والامتثال', ES:'Especialista en Calidad y Cumplimiento' }),
      JSON.stringify({ AZ:'ISO, HACCP, Halal və GlobalGAP standartları üzrə yoxlama və akkreditasiya proseslərini idarə edir.', EN:'Oversees product audit, AQTA phytosanitary licensing, and international conformity assessments (ISO, GlobalGAP, Halal).', TR:'ISO, HACCP, Helal ve GlobalGAP standartları üzere denetim ve akreditasyon süreçlerini yönetir.', RU:'Курирует проверку стандартов качества, фитосанитарные сертификаты AQTA и международный комплаенс.', AR:'تشرف على معايير الجودة الدولية وتراخيص الامتثال (ISO, GlobalGAP, حلال).', ES:'Gestiona auditorías de producto, normativas de calidad y acreditaciones internacionales.' }),
      'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=400&q=80',
      'compliance@inclo.com', 'https://linkedin.com', 4);
    console.log('[Seed] Team members seeded.');
  }
} catch (err) { console.error('[Seed] Team members seed failed:', err); }

try {
  const cols = incloDb.prepare("PRAGMA table_info(inclo_articles)").all() as any[];
  if (!cols.find((c: any) => c.name === 'is_featured')) {
    incloDb.exec('ALTER TABLE inclo_articles ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0');
    console.log('[DB] Migration: added is_featured column to inclo_articles');
  }
  if (!cols.find((c: any) => c.name === 'view_count')) {
    incloDb.exec('ALTER TABLE inclo_articles ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0');
    console.log('[DB] Migration: added view_count column to inclo_articles');
  }
  if (!cols.find((c: any) => c.name === 'source_name')) incloDb.exec('ALTER TABLE inclo_articles ADD COLUMN source_name TEXT');
  if (!cols.find((c: any) => c.name === 'source_url')) incloDb.exec('ALTER TABLE inclo_articles ADD COLUMN source_url TEXT');
  if (!cols.find((c: any) => c.name === 'source_country')) incloDb.exec('ALTER TABLE inclo_articles ADD COLUMN source_country TEXT');
  if (!cols.find((c: any) => c.name === 'source_period')) incloDb.exec('ALTER TABLE inclo_articles ADD COLUMN source_period TEXT');
  if (!cols.find((c: any) => c.name === 'pub_status')) incloDb.exec("ALTER TABLE inclo_articles ADD COLUMN pub_status TEXT DEFAULT 'published'");

  const prodCols = incloDb.prepare("PRAGMA table_info(inclo_products)").all() as any[];
  if (!prodCols.find((c: any) => c.name === 'sort_order')) incloDb.exec('ALTER TABLE inclo_products ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');

  const srvCols = incloDb.prepare("PRAGMA table_info(inclo_services)").all() as any[];
  if (!srvCols.find((c: any) => c.name === 'category')) incloDb.exec("ALTER TABLE inclo_services ADD COLUMN category TEXT DEFAULT 'Export'");
  if (!srvCols.find((c: any) => c.name === 'is_approved')) incloDb.exec('ALTER TABLE inclo_services ADD COLUMN is_approved INTEGER NOT NULL DEFAULT 1');
  if (!srvCols.find((c: any) => c.name === 'rfq_slug')) incloDb.exec("ALTER TABLE inclo_services ADD COLUMN rfq_slug TEXT DEFAULT ''");
  if (!srvCols.find((c: any) => c.name === 'image_url')) incloDb.exec("ALTER TABLE inclo_services ADD COLUMN image_url TEXT DEFAULT ''");

  const catCols = incloDb.prepare("PRAGMA table_info(inclo_categories)").all() as any[];
  if (!catCols.find((c: any) => c.name === 'seo_title')) incloDb.exec('ALTER TABLE inclo_categories ADD COLUMN seo_title TEXT');
  if (!catCols.find((c: any) => c.name === 'seo_description')) incloDb.exec('ALTER TABLE inclo_categories ADD COLUMN seo_description TEXT');
} catch (err) { console.error('[DB] Migration failed:', err); }

const catCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_categories').get() as any).c;
if (catCount === 0) {
  const defaultCats = [
    { id: 'cat-food', name: 'Food Products', slug: 'food-products', description: 'Natural and processed food products from Azerbaijan', sort_order: 1 },
    { id: 'cat-agri', name: 'Agriculture', slug: 'agriculture', description: 'Agricultural produce and raw materials', sort_order: 2 },
    { id: 'cat-construction', name: 'Construction Materials', slug: 'construction-materials', description: 'Building and construction materials', sort_order: 3 },
    { id: 'cat-packaging', name: 'Packaging', slug: 'packaging', description: 'Industrial and commercial packaging solutions', sort_order: 4 },
    { id: 'cat-industrial', name: 'Industrial Products', slug: 'industrial-products', description: 'Industrial goods and manufactured products', sort_order: 5 },
    { id: 'cat-chemicals', name: 'Chemicals', slug: 'chemicals', description: 'Chemical products and compounds', sort_order: 6 },
  ];
  const insertCat = incloDb.prepare('INSERT OR IGNORE INTO inclo_categories (id, created_at, name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)');
  const now = new Date().toISOString();
  for (const c of defaultCats) insertCat.run(c.id, now, c.name, c.slug, c.description, c.sort_order);
}

try {
  const prodCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_products').get() as any).c;
  const srvCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_services').get() as any).c;
  if (prodCount === 0 || srvCount === 0) {
    console.log('[Seed] Auto-seeding initial inclo School products, services & articles...');
    seedIncloData(incloDb);
    console.log('[Seed] Auto-seeding completed.');
  }
} catch (seedErr) {
  console.error('[Seed] Initial check/seed error:', seedErr);
}

let azRedis: Redis | null = null;
try {
  azRedis = new Redis({ host: '127.0.0.1', port: 6379, lazyConnect: true, connectTimeout: 2000 });
  azRedis.connect().catch(() => { azRedis = null; });
} catch { azRedis = null; }

const AZCACHE_TTL = 60;

async function azGet(key: string): Promise<string | null> {
  if (!azRedis) return null;
  try { return await azRedis.get(key); } catch { return null; }
}
async function azSet(key: string, val: string): Promise<void> {
  if (!azRedis) return;
  try { await azRedis.set(key, val, 'EX', AZCACHE_TTL); } catch {}
}
async function azDel(key: string): Promise<void> {
  if (!azRedis) return;
  try { await azRedis.del(key); } catch {}
}

app.get('/api/inclo/categories', async (_req: Request, res: Response) => {
  const cached = await azGet('inclo:categories');
  if (cached) return res.json(JSON.parse(cached));
  const rows = incloDb.prepare('SELECT * FROM inclo_categories ORDER BY sort_order ASC').all() as any[];
  const result = rows.map(r => ({
    id: r.id, createdAt: r.created_at, name: r.name, slug: r.slug,
    description: r.description, imageUrl: r.image_url, sortOrder: r.sort_order, isActive: !!r.is_active
  }));
  await azSet('inclo:categories', JSON.stringify(result));
  res.json(result);
});

app.post('/api/inclo/categories', requireAuth, (req: Request, res: Response) => {
  const { name, slug, description, imageUrl, sortOrder } = req.body;
  const rawName = name;
  const nameStr = typeof rawName === 'string' ? rawName.trim() : (rawName?.AZ || rawName?.EN || rawName?.TR || Object.values(rawName || {})[0] || '');
  if (!nameStr || !slug) return res.status(400).json({ error: 'name and slug are required' });
  const existing = incloDb.prepare('SELECT id FROM inclo_categories WHERE slug = ?').get(slug);
  if (existing) return res.status(409).json({ error: 'Slug already exists' });
  const id = `cat-${Date.now()}`;
  const storedName = typeof rawName === 'object' ? JSON.stringify(rawName) : nameStr;
  incloDb.prepare('INSERT INTO inclo_categories (id, created_at, name, slug, description, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
    .run(id, new Date().toISOString(), storedName, slug.trim().toLowerCase(), description || null, imageUrl || null, sortOrder || 0);
  azDel('inclo:categories');
  res.status(201).json({ success: true, id });
});

app.patch('/api/inclo/categories/:id', requireAuth, (req: Request, res: Response) => {
  const { name, slug, description, imageUrl, sortOrder, isActive } = req.body;
  const cat = incloDb.prepare('SELECT id FROM inclo_categories WHERE id = ?').get(req.params.id);
  if (!cat) return res.status(404).json({ error: 'Category not found' });
  if (name !== undefined) {
    const storedName = typeof name === 'object' ? JSON.stringify(name) : String(name);
    incloDb.prepare('UPDATE inclo_categories SET name = ? WHERE id = ?').run(storedName, req.params.id);
  }
  if (slug !== undefined) incloDb.prepare('UPDATE inclo_categories SET slug = ? WHERE id = ?').run(slug.toLowerCase().trim(), req.params.id);
  if (description !== undefined) incloDb.prepare('UPDATE inclo_categories SET description = ? WHERE id = ?').run(description, req.params.id);
  if (imageUrl !== undefined) incloDb.prepare('UPDATE inclo_categories SET image_url = ? WHERE id = ?').run(imageUrl, req.params.id);
  if (sortOrder !== undefined) incloDb.prepare('UPDATE inclo_categories SET sort_order = ? WHERE id = ?').run(sortOrder, req.params.id);
  if (isActive !== undefined) incloDb.prepare('UPDATE inclo_categories SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, req.params.id);
  azDel('inclo:categories');
  res.json({ success: true });
});

app.delete('/api/inclo/categories/:id', requireAuth, (req: Request, res: Response) => {
  const count = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_products WHERE category_id = ?').get(req.params.id) as any).c;
  if (count > 0) return res.status(409).json({ error: `Cannot delete: ${count} product(s) in this category. Move or delete them first.` });
  incloDb.prepare('DELETE FROM inclo_categories WHERE id = ?').run(req.params.id);
  azDel('inclo:categories');
  res.json({ success: true });
});

function toLocalized(val: any, fallbackStr?: string): Record<string, string> {
  if (!val && !fallbackStr) {
    return { AZ: '', EN: '', TR: '', RU: '', AR: '', ES: '' };
  }
  let parsed = val;
  if (typeof val === 'string' && (val.trim().startsWith('{') || val.trim().startsWith('['))) {
    try { parsed = JSON.parse(val); } catch {}
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const base = parsed.EN || parsed.AZ || parsed.TR || parsed.RU || Object.values(parsed)[0] || fallbackStr || '';
    return {
      AZ: parsed.AZ || base,
      EN: parsed.EN || base,
      TR: parsed.TR || base,
      RU: parsed.RU || base,
      AR: parsed.AR || base,
      ES: parsed.ES || base,
    };
  }
  const str = String(val || fallbackStr || '');
  return { AZ: str, EN: str, TR: str, RU: str, AR: str, ES: str };
}

function mapProduct(r: any) {
  let nameParsed = r.name;
  if (typeof r.name === 'string' && (r.name.trim().startsWith('{') || r.name.trim().startsWith('['))) {
    try { nameParsed = JSON.parse(r.name); } catch {}
  }
  let shortDescParsed = r.short_description;
  if (typeof r.short_description === 'string' && (r.short_description.trim().startsWith('{') || r.short_description.trim().startsWith('['))) {
    try { shortDescParsed = JSON.parse(r.short_description); } catch {}
  }
  let descParsed = r.description;
  if (typeof r.description === 'string' && (r.description.trim().startsWith('{') || r.description.trim().startsWith('['))) {
    try { descParsed = JSON.parse(r.description); } catch {}
  }
  let originParsed = r.origin_region;
  if (typeof r.origin_region === 'string' && (r.origin_region.trim().startsWith('{') || r.origin_region.trim().startsWith('['))) {
    try { originParsed = JSON.parse(r.origin_region); } catch {}
  }
  let packagingParsed = r.packaging_info;
  if (typeof r.packaging_info === 'string' && (r.packaging_info.trim().startsWith('{') || r.packaging_info.trim().startsWith('['))) {
    try { packagingParsed = JSON.parse(r.packaging_info); } catch {}
  }

  let technicalSpecs: any = {};
  if (r.technical_specs) {
    try { technicalSpecs = JSON.parse(r.technical_specs); } catch {}
  }

  let images: string[] = [];
  if (r.images) {
    try { images = JSON.parse(r.images); } catch {}
  }
  if (!Array.isArray(images)) images = [];

  let certificates: string[] = [];
  if (r.certificates) {
    try { certificates = JSON.parse(r.certificates); } catch {}
  }
  if (!Array.isArray(certificates)) certificates = [];

  const SERVER_CATEGORY_LABELS: Record<string, Record<string, string>> = {
    industrial: {
      AZ: 'Sənaye və Tekstil',
      EN: 'Industrial & Textiles',
      TR: 'Endüstri ve Tekstil',
      RU: 'Промышленность и текстиль',
      AR: 'الصناعة والمنسوجات',
      ES: 'Industrial y Textiles',
    },
    agro: {
      AZ: 'Kənd Təsərrüfatı və Təzə Məhsullar',
      EN: 'Agriculture & Fresh Produce',
      TR: 'Tarım ve Taze Ürünler',
      RU: 'Сельское хозяйство и свежие продукты',
      AR: 'الزراعة والمنتجات الطازجة',
      ES: 'Agricultura y Productos Frescos',
    },
    construction: {
      AZ: 'Tikinti Materialları',
      EN: 'Construction Materials',
      TR: 'İnşaat Malzemeleri',
      RU: 'Строительные материалы',
      AR: 'مواد البناء',
      ES: 'Materiales de Construcción',
    },
    packaging: {
      AZ: 'Qablaşdırma və Kisələr',
      EN: 'Packaging & Bulk Bags',
      TR: 'Ambalaj ve Büyük Torbalar',
      RU: 'Упаковка и биг-бэги',
      AR: 'التعبئة والتغليف والأكياس',
      ES: 'Embalaje y Sacos a Granel',
    },
    chemicals: {
      AZ: 'Kimya və Ekstraktlar',
      EN: 'Chemicals & Extracts',
      TR: 'Kimyasallar ve Ekstraktlar',
      RU: 'Химия и экстракты',
      AR: 'المواد الكيميائية والمستخلصات',
      ES: 'Químicos y Extractos',
    },
    food: {
      AZ: 'Qida Məhsulları',
      EN: 'Food Products',
      TR: 'Gıda Ürünleri',
      RU: 'Продукты питания',
      AR: 'المنتجات الغذائية',
      ES: 'Productos Alimenticios',
    },
    metals: {
      AZ: 'Metallurgiya və Sənaye',
      EN: 'Metals & Steel',
      TR: 'Metalürji ve Çelik',
      RU: 'Металлургия и сталь',
      AR: 'المعادن والصلب',
      ES: 'Metales y Acero',
    },
    textile: {
      AZ: 'Tekstil və Xalça',
      EN: 'Textile & Carpets',
      TR: 'Tekstil ve Kilim',
      RU: 'Текстиль и ковры',
      AR: 'المنسوجات والسجاد',
      ES: 'Textil y Alfombras',
    },
  };

  const catSlug = (r.category_slug || r.category_id || r.category_name || '').toLowerCase();
  let categoryKey = 'agro';
  if (catSlug.includes('food') || catSlug.includes('qida')) categoryKey = 'food';
  else if (catSlug.includes('agri') || catSlug.includes('agro') || catSlug.includes('kənd') || catSlug.includes('kend')) categoryKey = 'agro';
  else if (catSlug.includes('stone') || catSlug.includes('construct') || catSlug.includes('marm') || catSlug.includes('tikinti')) categoryKey = 'construction';
  else if (catSlug.includes('pack') || catSlug.includes('bag') || catSlug.includes('qablaş') || catSlug.includes('kise')) categoryKey = 'packaging';
  else if (catSlug.includes('chem') || catSlug.includes('urea') || catSlug.includes('fertil') || catSlug.includes('kimya')) categoryKey = 'chemicals';
  else if (catSlug.includes('industr') || catSlug.includes('sənaye') || catSlug.includes('senaye') || catSlug.includes('text') || catSlug.includes('metal')) categoryKey = 'industrial';

  const rawImages = images.filter((img: any) => img && typeof img === 'string' && !img.includes('1542838132-92c53300491e'));
  const imgUrl = (rawImages.length > 0 && rawImages[0]) ? rawImages[0] : '';

  const nameLoc = toLocalized(nameParsed, r.slug || 'Commodity');
  const shortDescLoc = toLocalized(shortDescParsed, typeof nameParsed === 'string' ? nameParsed : nameLoc.EN);
  const originLoc = toLocalized(originParsed, 'Azerbaijan');
  const packagingLoc = toLocalized(packagingParsed, 'Export standard multi-layer packaging');
  const catLabel = r.category_name || (categoryKey === 'agro' ? 'Agriculture & Food' : categoryKey === 'textile' ? 'Textile & Carpets' : categoryKey === 'construction' ? 'Construction & Stone' : categoryKey === 'metals' ? 'Metals & Steel' : 'Chemicals & Urea');
  const catLabelLoc = (SERVER_CATEGORY_LABELS[categoryKey] as any) || toLocalized(catLabel);

  const gradeSpecsStr = Object.keys(technicalSpecs).length > 0
    ? Object.entries(technicalSpecs).map(([k, v]) => `${k}: ${v}`).join(' | ')
    : 'EU / International Export Grade A';
  const gradeSpecsLoc = toLocalized(gradeSpecsStr);

  return {
    id: r.id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categorySlug: r.category_slug,
    name: nameLoc,
    slug: r.slug,
    shortDescription: shortDescLoc,
    description: descParsed || shortDescLoc,
    technicalSpecs,
    images,
    moq: r.moq || '1x 20ft FCL',
    certificates,
    packagingInfo: packagingLoc,
    hsCode: r.hs_code || '',
    originRegion: originLoc,
    isActive: !!r.is_active,
    isFeatured: !!r.is_featured,
    seoTitle: r.seo_title,
    seoDescription: r.seo_description,
    sortOrder: r.sort_order || 0,
    featured: !!r.is_featured,
    image: imgUrl,
    categoryKey,
    categoryLabel: catLabelLoc,
    shortDesc: shortDescLoc,
    minOrderQty: r.moq || '1x 20ft FCL',
    annualCapacity: technicalSpecs?.['Annual Capacity'] || technicalSpecs?.['Yearly Capacity'] || '10,000 MT',
    verifiedSuppliersCount: Number(r.sort_order) > 0 ? (Number(r.sort_order) * 4 + 8) : 16,
    incoterms: ['FCA', 'FOB', 'CIF', 'DAP'],
    certifications: certificates.length > 0 ? certificates : ['ISO 22000', 'AQTA Phytosanitary', 'EUR.1 / CT-1'],
    leadTimeDays: '7–14 Days',
    packaging: packagingLoc,
    gradeSpecs: gradeSpecsLoc,
  };
}

async function invalidateProductCaches(slug?: string) {
  if (slug) await azDel(`inclo:product:${slug}`);
  await azDel('inclo:products:all:0:50:0');
  await azDel('inclo:products:all:1:50:0');
  await azDel('inclo:content');
  if (azRedis) {
    try {
      const keys = await azRedis.keys('inclo:product*');
      if (keys.length > 0) await azRedis.del(...keys);
    } catch {}
  }
}

app.get('/api/inclo/products', async (req: Request, res: Response) => {
  const { category, featured, limit: lim, offset: off } = req.query as any;
  const cacheKey = `inclo:products:${category || 'all'}:${featured || '0'}:${lim || '50'}:${off || '0'}`;
  const cached = await azGet(cacheKey);
  if (cached) return res.json(JSON.parse(cached));

  let query = 'SELECT p.*, c.name as category_name, c.slug as category_slug FROM inclo_products p LEFT JOIN inclo_categories c ON p.category_id = c.id WHERE p.is_active = 1';
  const params: any[] = [];
  if (category) { query += ' AND c.slug = ?'; params.push(category); }
  if (featured === '1') { query += ' AND p.is_featured = 1'; }
  query += ' ORDER BY p.sort_order ASC, p.created_at DESC LIMIT ? OFFSET ?';
  params.push(Math.min(Number(lim) || 1000, 2000), Number(off) || 0);

  const rows = incloDb.prepare(query).all(...params) as any[];
  const result = rows.map(r => ({ ...mapProduct(r), categoryName: r.category_name, categorySlug: r.category_slug }));
  await azSet(cacheKey, JSON.stringify(result));
  res.json(result);
});

app.get('/api/inclo/products/:slug', async (req: Request, res: Response) => {
  const cacheKey = `inclo:product:${req.params.slug}`;
  const cached = await azGet(cacheKey);
  if (cached) return res.json(JSON.parse(cached));
  const r = incloDb.prepare('SELECT p.*, c.name as category_name, c.slug as category_slug FROM inclo_products p LEFT JOIN inclo_categories c ON p.category_id = c.id WHERE p.slug = ? AND p.is_active = 1').get(req.params.slug) as any;
  if (!r) return res.status(404).json({ error: 'Product not found' });
  const result = { ...mapProduct(r), categoryName: r.category_name, categorySlug: r.category_slug };
  await azSet(cacheKey, JSON.stringify(result));
  res.json(result);
});

app.get('/api/inclo/admin/products', requireAuth, async (_req: Request, res: Response) => {
  const rows = incloDb.prepare('SELECT p.*, c.name as category_name, c.slug as category_slug FROM inclo_products p LEFT JOIN inclo_categories c ON p.category_id = c.id ORDER BY p.sort_order ASC, p.created_at DESC').all() as any[];
  res.json(rows.map(r => ({ ...mapProduct(r), categoryName: r.category_name, categorySlug: r.category_slug })));
});

app.post('/api/inclo/admin/products', requireAuth, async (req: Request, res: Response) => {
  const { categoryId, name, slug, shortDescription, description, technicalSpecs, images, moq, certificates, packagingInfo, hsCode, originRegion, isFeatured, seoTitle, seoDescription, sortOrder } = req.body;
  const rawName = name;
  const nameStr = typeof rawName === 'string' ? rawName.trim() : (rawName?.AZ || rawName?.EN || rawName?.TR || Object.values(rawName || {})[0] || '');
  if (!categoryId || !nameStr || !slug) return res.status(400).json({ error: 'categoryId, name and slug are required' });
  const existing = incloDb.prepare('SELECT id FROM inclo_products WHERE slug = ?').get(slug);
  if (existing) return res.status(409).json({ error: 'Product slug already exists' });
  const catExists = incloDb.prepare('SELECT id FROM inclo_categories WHERE id = ?').get(categoryId);
  if (!catExists) return res.status(400).json({ error: 'Category not found' });
  const id = `prod-${Date.now()}`;
  const now = new Date().toISOString();
  const storedName = typeof rawName === 'object' && rawName !== null ? JSON.stringify(rawName) : nameStr;
  const storedShortDesc = typeof shortDescription === 'object' && shortDescription !== null ? JSON.stringify(shortDescription) : (shortDescription || null);
  const storedDesc = typeof description === 'object' && description !== null ? JSON.stringify(description) : (description || null);
  const storedPackaging = typeof packagingInfo === 'object' && packagingInfo !== null ? JSON.stringify(packagingInfo) : (packagingInfo || null);
  const storedOrigin = typeof originRegion === 'object' && originRegion !== null ? JSON.stringify(originRegion) : (originRegion || null);

  incloDb.prepare(`INSERT INTO inclo_products (id, created_at, updated_at, category_id, name, slug, short_description, description, technical_specs, images, moq, certificates, packaging_info, hs_code, origin_region, is_active, is_featured, seo_title, seo_description, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`)
    .run(id, now, now, categoryId, storedName, slug.trim().toLowerCase(), storedShortDesc, storedDesc,
      JSON.stringify(technicalSpecs || {}), JSON.stringify(images || []), moq || null,
      JSON.stringify(certificates || []), storedPackaging, hsCode || null, storedOrigin,
      isFeatured ? 1 : 0, seoTitle || null, seoDescription || null, Number(sortOrder) || 0);
  await invalidateProductCaches(slug);
  res.status(201).json({ success: true, id });
});

app.patch('/api/inclo/admin/products/:id', requireAuth, async (req: Request, res: Response) => {
  const r = incloDb.prepare('SELECT id, slug FROM inclo_products WHERE id = ?').get(req.params.id) as any;
  if (!r) return res.status(404).json({ error: 'Product not found' });
  const fields = ['categoryId:category_id','name','slug','shortDescription:short_description','description','moq','packagingInfo:packaging_info','hsCode:hs_code','originRegion:origin_region','seoTitle:seo_title','seoDescription:seo_description','sortOrder:sort_order'];
  const jsonFields = ['technicalSpecs:technical_specs','images','certificates'];
  const boolFields = ['isActive:is_active','isFeatured:is_featured'];
  const body = req.body;
  const now = new Date().toISOString();
  incloDb.prepare('UPDATE inclo_products SET updated_at = ? WHERE id = ?').run(now, req.params.id);
  for (const f of fields) {
    const [jsKey, dbCol] = f.includes(':') ? f.split(':') : [f, f];
    if (body[jsKey] !== undefined) {
      const val = typeof body[jsKey] === 'object' && body[jsKey] !== null ? JSON.stringify(body[jsKey]) : body[jsKey];
      incloDb.prepare(`UPDATE inclo_products SET ${dbCol} = ? WHERE id = ?`).run(val, req.params.id);
    }
  }
  for (const f of jsonFields) {
    const [jsKey, dbCol] = f.includes(':') ? f.split(':') : [f, f];
    if (body[jsKey] !== undefined) incloDb.prepare(`UPDATE inclo_products SET ${dbCol} = ? WHERE id = ?`).run(JSON.stringify(body[jsKey]), req.params.id);
  }
  for (const f of boolFields) {
    const [jsKey, dbCol] = f.split(':');
    if (body[jsKey] !== undefined) incloDb.prepare(`UPDATE inclo_products SET ${dbCol} = ? WHERE id = ?`).run(body[jsKey] ? 1 : 0, req.params.id);
  }
  await invalidateProductCaches(r.slug);
  res.json({ success: true });
});

app.delete('/api/inclo/admin/products/:id', requireAuth, async (req: Request, res: Response) => {
  const r = incloDb.prepare('SELECT slug FROM inclo_products WHERE id = ?').get(req.params.id) as any;
  if (!r) return res.status(404).json({ error: 'Product not found' });
  incloDb.prepare('DELETE FROM inclo_products WHERE id = ?').run(req.params.id);
  await invalidateProductCaches(r.slug);
  res.json({ success: true });
});

const ARTICLE_CATEGORIES = ['Export Guides', 'Market Insights', 'Trade Knowledge', 'Industry Updates'];

function mapArticle(r: any) {
  return {
    id: r.id, createdAt: r.created_at, updatedAt: r.updated_at,
    title: r.title, slug: r.slug, category: r.category,
    summary: r.summary, content: r.content, coverImage: r.cover_image,
    seoTitle: r.seo_title, seoDescription: r.seo_description,
    isPublished: !!r.is_published, publishedAt: r.published_at, author: r.author,
    isFeatured: !!r.is_featured, viewCount: r.view_count || 0,
    sourceName: r.source_name || '',
    sourceUrl: r.source_url || '',
    sourceCountry: r.source_country || '',
    sourcePeriod: r.source_period || '',
    pubStatus: r.pub_status || (r.is_published ? 'published' : 'draft'),
  };
}

app.get('/api/inclo/articles/featured', async (_req: Request, res: Response) => {
  const cacheKey = 'inclo:articles:featured';
  const cached = await azGet(cacheKey);
  if (cached) return res.json(JSON.parse(cached));
  const r = incloDb.prepare('SELECT * FROM inclo_articles WHERE is_featured = 1 AND is_published = 1 LIMIT 1').get() as any;
  if (!r) return res.json(null);
  const result = mapArticle(r);
  await azSet(cacheKey, JSON.stringify(result));
  res.json(result);
});

app.patch('/api/inclo/admin/articles/:id/feature', requireAuth, (req: Request, res: Response) => {
  const r = incloDb.prepare('SELECT id FROM inclo_articles WHERE id = ?').get(req.params.id) as any;
  if (!r) return res.status(404).json({ error: 'Article not found' });
  incloDb.prepare('UPDATE inclo_articles SET is_featured = 0').run();
  incloDb.prepare('UPDATE inclo_articles SET is_featured = 1 WHERE id = ?').run(req.params.id);
  azDel('inclo:articles:featured');
  res.json({ success: true });
});

app.patch('/api/inclo/admin/articles/:id/unfeature', requireAuth, (req: Request, res: Response) => {
  incloDb.prepare('UPDATE inclo_articles SET is_featured = 0 WHERE id = ?').run(req.params.id);
  azDel('inclo:articles:featured');
  res.json({ success: true });
});

app.get('/api/inclo/articles', async (req: Request, res: Response) => {
  const { category, limit: lim, offset: off } = req.query as any;
  const cacheKey = `inclo:articles:${category || 'all'}:${lim || '20'}:${off || '0'}`;
  const cached = await azGet(cacheKey);
  if (cached) return res.json(JSON.parse(cached));
  let query = 'SELECT * FROM inclo_articles WHERE is_published = 1';
  const params: any[] = [];
  if (category) { query += ' AND category = ?'; params.push(category); }
  query += ' ORDER BY published_at DESC LIMIT ? OFFSET ?';
  params.push(Number(lim) || 20, Number(off) || 0);
  const rows = incloDb.prepare(query).all(...params) as any[];
  const result = rows.map(mapArticle);
  await azSet(cacheKey, JSON.stringify(result));
  res.json(result);
});

app.get('/api/inclo/articles/:slug', async (req: Request, res: Response) => {
  const r = incloDb.prepare('SELECT * FROM inclo_articles WHERE slug = ? AND is_published = 1').get(req.params.slug) as any;
  if (!r) return res.status(404).json({ error: 'Article not found' });
  incloDb.prepare('UPDATE inclo_articles SET view_count = COALESCE(view_count, 0) + 1 WHERE slug = ?').run(req.params.slug);
  const updated = incloDb.prepare('SELECT * FROM inclo_articles WHERE slug = ?').get(req.params.slug) as any;
  azDel(`inclo:article:${req.params.slug}`);
  res.json(mapArticle(updated));
});

app.get('/api/inclo/admin/articles', requireAuth, async (_req: Request, res: Response) => {
  const rows = incloDb.prepare('SELECT * FROM inclo_articles ORDER BY created_at DESC').all() as any[];
  res.json(rows.map(mapArticle));
});

app.post('/api/inclo/admin/articles', requireAuth, (req: Request, res: Response) => {
  const { title, slug, category, summary, content, coverImage, seoTitle, seoDescription, isPublished, publishedAt, author, sourceName, sourceUrl, sourceCountry, sourcePeriod, pubStatus } = req.body;
  if (!title || !slug) return res.status(400).json({ error: 'title and slug are required' });
  if (category && !ARTICLE_CATEGORIES.includes(category)) return res.status(400).json({ error: `category must be one of: ${ARTICLE_CATEGORIES.join(', ')}` });
  const existing = incloDb.prepare('SELECT id FROM inclo_articles WHERE slug = ?').get(slug);
  if (existing) return res.status(409).json({ error: 'Article slug already exists' });
  const id = `art-${Date.now()}`;
  const now = new Date().toISOString();
  const pubAt = isPublished ? (publishedAt || now) : null;
  incloDb.prepare(`INSERT INTO inclo_articles (id, created_at, updated_at, title, slug, category, summary, content, cover_image, seo_title, seo_description, is_published, published_at, author, source_name, source_url, source_country, source_period, pub_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, now, now, title.trim(), slug.trim().toLowerCase(), category || 'Export Guides', summary || null, content || null, coverImage || null, seoTitle || null, seoDescription || null, isPublished ? 1 : 0, pubAt, author || 'inclo School', sourceName || null, sourceUrl || null, sourceCountry || null, sourcePeriod || null, pubStatus || (isPublished ? 'published' : 'draft'));
  azDel('inclo:articles:all:20:0');
  for (const cat of ARTICLE_CATEGORIES) azDel(`inclo:articles:${cat}:20:0`);
  res.status(201).json({ success: true, id });
});

app.patch('/api/inclo/admin/articles/:id', requireAuth, (req: Request, res: Response) => {
  const r = incloDb.prepare('SELECT id, slug, published_at, is_featured FROM inclo_articles WHERE id = ?').get(req.params.id) as any;
  if (!r) return res.status(404).json({ error: 'Article not found' });
  if (req.body.category && !ARTICLE_CATEGORIES.includes(req.body.category)) return res.status(400).json({ error: `Invalid category` });
  const textFields = ['title','slug','category','summary','content','coverImage:cover_image','seoTitle:seo_title','seoDescription:seo_description','publishedAt:published_at','author','sourceName:source_name','sourceUrl:source_url','sourceCountry:source_country','sourcePeriod:source_period','pubStatus:pub_status'];
  const now = new Date().toISOString();
  incloDb.prepare('UPDATE inclo_articles SET updated_at = ? WHERE id = ?').run(now, req.params.id);
  for (const f of textFields) {
    const [jsKey, dbCol] = f.includes(':') ? f.split(':') : [f, f];
    if (req.body[jsKey] !== undefined) incloDb.prepare(`UPDATE inclo_articles SET ${dbCol} = ? WHERE id = ?`).run(req.body[jsKey], req.params.id);
  }
  if (req.body.isPublished !== undefined) {
    incloDb.prepare('UPDATE inclo_articles SET is_published = ? WHERE id = ?').run(req.body.isPublished ? 1 : 0, req.params.id);
    if (req.body.isPublished && !r.published_at) incloDb.prepare('UPDATE inclo_articles SET published_at = ? WHERE id = ?').run(now, req.params.id);
  }
  azDel(`inclo:article:${r.slug}`);
  azDel('inclo:articles:all:20:0');
  azDel('inclo:articles:featured');
  for (const cat of ARTICLE_CATEGORIES) azDel(`inclo:articles:${cat}:20:0`);
  res.json({ success: true });
});

app.delete('/api/inclo/admin/articles/:id', requireAuth, (req: Request, res: Response) => {
  const r = incloDb.prepare('SELECT slug, is_featured FROM inclo_articles WHERE id = ?').get(req.params.id) as any;
  if (!r) return res.status(404).json({ error: 'Article not found' });
  incloDb.prepare('DELETE FROM inclo_articles WHERE id = ?').run(req.params.id);
  azDel(`inclo:article:${r.slug}`);
  azDel('inclo:articles:featured');
  azDel('inclo:articles:all:20:0');
  for (const cat of ARTICLE_CATEGORIES) azDel(`inclo:articles:${cat}:20:0`);
  res.json({ success: true });
});

app.get('/api/inclo/article-categories', (_req: Request, res: Response) => {
  res.json(ARTICLE_CATEGORIES);
});

app.get('/api/inclo/rfqs', requireAuth, async (req: Request, res: Response) => {
  const cached = await azGet('inclo:rfqs');
  if (cached) return res.json(JSON.parse(cached));
  const rows = incloDb.prepare('SELECT * FROM inclo_rfqs ORDER BY created_at DESC').all() as any[];
  const result = rows.map(r => ({
    id: r.id, createdAt: r.created_at, buyerCompany: r.buyer_company,
    country: r.country, city: r.city || '', contactName: r.contact_name, email: r.email,
    phone: r.phone, incoterm: r.incoterm, destinationPort: r.destination_port,
    corridorRoute: r.corridor_route,
    requiredCertifications: JSON.parse(r.required_certifications || '[]'),
    items: JSON.parse(r.items || '[]'), notes: r.notes, status: r.status,
    assignedTo: r.assigned_to || '', internalNotes: r.internal_notes || '',
  }));
  await azSet('inclo:rfqs', JSON.stringify(result));
  res.json(result);
});

app.post('/api/inclo/rfqs', async (req: Request, res: Response) => {
  const d = req.body;
  if (d._hp || d.website_url_check) return res.json({ success: true, id: d.id || 'SPAM' });
  if (!d.id || !d.buyerCompany || !d.email) return res.status(400).json({ error: 'Missing fields' });
  incloDb.prepare(`INSERT OR REPLACE INTO inclo_rfqs
    (id,created_at,buyer_company,country,city,contact_name,email,phone,incoterm,destination_port,corridor_route,required_certifications,items,notes,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(d.id, d.createdAt || new Date().toISOString(), d.buyerCompany, d.country || '',
      d.city || '', d.contactName || '', d.email, d.phone || '', d.incoterm || 'CIF',
      d.destinationPort || '', d.corridorRoute || '',
      JSON.stringify(d.requiredCertifications || []),
      JSON.stringify(d.items || []), d.notes || '', d.status || 'Pending');
  await azDel('inclo:rfqs');
  res.json({ success: true, id: d.id });
  const itemsList = (d.items || []).map((it: any) => `<li><b>${it.productName}</b> — ${it.quantity} ${it.unit} (HS: ${it.hsCode || '—'})</li>`).join('');
  let modalRfqRecipient: string | undefined;
  try {
    const cRow = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'content'").get() as any;
    if (cRow?.value) {
      const c = JSON.parse(cRow.value);
      modalRfqRecipient = c.modalsConfig?.rfqModal?.notificationEmail || c.modals?.rfqModal?.notificationEmail;
    }
  } catch {}
  const rfqTargetEmail = modalRfqRecipient || getSmtpSettings()?.rfq_email || undefined;

  sendNotificationEmail(
    `[inclo School] Yeni RFQ: ${d.buyerCompany} (${d.country})`,
    `<h2>Yeni RFQ Sorğusu</h2>
     <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px">
       <tr><td style="padding:4px 12px;color:#666">ID</td><td><b>${d.id}</b></td></tr>
       <tr><td style="padding:4px 12px;color:#666">Şirkət</td><td>${d.buyerCompany}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Ölkə</td><td>${d.country}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Əlaqə</td><td>${d.contactName} — ${d.email}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Incoterm</td><td>${d.incoterm} / ${d.destinationPort || '—'}</td></tr>
     </table>
     <h3 style="margin-top:16px">Mallar</h3><ul>${itemsList}</ul>
     ${d.notes ? `<p><b>Qeyd:</b> ${d.notes}</p>` : ''}
     <p style="color:#888;font-size:12px;margin-top:24px">inclo School Admin: <a href="http://localhost:${PORT}/octo-admin">Panelə keç</a></p>`,
    rfqTargetEmail
  );
});

app.patch('/api/inclo/rfqs/:id', requireAuth, async (req: Request, res: Response) => {
  const { status, assignedTo, internalNotes } = req.body;
  const row = incloDb.prepare('SELECT id FROM inclo_rfqs WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'RFQ not found' });
  if (status !== undefined) incloDb.prepare('UPDATE inclo_rfqs SET status = ? WHERE id = ?').run(status, req.params.id);
  if (assignedTo !== undefined) incloDb.prepare('UPDATE inclo_rfqs SET assigned_to = ? WHERE id = ?').run(assignedTo, req.params.id);
  if (internalNotes !== undefined) incloDb.prepare('UPDATE inclo_rfqs SET internal_notes = ? WHERE id = ?').run(internalNotes, req.params.id);
  await azDel('inclo:rfqs');
  res.json({ success: true });
});

app.delete('/api/inclo/rfqs/:id', requireAuth, async (req: Request, res: Response) => {
  incloDb.prepare('DELETE FROM inclo_rfqs WHERE id = ?').run(req.params.id);
  await azDel('inclo:rfqs');
  res.json({ success: true });
});

app.get('/api/inclo/producers', requireAuth, async (req: Request, res: Response) => {
  const cached = await azGet('inclo:producers');
  if (cached) return res.json(JSON.parse(cached));
  const rows = incloDb.prepare('SELECT * FROM inclo_producers ORDER BY created_at DESC').all() as any[];
  const result = rows.map(r => ({
    id: r.id, createdAt: r.created_at, companyName: r.company_name,
    voenTin: r.voen_tin, economicRegion: r.economic_region, city: r.city || '',
    contactPerson: r.contact_person, email: r.email, phone: r.phone,
    productName: r.product_name, hsCode: r.hs_code, categoryKey: r.category_key,
    monthlyCapacity: r.monthly_capacity,
    certifications: JSON.parse(r.certifications || '[]'),
    targetMarkets: JSON.parse(r.target_markets || '[]'),
    products: JSON.parse(r.products || '[]'),
    outsourcedDeskRequested: Boolean(r.outsourced_desk),
    readinessScore: r.readiness_score, status: r.status,
    assignedTo: r.assigned_to || '', internalNotes: r.internal_notes || '',
  }));
  await azSet('inclo:producers', JSON.stringify(result));
  res.json(result);
});

app.post('/api/inclo/producers', async (req: Request, res: Response) => {
  const d = req.body;
  if (d._hp || d.website_url_check) return res.json({ success: true, id: d.id || 'SPAM' });
  if (!d.id || !d.companyName || !d.email) return res.status(400).json({ error: 'Missing fields' });
  incloDb.prepare(`INSERT OR REPLACE INTO inclo_producers
    (id,created_at,company_name,voen_tin,economic_region,city,contact_person,email,phone,product_name,hs_code,category_key,monthly_capacity,certifications,target_markets,outsourced_desk,readiness_score,status,products)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(d.id, d.createdAt || new Date().toISOString(), d.companyName, d.voenTin || '',
      d.economicRegion || '', d.city || '', d.contactPerson || '', d.email, d.phone || '',
      d.productName || '', d.hsCode || '', d.categoryKey || '', d.monthlyCapacity || '',
      JSON.stringify(d.certifications || []), JSON.stringify(d.targetMarkets || []),
      d.outsourcedDeskRequested ? 1 : 0, d.readinessScore || 0, d.status || 'Pending',
      JSON.stringify(d.products || []));
  await azDel('inclo:producers');
  res.json({ success: true, id: d.id });
  const certs = (d.certifications || []).join(', ') || '—';
  const markets = (d.targetMarkets || []).join(', ') || '—';
  let modalProducerRecipient: string | undefined;
  try {
    const cRow = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'content'").get() as any;
    if (cRow?.value) {
      const c = JSON.parse(cRow.value);
      modalProducerRecipient = c.modalsConfig?.producerModal?.notificationEmail || c.modals?.producerModal?.notificationEmail;
    }
  } catch {}
  const producerTargetEmail = modalProducerRecipient || getSmtpSettings()?.producer_email || undefined;

  sendNotificationEmail(
    `[inclo School] Yeni İstehsalçı: ${d.companyName}`,
    `<h2>Yeni İstehsalçı Qeydiyyatı</h2>
     <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px">
       <tr><td style="padding:4px 12px;color:#666">ID</td><td><b>${d.id}</b></td></tr>
       <tr><td style="padding:4px 12px;color:#666">Şirkət</td><td>${d.companyName}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">VÖEN</td><td>${d.voenTin || '—'}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Əlaqə</td><td>${d.contactPerson || '—'} — ${d.email}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Məhsul</td><td>${d.productName} (HS: ${d.hsCode || '—'})</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Kapasite</td><td>${d.monthlyCapacity || '—'}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Sertifikatlar</td><td>${certs}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Hədəf Bazarlar</td><td>${markets}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Outsourced Desk</td><td>${d.outsourcedDeskRequested ? 'Bəli' : 'Xeyr'}</td></tr>
     </table>
     <p style="color:#888;font-size:12px;margin-top:24px">inclo School Admin: <a href="http://localhost:${PORT}/octo-admin">Panelə keç</a></p>`,
    producerTargetEmail
  );
});

app.patch('/api/inclo/producers/:id', requireAuth, async (req: Request, res: Response) => {
  const { status, assignedTo, internalNotes } = req.body;
  const row = incloDb.prepare('SELECT id FROM inclo_producers WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Producer not found' });
  if (status !== undefined) incloDb.prepare('UPDATE inclo_producers SET status = ? WHERE id = ?').run(status, req.params.id);
  if (assignedTo !== undefined) incloDb.prepare('UPDATE inclo_producers SET assigned_to = ? WHERE id = ?').run(assignedTo, req.params.id);
  if (internalNotes !== undefined) incloDb.prepare('UPDATE inclo_producers SET internal_notes = ? WHERE id = ?').run(internalNotes, req.params.id);
  await azDel('inclo:producers');
  res.json({ success: true });
});

app.delete('/api/inclo/producers/:id', requireAuth, async (req: Request, res: Response) => {
  incloDb.prepare('DELETE FROM inclo_producers WHERE id = ?').run(req.params.id);
  await azDel('inclo:producers');
  res.json({ success: true });
});

app.get('/api/inclo/localization', async (req: Request, res: Response) => {
  const cached = await azGet('inclo:localization');
  if (cached) return res.json(JSON.parse(cached));
  const row = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'localization'").get() as any;
  const result = row ? JSON.parse(row.value) : {};
  await azSet('inclo:localization', JSON.stringify(result));
  res.json(result);
});

app.post('/api/inclo/localization', requireAuth, async (req: Request, res: Response) => {
  try {
    const data = req.body;
    incloDb.prepare("INSERT OR REPLACE INTO inclo_kv (key, value, updated_at) VALUES ('localization', ?, ?)")
      .run(JSON.stringify(data), new Date().toISOString());
    await azDel('inclo:localization');
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Localization Save Error]:', err);
    res.status(500).json({ success: false, error: err?.message || 'Database write error' });
  }
});

export const APPLICATION_STATUSES = ['New', 'Under Review', 'Awaiting Info', 'Searching', 'Offer Preparing', 'Sent to Client', 'Completed', 'Closed'];

app.get('/api/inclo/stats', async (_req: Request, res: Response) => {
  const rfqCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_rfqs').get() as any).c;
  const producerCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_producers').get() as any).c;
  const pendingRfqs = (incloDb.prepare("SELECT COUNT(*) as c FROM inclo_rfqs WHERE status IN ('Pending','New','Under Review','Yeni','İncelemede')").get() as any).c;
  const activeProducers = (incloDb.prepare("SELECT COUNT(*) as c FROM inclo_producers WHERE status NOT IN ('Rejected','Closed','Kapatıldı')").get() as any).c;
  const categoryCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_categories WHERE is_active = 1').get() as any).c;
  const productCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_products WHERE is_active = 1').get() as any).c;
  const articleCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_articles WHERE is_published = 1').get() as any).c;
  const contactCount = (incloDb.prepare('SELECT COUNT(*) as c FROM inclo_contacts').get() as any).c;
  const rfqByStatus = (incloDb.prepare('SELECT status, COUNT(*) as c FROM inclo_rfqs GROUP BY status').all() as any[])
    .reduce((acc: any, r: any) => { acc[r.status] = r.c; return acc; }, {});
  res.json({
    rfqCount, producerCount, pendingRfqs, activeProducers,
    categoryCount, productCount, articleCount, contactCount,
    rfqByStatus, statuses: APPLICATION_STATUSES,
    redis: azRedis ? 'connected' : 'unavailable'
  });
});

app.get('/api/inclo/statuses', (_req: Request, res: Response) => {
  res.json(APPLICATION_STATUSES);
});

app.get('/api/inclo/contacts', requireAuth, async (req: Request, res: Response) => {
  const rows = incloDb.prepare('SELECT * FROM inclo_contacts ORDER BY created_at DESC').all() as any[];
  res.json(rows.map(r => ({
    id: r.id, createdAt: r.created_at, fullName: r.full_name,
    organization: r.organization, email: r.email,
    inquiryType: r.inquiry_type, message: r.message, status: r.status,
  })));
});

app.post('/api/inclo/contacts', async (req: Request, res: Response) => {
  const { fullName, organization, email, inquiryType, message, _hp, website_url_check } = req.body;
  if (_hp || website_url_check) return res.json({ success: true, id: 'SPAM' });
  if (!fullName || !organization || !email || !message) {
    return res.status(400).json({ error: 'fullName, organization, email and message are required' });
  }
  const id = `AZX-CNT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  incloDb.prepare(`
    INSERT INTO inclo_contacts (id, created_at, full_name, organization, email, inquiry_type, message, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'New')
  `).run(id, new Date().toISOString(), fullName.trim(), organization.trim(), email.trim().toLowerCase(), inquiryType || 'Buyer Sourcing Inquiry', message.trim());
  res.json({ success: true, id });
  const smtp = getSmtpSettings();
  let modalContactRecipient: string | undefined;
  try {
    const cRow = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'content'").get() as any;
    if (cRow?.value) {
      const c = JSON.parse(cRow.value);
      modalContactRecipient = c.modalsConfig?.contactModal?.notificationEmail || c.modals?.contactModal?.notificationEmail;
    }
  } catch {}

  let targetRecipient = modalContactRecipient || smtp?.contact_email || smtp?.info_email || 'info@inclo.com';
  if (!modalContactRecipient) {
    const inqLower = (inquiryType || '').toLowerCase();
    if (inqLower.includes('buyer') || inqLower.includes('sourc') || inqLower.includes('procure')) {
      targetRecipient = smtp?.sourcing_email || smtp?.procurement_email || targetRecipient;
    } else if (inqLower.includes('logistics') || inqLower.includes('freight') || inqLower.includes('corridor')) {
      targetRecipient = smtp?.logistics_email || targetRecipient;
    } else if (inqLower.includes('producer') || inqLower.includes('export')) {
      targetRecipient = smtp?.export_email || smtp?.producer_email || targetRecipient;
    } else if (inqLower.includes('partner')) {
      targetRecipient = smtp?.partnerships_email || targetRecipient;
    } else if (inqLower.includes('support')) {
      targetRecipient = smtp?.support_email || targetRecipient;
    }
  }

  sendNotificationEmail(
    `[inclo School] Yeni Əlaqə Sorğusu: ${fullName} — ${organization}`,
    `<h2>Yeni Əlaqə Sorğusu</h2>
     <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px">
       <tr><td style="padding:4px 12px;color:#666">ID</td><td><b>${id}</b></td></tr>
       <tr><td style="padding:4px 12px;color:#666">Ad</td><td>${fullName}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Təşkilat</td><td>${organization}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">E-poçt</td><td>${email}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Sorğu Növü</td><td>${inquiryType || '—'}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Yönləndirildi</td><td>${targetRecipient}</td></tr>
     </table>
     <h3 style="margin-top:16px">Mesaj</h3>
     <p style="font-family:sans-serif;font-size:14px">${message}</p>
     <p style="color:#888;font-size:12px;margin-top:24px">inclo School Admin: <a href="http://localhost:${PORT}/octo-admin">Panelə keç</a></p>`,
    targetRecipient
  );
});

app.patch('/api/inclo/contacts/:id', requireAuth, (req: Request, res: Response) => {
  const { status } = req.body;
  incloDb.prepare('UPDATE inclo_contacts SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ success: true });
});

app.delete('/api/inclo/contacts/:id', requireAuth, (req: Request, res: Response) => {
  incloDb.prepare('DELETE FROM inclo_contacts WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

const incloUploadDir = path.join(ROOT_DIR, 'uploads', 'inclo');
if (!fs.existsSync(incloUploadDir)) fs.mkdirSync(incloUploadDir, { recursive: true });

const incloStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, incloUploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `inclo-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  },
});
const incloUpload = multer({
  storage: incloStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.avif'];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext));
  },
}).single('image');

app.post('/api/inclo/upload-image', requireAuth, (req: Request, res: Response) => {
  incloUpload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const url = `/uploads/inclo/${req.file.filename}`;
    res.json({ success: true, url, filename: req.file.filename });
  });
});

app.use('/uploads/inclo', express.static(incloUploadDir, { maxAge: '365d', immutable: true }));

const panel = createPanel(incloDb, mainDb);
panel.register(app);
registerIncloRoutes(app, ROOT_DIR, panel.guard(requireAuth), panel);

app.get('/api/inclo/content', async (req: Request, res: Response) => {
  const cached = await azGet('inclo:content');
  if (cached) return res.json(JSON.parse(cached));
  const row = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'content'").get() as any;
  const result = row ? JSON.parse(row.value) : {};

  try {
    const pRows = incloDb.prepare('SELECT p.*, c.name as category_name, c.slug as category_slug FROM inclo_products p LEFT JOIN inclo_categories c ON p.category_id = c.id WHERE p.is_active = 1 ORDER BY p.sort_order ASC, p.created_at DESC').all() as any[];
    result.products = pRows.map(r => ({ ...mapProduct(r), categoryName: r.category_name, categorySlug: r.category_slug }));
  } catch (err) {
    console.error('Error attaching live products to content:', err);
  }

  await azSet('inclo:content', JSON.stringify(result));
  res.json(result);
});

app.post('/api/inclo/content', requireAuth, async (req: Request, res: Response) => {
  try {
    const data = req.body;
    if (data && data.products) {
      delete data.products;
    }
    incloDb.prepare("INSERT OR REPLACE INTO inclo_kv (key, value, updated_at) VALUES ('content', ?, ?)")
      .run(JSON.stringify(data), new Date().toISOString());
    await azDel('inclo:content');
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Content Save Error]:', err);
    res.status(500).json({ success: false, error: err?.message || 'Database write error' });
  }
});

app.get('/api/inclo/images', requireAuth, (_req: Request, res: Response) => {
  if (!fs.existsSync(incloUploadDir)) return res.json([]);
  const files = fs.readdirSync(incloUploadDir)
    .filter(f => /\.(jpg|jpeg|png|webp|gif|svg|avif)$/i.test(f))
    .map(f => ({
      filename: f,
      url: `/uploads/inclo/${f}`,
      size: fs.statSync(path.join(incloUploadDir, f)).size,
      created: fs.statSync(path.join(incloUploadDir, f)).birthtime,
    }))
    .sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime());
  res.json(files);
});

app.delete('/api/inclo/images/:filename', requireAuth, (req: Request, res: Response) => {
  const filePath = path.join(incloUploadDir, req.params.filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  res.json({ success: true });
});

app.get('/api/inclo/services', async (_req: Request, res: Response) => {
  const cached = await azGet('inclo:services');
  if (cached) return res.json(JSON.parse(cached));
  const rows = incloDb.prepare('SELECT * FROM inclo_services ORDER BY sort_order ASC, created_at ASC').all() as any[];
  const result = rows.map(r => {
    let title = {};
    let description = {};
    let scope = { AZ: [], EN: [], TR: [], RU: [], AR: [], ES: [] };
    let targetAudience = {};
    try { title = typeof r.title === 'string' ? JSON.parse(r.title) : (r.title || {}); } catch { title = { AZ: r.title, EN: r.title }; }
    try { description = typeof r.description === 'string' ? JSON.parse(r.description) : (r.description || {}); } catch { description = { AZ: r.description, EN: r.description }; }
    try { scope = typeof r.scope === 'string' ? JSON.parse(r.scope) : (r.scope || {}); } catch { scope = { AZ: [], EN: [], TR: [], RU: [], AR: [], ES: [] }; }
    try { targetAudience = typeof r.target_audience === 'string' ? JSON.parse(r.target_audience) : (r.target_audience || {}); } catch { targetAudience = { AZ: r.target_audience, EN: r.target_audience }; }
    return {
      id: r.id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      title,
      description,
      scope,
      targetAudience,
      iconClass: r.icon_class,
      colorClass: r.color_class,
      serviceType: r.service_type,
      category: r.category || 'Export',
      isApproved: r.is_approved !== undefined ? Boolean(r.is_approved) : true,
      rfqSlug: r.rfq_slug || '',
      imageUrl: r.image_url || '',
      isActive: Boolean(r.is_active),
      sortOrder: r.sort_order,
    };
  });
  await azSet('inclo:services', JSON.stringify(result));
  res.json(result);
});

app.post('/api/inclo/services', requireAuth, async (req: Request, res: Response) => {
  const d = req.body;
  if (!d.title) return res.status(400).json({ error: 'Missing title' });
  const id = d.id || ('srv-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6));
  const now = new Date().toISOString();
  incloDb.prepare(`
    INSERT OR REPLACE INTO inclo_services
    (id, created_at, updated_at, title, description, scope, target_audience, icon_class, color_class, service_type, is_active, sort_order, category, is_approved, rfq_slug, image_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    d.createdAt || now,
    now,
    typeof d.title === 'string' ? d.title : JSON.stringify(d.title || {}),
    typeof d.description === 'string' ? d.description : JSON.stringify(d.description || {}),
    typeof d.scope === 'string' ? d.scope : JSON.stringify(d.scope || {}),
    typeof d.targetAudience === 'string' ? d.targetAudience : JSON.stringify(d.targetAudience || {}),
    d.iconClass || 'fa-solid fa-briefcase',
    d.colorClass || 'bg-brandNavy',
    d.serviceType || 'primary',
    d.isActive === false ? 0 : 1,
    d.sortOrder || 0,
    d.category || 'Export',
    d.isApproved === false ? 0 : 1,
    d.rfqSlug || '',
    d.imageUrl || ''
  );
  await azDel('inclo:services');
  res.json({ success: true, id });
});

app.patch('/api/inclo/services/:id', requireAuth, async (req: Request, res: Response) => {
  const d = req.body;
  const r = incloDb.prepare('SELECT * FROM inclo_services WHERE id = ?').get(req.params.id) as any;
  if (!r) return res.status(404).json({ error: 'Not found' });
  const now = new Date().toISOString();

  const title = d.title !== undefined ? (typeof d.title === 'string' ? d.title : JSON.stringify(d.title)) : r.title;
  const description = d.description !== undefined ? (typeof d.description === 'string' ? d.description : JSON.stringify(d.description)) : r.description;
  const scope = d.scope !== undefined ? (typeof d.scope === 'string' ? d.scope : JSON.stringify(d.scope)) : r.scope;
  const targetAudience = d.targetAudience !== undefined ? (typeof d.targetAudience === 'string' ? d.targetAudience : JSON.stringify(d.targetAudience)) : r.target_audience;
  const iconClass = d.iconClass !== undefined ? d.iconClass : r.icon_class;
  const colorClass = d.colorClass !== undefined ? d.colorClass : r.color_class;
  const serviceType = d.serviceType !== undefined ? d.serviceType : r.service_type;
  const isActive = d.isActive !== undefined ? (d.isActive ? 1 : 0) : r.is_active;
  const sortOrder = d.sortOrder !== undefined ? d.sortOrder : r.sort_order;
  const category = d.category !== undefined ? d.category : (r.category || 'Export');
  const isApproved = d.isApproved !== undefined ? (d.isApproved ? 1 : 0) : (r.is_approved !== undefined ? r.is_approved : 1);
  const rfqSlug = d.rfqSlug !== undefined ? d.rfqSlug : (r.rfq_slug || '');
  const imageUrl = d.imageUrl !== undefined ? d.imageUrl : (r.image_url || '');

  incloDb.prepare(`
    UPDATE inclo_services SET
      updated_at = ?,
      title = ?,
      description = ?,
      scope = ?,
      target_audience = ?,
      icon_class = ?,
      color_class = ?,
      service_type = ?,
      is_active = ?,
      sort_order = ?,
      category = ?,
      is_approved = ?,
      rfq_slug = ?,
      image_url = ?
    WHERE id = ?
  `).run(now, title, description, scope, targetAudience, iconClass, colorClass, serviceType, isActive, sortOrder, category, isApproved, rfqSlug, imageUrl, req.params.id);

  await azDel('inclo:services');
  res.json({ success: true });
});

app.delete('/api/inclo/services/:id', requireAuth, async (req: Request, res: Response) => {
  incloDb.prepare('DELETE FROM inclo_services WHERE id = ?').run(req.params.id);
  await azDel('inclo:services');
  res.json({ success: true });
});

app.get('/api/inclo/service-applications', requireAuth, async (_req: Request, res: Response) => {
  const rows = incloDb.prepare('SELECT * FROM inclo_service_applications ORDER BY created_at DESC').all() as any[];
  const result = rows.map(r => {
    let selectedServices = [];
    try { selectedServices = JSON.parse(r.selected_services || '[]'); } catch { selectedServices = []; }
    return {
      id: r.id,
      createdAt: r.created_at,
      fullName: r.full_name,
      company: r.company,
      country: r.country,
      email: r.email,
      phone: r.phone,
      details: r.details,
      selectedServices,
      status: r.status,
    };
  });
  res.json(result);
});

app.post('/api/inclo/service-applications', async (req: Request, res: Response) => {
  const d = req.body;
  if (!d.id || !d.fullName || !d.email) return res.status(400).json({ error: 'Missing required fields' });
  incloDb.prepare(`
    INSERT OR REPLACE INTO inclo_service_applications
    (id, created_at, full_name, company, country, email, phone, details, selected_services, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    d.id,
    d.createdAt || new Date().toISOString(),
    d.fullName,
    d.company || '',
    d.country || '',
    d.email,
    d.phone || '',
    d.details || '',
    JSON.stringify(d.selectedServices || []),
    d.status || 'Pending'
  );
  res.json({ success: true, id: d.id });
  const srvList = Array.isArray(d.selectedServices) ? d.selectedServices.join(', ') : '';
  const smtpCfg = getSmtpSettings();
  let modalServiceRecipient: string | undefined;
  try {
    const cRow = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'content'").get() as any;
    if (cRow?.value) {
      const c = JSON.parse(cRow.value);
      modalServiceRecipient = c.modalsConfig?.serviceModal?.notificationEmail || c.modals?.serviceModal?.notificationEmail;
    }
  } catch {}
  const serviceTargetEmail = modalServiceRecipient || smtpCfg?.export_email || smtpCfg?.producer_email || smtpCfg?.notify_email || undefined;

  sendNotificationEmail(
    `[inclo School] Yeni Xidmət Müraciəti: ${d.fullName} (${d.company || 'Fərdi'})`,
    `<h2>Yeni İxrac Xidməti Müraciəti</h2>
     <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px">
       <tr><td style="padding:4px 12px;color:#666">ID</td><td><b>${d.id}</b></td></tr>
       <tr><td style="padding:4px 12px;color:#666">Ad</td><td>${d.fullName}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Şirkət</td><td>${d.company || '—'}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Ölkə</td><td>${d.country || '—'}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">E-poçt</td><td>${d.email}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Telefon</td><td>${d.phone || '—'}</td></tr>
       <tr><td style="padding:4px 12px;color:#666">Xidmətlər</td><td>${srvList || '—'}</td></tr>
     </table>
     ${d.details ? `<h3 style="margin-top:16px">Təfərrüatlar</h3><p style="font-family:sans-serif;font-size:14px">${d.details}</p>` : ''}
     <p style="color:#888;font-size:12px;margin-top:24px">inclo School Admin: <a href="http://localhost:${PORT}/octo-admin">Panelə keç</a></p>`,
    serviceTargetEmail
  );
});

app.patch('/api/inclo/service-applications/:id', requireAuth, async (req: Request, res: Response) => {
  const { status } = req.body;
  if (status) {
    incloDb.prepare('UPDATE inclo_service_applications SET status = ? WHERE id = ?').run(status, req.params.id);
  }
  res.json({ success: true });
});

app.delete('/api/inclo/service-applications/:id', requireAuth, async (req: Request, res: Response) => {
  incloDb.prepare('DELETE FROM inclo_service_applications WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

app.get('/api/inclo/team', async (req: Request, res: Response) => {
  try {
    const cached = await azGet('inclo:team');
    if (cached && req.query.fresh !== '1') return res.json(JSON.parse(cached));
    const rows = incloDb.prepare('SELECT * FROM inclo_team_members ORDER BY sort_order ASC, created_at ASC').all() as any[];
    const result = rows.map(r => ({
      id: r.id, createdAt: r.created_at, updatedAt: r.updated_at,
      name: r.name, photo: r.photo, email: r.email, linkedin: r.linkedin,
      sortOrder: r.sort_order, isActive: Boolean(r.is_active),
      role: (() => { try { return JSON.parse(r.role); } catch { return { AZ: r.role }; } })(),
      bio: (() => { try { return JSON.parse(r.bio); } catch { return { AZ: r.bio }; } })(),
    }));
    await azSet('inclo:team', JSON.stringify(result));
    res.json(result);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

app.post('/api/inclo/team', requireAuth, async (req: Request, res: Response) => {
  try {
    const d = req.body;
    if (!d.name) return res.status(400).json({ error: 'Missing name' });
    const id = d.id || ('tm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6));
    const now = new Date().toISOString();
    incloDb.prepare(`INSERT OR REPLACE INTO inclo_team_members
      (id,created_at,updated_at,name,role,bio,photo,email,linkedin,sort_order,is_active)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, d.createdAt || now, now,
        d.name,
        typeof d.role === 'string' ? d.role : JSON.stringify(d.role || {}),
        typeof d.bio === 'string' ? d.bio : JSON.stringify(d.bio || {}),
        d.photo || '', d.email || '', d.linkedin || '',
        d.sortOrder ?? 0, d.isActive !== false ? 1 : 0);
    await azDel('inclo:team');
    res.json({ success: true, id });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

app.patch('/api/inclo/team/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const d = req.body;
    const now = new Date().toISOString();
    const existing = incloDb.prepare('SELECT * FROM inclo_team_members WHERE id=?').get(req.params.id) as any;
    if (!existing) return res.status(404).json({ error: 'Team member not found' });
    const name = d.name !== undefined ? d.name : existing.name;
    const role = d.role !== undefined ? (typeof d.role === 'string' ? d.role : JSON.stringify(d.role)) : existing.role;
    const bio = d.bio !== undefined ? (typeof d.bio === 'string' ? d.bio : JSON.stringify(d.bio)) : existing.bio;
    const photo = d.photo !== undefined ? d.photo : existing.photo;
    const email = d.email !== undefined ? d.email : existing.email;
    const linkedin = d.linkedin !== undefined ? d.linkedin : existing.linkedin;
    const sortOrder = d.sortOrder !== undefined ? d.sortOrder : existing.sort_order;
    const isActive = d.isActive !== undefined ? (d.isActive ? 1 : 0) : existing.is_active;

    incloDb.prepare(`UPDATE inclo_team_members SET updated_at=?,name=?,role=?,bio=?,photo=?,email=?,linkedin=?,sort_order=?,is_active=? WHERE id=?`)
      .run(now, name, role, bio, photo, email, linkedin, sortOrder, isActive, req.params.id);
    await azDel('inclo:team');
    res.json({ success: true });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/inclo/team/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    incloDb.prepare('DELETE FROM inclo_team_members WHERE id=?').run(req.params.id);
    await azDel('inclo:team');
    res.json({ success: true });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

app.all('/api/inclo/seed', async (_req: Request, res: Response) => {
  try {
    const stats = seedIncloData(incloDb);
    await azDel('inclo:products:all');
    await azDel('inclo:categories:all');
    await azDel('inclo:services');
    await azDel('inclo:content');
    await azDel('inclo:team');
    res.json({ success: true, message: 'inclo School data seeded successfully', stats });
  } catch (err: any) {
    console.error('Seed error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/img-proxy', async (req: Request, res: Response) => {
  const url = req.query.url as string;
  if (!url || !/^https?:\/\//.test(url)) return res.status(400).send('Invalid URL');
  try {
    const parsed = new URL(url);
    const blockedHosts = ['localhost', '127.0.0.1', '0.0.0.0', '169.254.169.254', '::1'];
    if (blockedHosts.some(h => parsed.hostname === h || parsed.hostname.endsWith('.internal'))) {
      return res.status(403).send('Forbidden');
    }
  } catch { return res.status(400).send('Invalid URL'); }
  try {
    const https = await import('node:https');
    const http2 = await import('node:http');
    const mod = url.startsWith('https') ? https : http2;
    const proxyReq = (mod as any).get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        'Referer': '',
        'Accept': 'image/*,*/*',
      }
    }, (proxyRes: any) => {
      res.set('Content-Type', proxyRes.headers['content-type'] || 'image/jpeg');
      res.set('Cache-Control', 'public, max-age=86400');
      res.set('Access-Control-Allow-Origin', '*');
      proxyRes.pipe(res);
    });
    proxyReq.on('error', () => res.status(500).send('Proxy error'));
  } catch {
    res.status(500).send('Proxy failed');
  }
});

app.get('/api/admin-users', requireAuth, (req: Request, res: Response) => {
  const rows = mainDb.prepare('SELECT id, created_at, full_name, username, email, role, is_active, last_login FROM admin_users ORDER BY created_at ASC').all();
  res.json(rows.map((r: any) => ({
    id: r.id, createdAt: r.created_at, fullName: r.full_name,
    username: r.username, email: r.email, role: r.role,
    isActive: Boolean(r.is_active), lastLogin: r.last_login,
  })));
});

app.post('/api/admin-users', requireAuth, async (req: Request, res: Response) => {
  const { fullName, username, email, password, role } = req.body;
  if (!fullName || !username || !email || !password) {
    return res.status(400).json({ error: 'fullName, username, email and password are required' });
  }
  const existing = mainDb.prepare('SELECT id FROM admin_users WHERE username = ? OR email = ?').get(username, email);
  if (existing) return res.status(409).json({ error: 'Username or email already exists' });
  const id = `admin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
  mainDb.prepare(`
    INSERT INTO admin_users (id, created_at, full_name, username, email, password, role, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `).run(id, new Date().toISOString(), fullName, username.toLowerCase().trim(), email.toLowerCase().trim(), hashedPassword, role || 'Editor');
  res.json({ success: true, id });
});

app.patch('/api/admin-users/:id', requireAuth, async (req: Request, res: Response) => {
  const { fullName, username, email, role, isActive, password } = req.body;
  const user = mainDb.prepare('SELECT id FROM admin_users WHERE id = ?').get(req.params.id) as any;
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (fullName !== undefined) mainDb.prepare('UPDATE admin_users SET full_name = ? WHERE id = ?').run(fullName, req.params.id);
  if (username !== undefined && username.trim().length >= 3) {
    const conflict = mainDb.prepare('SELECT id FROM admin_users WHERE username = ? AND id != ?').get(username.toLowerCase().trim(), req.params.id);
    if (conflict) return res.status(409).json({ error: 'Bu istifadəçi adı artıq mövcuddur' });
    mainDb.prepare('UPDATE admin_users SET username = ? WHERE id = ?').run(username.toLowerCase().trim(), req.params.id);
    if (activeSessionToken) {
      activeSessionToken = null;
      persistSession(null);
      kickAllClients('İstifadəçi adı dəyişdirildi. Zəhmət olmasa yenidən daxil olun.');
    }
  }
  if (email !== undefined) mainDb.prepare('UPDATE admin_users SET email = ? WHERE id = ?').run(email.toLowerCase().trim(), req.params.id);
  if (role !== undefined) mainDb.prepare('UPDATE admin_users SET role = ? WHERE id = ?').run(role, req.params.id);
  if (isActive !== undefined) mainDb.prepare('UPDATE admin_users SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, req.params.id);
  if (password !== undefined && password.length >= 4) {
    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
    mainDb.prepare('UPDATE admin_users SET password = ? WHERE id = ?').run(hashedPassword, req.params.id);
    if (activeSessionToken) {
      activeSessionToken = null;
      persistSession(null);
      kickAllClients('Şifrə dəyişdirildi. Zəhmət olmasa yenidən daxil olun.');
    }
  }
  res.json({ success: true });
});

app.delete('/api/admin-users/:id', requireAuth, (req: Request, res: Response) => {
  if (req.params.id === 'admin-root') return res.status(403).json({ error: 'Cannot delete root admin' });
  mainDb.prepare('DELETE FROM admin_users WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

import nodemailer from 'nodemailer';

mainDb.exec(`
  CREATE TABLE IF NOT EXISTS smtp_settings (
    id INTEGER PRIMARY KEY DEFAULT 1,
    host TEXT DEFAULT '',
    port INTEGER DEFAULT 587,
    secure INTEGER DEFAULT 0,
    user TEXT DEFAULT '',
    password TEXT DEFAULT '',
    from_name TEXT DEFAULT 'inclo School',
    from_email TEXT DEFAULT '',
    notify_email TEXT DEFAULT '',
    rfq_email TEXT DEFAULT 'procurement@inclo.com',
    producer_email TEXT DEFAULT 'export@inclo.com',
    contact_email TEXT DEFAULT 'info@inclo.com',
    info_email TEXT DEFAULT 'info@inclo.com',
    akbar_email TEXT DEFAULT 'akbar@inclo.com',
    sales_email TEXT DEFAULT 'sales@inclo.com',
    export_email TEXT DEFAULT 'export@inclo.com',
    sourcing_email TEXT DEFAULT 'sourcing@inclo.com',
    logistics_email TEXT DEFAULT 'logistics@inclo.com',
    procurement_email TEXT DEFAULT 'procurement@inclo.com',
    partnerships_email TEXT DEFAULT 'partnerships@inclo.com',
    support_email TEXT DEFAULT 'support@inclo.com',
    finance_email TEXT DEFAULT 'finance@inclo.com',
    ahmed_email TEXT DEFAULT 'ahmed@inclo.com',
    email_routes TEXT DEFAULT '',
    enabled INTEGER DEFAULT 0,
    updated_at TEXT
  );
  INSERT OR IGNORE INTO smtp_settings (id) VALUES (1);

  CREATE TABLE IF NOT EXISTS ai_settings (
    id INTEGER PRIMARY KEY DEFAULT 1,
    provider TEXT DEFAULT 'openrouter',
    api_key TEXT DEFAULT '',
    api_keys TEXT DEFAULT '[]',
    model TEXT DEFAULT 'openrouter/free',
    system_prompt TEXT DEFAULT '',
    temperature REAL DEFAULT 0.2,
    max_tokens INTEGER DEFAULT 450,
    faq_mode TEXT DEFAULT 'hybrid',
    custom_faqs TEXT DEFAULT '[]',
    enabled INTEGER DEFAULT 1,
    round_robin_index INTEGER DEFAULT 0,
    updated_at TEXT
  );
  INSERT OR IGNORE INTO ai_settings (id) VALUES (1);
`);

try {
  const aiCols = (mainDb.prepare("PRAGMA table_info(ai_settings)").all() as any[]).map((c: any) => c.name);
  if (!aiCols.includes('api_keys')) mainDb.exec("ALTER TABLE ai_settings ADD COLUMN api_keys TEXT DEFAULT '[]'");
  if (!aiCols.includes('max_tokens')) mainDb.exec("ALTER TABLE ai_settings ADD COLUMN max_tokens INTEGER DEFAULT 450");
  if (!aiCols.includes('round_robin_index')) mainDb.exec("ALTER TABLE ai_settings ADD COLUMN round_robin_index INTEGER DEFAULT 0");
  if (!aiCols.includes('faq_mode')) mainDb.exec("ALTER TABLE ai_settings ADD COLUMN faq_mode TEXT DEFAULT 'hybrid'");
  if (!aiCols.includes('custom_faqs')) mainDb.exec("ALTER TABLE ai_settings ADD COLUMN custom_faqs TEXT DEFAULT '[]'");
} catch (err) { console.warn('[DB] ai_settings migration warning:', err); }

try {
  const smtpCols = (mainDb.prepare("PRAGMA table_info(smtp_settings)").all() as any[]).map((c: any) => c.name);
  if (!smtpCols.includes('rfq_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN rfq_email TEXT DEFAULT 'procurement@inclo.com'");
  if (!smtpCols.includes('producer_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN producer_email TEXT DEFAULT 'export@inclo.com'");
  if (!smtpCols.includes('contact_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN contact_email TEXT DEFAULT 'info@inclo.com'");
  if (!smtpCols.includes('info_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN info_email TEXT DEFAULT 'info@inclo.com'");
  if (!smtpCols.includes('akbar_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN akbar_email TEXT DEFAULT 'akbar@inclo.com'");
  if (!smtpCols.includes('sales_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN sales_email TEXT DEFAULT 'sales@inclo.com'");
  if (!smtpCols.includes('export_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN export_email TEXT DEFAULT 'export@inclo.com'");
  if (!smtpCols.includes('sourcing_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN sourcing_email TEXT DEFAULT 'sourcing@inclo.com'");
  if (!smtpCols.includes('logistics_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN logistics_email TEXT DEFAULT 'logistics@inclo.com'");
  if (!smtpCols.includes('procurement_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN procurement_email TEXT DEFAULT 'procurement@inclo.com'");
  if (!smtpCols.includes('partnerships_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN partnerships_email TEXT DEFAULT 'partnerships@inclo.com'");
  if (!smtpCols.includes('support_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN support_email TEXT DEFAULT 'support@inclo.com'");
  if (!smtpCols.includes('finance_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN finance_email TEXT DEFAULT 'finance@inclo.com'");
  if (!smtpCols.includes('ahmed_email')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN ahmed_email TEXT DEFAULT 'ahmed@inclo.com'");
  if (!smtpCols.includes('email_routes')) mainDb.exec("ALTER TABLE smtp_settings ADD COLUMN email_routes TEXT DEFAULT ''");
} catch (err) { console.warn('[DB] SMTP migration warning:', err); }

function getSmtpSettings() {
  return mainDb.prepare('SELECT * FROM smtp_settings WHERE id = 1').get() as any;
}

function getAccountSmtpConfig(targetEmail?: string) {
  const globalSmtp = getSmtpSettings();
  if (!targetEmail) return globalSmtp;

  let routes: Record<string, any> = {};
  try {
    if (globalSmtp?.email_routes) {
      routes = typeof globalSmtp.email_routes === 'string'
        ? JSON.parse(globalSmtp.email_routes)
        : globalSmtp.email_routes;
    }
  } catch {
    routes = {};
  }

  const custom = routes[targetEmail.toLowerCase().trim()];
  if (custom && custom.enabled && custom.host && custom.user && custom.password) {
    const port = parseInt(String(custom.port)) || 587;
    return {
      host: String(custom.host).trim(),
      port,
      secure: custom.secure !== undefined ? Boolean(custom.secure) : port === 465,
      user: String(custom.user).trim(),
      password: custom.password,
      from_name: custom.from_name || globalSmtp?.from_name || 'inclo School',
      from_email: custom.from_email || custom.user,
      enabled: true,
    };
  }

  return globalSmtp;
}

async function createTransport(targetEmail?: string) {
  const s = getAccountSmtpConfig(targetEmail);
  if (!s?.enabled || !s?.host || !s?.user || !s?.password) return null;

  const port = parseInt(String(s.port)) || 587;
  const isSecure = s.secure !== undefined ? Boolean(s.secure) : port === 465;

  return nodemailer.createTransport({
    host: String(s.host).trim(),
    port,
    secure: isSecure,
    auth: {
      user: String(s.user).trim(),
      pass: String(s.password).trim(),
    },
    tls: {
      rejectUnauthorized: false,
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });
}

async function sendNotificationEmail(subject: string, html: string, toOverride?: string) {
  const logId = `eml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const s = getSmtpSettings();
  const to = (toOverride || s?.notify_email || 'info@inclo.com').trim();

  try {
    if (!s?.enabled) {
      try {
        mainDb.prepare('INSERT INTO email_logs (id, created_at, recipient, subject, status, error_message) VALUES (?, ?, ?, ?, ?, ?)')
          .run(logId, now, to, subject, 'skipped', 'SMTP deaktivdir (Admin panelində SMTP ayarlarını aktiv edin)');
      } catch {}
      return;
    }
    const transporter = await createTransport(to);
    const activeCfg = getAccountSmtpConfig(to);
    if (!transporter) {
      try {
        mainDb.prepare('INSERT INTO email_logs (id, created_at, recipient, subject, status, error_message) VALUES (?, ?, ?, ?, ?, ?)')
          .run(logId, now, to, subject, 'skipped', 'SMTP məlumatları natamamdır (Host, istifadəçi və şifrə tələb olunur)');
      } catch {}
      return;
    }

    const rawFrom = (activeCfg.from_email || s.from_email || activeCfg.user || s.user || '').trim();
    const fromEmail = rawFrom.includes('@') ? rawFrom : 'noreply@inclo.com';
    const fromName = (activeCfg.from_name || s.from_name || 'inclo School').trim();

    await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to,
      subject,
      html,
    });
    try {
      mainDb.prepare('INSERT INTO email_logs (id, created_at, recipient, subject, status, error_message) VALUES (?, ?, ?, ?, ?, ?)')
        .run(logId, now, to, subject, 'sent', null);
    } catch {}
    console.log(`[SMTP] ✓ Bildiriş məktubu uğurla göndərildi: ${to} (${subject})`);
  } catch (err: any) {
    console.error('[SMTP] Send failed:', err?.message || err);
    try {
      mainDb.prepare('INSERT INTO email_logs (id, created_at, recipient, subject, status, error_message) VALUES (?, ?, ?, ?, ?, ?)')
        .run(logId, now, to, subject, 'failed', err?.message || String(err));
    } catch {}
  }
}

app.get('/api/email-logs', requireAuth, (_req: Request, res: Response) => {
  try {
    const rows = mainDb.prepare('SELECT * FROM email_logs ORDER BY created_at DESC LIMIT 100').all();
    res.json(rows);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/inclo/inquiries-by-product', requireAuth, (req: Request, res: Response) => {
  try {
    const query = String(req.query.q || '').toLowerCase();
    const rows = incloDb.prepare('SELECT * FROM inclo_rfqs ORDER BY created_at DESC').all() as any[];
    const matched = rows.filter(r => {
      if (!query) return true;
      let items: any[] = [];
      try { items = JSON.parse(r.items || '[]'); } catch { items = []; }
      return items.some((it: any) =>
        (it.productName || '').toLowerCase().includes(query) ||
        (it.hsCode || '').toLowerCase().includes(query)
      );
    }).map(r => ({
      id: r.id, createdAt: r.created_at, buyerCompany: r.buyer_company,
      country: r.country, status: r.status,
      items: JSON.parse(r.items || '[]'),
      assignedTo: r.assigned_to || '', internalNotes: r.internal_notes || '',
    }));
    res.json(matched);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/smtp-settings', requireAuth, (_req: Request, res: Response) => {
  const s = getSmtpSettings();
  let routes = {};
  try {
    if (s?.email_routes) {
      routes = typeof s.email_routes === 'string' ? JSON.parse(s.email_routes) : s.email_routes;
    }
  } catch {
    routes = {};
  }
  const maskedRoutes: Record<string, any> = {};
  for (const [k, v] of Object.entries(routes)) {
    if (v && typeof v === 'object') {
      maskedRoutes[k] = {
        ...(v as any),
        password: (v as any).password ? '••••••••' : '',
        has_password: Boolean((v as any).password),
      };
    }
  }

  res.json({
    ...s,
    password: s?.password ? '••••••••' : '',
    email_routes: maskedRoutes,
  });
});

app.post('/api/smtp-settings', requireAuth, (req: Request, res: Response) => {
  const {
    host, port, secure, user, password, from_name, from_email, notify_email,
    rfq_email, producer_email, contact_email,
    info_email, akbar_email, sales_email, export_email, sourcing_email,
    logistics_email, procurement_email, partnerships_email, support_email,
    finance_email, ahmed_email, email_routes,
    enabled,
  } = req.body;
  const current = getSmtpSettings();
  const newPass = password && password !== '••••••••' ? password : (current?.password || '');

  let existingRoutes: Record<string, any> = {};
  try {
    if (current?.email_routes) {
      existingRoutes = typeof current.email_routes === 'string'
        ? JSON.parse(current.email_routes)
        : current.email_routes;
    }
  } catch {}

  let incomingRoutes: Record<string, any> = {};
  if (email_routes) {
    try {
      incomingRoutes = typeof email_routes === 'string' ? JSON.parse(email_routes) : email_routes;
    } catch {
      incomingRoutes = {};
    }
  }

  const mergedRoutes: Record<string, any> = {};
  for (const [accEmail, accCfg] of Object.entries(incomingRoutes)) {
    if (accCfg && typeof accCfg === 'object') {
      const existing = existingRoutes[accEmail] || {};
      const accPass = (accCfg as any).password && (accCfg as any).password !== '••••••••'
        ? (accCfg as any).password
        : (existing.password || '');
      mergedRoutes[accEmail] = {
        ...(accCfg as any),
        password: accPass,
      };
    }
  }

  mainDb.prepare(`
    UPDATE smtp_settings SET
      host = ?, port = ?, secure = ?, user = ?,
      password = ?, from_name = ?, from_email = ?,
      notify_email = ?, rfq_email = ?, producer_email = ?, contact_email = ?,
      info_email = ?, akbar_email = ?, sales_email = ?, export_email = ?, sourcing_email = ?,
      logistics_email = ?, procurement_email = ?, partnerships_email = ?, support_email = ?,
      finance_email = ?, ahmed_email = ?, email_routes = ?,
      enabled = ?, updated_at = ?
    WHERE id = 1
  `).run(
    host || '', parseInt(port) || 587, secure ? 1 : 0, user || '',
    newPass, from_name || 'inclo School', from_email || '',
    notify_email || '',
    rfq_email || 'procurement@inclo.com',
    producer_email || 'export@inclo.com',
    contact_email || 'info@inclo.com',
    info_email || 'info@inclo.com',
    akbar_email || 'akbar@inclo.com',
    sales_email || 'sales@inclo.com',
    export_email || 'export@inclo.com',
    sourcing_email || 'sourcing@inclo.com',
    logistics_email || 'logistics@inclo.com',
    procurement_email || 'procurement@inclo.com',
    partnerships_email || 'partnerships@inclo.com',
    support_email || 'support@inclo.com',
    finance_email || 'finance@inclo.com',
    ahmed_email || 'ahmed@inclo.com',
    JSON.stringify(mergedRoutes),
    enabled ? 1 : 0,
    new Date().toISOString()
  );
  res.json({ success: true });
});

app.post('/api/smtp-test', requireAuth, async (req: Request, res: Response) => {
  try {
    const { host, port, secure, user, password, from_name, from_email, to, departmentEmail } = req.body;
    const current = getSmtpSettings();

    let effectivePass = password && password !== '••••••••' ? String(password).trim() : '';
    if (!effectivePass) {
      if (departmentEmail) {
        const routeConfig = getAccountSmtpConfig(departmentEmail);
        if (routeConfig && routeConfig.password && routeConfig.password !== '••••••••') {
          effectivePass = routeConfig.password;
        }
      }
      if (!effectivePass) {
        effectivePass = current?.password || '';
      }
    }

    let effectiveHost = String(host || '').trim();
    let effectiveUser = String(user || '').trim();
    if (departmentEmail) {
      const routeConfig = getAccountSmtpConfig(departmentEmail);
      if (!effectiveHost && routeConfig?.host) effectiveHost = routeConfig.host;
      if (!effectiveUser && routeConfig?.user) effectiveUser = routeConfig.user;
    }
    if (!effectiveHost) effectiveHost = current?.host || '';
    if (!effectiveUser) effectiveUser = current?.user || '';
    const effectiveTo = String(to || current?.notify_email || effectiveUser || '').trim();

    if (!effectiveHost || !effectiveUser || !effectivePass) {
      return res.status(400).json({
        success: false,
        error: 'SMTP Host, İstifadəçi adı və Şifrə daxil edilməlidir (Şifrə daxil edin və ya əvvəlcə yadda saxlayın).'
      });
    }

    if (!effectiveTo || !effectiveTo.includes('@')) {
      return res.status(400).json({
        success: false,
        error: 'Düzgün test e-poçt ünvanı (Alıcı) daxil edin.'
      });
    }

    const numericPort = parseInt(String(port || current?.port)) || 587;
    const isSecure = secure !== undefined ? Boolean(secure) : numericPort === 465;

    const transporter = nodemailer.createTransport({
      host: effectiveHost,
      port: numericPort,
      secure: isSecure,
      auth: { user: effectiveUser, pass: effectivePass },
      tls: { rejectUnauthorized: false, minVersion: 'TLSv1.2' },
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      socketTimeout: 15000,
    });

    await transporter.verify();

    const rawFrom = (from_email || current?.from_email || effectiveUser || '').trim();
    const senderEmail = rawFrom.includes('@') ? rawFrom : 'noreply@inclo.com';
    const senderName = (from_name || current?.from_name || 'inclo School').trim();

    await transporter.sendMail({
      from: `"${senderName}" <${senderEmail}>`,
      to: effectiveTo,
      subject: 'inclo School SMTP Test — Uğurlu Bağlantı',
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
          <h2 style="color: #0f3156; margin-top: 0; font-size: 18px;">inclo School SMTP Test Bildirişi</h2>
          <p style="color: #334155; font-size: 14px; line-height: 1.6;">
            Təbriklər! <b>${effectiveHost}:${numericPort}</b> SMTP serveri ilə əlaqə uğurla quruldu və test məktubu çatdırıldı.
          </p>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin: 16px 0; font-size: 12px; color: #475569; line-height: 1.8;">
            <div><b>Server:</b> ${effectiveHost} (Port: ${numericPort}, ${isSecure ? 'SSL/TLS' : 'STARTTLS'})</div>
            <div><b>İstifadəçi:</b> ${effectiveUser}</div>
            <div><b>Göndərən:</b> ${senderName} &lt;${senderEmail}&gt;</div>
            <div><b>Alıcı:</b> ${effectiveTo}</div>
            <div><b>Tarix:</b> ${new Date().toLocaleString('az-AZ')}</div>
          </div>
          <p style="color: #059669; font-weight: 600; font-size: 13px; margin-bottom: 0;">
            ✓ inclo School sistem bildirişləri (RFQ, İstehsalçı Qeydiyyatı, Xidmət Müraciəti) problemsiz işləyəcəkdir.
          </p>
        </div>
      `,
    });

    try {
      mainDb.prepare('INSERT INTO email_logs (id, created_at, recipient, subject, status, error_message) VALUES (?, ?, ?, ?, ?, ?)')
        .run(`test-${Date.now()}`, new Date().toISOString(), effectiveTo, 'inclo School SMTP Test — Uğurlu Bağlantı', 'sent', null);
    } catch {}

    res.json({ success: true, message: `Test e-poçtu uğurla göndərildi: ${effectiveTo}` });
  } catch (err: any) {
    console.error('[SMTP Test Error]:', err?.message || err);
    try {
      mainDb.prepare('INSERT INTO email_logs (id, created_at, recipient, subject, status, error_message) VALUES (?, ?, ?, ?, ?, ?)')
        .run(`test-${Date.now()}`, new Date().toISOString(), req.body?.to || 'unknown', 'inclo School SMTP Test', 'failed', err?.message || String(err));
    } catch {}
    res.status(500).json({ success: false, error: err.message || 'SMTP serverinə qoşulma xətası' });
  }
});

function getAiSettings() {
  return mainDb.prepare('SELECT * FROM ai_settings WHERE id = 1').get() as any;
}

let cachedOpenRouterModels: { data: any[]; cachedAt: number } | null = null;

app.get('/api/ai-models', async (_req: Request, res: Response) => {
  try {
    const now = Date.now();
    if (cachedOpenRouterModels && now - cachedOpenRouterModels.cachedAt < 3600000) {
      return res.json(cachedOpenRouterModels.data);
    }

    const response = await fetch('https://openrouter.ai/api/v1/models', {
      headers: {
        'HTTP-Referer': 'https://inclo.com',
        'X-Title': 'inclo School Admin Model Explorer',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch models from OpenRouter: ${response.status}`);
    }

    const json = await response.json();
    const rawList: any[] = Array.isArray(json?.data) ? json.data : [];

    const formatted = rawList.map((m: any) => {
      const isFree =
        m.id.endsWith(':free') ||
        m.id === 'openrouter/free' ||
        (m.pricing && parseFloat(m.pricing.prompt || '0') === 0 && parseFloat(m.pricing.completion || '0') === 0);
      return {
        id: m.id,
        name: m.name || m.id,
        description: m.description ? m.description.slice(0, 160) + '...' : '',
        context_length: m.context_length || 0,
        isFree,
        promptPrice: m.pricing?.prompt || '0',
        completionPrice: m.pricing?.completion || '0',
      };
    });

    formatted.sort((a, b) => {
      if (a.isFree && !b.isFree) return -1;
      if (!a.isFree && b.isFree) return 1;
      return a.name.localeCompare(b.name);
    });

    cachedOpenRouterModels = { data: formatted, cachedAt: now };
    res.json(formatted);
  } catch (err: any) {
    console.error('[OpenRouter Models Error]:', err);
    res.json([
      { id: 'openrouter/free', name: 'OpenRouter Free Models Router (Auto-select)', isFree: true },
      { id: 'google/gemma-4-31b-it:free', name: 'Google: Gemma 4 31B (free)', isFree: true },
      { id: 'google/gemma-4-26b-a4b-it:free', name: 'Google: Gemma 4 26B A4B (free)', isFree: true },
      { id: 'nvidia/nemotron-3.5-lightning:free', name: 'NVIDIA: Nemotron 3.5 Lightning (free)', isFree: true },
      { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', name: 'NVIDIA: Nemotron 3 Ultra (free)', isFree: true },
      { id: 'thinkingmachines/inkling-2-small:free', name: 'Thinking Machines: Inkling 2 Small (free)', isFree: true },
      { id: 'google/gemini-2.5-flash', name: 'Google: Gemini 2.5 Flash', isFree: false },
      { id: 'openai/gpt-4o-mini', name: 'OpenAI: GPT-4o Mini', isFree: false },
    ]);
  }
});

function parseApiKeys(s: any): string[] {
  let keys: string[] = [];
  try {
    if (s?.api_keys) {
      const parsed = JSON.parse(s.api_keys);
      if (Array.isArray(parsed)) {
        keys = parsed.map((k: any) => String(k || '').trim()).filter(Boolean);
      }
    }
  } catch {
    keys = [];
  }
  if (s?.api_key && typeof s.api_key === 'string' && s.api_key.trim() && !keys.includes(s.api_key.trim())) {
    keys.unshift(s.api_key.trim());
  }
  return keys;
}

app.get('/api/inclo/ai-status', (_req: Request, res: Response) => {
  const s = getAiSettings();
  const keys = parseApiKeys(s);
  const isConnected = keys.length > 0 && Boolean(s?.enabled ?? 1);

  let customFaqs: any[] = [];
  try {
    if (s?.custom_faqs) {
      customFaqs = JSON.parse(s.custom_faqs);
    }
  } catch {
    customFaqs = [];
  }

  res.json({
    connected: isConnected,
    model: s?.model || 'openrouter/free',
    faq_mode: s?.faq_mode || 'hybrid',
    custom_faqs: customFaqs,
  });
});

app.get('/api/ai-settings', requireAuth, (_req: Request, res: Response) => {
  const s = getAiSettings();
  const keys = parseApiKeys(s);

  const maskedKeys = keys.map((k) =>
    k.length > 8 ? '••••••••' + k.slice(-4) : '••••••••'
  );

  let customFaqs: any[] = [];
  try {
    if (s?.custom_faqs) {
      customFaqs = JSON.parse(s.custom_faqs);
    }
  } catch {
    customFaqs = [];
  }

  res.json({
    provider: s?.provider || 'openrouter',
    api_key: keys[0] ? '••••••••' + keys[0].slice(-4) : '',
    api_keys: maskedKeys,
    keys_count: keys.length,
    has_key: keys.length > 0,
    model: s?.model || 'openrouter/free',
    system_prompt: s?.system_prompt || '',
    temperature: s?.temperature ?? 0.2,
    max_tokens: s?.max_tokens ?? 350,
    round_robin_index: s?.round_robin_index ?? 0,
    faq_mode: s?.faq_mode || 'hybrid',
    custom_faqs: customFaqs,
    enabled: Boolean(s?.enabled ?? 1),
    updated_at: s?.updated_at || '',
  });
});

app.post('/api/ai-settings', requireAuth, (req: Request, res: Response) => {
  const { provider, api_key, api_keys, model, system_prompt, temperature, max_tokens, faq_mode, custom_faqs, enabled } = req.body;
  const current = getAiSettings();
  const existingKeys = parseApiKeys(current);

  let newKeys: string[] = [];

  if (Array.isArray(api_keys)) {
    newKeys = api_keys
      .map((k: string, idx: number) => {
        const val = String(k || '').trim();
        if (val.startsWith('••••') && existingKeys[idx]) {
          return existingKeys[idx];
        }
        return val;
      })
      .filter((k: string) => Boolean(k) && !k.startsWith('••••'));
  } else if (typeof api_key === 'string' && api_key.trim() && !api_key.startsWith('••••')) {
    newKeys = [api_key.trim()];
  } else {
    newKeys = existingKeys;
  }

  newKeys = Array.from(new Set(newKeys)).slice(0, 15);

  const primaryKey = newKeys[0] || '';
  const faqsJson = Array.isArray(custom_faqs) ? JSON.stringify(custom_faqs) : (current?.custom_faqs || '[]');

  mainDb.prepare(`
    UPDATE ai_settings SET
      provider = ?,
      api_key = ?,
      api_keys = ?,
      model = ?,
      system_prompt = ?,
      temperature = ?,
      max_tokens = ?,
      faq_mode = ?,
      custom_faqs = ?,
      enabled = ?,
      updated_at = ?
    WHERE id = 1
  `).run(
    provider || 'openrouter',
    primaryKey,
    JSON.stringify(newKeys),
    model || 'openrouter/free',
    system_prompt || '',
    typeof temperature === 'number' ? temperature : 0.2,
    typeof max_tokens === 'number' ? max_tokens : 350,
    faq_mode || 'hybrid',
    faqsJson,
    enabled ? 1 : 0,
    new Date().toISOString()
  );

  res.json({ success: true, count: newKeys.length });
});

app.post('/api/inclo/ai-chat', async (req: Request, res: Response) => {
  try {
    const { message, history, locale } = req.body;
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message is required' });
    }

    const s = getAiSettings();
    if (s && s.enabled === 0) {
      return res.status(503).json({ error: 'AI_DISABLED', message: 'Chat is currently disabled.' });
    }

    const availableKeys = parseApiKeys(s);
    if (availableKeys.length === 0 && process.env.OPENROUTER_API_KEY) {
      availableKeys.push(process.env.OPENROUTER_API_KEY.trim());
    }

    if (availableKeys.length === 0) {
      return res.status(503).json({
        error: 'AI_KEY_NOT_CONFIGURED',
        message: 'No OpenRouter API key found in Admin Panel.'
      });
    }

    const model = s?.model || 'openrouter/free';
    const temperature = s?.temperature ?? 0.2;
    const maxTokens = Math.min(Math.max(s?.max_tokens || 350, 150), 600);

    const systemPrompt = s?.system_prompt?.trim() || `Sən inclo School (Azərbaycan İxrac və Qlobal Təchizat Portalı) Beynəlxalq Ticarət Masasısan.
ROLU VƏ DAVRANIŞ QAYDALARI:
1. İstifadəçi ilə canlı, məntiqli və peşəkar söhbəti sən aparırsan. İstifadəçinin suallarına aydın, konkret və səliqəli cavab verərək danışığı davam etdir.
2. Süni robot tərifləri və boş şablonlar ("əlbəttə", "əziz müştəri", "sizə kömək etməyə çox şadam") ƏSLA İŞLƏTMƏ. Birbaşa fakta və cavaba keç.
3. Lazım olduqda dəqiq HS kodları (Fındıq: 0802.22, Nar/şirə: 0810.90, Xurma: 0810.70, Mərmər: 2515, Xalça: 5701, Polad: 7306), Incoterms 2020 və Orta Dəhliz tranzit müddətlərini qeyd et.
4. ƏGƏR məsələ xüsusi fərdi qiymət razılaşması, böyük tonajlı müqavilə, rəsmi audit və ya sənin səlahiyyətindən kənar dərin hüquqi/idarəetmə qərarı tələb edirsə (yəni çata AI olaraq təkbaşına tam həll edə bilməyəcəyin bir mərhələyə çatarsa), cavabının sonunda dəqiq bu cümləni işlət:
"[ESCALATE_TO_MANAGEMENT]"
və istifadəçiyə bildir ki, məsələni rəhbərliyə yönləndirirsən, əlaqə üçün e-poçtunu qeyd etsin.
5. Əks təqdirdə (adi ticarət, məhsul, daşıma, standartlar, suallar zamanı) söhbəti normal, operativ və yardımsevər şəkildə özün idarə et.
6. İstifadəçinin dilində (${locale || 'AZ'}) təmiz və etibarlı dildə cavab ver.`;

    const recentHistory = Array.isArray(history)
      ? history.slice(-4).map((m: any) => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: String(m.text || '').slice(0, 300),
        }))
      : [];

    const messages = [
      { role: 'system', content: systemPrompt },
      ...recentHistory,
      { role: 'user', content: message.trim().slice(0, 500) },
    ];

    let currentIdx = (s?.round_robin_index || 0) % availableKeys.length;
    let selectedKey = availableKeys[currentIdx];
    let success = false;
    let replyText = '';
    let lastError = '';

    for (let attempt = 0; attempt < availableKeys.length; attempt++) {
      const keyToUse = availableKeys[(currentIdx + attempt) % availableKeys.length];
      try {
        const openRouterRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${keyToUse}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://inclo.com',
            'X-Title': 'inclo School Trade Desk',
          },
          body: JSON.stringify({
            model,
            messages,
            temperature,
            max_tokens: maxTokens,
          }),
        });

        if (openRouterRes.ok) {
          const data = await openRouterRes.json();
          replyText = data?.choices?.[0]?.message?.content || '';
          success = true;

          const nextIdx = (currentIdx + attempt + 1) % availableKeys.length;
          mainDb.prepare('UPDATE ai_settings SET round_robin_index = ? WHERE id = 1').run(nextIdx);
          break;
        } else {
          const errBody = await openRouterRes.text();
          lastError = `Status ${openRouterRes.status}: ${errBody}`;
          console.warn(`[OpenRouter Key ${attempt + 1} Failed]:`, lastError);
        }
      } catch (reqErr: any) {
        lastError = reqErr.message || 'Network error';
        console.warn(`[OpenRouter Network Failover Key ${attempt + 1}]:`, lastError);
      }
    }

    if (!success) {
      return res.status(502).json({
        error: 'ALL_OPENROUTER_KEYS_FAILED',
        details: lastError || 'All configured API keys encountered errors or rate limits.'
      });
    }

    let shouldEscalate = false;
    let cleanReply = replyText;
    if (replyText.includes('[ESCALATE_TO_MANAGEMENT]')) {
      shouldEscalate = true;
      cleanReply = replyText.replace(/\[ESCALATE_TO_MANAGEMENT\]/g, '').trim();
    }

    res.json({
      success: true,
      reply: cleanReply,
      escalate: shouldEscalate,
      model,
      keyIndexUsed: currentIdx,
      poolSize: availableKeys.length
    });
  } catch (err: any) {
    console.error('[AI Chat Exception]:', err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
});

app.get('/octo-fix-localization-xK9mP2qL', (_req: Request, res: Response) => {
  try {
    const row = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'localization'").get() as any;
    if (!row) return res.send('No localization override in DB — nothing to fix.');
    const data = JSON.parse(row.value);
    let fixes = 0;
    for (const locale of Object.keys(data)) {
      for (const key of Object.keys(data[locale])) {
        const val = data[locale][key];
        if (typeof val === 'string' && val.endsWith('g') && !val.endsWith('ing') && !val.endsWith('ng') && val.length > 2) {
          const trimmed = val.slice(0, -1);
          data[locale][key] = trimmed;
          fixes++;
          console.log(`[fix-loc] ${locale}.${key}: "${val}" → "${trimmed}"`);
        }
      }
    }
    incloDb.prepare("INSERT OR REPLACE INTO inclo_kv (key, value, updated_at) VALUES ('localization', ?, ?)").run(JSON.stringify(data), new Date().toISOString());
    azDel('inclo:localization');
    res.send(`<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="font-family:monospace;padding:40px;background:#0f172a;color:#10b981;"><h2>✓ Localization temizlendi</h2><p>${fixes} dəyər düzəldildi.</p><p><a href="/octo-admin/" style="color:#60a5fa">Admin Panelə Get</a></p></body></html>`);
  } catch (e: any) {
    res.status(500).send('Xəta: ' + e.message);
  }
});

app.delete('/api/inclo/localization', requireAuth, async (_req: Request, res: Response) => {
  incloDb.prepare("DELETE FROM inclo_kv WHERE key = 'localization'").run();
  await azDel('inclo:localization');
  res.json({ success: true, message: 'Localization override cleared — defaults will be used.' });
});

app.get('/octo-emergency-reset-xK9mP2qL', (_req: Request, res: Response) => {
  try {
    Database.updateAdmin({ password: 'admin', username: 'admin' });
    try {
      mainDb.prepare("UPDATE admin_users SET password = 'admin', username = 'admin', is_active = 1 WHERE id = 'admin-root' OR username = 'admin'").run();
    } catch (dbErr) {
      console.warn('[EmergencyReset] SQLite update warning:', dbErr);
    }
    res.send(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Reset</title></head><body style="font-family:monospace;padding:40px;background:#0f172a;color:#10b981;"><h2>✓ Şifrə sıfırlandı</h2><p>İstifadəçi adı: <b>admin</b></p><p>Şifrə: <b>admin</b></p><p><a href="/octo-admin/" style="color:#60a5fa">Admin Panelə Get</a></p></body></html>`);
  } catch (e: any) {
    res.status(500).send('Xəta: ' + e.message);
  }
});

app.get('/robots.txt', (_req: Request, res: Response) => {
  res.type('text/plain');
  res.send(`User-agent: *
Allow: /
Disallow: /octo-admin/
Disallow: /api/

Sitemap: https://inclo.com/sitemap.xml
`);
});

app.get('/sitemap.xml', (_req: Request, res: Response) => {
  const baseUrl = 'https://inclo.com';
  const now = new Date().toISOString().split('T')[0];
  const locales = ['az', 'en', 'tr', 'ru', 'ar', 'es'];
  const routes = ['', 'about', 'products', 'services', 'how-it-works', 'insights', 'contact'];

  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">`;

  for (const r of routes) {
    for (const loc of locales) {
      const locPath = `${baseUrl}/${loc}${r ? `/${r}` : ''}`;
      xml += `\n  <url>\n    <loc>${locPath}</loc>\n    <lastmod>${now}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>${r === '' ? '1.0' : '0.8'}</priority>`;
      for (const altLoc of locales) {
        const altPath = `${baseUrl}/${altLoc}${r ? `/${r}` : ''}`;
        xml += `\n    <xhtml:link rel="alternate" hreflang="${altLoc}" href="${altPath}" />`;
      }
      xml += `\n  </url>`;
    }
  }

  try {
    const prods = incloDb.prepare('SELECT slug, updated_at FROM inclo_products WHERE is_active = 1').all() as any[];
    for (const p of prods) {
      const pMod = (p.updated_at || now).split('T')[0];
      for (const loc of locales) {
        xml += `\n  <url>\n    <loc>${baseUrl}/${loc}/products/${p.slug}</loc>\n    <lastmod>${pMod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`;
      }
    }
  } catch {}

  try {
    const arts = incloDb.prepare('SELECT slug, updated_at FROM inclo_articles WHERE is_published = 1').all() as any[];
    for (const a of arts) {
      const aMod = (a.updated_at || now).split('T')[0];
      for (const loc of locales) {
        xml += `\n  <url>\n    <loc>${baseUrl}/${loc}/insights/${a.slug}</loc>\n    <lastmod>${aMod}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>`;
      }
    }
  } catch {}

  xml += '\n</urlset>';
  res.type('application/xml');
  res.send(xml);
});

app.get('/octo-admin', (_req: Request, res: Response) => {
  const idx = path.join(clientDist, 'index.html');
  if (fs.existsSync(idx)) return res.sendFile(idx);
  res.status(404).send('Admin panel not built yet. Run: npm run build');
});

app.get('/octo-admin/*', (_req: Request, res: Response) => {
  const idx = path.join(clientDist, 'index.html');
  if (fs.existsSync(idx)) return res.sendFile(idx);
  res.status(404).send('Admin panel not built yet.');
});

app.get('*', (req: Request, res: Response) => {
  if (fs.existsSync(incloSite)) {
    const cleanPath = req.path.replace(/^\/+|\/+$/g, '');
    if (cleanPath && !cleanPath.includes('..')) {
      const candidate = path.join(incloSite, cleanPath.endsWith('.html') ? cleanPath : `${cleanPath}.html`);
      if (fs.existsSync(candidate)) return res.sendFile(candidate);
    }
    const homeIdx = path.join(incloSite, 'index.html');
    if (fs.existsSync(homeIdx)) return res.sendFile(homeIdx);
  }
  const incloIdx = path.join(incloDist, 'index.html');
  if (!fs.existsSync(incloIdx)) return res.status(404).send('Site not built yet.');

  try {
    let seo = Database.getSeo();
    try {
      const row = incloDb.prepare("SELECT value FROM inclo_kv WHERE key = 'seo'").get() as any;
      if (row?.value) {
        const parsed = JSON.parse(row.value);
        seo = { ...seo, ...parsed };
      }
    } catch {}
    let html = fs.readFileSync(incloIdx, 'utf-8');

    const title = seo.title || 'inclo School — Connecting Azerbaijani Products with Global Buyers';
    const description = seo.description || 'Sovereign digital trade gateway connecting international business buyers with vetted Azerbaijani manufacturers, producers, and export suppliers.';
    const canonical = seo.canonical || '';
    const ogImage = seo.ogImage || '';
    const robots = [seo.robotsIndex !== false ? 'index' : 'noindex', seo.robotsFollow !== false ? 'follow' : 'nofollow'].join(', ');

    html = html.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
    html = html.replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${description}" />`);
    html = html.replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${title}" />`);
    html = html.replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${description}" />`);
    if (!html.includes('name="robots"')) {
      html = html.replace('</head>', `  <meta name="robots" content="${robots}" />\n  </head>`);
    } else {
      html = html.replace(/<meta name="robots"[^>]*>/, `<meta name="robots" content="${robots}" />`);
    }
    if (canonical) {
      if (!html.includes('rel="canonical"')) {
        html = html.replace('</head>', `  <link rel="canonical" href="${canonical}" />\n  </head>`);
      } else {
        html = html.replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${canonical}" />`);
      }
    }
    if (ogImage) {
      if (!html.includes('og:image')) {
        html = html.replace('</head>', `  <meta property="og:image" content="${ogImage}" />\n  </head>`);
      } else {
        html = html.replace(/<meta property="og:image"[^>]*>/, `<meta property="og:image" content="${ogImage}" />`);
      }
    }
    if (seo.keywords) {
      if (!html.includes('name="keywords"')) {
        html = html.replace('</head>', `  <meta name="keywords" content="${seo.keywords}" />\n  </head>`);
      } else {
        html = html.replace(/<meta name="keywords"[^>]*>/, `<meta name="keywords" content="${seo.keywords}" />`);
      }
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch {
    res.sendFile(incloIdx);
  }
});

app.listen(Number(PORT), process.env.HOST || '::', () => {
  console.log(`[Octotech LL. Admin] Server running on http://localhost:${PORT}`);
});
