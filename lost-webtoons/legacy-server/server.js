'use strict';
const express = require('express');
const multer = require('multer');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_PORT = process.env.ADMIN_PORT || 3001;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://haveeverneverbeen.github.io';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'archive.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS works (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  thumb TEXT NOT NULL,
  kp_id TEXT,
  wayback_url TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  return_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT,
  returned_at TEXT
);
CREATE INDEX IF NOT EXISTS works_status ON works(status);
CREATE INDEX IF NOT EXISTS works_kp ON works(kp_id);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id INTEGER NOT NULL REFERENCES works(id),
  url TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);
`);

const PUBLIC = 'id, title, author, thumb, kp_id, wayback_url, status, return_url, created_at, returned_at';
const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const cleanUrl = (v) => { const s = clean(v, 500); return /^https?:\/\//i.test(s) ? s : null; };
const utf8Name = (name) => Buffer.from(String(name), 'latin1').toString('utf8');

function extractKpId({ kp, filename }) {
  const s = String(kp || '');
  const m = s.match(/content\/(\d+)/) || s.match(/^\s*(\d{6,})\s*$/);
  if (m) return m[1];
  const f = String(filename || '').match(/^(\d{6,})[_\s-]/);
  return f ? f[1] : null;
}
function saveImage(file) {
  const name = crypto.randomUUID() + IMAGE_TYPES[file.mimetype];
  fs.writeFileSync(path.join(UPLOAD_DIR, name), file.buffer);
  return name;
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 300 },
  fileFilter: (req, file, cb) => cb(null, Boolean(IMAGE_TYPES[file.mimetype])),
});
function admin(req, res, next) {
  if (!ADMIN_TOKEN) return res.status(503).json({ error: 'ADMIN_TOKEN이 설정되지 않았습니다.' });
  const given = Buffer.from(req.get('x-admin-token') || '');
  const expected = Buffer.from(ADMIN_TOKEN);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: '관리자 인증에 실패했습니다.' });
  }
  next();
}
const app = express();          // 공개 포트
const adminApp = express();     // 관리자 포트 (127.0.0.1 전용)
app.set('trust proxy', 1);
// CORS: GitHub Pages 출처 하나만 허용
app.use((req, res, next) => {
  if (req.get('origin') === ALLOWED_ORIGIN) {
    res.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
// 등록·제보 횟수 제한: 같은 접속자(IP)가 시간당 10건을 넘기면 막는다.
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now(), key = req.ip;
  const list = (hits.get(key) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (list.length >= 10) return res.status(429).json({ error: '짧은 시간에 너무 많이 올렸습니다. 잠시 뒤에 다시 시도해 주세요.' });
  list.push(now); hits.set(key, list); next();
}
app.use(express.json({ limit: '100kb' }));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));
adminApp.use(express.json({ limit: '100kb' }));
adminApp.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));
adminApp.get(['/', '/admin.html'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
adminApp.get('/style.css', (req, res) => res.sendFile(path.join(__dirname, 'public', 'style.css')));

app.get('/api/works', (req, res) => {
  const statuses = { lost: ['lost'], returned: ['returned'], all: ['lost', 'returned'] }[req.query.status] || ['lost'];
  const q = `%${clean(req.query.q, 100)}%`;
  const marks = statuses.map(() => '?').join(',');
  const works = db.prepare(`SELECT ${PUBLIC} FROM works WHERE status IN (${marks}) AND (title LIKE ? OR author LIKE ?) ORDER BY id DESC LIMIT 500`).all(...statuses, q, q);
  const rows = db.prepare("SELECT status, COUNT(*) AS n FROM works WHERE status IN ('lost','returned') GROUP BY status").all();
  res.json({ works, counts: Object.fromEntries(rows.map((r) => [r.status, r.n])) });
});

app.post('/api/works', rateLimit, upload.single('thumbnail'), (req, res) => {
  const title = clean(req.body.title, 200);
  const author = clean(req.body.author, 200);
  if (!title || !author || !req.file) return res.status(400).json({ error: '제목, 작가명, 썸네일(PNG, JPG, WEBP)은 필수입니다.' });
  const kpId = extractKpId({ kp: req.body.kakaopage, filename: req.file.originalname });
  if (kpId) {
    const dup = db.prepare("SELECT id, title, author, status FROM works WHERE kp_id = ? AND status != 'rejected'").get(kpId);
    if (dup) {
      const isPublic = dup.status === 'lost' || dup.status === 'returned';
      return res.status(409).json({ error: isPublic ? '이미 등록된 작품입니다.' : '같은 작품이 이미 검토 중입니다.', work: isPublic ? dup : undefined });
    }
  }
  const info = db.prepare("INSERT INTO works (title, author, thumb, kp_id, wayback_url, note, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')")
    .run(title, author, saveImage(req.file), kpId, cleanUrl(req.body.wayback_url), clean(req.body.note, 1000) || null);
  res.status(201).json({ id: info.lastInsertRowid, status: 'pending' });
});

app.post('/api/works/:id/reports', rateLimit, (req, res) => {
  const work = db.prepare("SELECT id FROM works WHERE id = ? AND status = 'lost'").get(req.params.id);
  if (!work) return res.status(404).json({ error: '작품을 찾을 수 없습니다.' });
  const url = cleanUrl(req.body.url);
  if (!url) return res.status(400).json({ error: '볼 수 있는 곳의 주소(http로 시작)를 적어 주세요.' });
  db.prepare('INSERT INTO reports (work_id, url, note) VALUES (?, ?, ?)').run(work.id, url, clean(req.body.note, 1000) || null);
  res.status(201).json({ ok: true });
});

adminApp.get('/api/admin/queue', admin, (req, res) => {
  const works = db.prepare("SELECT * FROM works WHERE status = 'pending' ORDER BY id").all();
  const reports = db.prepare(`SELECT r.id, r.url, r.note, r.created_at, w.id AS work_id, w.title, w.author, w.thumb, w.kp_id FROM reports r JOIN works w ON w.id = r.work_id WHERE r.status = 'pending' ORDER BY r.id`).all();
  res.json({ works, reports });
});

adminApp.post('/api/admin/works/:id/decision', admin, (req, res) => {
  const work = db.prepare("SELECT * FROM works WHERE id = ? AND status = 'pending'").get(req.params.id);
  if (!work) return res.status(404).json({ error: '검토 중인 작품이 아닙니다.' });
  if (!req.body.approve) {
    db.prepare("UPDATE works SET status = 'rejected', decided_at = datetime('now') WHERE id = ?").run(work.id);
    fs.unlink(path.join(UPLOAD_DIR, work.thumb), () => {});
    return res.json({ ok: true });
  }
  const kpId = extractKpId({ kp: req.body.kp_id }) || work.kp_id;
  if (kpId) {
    const dup = db.prepare("SELECT id, title FROM works WHERE kp_id = ? AND id != ? AND status IN ('lost','returned')").get(kpId, work.id);
    if (dup) return res.status(409).json({ error: `같은 카카오페이지 ID의 작품이 이미 공개돼 있습니다: ${dup.title}` });
  }
  db.prepare("UPDATE works SET status = 'lost', kp_id = ?, title = ?, author = ?, decided_at = datetime('now') WHERE id = ?")
    .run(kpId, clean(req.body.title, 200) || work.title, clean(req.body.author, 200) || work.author, work.id);
  res.json({ ok: true });
});

adminApp.post('/api/admin/reports/:id/decision', admin, (req, res) => {
  const report = db.prepare("SELECT * FROM reports WHERE id = ? AND status = 'pending'").get(req.params.id);
  if (!report) return res.status(404).json({ error: '검토 중인 제보가 아닙니다.' });
  const approve = Boolean(req.body.approve);
  db.transaction(() => {
    db.prepare("UPDATE reports SET status = ?, decided_at = datetime('now') WHERE id = ?").run(approve ? 'approved' : 'rejected', report.id);
    if (approve) db.prepare("UPDATE works SET status = 'returned', return_url = ?, returned_at = datetime('now') WHERE id = ?").run(report.url, report.work_id);
  })();
  res.json({ ok: true });
});

adminApp.post('/api/admin/import', admin, upload.array('images', 300), (req, res) => {
  const lines = String(req.body.manifest || '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return res.status(400).json({ error: '머리글과 한 줄 이상의 내용이 필요합니다.' });
  const head = lines[0].split('\t').map((s) => s.trim());
  const col = (name) => head.indexOf(name);
  const iId = col('카카오페이지 ID'), iTitle = col('제목'), iAuthor = col('작가');
  const iFile = col('파일명'), iMark = col('판매중지 표시'), iWb = col('웨이백 링크');
  if (iTitle < 0 || iAuthor < 0 || iFile < 0) return res.status(400).json({ error: "머리글에 '제목', '작가', '파일명' 열이 있어야 합니다." });
  const files = new Map();
  for (const f of req.files || []) {
    files.set(f.originalname.normalize('NFC'), f);
    files.set(utf8Name(f.originalname).normalize('NFC'), f);
  }
  const result = { added: 0, skipped: [] };
  const insert = db.prepare("INSERT INTO works (title, author, thumb, kp_id, wayback_url, status, decided_at) VALUES (?, ?, ?, ?, ?, 'lost', datetime('now'))");
  for (const line of lines.slice(1)) {
    const c = line.split('\t').map((s) => s.trim());
    const title = clean(c[iTitle], 200);
    const author = clean(c[iAuthor], 200);
    const skip = (reason) => result.skipped.push({ title, reason });
    if (!title || !author) { skip('제목 또는 작가 없음'); continue; }
    if (iMark >= 0 && c[iMark] !== '있음') { skip(c[iMark] || '판매중지 표시 값 없음'); continue; }
    const file = files.get(String(c[iFile] || '').normalize('NFC'));
    if (!file) { skip('이미지 없음'); continue; }
    const kpId = iId >= 0 ? extractKpId({ kp: c[iId] }) : null;
    if (kpId && db.prepare("SELECT 1 FROM works WHERE kp_id = ? AND status != 'rejected'").get(kpId)) { skip('이미 등록됨'); continue; }
    insert.run(title, author, saveImage(file), kpId, iWb >= 0 ? cleanUrl(c[iWb]) : null);
    result.added += 1;
  }
  res.json(result);
});

const errorHandler = (err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: '이미지는 3MB 이하의 PNG, JPG, WEBP만 올릴 수 있습니다.' });
  console.error(err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
};
app.use(errorHandler);
adminApp.use(errorHandler);

app.listen(PORT, () => console.log(`공개 http://localhost:${PORT}`));
adminApp.listen(ADMIN_PORT, '127.0.0.1', () => console.log(`관리자 http://127.0.0.1:${ADMIN_PORT}/admin.html`));
