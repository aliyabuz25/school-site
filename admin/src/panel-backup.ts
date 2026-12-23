import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import BetterSqlite3 from 'better-sqlite3';
import type { Express, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { sanitizeUrlsDeep } from './inclo.js';
import type { Session } from './panel.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPLOADS = path.join(ROOT, 'uploads', 'inclo');
const SAFETY = path.join(ROOT, 'data', 'backups');
const TABLES = ['inclo_cms', 'inclo_cms_history', 'inclo_posts', 'inclo_applications', 'inclo_donations'];
const IMAGE = /^[\w-]+\.(jpe?g|png|webp|gif|avif)$/i;
const SMTP = ['host', 'port', 'secure', 'user', 'from_name', 'from_email', 'notify_email', 'enabled'];
const MB = 1024 * 1024;
const KEEP_SAFETY = 3;

class BadFile extends Error {}

type Db = BetterSqlite3.Database;
type Own = (handler: (req: Request, res: Response, s: Session) => unknown) => RequestHandler;

function inMemory(file: Buffer): Db {
  const copy = Buffer.from(file);
  copy[18] = 1; copy[19] = 1;
  const db = new BetterSqlite3(copy);
  db.pragma('trusted_schema = OFF');
  return db;
}

export function registerBackup(app: Express, db: Db, users: Db, own: Own) {
  function make(): Buffer {
    const copy = inMemory(db.serialize());
    const extra = copy.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
    for (const { name } of extra) if (!TABLES.includes(name)) copy.exec(`DROP TABLE "${name.replaceAll('"', '""')}"`);
    copy.exec('VACUUM');
    const zip = new AdmZip();
    zip.addFile('inclo.sqlite', copy.serialize());
    copy.close();
    zip.addFile('smtp.json', Buffer.from(JSON.stringify(users.prepare(`SELECT ${SMTP.join(', ')} FROM smtp_settings WHERE id = 1`).get() ?? {}, null, 2)));
    if (fs.existsSync(UPLOADS)) for (const f of fs.readdirSync(UPLOADS)) if (IMAGE.test(f)) zip.addLocalFile(path.join(UPLOADS, f), 'images');
    return zip.toBuffer();
  }

  function read(file: Buffer) {
    if (file.subarray(0, 15).toString() === 'SQLite format 3') return { source: open(file), images: [] as [string, Buffer][], smtp: null };
    let zip: AdmZip;
    try { zip = new AdmZip(file); } catch { throw new BadFile('Bu, ehtiyat nüsxə faylı deyil. Paneldən endirdiyiniz ZIP faylını seçin.'); }
    const entries = zip.getEntries().filter((e) => !e.isDirectory);
    if (entries.reduce((sum, e) => sum + e.header.size, 0) > 1500 * MB) throw new BadFile('Fayl çox böyükdür.');
    const data = (name: string) => { try { return zip.getEntry(name)?.getData(); } catch { throw new BadFile('Fayl zədələnib.'); } };
    const sqlite = data('inclo.sqlite');
    if (!sqlite) throw new BadFile('Bu ZIP panelin ehtiyat nüsxəsi deyil.');
    const images = entries.flatMap((e): [string, Buffer][] => {
      const name = /^images\/([^/\\]+)$/.exec(e.entryName)?.[1];
      return name && IMAGE.test(name) && e.header.size <= 20 * MB ? [[name, data(e.entryName)!]] : [];
    });
    let smtp: Record<string, unknown> | null = null;
    try { smtp = JSON.parse(data('smtp.json')?.toString() ?? 'null'); } catch {  }
    return { source: open(sqlite), images, smtp };
  }

  function open(file: Buffer): Db {
    let source: Db | undefined;
    try {
      source = inMemory(file);
      if (source.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('damaged');
      const real = new Set((source.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name));
      if (!['inclo_cms', 'inclo_posts', 'inclo_applications'].every((t) => real.has(t))) throw new Error('other database');
      for (const { value } of source.prepare('SELECT value FROM inclo_cms').all() as { value: string }[]) JSON.parse(value);
      return source;
    } catch {
      source?.close();
      throw new BadFile('Faylın içindəki verilənlər bazası oxunmadı.');
    }
  }

  function restore(file: Buffer, isUndo = false) {
    const { source, images, smtp } = read(file);
    try {
      if (!isUndo) {
        fs.mkdirSync(SAFETY, { recursive: true });
        fs.writeFileSync(path.join(SAFETY, `panel-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`), make(), { mode: 0o600 });
        for (const f of safety().slice(KEEP_SAFETY)) fs.rmSync(path.join(SAFETY, f));
      }
      fs.mkdirSync(UPLOADS, { recursive: true });
      for (const [name, bytes] of images) fs.writeFileSync(path.join(UPLOADS, name), bytes);

      const columns = (d: Db, t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
      db.transaction(() => {
        for (const t of TABLES) {
          const theirs = columns(source, t);
          const cols = columns(db, t).filter((c) => theirs.includes(c));
          if (!cols.length) continue;
          db.prepare(`DELETE FROM ${t}`).run();
          const put = db.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
          for (const row of source.prepare(`SELECT ${cols.join(', ')} FROM ${t}`).raw().iterate() as Iterable<unknown[]>) put.run(row);
        }
        const row = db.prepare("SELECT value FROM inclo_cms WHERE key = 'content'").get() as { value: string } | undefined;
        db.prepare("INSERT INTO inclo_cms (key, value, updated_at) VALUES ('content', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
          .run(JSON.stringify(sanitizeUrlsDeep(JSON.parse(row?.value ?? '{}'))), new Date().toISOString());
      })();
      if (smtp?.host) {
        const now = users.prepare('SELECT host, user FROM smtp_settings WHERE id = 1').get() as { host: string; user: string };
        if (now.host !== smtp.host || now.user !== smtp.user) users.prepare("UPDATE smtp_settings SET password = '' WHERE id = 1").run();
        users.prepare(`UPDATE smtp_settings SET ${SMTP.map((c) => `${c} = ?`).join(', ')} WHERE id = 1`).run(...SMTP.map((c) => (['port', 'secure', 'enabled'].includes(c) ? Number(smtp[c]) || 0 : String(smtp[c] ?? ''))));
      }
    } finally { source.close(); }
    const live = db.prepare("SELECT value, updated_at FROM inclo_cms WHERE key = 'content'").get() as { value: string; updated_at: string };
    return { success: true, content: JSON.parse(live.value), updatedAt: live.updated_at, images: images.length };
  }

  const safety = () => (fs.existsSync(SAFETY) ? fs.readdirSync(SAFETY).filter((f) => /^panel-.*\.zip$/.test(f)).sort().reverse() : []);
  const answer = (res: Response, work: () => object) => {
    try { res.json(work()); } catch (e) {
      if (!(e instanceof BadFile)) throw e;
      res.status(400).json({ success: false, error: e.message });
    }
  };

  app.get('/api/panel/backup', own((_req, res) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="inclo-school-${new Date().toISOString().slice(0, 10)}.zip"`);
    res.send(make());
  }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * MB, files: 1 } }).single('file');
  app.post('/api/panel/backup/restore', own((req, res) => new Promise<void>((done, fail) => {
    upload(req, res, (err: unknown) => {
      try {
        if (err || !req.file) res.status(400).json({ success: false, error: err ? 'Fayl yüklənmədi. Ölçüsü 500 MB-dan çox ola bilməz.' : 'Fayl seçin.' });
        else answer(res, () => restore(req.file!.buffer));
        done();
      } catch (e) { fail(e as Error); }
    });
  })));

  app.get('/api/panel/backup/undo', own((_req, res) => {
    const last = safety()[0];
    res.json({ success: true, savedAt: last ? fs.statSync(path.join(SAFETY, last)).mtime.toISOString() : null });
  }));
  app.post('/api/panel/backup/undo', own((_req, res) => {
    const last = safety()[0];
    if (!last) return res.status(404).json({ success: false, error: 'Saxlanılmış vəziyyət yoxdur.' });
    answer(res, () => restore(fs.readFileSync(path.join(SAFETY, last)), true));
    if (res.statusCode === 200) fs.rmSync(path.join(SAFETY, last));
  }));
}
