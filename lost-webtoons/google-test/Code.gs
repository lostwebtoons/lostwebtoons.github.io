// 사라진 웹툰 Apps Script 백엔드
// 배포: 웹 앱, 실행=나, 액세스=모든 사용자
// 관리자 토큰은 스크립트 속성 ADMIN_TOKEN에 긴 무작위 문자열로 넣으세요. 코드에 적지 마세요.
const SHEET_ID = '1biG3jn53FAmcgNWzjD9NHbVB21VZwVODTeKOh96ip1c';
const FOLDER_ID = '1RH5hAM9XCs_14RYl-OGi03jlaHlD5Znb';
const HEAD = ['title','author','thumbId','kp_id','status','created_at','return_url','wayback_url','note'];

function json_(obj, callback) {
  const s = JSON.stringify(obj);
  if (callback) return ContentService.createTextOutput(callback + '(' + s + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON);
}
function sheet_(name) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  return ss.getSheetByName(name) || ss.insertSheet(name);
}
function rows_() {
  const values = sheet_('시트1').getDataRange().getValues();
  const head = values.shift() || HEAD;
  return values.filter(r => r[0]).map((r, i) => {
    const o = { row: i + 2 };
    head.forEach((h, j) => o[h] = r[j]);
    o.kp_id = String(o.kp_id || '');
    return o;
  });
}
function doGet(e) {
  const p = (e && e.parameter) || {};
  const all = rows_();
  const counts = {
    lost: all.filter(w => w.status === 'lost').length,
    returned: all.filter(w => w.status === 'returned').length,
  };
  if (p.action === 'adminQueue') {
    if (!adminOk_(p.token)) return json_({ error: '관리자 인증에 실패했습니다.' }, p.callback);
    const reports = sheet_('reports').getDataRange().getValues().slice(1)
      .map((r, i) => ({ row: i + 2, kp_id: String(r[0]), title: r[1], url: r[2], note: r[3], status: r[4], created_at: r[5] }))
      .filter(r => r.status === 'pending');
    return json_({ works: all.filter(w => w.status === 'pending'), reports }, p.callback);
  }
  let works = all.filter(w => w.status === 'lost' || w.status === 'returned');
  if (p.status && p.status !== 'all') works = works.filter(w => w.status === p.status);
  if (p.q) works = works.filter(w => (w.title + w.author).indexOf(p.q) >= 0);
  return json_({ works, counts }, p.callback);
}
function adminOk_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN');
  return Boolean(expected) && token === expected;
}
function doPost(e) {
  const body = JSON.parse(e.postData.contents);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (body.action === 'report') {
      if (!/^https?:\/\//.test(body.url || '')) return json_({ error: '볼 수 있는 곳의 주소(http로 시작)를 적어 주세요.' });
      sheet_('reports').appendRow([body.kp_id || '', body.title || '', body.url, body.note || '', 'pending', new Date()]);
      return json_({ ok: true });
    }
    if (body.action === 'adminDecision') {
      if (!adminOk_(body.token)) return json_({ error: '관리자 인증에 실패했습니다.' });
      const sh = sheet_('시트1');
      sh.getRange(body.row, 5).setValue(body.approve ? 'lost' : 'rejected');
      return json_({ ok: true });
    }
    if (body.action === 'adminReportDecision') {
      if (!adminOk_(body.token)) return json_({ error: '관리자 인증에 실패했습니다.' });
      const rs = sheet_('reports');
      rs.getRange(body.row, 5).setValue(body.approve ? 'approved' : 'rejected');
      if (body.approve) {
        const kp = String(rs.getRange(body.row, 1).getValue());
        const url = rs.getRange(body.row, 3).getValue();
        const target = rows_().find(w => w.kp_id === kp && w.status === 'lost');
        if (target) {
          sheet_('시트1').getRange(target.row, 5).setValue('returned');
          sheet_('시트1').getRange(target.row, 7).setValue(url);
        }
      }
      return json_({ ok: true });
    }
    // 기본: 등록
    if (!body.title || !body.author || !body.imageBase64) return json_({ error: '제목, 작가명, 썸네일은 필수입니다.' });
    if (body.kp_id && rows_().some(w => w.kp_id === String(body.kp_id) && w.status !== 'rejected')) {
      return json_({ error: '이미 등록됐거나 검토 중인 작품입니다.' });
    }
    const blob = Utilities.newBlob(Utilities.base64Decode(body.imageBase64), body.mimeType || 'image/jpeg', body.filename || 'thumb.jpg');
    const file = DriveApp.getFolderById(FOLDER_ID).createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    sheet_('시트1').appendRow([body.title, body.author, file.getId(), body.kp_id || '', 'pending', new Date(), '', body.wayback_url || '', body.note || '']);
    return json_({ ok: true, thumbId: file.getId() });
  } finally {
    lock.releaseLock();
  }
}
