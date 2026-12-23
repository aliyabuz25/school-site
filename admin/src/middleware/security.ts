import type { Express, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import xss from 'xss';

interface BruteForceEntry {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
}

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

const SQLI_PATTERNS: RegExp[] = [
  /(\bUNION\b\s+\bSELECT\b)/i,
  /(\bSELECT\b.+\bFROM\b.+\bWHERE\b)/i,
  /(;\s*(DROP|DELETE|ALTER|TRUNCATE|INSERT|UPDATE)\s+)/i,
  /(\b(SLEEP|BENCHMARK|WAITFOR\s+DELAY)\s*\()/i,
  /(['"]\s*OR\s+['"]?\d+['"]?\s*=\s*['"]?\d+)/i,
];

const XSS_SKIP_KEYS = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'token',
  'jwt',
  'contentHtml',
  'html',
  'bodyHtml',
]);

const loginAttempts = new Map<string, BruteForceEntry>();

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of loginAttempts.entries()) {
    if (entry.lockedUntil < now && now - entry.firstAttemptAt > LOGIN_WINDOW_MS) {
      loginAttempts.delete(key);
    }
  }
}, 10 * 60 * 1000).unref?.();

export function getClientIp(req: Request): string {
  return (
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    'unknown'
  );
}

export function sanitizeValue(val: unknown, key = ''): unknown {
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
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = sanitizeValue(v, k);
    }
    return out;
  }
  return val;
}

export function hasSqlInjection(val: unknown, depth = 0): boolean {
  if (depth > 6 || val == null) return false;
  if (typeof val === 'string') return SQLI_PATTERNS.some((re) => re.test(val));
  if (Array.isArray(val)) return val.some((item) => hasSqlInjection(item, depth + 1));
  if (typeof val === 'object') {
    return Object.entries(val).some(
      ([k, v]) => !XSS_SKIP_KEYS.has(k) && hasSqlInjection(v, depth + 1)
    );
  }
  return false;
}

export function applySecurityMiddleware(
  app: Express,
  options?: { richTextPaths?: string[]; onBlock?: (ip: string, path: string, reason: string) => void }
): void {
  const richTextPaths = options?.richTextPaths ?? [
    '/api/site/content',
    '/api/site/strings',
    '/api/site/articles',
    '/api/articles',
    '/api/backup',
  ];

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const isAuthRichTextWrite =
      Boolean(req.headers.authorization) &&
      richTextPaths.some((prefix) => req.path.startsWith(prefix));

    if (!isAuthRichTextWrite) {
      if (hasSqlInjection(req.query) || hasSqlInjection(req.body)) {
        const ip = getClientIp(req);
        options?.onBlock?.(ip, req.path, 'SQLi blocked');
        return res.status(400).json({ success: false, error: 'Invalid request' });
      }
      if (req.body && typeof req.body === 'object') {
        req.body = sanitizeValue(req.body);
      }
    }
    next();
  });
}

export function getLockoutRemainingSec(ip: string, userKey: string): number {
  const now = Date.now();
  for (const key of [`ip:${ip}`, `pair:${ip}:${userKey}`]) {
    const entry = loginAttempts.get(key);
    if (entry && entry.lockedUntil > now) {
      return Math.ceil((entry.lockedUntil - now) / 1000);
    }
  }
  return 0;
}

export function recordFailedLogin(ip: string, userKey: string): { attempts: number; locked: boolean } {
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

export function clearFailedLogins(ip: string, userKey: string): void {
  loginAttempts.delete(`ip:${ip}`);
  loginAttempts.delete(`pair:${ip}:${userKey}`);
}
