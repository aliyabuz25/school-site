import crypto from 'node:crypto';
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import type BetterSqlite3 from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { registerBackup } from './panel-backup.js';

const SESSION_HOURS = 12;
const MIN_PASSWORD = 8;
const KEEP_VERSIONS = 40;
const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const weak = (p: string) => p.length < MIN_PASSWORD || /^(admin|password|12345678)/i.test(p);

export interface Session { id: string; user_id: string; must_change: number }

export function createPanel(db: BetterSqlite3.Database, users: BetterSqlite3.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS inclo_panel_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS inclo_cms_history (id INTEGER PRIMARY KEY AUTOINCREMENT, value TEXT NOT NULL, saved_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS inclo_mail_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL, error TEXT);
    CREATE TABLE IF NOT EXISTS inclo_panel_temporary (user_id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS inclo_panel_setup (id INTEGER PRIMARY KEY CHECK (id = 1), done_at TEXT NOT NULL);
  `);

  const OWNER = 'admin-root';
  const closeSetup = () => db.prepare('INSERT OR IGNORE INTO inclo_panel_setup VALUES (1, ?)').run(new Date().toISOString());
  const untouched = new Map<string, boolean>();
  const setupOpen = () => {
    if (db.prepare('SELECT 1 FROM inclo_panel_setup').get()) return false;
    const open = (users.prepare('SELECT id, password FROM admin_users').all() as { id: string; password: string }[]).every(({ id, password }) => {
      if (id !== OWNER) return false;
      if (!untouched.has(password)) untouched.set(password, password === 'admin' || (password.startsWith('$2') && bcrypt.compareSync('admin', password)));
      return untouched.get(password);
    });
    if (!open) closeSetup();
    return open;
  };
  const isTemporary = (id: string) => Boolean(db.prepare('SELECT 1 FROM inclo_panel_temporary WHERE user_id = ?').get(id));
  const startSession = (userId: string, mustChange: boolean) => {
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM inclo_panel_sessions WHERE expires_at < ?').run(Date.now());
    db.prepare('INSERT INTO inclo_panel_sessions VALUES (?, ?, ?, ?)').run(hash(token), userId, mustChange ? 1 : 0, Date.now() + SESSION_HOURS * 3600_000);
    users.prepare('UPDATE admin_users SET last_login = ? WHERE id = ?').run(new Date().toISOString(), userId);
    return token;
  };
  const readPerson = (b: any, exceptId = '') => {
    const p = { name: String(b?.name ?? '').trim().slice(0, 100), username: String(b?.username ?? '').trim().toLowerCase(), email: String(b?.email ?? '').trim().toLowerCase().slice(0, 200) };
    const error = !p.name ? 'Ad və soyadı yazın.'
      : !/^[a-z0-9._-]{3,40}$/.test(p.username) ? 'İstifadəçi adı ən azı 3 simvol olmalıdır: latın hərfləri, rəqəm, nöqtə, tire.'
      : !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(p.email) ? 'E-poçt ünvanını düzgün yazın.'
      : users.prepare('SELECT 1 FROM admin_users WHERE (username = ? OR email = ?) AND id <> ?').get(p.username, p.email, exceptId) ? 'Bu istifadəçi adı və ya e-poçt artıq var.' : '';
    return { ...p, error };
  };

  const sessionOf = (req: Request): Session | undefined => {
    const token = /^Panel ([\w-]{20,})$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) return undefined;
    const s = db.prepare('SELECT * FROM inclo_panel_sessions WHERE id = ? AND expires_at > ?').get(hash(token), Date.now()) as Session | undefined;
    return s && users.prepare('SELECT 1 FROM admin_users WHERE id = ? AND is_active = 1').get(s.user_id) ? s : undefined;
  };

  const guard = (older: RequestHandler): RequestHandler => (req, res, next) => {
    const s = sessionOf(req);
    if (!s) return older(req, res, next);
    if (s.must_change) return res.status(403).json({ success: false, error: 'Əvvəlcə yeni şifrə təyin edin.' });
    next();
  };

  const keepVersion = () => {
    const row = db.prepare("SELECT value, updated_at FROM inclo_cms WHERE key = 'content'").get() as { value: string; updated_at: string } | undefined;
    if (!row) return;
    db.prepare('INSERT INTO inclo_cms_history (value, saved_at) VALUES (?, ?)').run(row.value, row.updated_at);
    db.prepare('DELETE FROM inclo_cms_history WHERE id NOT IN (SELECT id FROM inclo_cms_history ORDER BY id DESC LIMIT ?)').run(KEEP_VERSIONS);
  };

  const smtp = () => users.prepare('SELECT host, port, secure, user, password, from_name, from_email, notify_email, enabled FROM smtp_settings WHERE id = 1').get() as any;
  const options = (): { donorReply?: boolean } => {
    const row = db.prepare("SELECT value FROM inclo_cms WHERE key = 'mail'").get() as { value: string } | undefined;
    return row ? JSON.parse(row.value) : {};
  };

  async function send(to: string, subject: string, rows: [string, unknown][], opts: { intro?: string; replyTo?: string } = {}) {
    const s = smtp();
    let error: string | null = null;
    try {
      if (!s?.host) throw new Error('SMTP server yazılmayıb');
      const local = ['localhost', '127.0.0.1'].includes(s.host);
      await nodemailer.createTransport({
        host: s.host, port: Number(s.port) || 587, secure: Boolean(s.secure), requireTLS: !s.secure && !local,
        ...(s.user && { auth: { user: s.user, pass: s.password } }),
        connectionTimeout: 12000, greetingTimeout: 12000, socketTimeout: 15000,
      }).sendMail({
        from: { name: s.from_name || 'inclo School', address: s.from_email || s.user }, to, subject, replyTo: opts.replyTo,
        text: [opts.intro, ...rows.map(([k, v]) => `${k}: ${v ?? ''}`)].filter(Boolean).join('\n'),
        html: `<div style="font:16px/1.5 Arial,sans-serif;color:#1b2a3a;max-width:560px;margin:auto"><div style="background:#7b2ff7;color:#fff;font-weight:bold;font-size:20px;padding:18px 24px;border-radius:14px 14px 0 0">inclo School</div><div style="border:2px solid #e4e0f2;border-top:0;border-radius:0 0 14px 14px;padding:22px 24px"><h2 style="margin:0 0 12px;font-size:20px">${esc(subject)}</h2>${opts.intro ? `<p>${esc(opts.intro).replace(/\n/g, '<br>')}</p>` : ''}<table style="border-collapse:collapse;width:100%">${rows.map(([k, v]) => `<tr><td style="padding:7px 14px 7px 0;color:#66778a;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:7px 0;font-weight:bold">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table></div></div>`,
      });
    } catch (e: any) {
      error = String(e?.message || e).slice(0, 300);
    }
    db.prepare('INSERT INTO inclo_mail_log (ts, recipient, subject, error) VALUES (?, ?, ?, ?)').run(new Date().toISOString(), to, subject, error);
    db.prepare('DELETE FROM inclo_mail_log WHERE id NOT IN (SELECT id FROM inclo_mail_log ORDER BY id DESC LIMIT 100)').run();
    return error;
  }

  const DONOR = {
    az: { subject: 'İanəniz üçün təşəkkür edirik', intro: 'Köçürmə edərkən təyinat hissəsinə aşağıdakı kodu yazın.', code: 'Kod', sum: 'Məbləğ', bank: 'Bank rekvizitləri' },
    ru: { subject: 'Спасибо за ваше пожертвование', intro: 'При переводе укажите этот код в назначении платежа.', code: 'Код', sum: 'Сумма', bank: 'Банковские реквизиты' },
    en: { subject: 'Thank you for your donation', intro: 'Please put this code in the payment reference.', code: 'Code', sum: 'Amount', bank: 'Bank details' },
  };

  async function formArrived(kind: 'application' | 'donation', id: string) {
    const s = smtp();
    if (!s?.enabled) return;
    if (kind === 'application') {
      const a = db.prepare('SELECT * FROM inclo_applications WHERE id = ?').get(id) as any;
      if (s.notify_email) await send(s.notify_email, `Yeni müraciət: ${a.parent_name}`, [['Ad', a.parent_name], ['Telefon', a.phone], ['Uşağın yaşı', a.child_age], ['Maraq', a.interest], ['Mesaj', a.message], ['Səhifə', a.source], ['Dil', a.lang]].filter((r) => r[1]) as [string, string][]);
      return;
    }
    const d = db.prepare('SELECT * FROM inclo_donations WHERE id = ?').get(id) as any;
    if (s.notify_email) await send(s.notify_email, `Yeni ianə: ${d.amount} AZN`, [['Ad', d.name], ['E-poçt', d.email], ['Telefon', d.phone], ['Məlumat', d.message]].filter((r) => r[1]) as [string, string][], { replyTo: d.email });
    const content = JSON.parse((db.prepare("SELECT value FROM inclo_cms WHERE key = 'content'").get() as any)?.value ?? '{}');
    const bank = String(content.bank?.details ?? '').trim();
    if (options().donorReply && d.email && bank) {
      const t = DONOR[d.lang as keyof typeof DONOR] ?? DONOR.az;
      await send(d.email, t.subject, [[t.code, /Kod: (\S+)/.exec(d.message)?.[1]], [t.sum, `${d.amount} AZN`], [t.bank, bank]], { intro: t.intro });
    }
  }

  const fails = new Map<string, { n: number; until: number }>();
  const ipOf = (req: Request) => String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '?';

  function register(app: Express) {
    const own = (handler: (req: Request, res: Response, s: Session) => unknown, whileMustChange = false) => async (req: Request, res: Response, _next: NextFunction) => {
      const s = sessionOf(req);
      if (!s) return res.status(401).json({ success: false, error: 'Yenidən daxil olun.' });
      if (s.must_change && !whileMustChange) return res.status(403).json({ success: false, error: 'Əvvəlcə yeni şifrə təyin edin.' });
      try { await handler(req, res, s); } catch (e) { console.error('[panel]', e); res.status(500).json({ success: false, error: 'Xəta baş verdi. Yenidən cəhd edin.' }); }
    };
    const user = (id: string) => users.prepare('SELECT id, username, full_name AS name, email, password FROM admin_users WHERE id = ?').get(id) as any;

    app.post('/api/panel/login', async (req, res) => {
      const name = String(req.body?.username ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const keys = [`ip:${ipOf(req)}`, `user:${name}`];
      const wait = Math.max(...keys.map((k) => (fails.get(k)?.until ?? 0) - Date.now()));
      if (wait > 0) return res.status(429).json({ success: false, error: `Çox cəhd oldu. ${Math.ceil(wait / 60000)} dəqiqə sonra yenidən yoxlayın.` });
      const u = users.prepare('SELECT id, password, is_active FROM admin_users WHERE username = ? OR email = ?').get(name, name) as any;
      const stored: string = u?.password ?? '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali';
      const ok = stored.startsWith('$2') ? await bcrypt.compare(password, stored) : stored === password;
      if (!u || !ok || !u.is_active) {
        for (const k of keys) {
          const n = (fails.get(k)?.n ?? 0) + 1;
          fails.set(k, { n: n % 6, until: n >= 6 ? Date.now() + 15 * 60000 : 0 });
        }
        return res.status(401).json({ success: false, error: 'İstifadəçi adı və ya şifrə yanlışdır.' });
      }
      keys.forEach((k) => fails.delete(k));
      const mustChange = weak(password) || isTemporary(u.id);
      res.json({ success: true, token: startSession(u.id, mustChange), mustChange });
    });

    app.get('/api/panel/setup', (_req, res) => res.json({ success: true, needed: setupOpen() }));
    app.post('/api/panel/setup', async (req, res) => {
      const closed = () => res.status(409).json({ success: false, error: 'İlk hesab artıq yaradılıb. Daxil olun.' });
      if (!setupOpen()) return closed();
      const p = readPerson(req.body, OWNER);
      const password = String(req.body?.password ?? '');
      if (p.error) return res.status(400).json({ success: false, error: p.error });
      if (weak(password)) return res.status(400).json({ success: false, error: `Şifrə ən azı ${MIN_PASSWORD} simvol olmalı və asan tapılmamalıdır.` });
      const hashed = await bcrypt.hash(password, 11);
      if (!setupOpen()) return closed();
      users.prepare(`INSERT INTO admin_users (id, created_at, full_name, username, email, password, role, is_active) VALUES (?, ?, ?, ?, ?, ?, 'Super Admin', 1)
        ON CONFLICT(id) DO UPDATE SET full_name = excluded.full_name, username = excluded.username, email = excluded.email, password = excluded.password, is_active = 1`)
        .run(OWNER, new Date().toISOString(), p.name, p.username, p.email, hashed);
      closeSetup();
      db.prepare('DELETE FROM inclo_panel_sessions').run();
      res.json({ success: true, token: startSession(OWNER, false) });
    });

    const newPassword = async () => { const plain = crypto.randomBytes(9).toString('base64url'); return { plain, hashed: await bcrypt.hash(plain, 11) }; };
    const other = (req: Request, res: Response, s: Session) => {
      const u = user(req.params.id as string);
      const error = !u ? 'Admin tapılmadı.' : u.id === s.user_id ? 'Bunu öz hesabınızla edə bilməzsiniz.' : u.id === OWNER ? 'Əsas adminin hesabını yalnız özü dəyişə bilər.' : '';
      if (error) { res.status(u ? 403 : 404).json({ success: false, error }); return null; }
      return u;
    };

    app.get('/api/panel/admins', own((_req, res, s) => {
      const admins = (users.prepare('SELECT id, full_name AS name, username, email, last_login FROM admin_users WHERE is_active = 1 ORDER BY created_at').all() as any[])
        .map((u) => ({ ...u, owner: u.id === OWNER, me: u.id === s.user_id, waiting: isTemporary(u.id) }));
      res.json({ success: true, admins });
    }));
    app.post('/api/panel/admins', own(async (req, res) => {
      const { plain, hashed } = await newPassword();
      const p = readPerson(req.body);
      if (p.error) return res.status(400).json({ success: false, error: p.error });
      const id = `admin-${crypto.randomUUID()}`;
      db.prepare('INSERT INTO inclo_panel_temporary VALUES (?)').run(id);
      users.prepare("INSERT INTO admin_users (id, created_at, full_name, username, email, password, role, is_active) VALUES (?, ?, ?, ?, ?, ?, 'Admin', 1)").run(id, new Date().toISOString(), p.name, p.username, p.email, hashed);
      res.json({ success: true, username: p.username, password: plain });
    }));
    app.post('/api/panel/admins/:id/password', own(async (req, res, s) => {
      const u = other(req, res, s);
      if (!u) return;
      const { plain, hashed } = await newPassword();
      db.prepare('INSERT OR IGNORE INTO inclo_panel_temporary VALUES (?)').run(u.id);
      users.prepare('UPDATE admin_users SET password = ? WHERE id = ?').run(hashed, u.id);
      db.prepare('DELETE FROM inclo_panel_sessions WHERE user_id = ?').run(u.id);
      res.json({ success: true, username: u.username, password: plain });
    }));
    app.delete('/api/panel/admins/:id', own((req, res, s) => {
      const u = other(req, res, s);
      if (!u) return;
      users.prepare('DELETE FROM admin_users WHERE id = ?').run(u.id);
      db.prepare('DELETE FROM inclo_panel_sessions WHERE user_id = ?').run(u.id);
      db.prepare('DELETE FROM inclo_panel_temporary WHERE user_id = ?').run(u.id);
      res.json({ success: true });
    }));

    app.post('/api/panel/logout', own((_req, res, s) => { db.prepare('DELETE FROM inclo_panel_sessions WHERE id = ?').run(s.id); res.json({ success: true }); }, true));

    app.get('/api/panel/me', own((_req, res, s) => {
      const { username, name } = user(s.user_id);
      res.json({ success: true, username, name, mustChange: Boolean(s.must_change) });
    }, true));

    app.post('/api/panel/password', own(async (req, res, s) => {
      const u = user(s.user_id);
      const current = String(req.body?.current ?? ''); const next = String(req.body?.next ?? '');
      const ok = u.password.startsWith('$2') ? await bcrypt.compare(current, u.password) : u.password === current;
      if (!ok) return res.status(400).json({ success: false, error: 'Hazırkı şifrə yanlışdır.' });
      if (weak(next) || next === current) return res.status(400).json({ success: false, error: `Yeni şifrə ən azı ${MIN_PASSWORD} simvol olmalı və asan tapılmamalıdır.` });
      users.prepare('UPDATE admin_users SET password = ? WHERE id = ?').run(await bcrypt.hash(next, 11), u.id);
      db.prepare('DELETE FROM inclo_panel_sessions WHERE user_id = ? AND id <> ?').run(u.id, s.id);
      db.prepare('DELETE FROM inclo_panel_temporary WHERE user_id = ?').run(u.id);
      db.prepare('UPDATE inclo_panel_sessions SET must_change = 0 WHERE id = ?').run(s.id);
      res.json({ success: true });
    }, true));

    app.get('/api/panel/smtp', own((_req, res) => {
      const { password, ...s } = smtp();
      res.json({ success: true, smtp: { ...s, secure: Boolean(s.secure), enabled: Boolean(s.enabled), hasPassword: Boolean(password), donorReply: Boolean(options().donorReply) }, log: db.prepare('SELECT * FROM inclo_mail_log ORDER BY id DESC LIMIT 15').all() });
    }));

    app.put('/api/panel/smtp', own((req, res) => {
      const b = req.body ?? {}; const old = smtp();
      const t = (v: unknown, n = 200) => String(v ?? '').trim().slice(0, n);
      const password = b.password ? String(b.password) : t(b.host) === old.host ? old.password : '';
      users.prepare('UPDATE smtp_settings SET host=?, port=?, secure=?, user=?, password=?, from_name=?, from_email=?, notify_email=?, enabled=?, updated_at=? WHERE id = 1')
        .run(t(b.host), Number(b.port) || 587, Number(b.port) === 465 ? 1 : 0, t(b.user), password, t(b.from_name), t(b.from_email), t(b.notify_email, 500), b.enabled ? 1 : 0, new Date().toISOString());
      db.prepare("INSERT INTO inclo_cms (key, value, updated_at) VALUES ('mail', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(JSON.stringify({ donorReply: Boolean(b.donorReply) }), new Date().toISOString());
      res.json({ success: true });
    }));

    app.post('/api/panel/smtp/test', own(async (req, res) => {
      const to = String(req.body?.to ?? '').trim();
      if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(to)) return res.status(400).json({ success: false, error: 'E-poçt ünvanını düzgün yazın.' });
      const error = await send(to, 'Sınaq məktubu', [], { intro: 'E-poçt ayarları işləyir. Yeni müraciət və ianələr bu serverdən göndəriləcək.' });
      if (error) return res.status(400).json({ success: false, error });
      res.json({ success: true });
    }));

    app.get('/api/panel/history', own((_req, res) => res.json({ success: true, versions: db.prepare('SELECT id, saved_at, length(value) AS size FROM inclo_cms_history ORDER BY id DESC').all() })));
    app.post('/api/panel/history/:id', own((req, res) => {
      const row = db.prepare('SELECT value FROM inclo_cms_history WHERE id = ?').get(req.params.id) as any;
      if (!row) return res.status(404).json({ success: false, error: 'Versiya tapılmadı.' });
      keepVersion();
      const now = new Date().toISOString();
      db.prepare("UPDATE inclo_cms SET value = ?, updated_at = ? WHERE key = 'content'").run(row.value, now);
      res.json({ success: true, content: JSON.parse(row.value), updatedAt: now });
    }));

    registerBackup(app, db, users, own);
  }

  return { guard, register, keepVersion, formArrived };
}
export type Panel = ReturnType<typeof createPanel>;
