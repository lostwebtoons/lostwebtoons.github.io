// 사라진 웹툰 Apps Script 백엔드
// 배포: 웹 앱, 실행=나, 액세스=모든 사용자
// 관리자 토큰은 스크립트 속성 ADMIN_TOKEN에 긴 무작위 문자열로 넣으세요. 코드에 적지 마세요.
const SHEET_ID = '1biG3jn53FAmcgNWzjD9NHbVB21VZwVODTeKOh96ip1c';
const FOLDER_ID = '1RH5hAM9XCs_14RYl-OGi03jlaHlD5Znb';
const HEAD = ['title', 'author', 'thumbId', 'kp_id', 'status', 'created_at', 'return_url', 'wayback_url', 'note', 'platform', 'cause', 'evidence_url', 'want_count', 'owner_note'];
const PUBLIC_FIELDS = ['title', 'author', 'thumbId', 'kp_id', 'status', 'return_url', 'wayback_url', 'platform', 'cause', 'evidence_url', 'want_count', 'owner_note'];
const PUBLIC_STATUSES = ['lost', 'seeking', 'returned'];
const CAUSES = ['플랫폼 종료', '작품 삭제', '판매중지', '모름'];
const REPORT_HEAD = ['created_at', 'type', 'kp_id', 'title', 'author', 'platform', 'url', 'note', 'status'];
const INQUIRY_HEAD = ['created_at', 'name', 'relation', 'email', 'title', 'request_type', 'message', 'status'];

function json_(obj, callback) {
  const s = JSON.stringify(obj);
  if (callback) return ContentService.createTextOutput(callback + '(' + s + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON);
}
function ss_() { return SpreadsheetApp.openById(SHEET_ID); }
function sheet_(name) {
  const ss = ss_();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}
function sheetIfExists_(name) { return ss_().getSheetByName(name); }
function str_(v, max) {
  const s = String(v == null ? '' : v).trim();
  return max ? s.slice(0, max) : s;
}
function norm_(v) { return str_(v).replace(/\s+/g, ' ').toLowerCase(); }
function platformNorm_(v) {
  const p = str_(v, 50);
  if (!p || p === '카카오페이지' || p === '카카오 통합' || p === '카카오') return '카카오웹툰';
  return p;
}
function httpOk_(v) { return /^https?:\/\/\S+$/i.test(str_(v)); }
function pick_(o, keys) {
  for (let i = 0; i < keys.length; i++) {
    if (o[keys[i]] !== undefined && o[keys[i]] !== '') return o[keys[i]];
  }
  return '';
}

// 시트 첫 줄 머리글을 읽는다. 비어 있으면 fallback을 적는다.
function headOf_(sh, fallback) {
  const lastCol = Math.max(sh.getLastColumn(), fallback.length);
  let head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return str_(h); });
  while (head.length && !head[head.length - 1]) head.pop();
  if (!head.length) {
    sh.getRange(1, 1, 1, fallback.length).setValues([fallback]);
    return fallback.slice();
  }
  return head;
}
// 작품 시트에 HEAD 열이 빠져 있으면 뒤에 덧붙인다(이미 있는 열은 건드리지 않음).
function mainHead_() {
  const sh = sheet_('시트1');
  const head = headOf_(sh, HEAD);
  const missing = HEAD.filter(function (h) { return head.indexOf(h) < 0; });
  if (missing.length) {
    sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]);
    return head.concat(missing);
  }
  return head;
}
function readMapped_(sh, fallbackHead) {
  const head = headOf_(sh, fallbackHead);
  const values = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < values.length; i++) {
    if (!values[i].some(function (c) { return c !== '' && c != null; })) continue;
    const o = { row: i + 1 };
    head.forEach(function (h, j) { if (h) o[h] = values[i][j]; });
    out.push(o);
  }
  return out;
}
function appendMapped_(sh, fallbackHead, values) {
  const head = headOf_(sh, fallbackHead);
  const row = head.map(function (h) { return values[h] !== undefined ? values[h] : ''; });
  sh.appendRow(row);
}
function setCellByHead_(sh, fallbackHead, row, field, value) {
  const head = headOf_(sh, fallbackHead);
  const idx = head.indexOf(field);
  if (idx >= 0) sh.getRange(row, idx + 1).setValue(value);
  return idx >= 0;
}

function rows_() {
  const head = mainHead_();
  const sh = sheet_('시트1');
  const values = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const o = { row: i + 1 };
    head.forEach(function (h, j) { o[h] = values[i][j]; });
    if (!str_(o.title)) continue;
    o.kp_id = String(o.kp_id || '');
    o.want_count = Number(o.want_count) || 0;
    o.platform = platformNorm_(o.platform);
    out.push(o);
  }
  return out;
}
function appendWork_(values) {
  const sh = sheet_('시트1');
  const head = mainHead_();
  sh.appendRow(head.map(function (h) { return values[h] !== undefined ? values[h] : ''; }));
}
function publicWork_(w) {
  const o = {};
  PUBLIC_FIELDS.forEach(function (f) { o[f] = w[f] === undefined ? '' : w[f]; });
  o.kp_id = String(o.kp_id || '');
  o.want_count = Number(o.want_count) || 0;
  o.platform = platformNorm_(o.platform);
  ['return_url', 'wayback_url', 'evidence_url'].forEach(function (f) {
    if (!httpOk_(o[f])) o[f] = '';
  });
  return o;
}
function adminOk_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN');
  return Boolean(expected) && token === expected;
}

function reportSheet_() {
  return sheetIfExists_('제보') || sheetIfExists_('reports') || sheet_('제보');
}
function normalizeReport_(r, sheetName) {
  return {
    row: r.row,
    sheet: sheetName,
    type: pick_(r, ['type', '종류', '제보종류', '구분']),
    kp_id: String(pick_(r, ['kp_id', '작품번호']) || ''),
    title: pick_(r, ['title', '작품명', '제목']),
    author: pick_(r, ['author', '작가', '작가명']),
    platform: pick_(r, ['platform', '연재처']),
    url: pick_(r, ['url', '링크', '주소', 'return_url', 'evidence_url', '근거링크']),
    note: pick_(r, ['note', '메모', '내용']),
    status: pick_(r, ['status', '상태']),
    created_at: pick_(r, ['created_at', '접수일시', '일시', '날짜']),
  };
}
function normalizeInquiry_(r) {
  return {
    row: r.row,
    name: pick_(r, ['name', '이름']),
    relation: pick_(r, ['relation', '관계', '작품과의 관계']),
    email: pick_(r, ['email', '이메일']),
    title: pick_(r, ['title', '작품명', '제목']),
    request_type: pick_(r, ['request_type', '요청종류', '요청 종류', '종류']),
    message: pick_(r, ['message', '내용']),
    status: pick_(r, ['status', '상태']),
    created_at: pick_(r, ['created_at', '접수일시', '일시', '날짜']),
  };
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const all = rows_();

  if (p.action === 'adminQueue') {
    if (!adminOk_(p.token)) return json_({ error: '관리자 인증에 실패했습니다.' }, p.callback);
    const rs = reportSheet_();
    const reports = readMapped_(rs, REPORT_HEAD)
      .map(function (r) { return normalizeReport_(r, rs.getName()); })
      .filter(function (r) { return r.status === 'pending'; });
    const inqSheet = sheetIfExists_('문의');
    const inquiries = inqSheet
      ? readMapped_(inqSheet, INQUIRY_HEAD).map(normalizeInquiry_).filter(function (r) { return r.status === 'pending'; })
      : [];
    return json_({ works: all.filter(function (w) { return w.status === 'pending'; }), reports: reports, inquiries: inquiries }, p.callback);
  }

  // 공개 조회: lost/seeking/returned의 공개 열만. pending/rejected/제보/문의/이메일은 내보내지 않는다.
  const publics = all.filter(function (w) { return PUBLIC_STATUSES.indexOf(w.status) >= 0; });
  const platforms = [];
  publics.forEach(function (w) { if (platforms.indexOf(w.platform) < 0) platforms.push(w.platform); });

  let scoped = publics;
  if (p.platform) scoped = scoped.filter(function (w) { return w.platform === platformNorm_(p.platform); });
  const counts = { lost: 0, seeking: 0, returned: 0 };
  scoped.forEach(function (w) { counts[w.status]++; });

  let works = scoped;
  if (p.status && p.status !== 'all') works = works.filter(function (w) { return w.status === p.status; });
  if (p.q) {
    const q = norm_(p.q);
    works = works.filter(function (w) { return norm_(w.title + ' ' + w.author).indexOf(q) >= 0; });
  }
  return json_({ works: works.map(publicWork_), counts: counts, platforms: platforms }, p.callback);
}

// 제출 횟수 제한: 같은 내용은 10분에 10회(want는 100회), action 전체는 10분에 60회(want는 300회).
function rateLimitError_(action, content) {
  const cache = CacheService.getScriptCache();
  const bucket = Math.floor(Date.now() / 600000);
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, action + '|' + content, Utilities.Charset.UTF_8);
  const hash = digest.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('').slice(0, 24);
  const checks = [
    { key: 'rlc:' + bucket + ':' + hash, limit: action === 'want' ? 100 : 10 },
    { key: 'rl:' + bucket + ':' + action, limit: action === 'want' ? 300 : 60 },
  ];
  for (let i = 0; i < checks.length; i++) {
    const n = Number(cache.get(checks[i].key)) || 0;
    if (n >= checks[i].limit) return '짧은 시간에 너무 많이 제출했습니다. 잠시 뒤에 다시 시도해 주세요.';
    cache.put(checks[i].key, String(n + 1), 600);
  }
  return '';
}
function notifyOwner_(subject, lines) {
  try {
    const email = Session.getEffectiveUser().getEmail();
    if (email) MailApp.sendEmail(email, '[사라진 웹툰] ' + subject, lines.join('\n'));
  } catch (err) {
    // 알림 실패가 제출 자체를 실패시키지 않는다.
  }
}
function uploadImage_(body) {
  if (!/^image\/(png|jpeg|webp)$/.test(body.mimeType || '')) throw new Error('PNG, JPG, WEBP 이미지만 올릴 수 있습니다.');
  if (String(body.imageBase64).length > 7000000) throw new Error('이미지가 너무 큽니다. 5MB 이하로 줄여 주세요.');
  const blob = Utilities.newBlob(Utilities.base64Decode(body.imageBase64), body.mimeType, str_(body.filename, 200) || 'thumb.jpg');
  const file = DriveApp.getFolderById(FOLDER_ID).createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getId();
}
function isDuplicate_(works, kpId, title, author, platform) {
  return works.some(function (w) {
    if (w.status === 'rejected') return false;
    if (kpId && w.kp_id === kpId) return true;
    return norm_(w.title) === norm_(title)
      && norm_(w.author) === norm_(author)
      && platformNorm_(w.platform) === platformNorm_(platform);
  });
}
function findWork_(works, body, statuses) {
  const kp = str_(body.kp_id).match(/\d{6,}/);
  const kpId = kp ? kp[0] : '';
  let pool = works;
  if (statuses) pool = pool.filter(function (w) { return statuses.indexOf(w.status) >= 0; });
  if (kpId) {
    const byKp = pool.filter(function (w) { return w.kp_id === kpId; })[0];
    if (byKp) return byKp;
  }
  return pool.filter(function (w) {
    return norm_(w.title) === norm_(body.title)
      && (!body.author || norm_(w.author) === norm_(body.author))
      && (!body.platform || platformNorm_(w.platform) === platformNorm_(body.platform));
  })[0] || null;
}

function register_(body) {
  const title = str_(body.title, 200);
  const author = str_(body.author, 200);
  if (!title || !author) return json_({ error: '제목과 작가명은 필수입니다.' });

  const rawPlatform = str_(body.platform, 50);
  // 카카오 경로: path가 kakao이거나, 구버전처럼 연재처 없이 온 경우.
  const kakaoPath = body.path === 'kakao' || (!body.path && (!rawPlatform || platformNorm_(rawPlatform) === '카카오웹툰'));
  if (!kakaoPath && !rawPlatform) return json_({ error: '연재처는 필수입니다.' });
  const platform = kakaoPath ? '카카오웹툰' : platformNorm_(rawPlatform);
  if (kakaoPath && !body.imageBase64) return json_({ error: '판매중지 표시가 있는 썸네일은 필수입니다.' });

  const cause = str_(body.cause, 50) || (kakaoPath ? '판매중지' : '모름');
  if (CAUSES.indexOf(cause) < 0) return json_({ error: '사라진 경위를 다시 골라 주세요.' });
  const evidenceUrl = str_(body.evidence_url, 2000);
  if (evidenceUrl && !httpOk_(evidenceUrl)) return json_({ error: '근거 링크는 http로 시작해야 합니다.' });
  const waybackUrl = str_(body.wayback_url, 2000);
  if (waybackUrl && !httpOk_(waybackUrl)) return json_({ error: '웨이백 링크는 http로 시작해야 합니다.' });
  const kpMatch = str_(body.kp_id).match(/\d{6,}/);
  const kpId = kpMatch ? kpMatch[0] : '';

  const rateError = rateLimitError_('register', [title, author, platform, kpId].join('|'));
  if (rateError) return json_({ error: rateError });
  if (isDuplicate_(rows_(), kpId, title, author, platform)) {
    return json_({ error: '이미 등록됐거나 검토 중인 작품입니다.' });
  }
  const thumbId = body.imageBase64 ? uploadImage_(body) : '';
  appendWork_({
    title: title, author: author, thumbId: thumbId, kp_id: kpId, status: 'pending',
    created_at: new Date(), return_url: '', wayback_url: waybackUrl,
    note: str_(body.note, 1000), platform: platform, cause: cause,
    evidence_url: evidenceUrl, want_count: 0, owner_note: '',
  });
  notifyOwner_('새 작품 제보: ' + title, [
    '제목: ' + title, '작가: ' + author, '연재처: ' + platform, '경위: ' + cause,
    kpId ? '카카오페이지 작품 번호: ' + kpId : '',
    evidenceUrl ? '근거 링크: ' + evidenceUrl : '',
    str_(body.note, 1000) ? '메모: ' + str_(body.note, 1000) : '',
    '시트에서 status를 lost/seeking/returned로 바꾸면 공개됩니다.',
  ].filter(Boolean));
  return json_({ ok: true, thumbId: thumbId });
}

function reportOrEvidence_(body, isEvidence) {
  const url = str_(isEvidence ? (body.evidence_url || body.url) : body.url, 2000);
  const note = str_(body.note, 1000);
  const title = str_(body.title, 200);
  const kpMatch = str_(body.kp_id).match(/\d{6,}/);
  const kpId = kpMatch ? kpMatch[0] : '';
  if (!title && !kpId) return json_({ error: '작품 정보가 없습니다.' });
  if (isEvidence) {
    if (!url && !note) return json_({ error: '링크나 메모 중 하나는 적어 주세요.' });
    if (url && !httpOk_(url)) return json_({ error: '근거 링크는 http로 시작해야 합니다.' });
  } else if (!httpOk_(url)) {
    return json_({ error: '볼 수 있는 곳의 주소(http로 시작)를 적어 주세요.' });
  }
  const action = isEvidence ? 'evidence' : 'report';
  const rateError = rateLimitError_(action, [kpId, title, url, note].join('|'));
  if (rateError) return json_({ error: rateError });

  const now = new Date();
  const type = isEvidence ? '근거 보태기' : '복귀 제보';
  const author = str_(body.author, 200);
  const platform = str_(body.platform, 50);
  const values = {
    created_at: now, '접수일시': now, '일시': now, '날짜': now,
    type: type, '종류': type, '제보종류': type, '구분': type,
    kp_id: kpId, '작품번호': kpId,
    title: title, '작품명': title, '제목': title,
    author: author, '작가': author, '작가명': author,
    platform: platform, '연재처': platform,
    url: url, '링크': url, '주소': url,
    note: note, '메모': note, '내용': note,
    status: 'pending', '상태': 'pending',
  };
  if (isEvidence) { values.evidence_url = url; values['근거링크'] = url; }
  else { values.return_url = url; }
  appendMapped_(reportSheet_(), REPORT_HEAD, values);
  notifyOwner_('새 ' + type + ': ' + title, [
    '작품: ' + title + (author ? ' (' + author + ')' : ''),
    platform ? '연재처: ' + platform : '',
    url ? '링크: ' + url : '',
    note ? '메모: ' + note : '',
  ].filter(Boolean));
  return json_({ ok: true });
}

function inquiry_(body) {
  const name = str_(body.name, 100);
  const relation = str_(body.relation, 100);
  const email = str_(body.email, 200);
  const title = str_(body.title, 200);
  const requestType = str_(body.request_type || body.type, 50);
  const message = str_(body.message, 3000);
  if (!name || !relation || !email || !title || !requestType || !message) {
    return json_({ error: '이름, 관계, 이메일, 작품명, 요청 종류, 내용을 모두 적어 주세요.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json_({ error: '이메일 주소를 다시 확인해 주세요.' });
  const rateError = rateLimitError_('inquiry', [email, title, message].join('|'));
  if (rateError) return json_({ error: rateError });

  const now = new Date();
  appendMapped_(sheet_('문의'), INQUIRY_HEAD, {
    created_at: now, '접수일시': now, '일시': now, '날짜': now,
    name: name, '이름': name,
    relation: relation, '관계': relation, '작품과의 관계': relation,
    email: email, '이메일': email,
    title: title, '작품명': title, '제목': title,
    request_type: requestType, '요청종류': requestType, '요청 종류': requestType, '종류': requestType,
    message: message, '내용': message,
    status: 'pending', '상태': 'pending',
  });
  notifyOwner_('새 권리자 문의: ' + title, [
    '이름: ' + name, '관계: ' + relation, '이메일: ' + email,
    '작품명: ' + title, '요청 종류: ' + requestType, '내용:', message,
  ]);
  return json_({ ok: true });
}

function want_(body) {
  const works = rows_();
  const target = findWork_(works, body, ['seeking']);
  if (!target) return json_({ error: '찾고 있는 작품 목록에서 찾지 못했습니다.' });
  const rateError = rateLimitError_('want', [target.kp_id, target.title, target.author, target.platform].join('|'));
  if (rateError) return json_({ error: rateError });
  const next = (Number(target.want_count) || 0) + 1;
  setCellByHead_(sheet_('시트1'), HEAD, target.row, 'want_count', next);
  return json_({ ok: true, want_count: next });
}

// 일괄 등록(관리자): items 배열 또는 manifest(탭 구분 표) + images.
// 연재처 열이 없으면 카카오웹툰으로 넣는다. 기본 상태는 lost.
const BULK_ALIASES = {
  title: ['title', '제목'], author: ['author', '작가', '작가명'],
  kp_id: ['kp_id', '카카오페이지 ID', '카카오페이지ID', '작품번호'],
  filename: ['filename', '파일명'], thumbId: ['thumbId', '썸네일ID'],
  wayback_url: ['wayback_url', '웨이백 링크', '웨이백링크'],
  platform: ['platform', '연재처'], cause: ['cause', '경위', '사라진 경위'],
  evidence_url: ['evidence_url', '근거링크', '근거 링크'],
  note: ['note', '메모'], status: ['status', '상태'],
  soldout: ['soldout', '판매중지 표시', '판매중지표시'],
  owner_note: ['owner_note', '작가 확인', '작가확인'],
};
function bulkItem_(raw, hasPlatformColumn, imagesByName, hasSoldoutColumn) {
  const item = {};
  Object.keys(BULK_ALIASES).forEach(function (key) { item[key] = pick_(raw, BULK_ALIASES[key]); });
  item.title = str_(item.title, 200);
  item.author = str_(item.author, 200);
  item.platform = hasPlatformColumn && str_(item.platform) ? platformNorm_(item.platform) : '카카오웹툰';
  item.cause = str_(item.cause, 50) || (item.platform === '카카오웹툰' ? '판매중지' : '모름');
  const kpMatch = str_(item.kp_id).match(/\d{6,}/);
  item.kp_id = kpMatch ? kpMatch[0] : '';
  item.status = PUBLIC_STATUSES.concat(['pending']).indexOf(str_(item.status)) >= 0 ? str_(item.status) : 'lost';
  item.hasSoldout = Boolean(hasSoldoutColumn);
  const img = raw.imageBase64 ? raw : imagesByName[str_(item.filename)];
  if (img && img.imageBase64) item.image = img;
  return item;
}
function bulk_(body) {
  if (!adminOk_(body.token)) return json_({ error: '관리자 인증에 실패했습니다.' });
  const imagesByName = {};
  if (Array.isArray(body.images)) {
    body.images.forEach(function (img) { if (img && img.filename) imagesByName[str_(img.filename)] = img; });
  } else if (body.images && typeof body.images === 'object') {
    Object.keys(body.images).forEach(function (name) { imagesByName[name] = body.images[name]; });
  }

  let rawItems = [];
  let hasPlatformColumn = false;
  let hasSoldoutColumn = false;
  if (Array.isArray(body.items)) {
    rawItems = body.items;
    hasPlatformColumn = rawItems.some(function (it) {
      return it && (it.platform !== undefined || it['연재처'] !== undefined);
    });
    hasSoldoutColumn = rawItems.some(function (it) {
      return it && BULK_ALIASES.soldout.some(function (k) { return it[k] !== undefined; });
    });
  } else if (body.manifest) {
    const lines = String(body.manifest).split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length < 2) return json_({ error: '머리글과 한 줄 이상의 내용이 필요합니다.' });
    const delim = lines[0].indexOf('\t') >= 0 ? '\t' : ',';
    const headers = lines[0].split(delim).map(function (h) { return str_(h); });
    hasPlatformColumn = headers.some(function (h) { return BULK_ALIASES.platform.indexOf(h) >= 0; });
    hasSoldoutColumn = headers.some(function (h) { return BULK_ALIASES.soldout.indexOf(h) >= 0; });
    rawItems = lines.slice(1).map(function (line) {
      const cells = line.split(delim);
      const o = {};
      headers.forEach(function (h, i) { o[h] = cells[i] || ''; });
      return o;
    });
  } else {
    return json_({ error: 'items 배열이나 manifest 표가 필요합니다.' });
  }
  if (rawItems.length > 300) return json_({ error: '한 번에 300건까지만 등록할 수 있습니다.' });

  const works = rows_();
  let added = 0;
  const skipped = [];
  rawItems.forEach(function (raw) {
    const item = bulkItem_(raw || {}, hasPlatformColumn, imagesByName, hasSoldoutColumn);
    if (!item.title || !item.author) { skipped.push({ title: item.title, reason: '제목/작가 없음' }); return; }
    if (item.hasSoldout && str_(item.soldout) !== '있음') {
      skipped.push({ title: item.title, reason: '판매중지 표시 없음' }); return;
    }
    if (CAUSES.indexOf(item.cause) < 0) { skipped.push({ title: item.title, reason: '경위 값 오류' }); return; }
    if (item.evidence_url && !httpOk_(item.evidence_url)) { skipped.push({ title: item.title, reason: '근거 링크 오류' }); return; }
    if (isDuplicate_(works, item.kp_id, item.title, item.author, item.platform)) {
      skipped.push({ title: item.title, reason: '이미 등록됨' }); return;
    }
    let thumbId = str_(item.thumbId, 200);
    if (!thumbId && item.image) {
      try { thumbId = uploadImage_(item.image); }
      catch (err) { skipped.push({ title: item.title, reason: err.message }); return; }
    }
    const values = {
      title: item.title, author: item.author, thumbId: thumbId, kp_id: item.kp_id,
      status: item.status, created_at: new Date(), return_url: '',
      wayback_url: httpOk_(item.wayback_url) ? str_(item.wayback_url, 2000) : '',
      note: str_(item.note, 1000), platform: item.platform, cause: item.cause,
      evidence_url: str_(item.evidence_url, 2000), want_count: 0,
      owner_note: str_(item.owner_note, 1000),
    };
    appendWork_(values);
    works.push(values);
    added++;
  });
  return json_({ ok: true, added: added, skipped: skipped });
}

function adminDecision_(body) {
  if (!adminOk_(body.token)) return json_({ error: '관리자 인증에 실패했습니다.' });
  const row = Number(body.row);
  if (!row || row < 2) return json_({ error: '행 번호가 없습니다.' });
  const sh = sheet_('시트1');
  const status = body.approve
    ? (PUBLIC_STATUSES.indexOf(body.status) >= 0 ? body.status : 'lost')
    : 'rejected';
  setCellByHead_(sh, HEAD, row, 'status', status);
  ['title', 'author', 'kp_id', 'platform', 'cause', 'evidence_url', 'owner_note', 'return_url', 'wayback_url']
    .forEach(function (f) {
      if (body[f] !== undefined) setCellByHead_(sh, HEAD, row, f, f === 'platform' ? platformNorm_(body[f]) : body[f]);
    });
  return json_({ ok: true, status: status });
}
function adminReportDecision_(body) {
  if (!adminOk_(body.token)) return json_({ error: '관리자 인증에 실패했습니다.' });
  const row = Number(body.row);
  if (!row || row < 2) return json_({ error: '행 번호가 없습니다.' });
  const sheetName = ['제보', 'reports'].indexOf(body.sheet) >= 0 ? body.sheet : reportSheet_().getName();
  const rs = sheet_(sheetName);
  const found = readMapped_(rs, REPORT_HEAD).filter(function (r) { return r.row === row; })[0];
  if (!found) return json_({ error: '제보를 찾지 못했습니다.' });
  const report = normalizeReport_(found, sheetName);
  const head = headOf_(rs, REPORT_HEAD);
  const statusField = head.indexOf('status') >= 0 ? 'status' : '상태';
  setCellByHead_(rs, REPORT_HEAD, row, statusField, body.approve ? 'approved' : 'rejected');
  if (body.approve) {
    const target = findWork_(rows_(), report, PUBLIC_STATUSES);
    if (target) {
      const sh = sheet_('시트1');
      if (String(report.type).indexOf('근거') >= 0) {
        if (httpOk_(report.url)) setCellByHead_(sh, HEAD, target.row, 'evidence_url', report.url);
      } else {
        setCellByHead_(sh, HEAD, target.row, 'status', 'returned');
        if (httpOk_(report.url)) setCellByHead_(sh, HEAD, target.row, 'return_url', report.url);
      }
    }
  }
  return json_({ ok: true });
}
function adminInquiryDecision_(body) {
  if (!adminOk_(body.token)) return json_({ error: '관리자 인증에 실패했습니다.' });
  const row = Number(body.row);
  if (!row || row < 2) return json_({ error: '행 번호가 없습니다.' });
  const sh = sheet_('문의');
  const head = headOf_(sh, INQUIRY_HEAD);
  const statusField = head.indexOf('status') >= 0 ? 'status' : '상태';
  setCellByHead_(sh, INQUIRY_HEAD, row, statusField, body.approve ? 'approved' : 'rejected');
  return json_({ ok: true });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ error: '요청 형식이 올바르지 않습니다.' });
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    switch (body.action) {
      case 'report': return reportOrEvidence_(body, false);
      case 'evidence': return reportOrEvidence_(body, true);
      case 'inquiry': return inquiry_(body);
      case 'want': return want_(body);
      case 'bulk': return bulk_(body);
      case 'adminDecision': return adminDecision_(body);
      case 'adminReportDecision': return adminReportDecision_(body);
      case 'adminInquiryDecision': return adminInquiryDecision_(body);
      case 'register':
      case undefined:
      case '':
        return register_(body);
      default:
        return json_({ error: '알 수 없는 요청입니다.' });
    }
  } catch (err) {
    return json_({ error: err && err.message ? err.message : '서버 오류가 발생했습니다.' });
  } finally {
    lock.releaseLock();
  }
}
