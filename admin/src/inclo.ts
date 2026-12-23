import { Express, Request, Response, RequestHandler } from 'express';
import BetterSqlite3 from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import type { Panel } from './panel.js';

export interface IncloPost {
  id: string;
  type: 'event' | 'notice' | 'blog' | 'parent';
  status: 'published' | 'draft';
  date: string;
  title: string;
  title_ru?: string;
  title_en?: string;
  summary: string;
  summary_ru?: string;
  summary_en?: string;
  body: string;
  body_ru?: string;
  body_en?: string;
  image?: string;
  created_at?: string;
  updated_at?: string;
}

const DEFAULT_POSTS: IncloPost[] = [
  {
    id: 'p1',
    type: 'event',
    status: 'published',
    date: '2026-12-20',
    title: 'Açıq qapı günü: mərkəzimizlə tanış olun',
    title_ru: 'День открытых дверей: познакомьтесь с нашим центром',
    title_en: 'Open day: get to know our centre',
    summary: 'Valideynlər otaqlara baxa, mütəxəssislərlə söhbət edə və suallarını verə bilərlər.',
    summary_ru: 'Родители смогут посмотреть комнаты, пообщаться со специалистами и задать вопросы.',
    summary_en: 'Parents can see the rooms, talk with specialists and ask questions.',
    body: 'Açıq qapı günündə mərkəzimizin bütün terapiya otaqlarını, sensor məkanını və tam gün proqramının iş prinsipini yaxından görə bilərsiniz.\n\nKomandamız uşağınızın ehtiyaclarına uyğun istiqamətlər barədə suallarınızı cavablandıracaq.',
    body_ru: 'На дне открытых дверей вы сможете увидеть все комнаты терапии, сенсорное пространство и узнать, как устроена программа полного дня.\n\nНаша команда ответит на вопросы о подходящих направлениях для вашего ребёнка.',
    body_en: 'On our open day you can tour all therapy rooms, the sensory space and see how our full-day programme works.\n\nOur team will answer your questions about the right support for your child.',
  },
  {
    id: 'p2',
    type: 'notice',
    status: 'published',
    date: '2026-12-15',
    title: 'Yeni qruplara qeydiyyat başladı',
    title_ru: 'Открыта запись в новые группы',
    title_en: 'Registration open for new groups',
    summary: 'Kiçik qrup dərsləri və məktəbə hazırlıq proqramı üzrə yeni yerlər açılıb.',
    summary_ru: 'Открыты новые места в малых группах и программе подготовки к школе.',
    summary_en: 'New places are open for small-group sessions and school readiness.',
    body: 'Yeni semestr üçün kiçik qrup (3–5 uşaq) və məktəbə hazırlıq qruplarına qeydiyyat başlamışdır.\n\nƏvvəlcə fərdi qiymətləndirmə aparılır, sonra uşaq uyğun qrupa yerləşdirilir.',
    body_ru: 'Открыт набор в малые группы (3–5 детей) и группы подготовки к школе на новый семестр.\n\nСначала проводится индивидуальная оценка, затем ребёнок попадает в подходящую группу.',
    body_en: 'Registration is now open for small groups (3–5 children) and school readiness classes.\n\nWe start with an individual assessment so every child joins the right group.',
  },
  {
    id: 'p3',
    type: 'blog',
    status: 'published',
    date: '2026-12-10',
    title: 'Evdə gündəlik 10 dəqiqəlik oyun necə kömək edir?',
    title_ru: 'Как 10 минут игры дома каждый день помогают развитию?',
    title_en: 'How 10 minutes of daily play at home helps',
    summary: 'DIR/Floortime prinsiplərini evdə sadə şəkildə tətbiq etmək üçün tövsiyələr.',
    summary_ru: 'Простые советы, как применять принципы DIR/Floortime дома.',
    summary_en: 'Simple tips for using DIR/Floortime principles at home.',
    body: 'Uşağın maraqlandığı oyuna qoşulmaq, onu yönləndirmədən əvvəl dinləmək və kiçik ünsiyyət dairələri qurmaq gündəlik həyatda böyük fərq yaradır.\n\nHər gün cəmi 10 dəqiqə telefonsuz, tam diqqətlə birlikdə oynamaq kifayətdir.',
    body_ru: 'Присоединение к игре ребёнка, внимательное наблюдение и расширение кругов общения дают заметный результат.\n\nДостаточно 10 минут в день без телефона, полностью посвящённых совместной игре.',
    body_en: 'Joining your child’s chosen game, watching their lead and building back-and-forth circles makes a real difference.\n\nJust 10 phone-free minutes of focused play each day is enough.',
  },
  {
    id: 'p4',
    type: 'parent',
    status: 'published',
    date: '2026-12-05',
    title: 'İlk qiymətləndirməyə necə hazırlaşmalı?',
    title_ru: 'Как подготовиться к первой оценке?',
    title_en: 'How to prepare for the first assessment',
    summary: 'İlk görüşdə nələr baş verir və özünüzlə nə gətirmək faydalıdır.',
    summary_ru: 'Что происходит на первой встрече и что полезно взять с собой.',
    summary_en: 'What happens at the first meeting and what is helpful to bring.',
    body: 'İlk qiymətləndirmə oyun mühitində keçir, uşaq üçün stress yaratmır.\n\nÖzünüzlə əvvəlki tibbi və ya pedaqoji rəylər varsa gətirə bilərsiniz, amma məcburi deyil. Uşağın sevdiyi kiçik oyuncağı götürmək rahatlıq verə bilər.',
    body_ru: 'Первая оценка проходит в игровой обстановке и не вызывает стресса у ребёнка.\n\nЕсли есть предыдущие заключения, их можно взять с собой, но это не обязательно. Любимая маленькая игрушка поможет ребёнку чувствовать себя спокойнее.',
    body_en: 'The first assessment takes place in a calm play setting.\n\nYou can bring any previous reports if you have them, though it is not required. Bringing a favourite small toy can help your child feel at ease.',
  },
];

const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

function isValidImageMagicBytes(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return true;
    if (buf.toString('ascii', 4, 8) === 'ftyp') return true;
    return false;
  } catch {
    return false;
  }
}

export function sanitizeUrlsDeep(obj: any): any {
  if (typeof obj === 'string') {
    const trimmed = obj.trim();
    if (/^(javascript|vbscript|data:text\/html):/i.test(trimmed)) return '';
    return obj;
  }
  if (Array.isArray(obj)) return obj.map(sanitizeUrlsDeep);
  if (obj && typeof obj === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = sanitizeUrlsDeep(v);
    return out;
  }
  return obj;
}

const rateMap = new Map<string, number[]>();
function checkRateLimit(req: Request, maxReqs = 10, windowMs = 15 * 60 * 1000): boolean {
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const hits = (rateMap.get(ip) || []).filter(t => now - t < windowMs);
  if (hits.length >= maxReqs) return false;
  hits.push(now);
  rateMap.set(ip, hits);
  return true;
}

function getClientIp(req: Request): string {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
}

export function registerIncloRoutes(app: Express, rootDir: string, requireAuth: RequestHandler, panel?: Panel) {
  const dataDir = path.join(rootDir, 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const db = new BetterSqlite3(path.join(dataDir, 'inclo.db'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS inclo_cms (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inclo_posts (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'blog',
      status TEXT NOT NULL DEFAULT 'published',
      date TEXT NOT NULL,
      title TEXT NOT NULL,
      title_ru TEXT DEFAULT '',
      title_en TEXT DEFAULT '',
      summary TEXT DEFAULT '',
      summary_ru TEXT DEFAULT '',
      summary_en TEXT DEFAULT '',
      body TEXT DEFAULT '',
      body_ru TEXT DEFAULT '',
      body_en TEXT DEFAULT '',
      image TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inclo_applications (
      id TEXT PRIMARY KEY,
      parent_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      child_age TEXT DEFAULT '',
      interest TEXT DEFAULT '',
      message TEXT DEFAULT '',
      source TEXT DEFAULT '',
      lang TEXT DEFAULT 'az',
      status TEXT NOT NULL DEFAULT 'Yeni',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inclo_donations (
      id TEXT PRIMARY KEY,
      tier_id TEXT DEFAULT '',
      amount REAL DEFAULT 0,
      name TEXT DEFAULT '',
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      message TEXT DEFAULT '',
      lang TEXT DEFAULT 'az',
      status TEXT NOT NULL DEFAULT 'Yeni',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inclo_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      ip TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT DEFAULT ''
    );
  `);

  const logAudit = (req: Request, action: string, detail = '') => {
    try {
      db.prepare('INSERT INTO inclo_audit_log (ts, ip, action, detail) VALUES (?, ?, ?, ?)').run(
        new Date().toISOString(),
        getClientIp(req),
        action,
        detail.slice(0, 300)
      );
    } catch {}
  };

  const postCount = (db.prepare('SELECT COUNT(*) as c FROM inclo_posts').get() as any)?.c || 0;
  if (postCount === 0) {
    const now = new Date().toISOString();
    const ins = db.prepare(`
      INSERT INTO inclo_posts (id, type, status, date, title, title_ru, title_en, summary, summary_ru, summary_en, body, body_ru, body_en, image, created_at, updated_at)
      VALUES (@id, @type, @status, @date, @title, @title_ru, @title_en, @summary, @summary_ru, @summary_en, @body, @body_ru, @body_en, @image, @now, @now)
    `);
    for (const p of DEFAULT_POSTS) {
      ins.run({ ...p, image: p.image || '', now });
    }
  }

  const uploadDir = path.join(rootDir, 'uploads', 'inclo');
  if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
  const incloUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadDir),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeExt = ALLOWED_EXTS.has(ext) ? ext : '.png';
        cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
      },
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (!ALLOWED_EXTS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
        return cb(new Error('Yalnız JPG, PNG, WEBP, GIF və AVIF şəkillərinə icazə verilir'));
      }
      cb(null, true);
    },
  });

  app.get('/api/inclo/content', (_req: Request, res: Response) => {
    try {
      const row = db.prepare("SELECT value, updated_at FROM inclo_cms WHERE key = 'content'").get() as any;
      const content = row?.value ? JSON.parse(row.value) : {};
      res.json({ success: true, content, updatedAt: row?.updated_at || null });
    } catch (e: any) {
      res.status(500).json({ success: false, error: 'Məlumat oxunarkən xəta baş verdi' });
    }
  });

  app.put('/api/inclo/content', requireAuth, (req: Request, res: Response) => {
    try {
      const rawPayload = req.body?.content ?? req.body;
      if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
        return res.status(400).json({ success: false, error: 'Yanlış məlumat formatı' });
      }
      const payload = sanitizeUrlsDeep(rawPayload);
      const serialized = JSON.stringify(payload);
      if (serialized.length > 5 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: 'Məlumat ölçüsü limiti aşır' });
      }
      const base = req.body?.base;
      const live = (db.prepare("SELECT updated_at FROM inclo_cms WHERE key = 'content'").get() as any)?.updated_at ?? null;
      if (base !== undefined && base !== live) {
        return res.status(409).json({ success: false, error: 'Məzmun başqa pəncərədə dəyişib. Səhifəni yeniləyin.' });
      }
      panel?.keepVersion();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO inclo_cms (key, value, updated_at) VALUES ('content', ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `).run(serialized, now);
      logAudit(req, 'cms.update', `size=${serialized.length}`);
      res.json({ success: true, content: payload, updatedAt: now });
    } catch (e: any) {
      res.status(500).json({ success: false, error: 'Saxlama zamanı xəta baş verdi' });
    }
  });

  app.post('/api/inclo/upload', requireAuth, (req: Request, res: Response) => {
    incloUpload.single('file')(req, res, (err: any) => {
      if (err) {
        return res.status(400).json({ success: false, error: err.message || 'Yükləmə xətası' });
      }
      const file = (req as any).file;
      if (!file) return res.status(400).json({ success: false, error: 'Fayl seçilməyib' });
      if (!isValidImageMagicBytes(file.path)) {
        try { fs.unlinkSync(file.path); } catch {}
        logAudit(req, 'upload.rejected', `invalid_magic=${file.originalname}`);
        return res.status(400).json({ success: false, error: 'Fayl həqiqi şəkil deyil və təhlükəsizlik səbəbilə bloklandı' });
      }
      logAudit(req, 'upload.image', file.filename);
      res.json({ success: true, url: `/uploads/inclo/${file.filename}`, filename: file.filename });
    });
  });

  app.get('/api/inclo/posts', (req: Request, res: Response) => {
    try {
      const type = req.query.type ? String(req.query.type) : '';
      const rows = type
        ? db.prepare("SELECT * FROM inclo_posts WHERE status = 'published' AND type = ? ORDER BY date DESC, created_at DESC").all(type)
        : db.prepare("SELECT * FROM inclo_posts WHERE status = 'published' ORDER BY date DESC, created_at DESC").all();
      res.json({ success: true, posts: rows });
    } catch {
      res.status(500).json({ success: false, error: 'Yazılar yüklənmədi' });
    }
  });

  app.get('/api/inclo/posts/:id', (req: Request, res: Response) => {
    try {
      const row = db.prepare('SELECT * FROM inclo_posts WHERE id = ?').get(req.params.id);
      if (!row) return res.status(404).json({ success: false, error: 'Yazı tapılmadı' });
      res.json({ success: true, post: row });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.get('/api/inclo/admin/posts', requireAuth, (_req: Request, res: Response) => {
    try {
      const rows = db.prepare('SELECT * FROM inclo_posts ORDER BY date DESC, created_at DESC').all();
      res.json({ success: true, posts: rows });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.post('/api/inclo/admin/posts', requireAuth, (req: Request, res: Response) => {
    try {
      const b = sanitizeUrlsDeep(req.body || {});
      const title = String(b.title || '').trim().slice(0, 300);
      if (!title) return res.status(400).json({ success: false, error: 'Başlıq tələb olunur' });
      const id = 'p-' + crypto.randomBytes(5).toString('hex');
      const now = new Date().toISOString();
      const date = String(b.date || now.slice(0, 10)).slice(0, 20);
      const type = ['event', 'notice', 'blog', 'parent'].includes(b.type) ? b.type : 'blog';
      const status = ['published', 'draft'].includes(b.status) ? b.status : 'published';
      db.prepare(`
        INSERT INTO inclo_posts (id, type, status, date, title, title_ru, title_en, summary, summary_ru, summary_en, body, body_ru, body_en, image, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, type, status, date,
        title, String(b.title_ru || '').slice(0, 300), String(b.title_en || '').slice(0, 300),
        String(b.summary || '').slice(0, 1000), String(b.summary_ru || '').slice(0, 1000), String(b.summary_en || '').slice(0, 1000),
        String(b.body || ''), String(b.body_ru || ''), String(b.body_en || ''),
        String(b.image || '').slice(0, 500), now, now
      );
      logAudit(req, 'post.create', id);
      const created = db.prepare('SELECT * FROM inclo_posts WHERE id = ?').get(id);
      res.json({ success: true, post: created });
    } catch {
      res.status(500).json({ success: false, error: 'Yazı yaradılmadı' });
    }
  });

  app.patch('/api/inclo/admin/posts/:id', requireAuth, (req: Request, res: Response) => {
    try {
      const existing = db.prepare('SELECT * FROM inclo_posts WHERE id = ?').get(req.params.id) as any;
      if (!existing) return res.status(404).json({ success: false, error: 'Yazı tapılmadı' });
      const b = sanitizeUrlsDeep(req.body || {});
      const now = new Date().toISOString();
      db.prepare(`
        UPDATE inclo_posts SET
          type = ?, status = ?, date = ?,
          title = ?, title_ru = ?, title_en = ?,
          summary = ?, summary_ru = ?, summary_en = ?,
          body = ?, body_ru = ?, body_en = ?,
          image = ?, updated_at = ?
        WHERE id = ?
      `).run(
        b.type ?? existing.type,
        b.status ?? existing.status,
        b.date ?? existing.date,
        b.title ?? existing.title,
        b.title_ru ?? existing.title_ru,
        b.title_en ?? existing.title_en,
        b.summary ?? existing.summary,
        b.summary_ru ?? existing.summary_ru,
        b.summary_en ?? existing.summary_en,
        b.body ?? existing.body,
        b.body_ru ?? existing.body_ru,
        b.body_en ?? existing.body_en,
        b.image ?? existing.image,
        now,
        req.params.id
      );
      logAudit(req, 'post.update', req.params.id);
      const updated = db.prepare('SELECT * FROM inclo_posts WHERE id = ?').get(req.params.id);
      res.json({ success: true, post: updated });
    } catch {
      res.status(500).json({ success: false, error: 'Yazı yenilənmədi' });
    }
  });

  app.delete('/api/inclo/admin/posts/:id', requireAuth, (req: Request, res: Response) => {
    try {
      db.prepare('DELETE FROM inclo_posts WHERE id = ?').run(req.params.id);
      logAudit(req, 'post.delete', req.params.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ success: false, error: 'Silinmədi' });
    }
  });

  app.post('/api/inclo/applications', (req: Request, res: Response) => {
    if (!checkRateLimit(req, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, error: 'Çox sayda sorğu. Zəhmət olmasa bir az sonra yenidən cəhd edin.' });
    }
    try {
      const b = req.body || {};
      const parentName = String(b.parentName || '').trim().slice(0, 120);
      const phone = String(b.phone || '').trim().slice(0, 40);
      if (!parentName || !phone) {
        return res.status(400).json({ success: false, error: 'Ad və telefon tələb olunur' });
      }
      const id = 'app-' + crypto.randomBytes(5).toString('hex');
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO inclo_applications (id, parent_name, phone, child_age, interest, message, source, lang, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Yeni', ?)
      `).run(
        id,
        parentName,
        phone,
        String(b.childAge || '').slice(0, 20),
        String(b.interest || '').slice(0, 120),
        String(b.message || '').slice(0, 2000),
        String(b.source || '').slice(0, 60),
        ['az', 'ru', 'en'].includes(b.lang) ? b.lang : 'az',
        now
      );
      void panel?.formArrived('application', id).catch((e) => console.error('[mail]', e));
      res.json({ success: true, id });
    } catch {
      res.status(500).json({ success: false, error: 'Müraciət qəbul edilmədi' });
    }
  });

  app.get('/api/inclo/applications', requireAuth, (_req: Request, res: Response) => {
    try {
      const rows = db.prepare('SELECT * FROM inclo_applications ORDER BY created_at DESC').all();
      res.json({ success: true, applications: rows });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.patch('/api/inclo/applications/:id', requireAuth, (req: Request, res: Response) => {
    try {
      const status = String(req.body?.status || 'Yeni').slice(0, 60);
      db.prepare('UPDATE inclo_applications SET status = ? WHERE id = ?').run(status, req.params.id);
      logAudit(req, 'application.status', `${req.params.id}=${status}`);
      res.json({ success: true });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.delete('/api/inclo/applications/:id', requireAuth, (req: Request, res: Response) => {
    try {
      db.prepare('DELETE FROM inclo_applications WHERE id = ?').run(req.params.id);
      logAudit(req, 'application.delete', req.params.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.post('/api/inclo/donations', (req: Request, res: Response) => {
    if (!checkRateLimit(req, 10, 15 * 60 * 1000)) {
      return res.status(429).json({ success: false, error: 'Çox sayda sorğu. Bir az sonra yenidən cəhd edin.' });
    }
    try {
      const b = req.body || {};
      const amount = Number(b.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
        return res.status(400).json({ success: false, error: 'Məbləğ düzgün deyil' });
      }
      const id = 'don-' + crypto.randomBytes(5).toString('hex');
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO inclo_donations (id, tier_id, amount, name, email, phone, message, lang, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Yeni', ?)
      `).run(
        id,
        String(b.tierId || '').slice(0, 60),
        amount,
        String(b.name || '').slice(0, 120),
        String(b.email || '').slice(0, 120),
        String(b.phone || '').slice(0, 40),
        String(b.message || '').slice(0, 1000),
        ['az', 'ru', 'en'].includes(b.lang) ? b.lang : 'az',
        now
      );
      void panel?.formArrived('donation', id).catch((e) => console.error('[mail]', e));
      res.json({ success: true, id });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.get('/api/inclo/donations', requireAuth, (_req: Request, res: Response) => {
    try {
      const rows = db.prepare('SELECT * FROM inclo_donations ORDER BY created_at DESC').all();
      res.json({ success: true, donations: rows });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.patch('/api/inclo/donations/:id', requireAuth, (req: Request, res: Response) => {
    try {
      const status = String(req.body?.status || 'Yeni').slice(0, 60);
      db.prepare('UPDATE inclo_donations SET status = ? WHERE id = ?').run(status, req.params.id);
      logAudit(req, 'donation.status', `${req.params.id}=${status}`);
      res.json({ success: true });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.delete('/api/inclo/donations/:id', requireAuth, (req: Request, res: Response) => {
    try {
      db.prepare('DELETE FROM inclo_donations WHERE id = ?').run(req.params.id);
      logAudit(req, 'donation.delete', req.params.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });

  app.get('/api/inclo/audit', requireAuth, (_req: Request, res: Response) => {
    try {
      const rows = db.prepare('SELECT * FROM inclo_audit_log ORDER BY id DESC LIMIT 100').all();
      res.json({ success: true, logs: rows });
    } catch {
      res.status(500).json({ success: false, error: 'Xəta baş verdi' });
    }
  });
}
