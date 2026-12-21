const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const thumbUrl = (w) => (w.thumbId ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(w.thumbId)}&sz=w400` : '');
const platformOf = (w) => (w.platform && String(w.platform).trim()) || '카카오웹툰';
const isHttpUrl = (u) => /^https?:\/\//i.test(String(u || '').trim());
const STATUS_TEXT = { lost: '사라진 작품', seeking: '찾고 있어요', returned: '돌아온 작품' };

function jsonp(params) {
  return new Promise((resolve, reject) => {
    const cb = 'cb' + Math.random().toString(36).slice(2);
    const script = document.createElement('script');
    const timer = setTimeout(() => { cleanup(); reject(new Error('서버 응답이 늦습니다.')); }, 30000);
    function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error('서버에 연결하지 못했습니다.')); };
    const qs = new URLSearchParams({ ...params, callback: cb });
    script.src = `${window.API_BASE}?${qs}`;
    document.head.append(script);
  });
}
async function postJson(body) {
  const res = await fetch(window.API_BASE, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (data.error) throw new Error(data.error);
  if (!res.ok) throw new Error('요청에 실패했습니다.');
  return data;
}
// 검색어 정규화: 대소문자 무시, 앞뒤·연속 공백 정리.
const normalizeSearch = (v) => String(v || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
function matchesQuery(w, q) {
  const needle = normalizeSearch(q);
  if (!needle) return true;
  const haystack = normalizeSearch(`${w.title || ''} ${w.author || ''}`);
  // 띄어쓰기 유무와 관계없이 찾도록 공백을 뺀 형태도 함께 비교한다.
  return haystack.includes(needle) || haystack.replace(/ /g, '').includes(needle.replace(/ /g, ''));
}
const worksFrom = (data) => (Array.isArray(data) ? data : (data && data.works) || []);
// 공개 작품 전체를 한 번만 받아 메모리에 둔다. 탭·검색·필터·제목 추천은 브라우저에서 처리한다.
async function fetchAllWorks() {
  const data = await jsonp({ status: 'all', q: '', platform: '' });
  if (data && data.error) throw new Error(data.error);
  return worksFrom(data);
}
// 정적 스냅샷(works.json)을 먼저 그려 첫 화면을 빠르게 보여 준다.
async function fetchSnapshotWorks() {
  const res = await fetch('works.json');
  if (!res.ok) throw new Error('스냅샷이 없습니다.');
  return worksFrom(await res.json());
}
const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: text });
const workRef = (w) => ({ kp_id: w.kp_id || '', title: w.title, author: w.author, platform: platformOf(w) });

let currentStatus = 'lost';
let currentPlatform = '';
let allWorks = [];
let worksLoaded = false;
let worksLoadError = '';
let platformSignature = null;

function emptyTile(w, className) {
  return el('span', { className: className || 'empty-tile', textContent: w.title });
}
function thumbNode(w, className) {
  if (!w.thumbId) return emptyTile(w, className === 'detail-thumb' ? 'empty-tile detail-empty' : 'empty-tile');
  const img = el('img', { className: className || '', src: thumbUrl(w), alt: `${w.title} 썸네일`, loading: 'lazy', referrerPolicy: 'no-referrer' });
  img.setAttribute('referrerpolicy', 'no-referrer');
  img.addEventListener('error', () => {
    img.replaceWith(emptyTile(w, className === 'detail-thumb' ? 'empty-tile detail-empty' : 'empty-tile'));
  });
  return img;
}

function renderPlatformFilter(platforms) {
  const wrap = $('#platformFilterWrap');
  const select = $('#platformFilter');
  const list = [...new Set((platforms || []).filter(Boolean))];
  const signature = list.join('\u0000');
  if (signature === platformSignature) return;
  platformSignature = signature;
  // 연재처가 한 종류뿐이면 필터를 숨긴다.
  wrap.hidden = list.length <= 1;
  if (wrap.hidden) {
    if (currentPlatform) currentPlatform = '';
    return;
  }
  const prev = currentPlatform;
  select.replaceChildren(
    el('option', { value: '', textContent: '전체' }),
    ...list.map((p) => el('option', { value: p, textContent: p }))
  );
  select.value = list.includes(prev) ? prev : '';
  currentPlatform = select.value;
}

function renderGrid() {
  const q = $('#search').value.trim();
  const empty = $('#empty');
  const counts = { lost: 0, seeking: 0, returned: 0 };
  allWorks.forEach((w) => { if (w.status in counts) counts[w.status] += 1; });
  if (worksLoaded || allWorks.length > 0) {
    $('#countLost').textContent = counts.lost;
    $('#countSeeking').textContent = counts.seeking;
    $('#countReturned').textContent = counts.returned;
    renderPlatformFilter([...new Set(allWorks.map(platformOf))]);
  }
  const works = allWorks.filter((w) =>
    (currentStatus === 'all' || w.status === currentStatus) &&
    (!currentPlatform || platformOf(w) === currentPlatform) &&
    matchesQuery(w, q));
  const grid = $('#grid');
  grid.replaceChildren(
    ...works.map((w) => {
      const card = el('button', { className: 'card', title: `${w.title} (${w.author})` },
        thumbNode(w),
        el('span', { className: 'card-title', textContent: w.title }));
      if (w.status === 'returned') card.append(el('span', { className: 'badge', textContent: '볼 수 있어요' }));
      if (w.status === 'seeking' && Number(w.want_count) > 0) {
        card.append(el('span', { className: 'badge seeking', textContent: `찾는 사람 ${Number(w.want_count)}` }));
      }
      card.addEventListener('click', () => openDetail(w));
      return card;
    })
  );
  $('#tabDesc').textContent = (TAB_TEXT[currentStatus] || {}).desc || '';
  if (works.length > 0) { empty.hidden = true; return; }
  empty.hidden = false;
  if (!worksLoaded && !worksLoadError && allWorks.length === 0) {
    empty.replaceChildren(el('p', { textContent: '작품을 불러오는 중입니다.' }));
  } else if (worksLoadError && allWorks.length === 0) {
    empty.replaceChildren(el('p', { textContent: worksLoadError }));
  } else if (q || currentPlatform) {
    empty.replaceChildren(el('p', { textContent: TAB_TEXT.searchEmpty }));
  } else {
    const t = TAB_TEXT[currentStatus] || { empty: [] };
    const kids = t.empty.map((line) => el('p', { textContent: line }));
    if (t.emptyButton) {
      const btn = el('button', { type: 'button', className: 'primary', textContent: '사라진 작품 제보' });
      btn.addEventListener('click', () => {
        document.querySelector('input[name="regPath"][value="other"]').checked = true;
        applyRegPath();
        $('#register').showModal();
      });
      kids.push(btn);
    }
    empty.replaceChildren(...kids);
  }
}

async function loadWorks() {
  renderGrid();
  try {
    const snapshot = await fetchSnapshotWorks();
    if (snapshot.length > 0) {
      allWorks = snapshot;
      renderGrid();
    }
  } catch { /* 스냅샷이 없거나 비어 있으면 Apps Script 응답을 기다린다. */ }
  try {
    allWorks = await fetchAllWorks();
    worksLoaded = true;
    worksLoadError = '';
  } catch (err) {
    if (allWorks.length > 0) {
      // 스냅샷이라도 있으면 그대로 보여 준다.
      worksLoaded = true;
      console.warn('최신 목록을 받지 못해 스냅샷을 표시합니다.', err);
    } else {
      worksLoadError = err.message;
    }
  }
  renderGrid();
}

document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    currentStatus = tab.dataset.status;
    renderGrid();
  })
);
$('#search').addEventListener('input', renderGrid);
$('#platformFilter').addEventListener('change', (e) => {
  currentPlatform = e.target.value;
  renderGrid();
});
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

function toggleForm(body, label, buildForm) {
  const msg = el('p', { className: 'msg' });
  msg.setAttribute('role', 'status');
  const form = buildForm(msg);
  form.hidden = true;
  const toggle = el('button', { type: 'button', textContent: label });
  toggle.addEventListener('click', () => {
    form.hidden = false;
    toggle.hidden = true;
    const first = form.querySelector('input, textarea');
    if (first) first.focus();
  });
  body.append(toggle, form, msg);
  return msg;
}

function openDetail(w) {
  const body = $('#detailBody');
  const links = el('div', { className: 'links' });
  if (w.kp_id) links.append(link(`https://page.kakao.com/content/${encodeURIComponent(w.kp_id)}`, '카카오페이지 작품 페이지 (로그인 상태여야 확인 가능합니다.)'));
  if (isHttpUrl(w.wayback_url)) links.append(link(w.wayback_url, '웨이백 머신 기록 보기'));
  if (isHttpUrl(w.evidence_url)) links.append(link(w.evidence_url, '근거 보기'));
  if (w.status === 'returned' && isHttpUrl(w.return_url)) links.append(link(w.return_url, '지금 볼 수 있는 곳'));

  const meta = el('dl', { className: 'meta' });
  const addMeta = (term, value) => {
    if (!value) return;
    meta.append(el('dt', { textContent: term }), el('dd', { textContent: value }));
  };
  addMeta('상태', STATUS_TEXT[w.status] || w.status);
  addMeta('연재처', platformOf(w));
  addMeta('사라진 경위', w.cause);

  body.replaceChildren(
    thumbNode(w, 'detail-thumb'),
    el('h2', { textContent: w.title }),
    el('p', { textContent: w.author }),
    meta,
    links
  );
  if (w.owner_note) {
    body.append(el('p', { className: 'owner-note' },
      el('strong', { textContent: '작가 확인: ' }),
      document.createTextNode(String(w.owner_note))));
  }

  if (w.status === 'seeking') {
    const key = `want:${w.kp_id || `${w.title}|${w.author}|${platformOf(w)}`}`;
    const count = el('span', { textContent: ` (${Number(w.want_count) || 0})` });
    const btn = el('button', { type: 'button', className: 'primary' },
      document.createTextNode('나도 찾아요'), count);
    const msg = el('p', { className: 'msg' });
    msg.setAttribute('role', 'status');
    let wanted = false;
    try { wanted = localStorage.getItem(key) === '1'; } catch { wanted = false; }
    if (wanted) {
      btn.disabled = true;
      msg.className = 'msg ok';
      msg.textContent = '이미 눌렀습니다.';
    }
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const data = await postJson({ action: 'want', ...workRef(w) });
        const n = Number(data.want_count);
        if (!Number.isNaN(n)) {
          w.want_count = n;
          count.textContent = ` (${n})`;
        }
        try { localStorage.setItem(key, '1'); } catch { /* 저장 실패해도 서버 반영은 유지 */ }
        msg.className = 'msg ok';
        msg.textContent = '찾는 사람이 한 명 늘었습니다.';
      } catch (err) {
        btn.disabled = false;
        msg.className = 'msg error';
        msg.textContent = err.message;
      }
    });
    body.append(btn, msg);
  }

  if (w.status === 'lost' || w.status === 'seeking') {
    toggleForm(body, '다시 볼 수 있게 됐어요', (msg) => {
      const url = el('input', { type: 'url', required: true, placeholder: '볼 수 있는 곳의 주소 (https://...)' });
      url.setAttribute('aria-label', '볼 수 있는 곳의 주소');
      const note = el('input', { placeholder: '메모 (선택)', maxLength: 1000 });
      note.setAttribute('aria-label', '메모');
      const hint = el('p', { className: 'hint', textContent: '불법 유통 사이트 주소는 받지 않습니다.' });
      const form = el('form', {}, url, hint, note, el('button', { className: 'primary', type: 'submit', textContent: '제보 보내기' }));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isHttpUrl(url.value)) {
          msg.className = 'msg error';
          msg.textContent = 'http로 시작하는 주소를 적어 주세요.';
          return;
        }
        try {
          await postJson({ action: 'report', ...workRef(w), url: url.value.trim(), note: note.value.trim() });
          form.hidden = true;
          msg.className = 'msg ok';
          msg.textContent = '제보 감사합니다. 확인 후 반영됩니다.';
        } catch (err) {
          msg.className = 'msg error';
          msg.textContent = err.message;
        }
      });
      return form;
    });

    toggleForm(body, '이 작품에 대해 아는 게 있어요', (msg) => {
      const url = el('input', { type: 'url', placeholder: '관련 링크 (종료 공지, 기사, 웨이백 머신 기록 등. 선택)' });
      url.setAttribute('aria-label', '관련 링크');
      const note = el('textarea', { placeholder: '아는 내용을 적어 주세요. 연재 시기, 사라진 때, 사정 등 무엇이든 좋습니다.', maxLength: 1000, rows: 2 });
      note.setAttribute('aria-label', '메모');
      const hint = el('p', { className: 'hint', textContent: '불법 유통 사이트 주소는 받지 않습니다.' });
      const form = el('form', {}, url, hint, note, el('button', { className: 'primary', type: 'submit', textContent: '보내기' }));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!url.value.trim() && !note.value.trim()) {
          msg.className = 'msg error';
          msg.textContent = '링크나 메모 중 하나는 적어 주세요.';
          return;
        }
        if (url.value.trim() && !isHttpUrl(url.value)) {
          msg.className = 'msg error';
          msg.textContent = '링크는 http로 시작해야 합니다.';
          return;
        }
        try {
          await postJson({ action: 'evidence', ...workRef(w), url: url.value.trim(), evidence_url: url.value.trim(), note: note.value.trim() });
          form.hidden = true;
          msg.className = 'msg ok';
          msg.textContent = '알려 주셔서 감사합니다. 확인 후 반영됩니다.';
        } catch (err) {
          msg.className = 'msg error';
          msg.textContent = err.message;
        }
      });
      return form;
    });
  }
  $('#detail').showModal();
}

// 제보 창
let thumbFile = null;
const regMsg = $('#regMsg');
const setMsg = (text, cls) => { regMsg.textContent = text; regMsg.className = cls || ''; };
const regPath = () => document.querySelector('input[name="regPath"]:checked').value;

function applyRegPath() {
  const kakao = regPath() === 'kakao';
  $('#kakaoHelp').hidden = !kakao;
  $('#kakaoFields').hidden = !kakao;
  $('#otherFields').hidden = kakao;
  $('#thumbLabel').textContent = kakao ? '판매중지 썸네일 (필수)' : '이미지 (선택)';
  setMsg('');
}
document.querySelectorAll('input[name="regPath"]').forEach((r) => r.addEventListener('change', applyRegPath));
const PLATFORM_GROUPS = [
  { label: '사라진 플랫폼', items: ['피너툰','만화경','버프툰','케이툰','코미카','폭스툰','스푼코믹스','야후 만화','파란','그 밖의 사라진 플랫폼 (직접 입력)'] },
  { label: '운영 중인 플랫폼에서 내려간 작품', items: ['네이버웹툰','네이버시리즈','카카오페이지','레진코믹스','리디','탑툰','투믹스','봄툰','미스터블루','그 밖의 운영 중인 플랫폼 (직접 입력)'] },
];
function buildPlatformOptions() {
  const sel = $('#regPlatform');
  sel.replaceChildren(...PLATFORM_GROUPS.map((g) => {
    const og = document.createElement('optgroup');
    og.label = g.label;
    og.append(...g.items.map((p) => el('option', { value: p, textContent: p })));
    return og;
  }));
}
buildPlatformOptions();
$('#regPlatform').addEventListener('change', (e) => {
  $('#regPlatformOtherWrap').hidden = !e.target.value.includes('(직접 입력)');
  const group = e.target.selectedOptions[0]?.parentElement?.label || '';
  $('#regCause').value = group === '사라진 플랫폼' ? '플랫폼 종료' : '모름';
});

function setThumb(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    setMsg('PNG, JPG, WEBP 이미지만 올릴 수 있습니다.', 'error');
    return;
  }
  thumbFile = file;
  const preview = $('#preview');
  preview.src = URL.createObjectURL(file);
  preview.hidden = false;
  setMsg('');
  const m = (file.name || '').normalize('NFC').match(/^(\d{6,})[_\s-]+(.+)\.[a-z]+$/i);
  if (m && regPath() === 'kakao') {
    if (!$('#regKp').value) $('#regKp').value = m[1];
    if (!$('#regTitle').value) { $('#regTitle').value = m[2]; suggest(); }
  }
}
$('#openRegister').addEventListener('click', () => { applyRegPath(); $('#register').showModal(); });
$('#file').addEventListener('change', (e) => setThumb(e.target.files[0]));
const drop = $('#drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  setThumb(e.dataTransfer.files[0]);
});
document.addEventListener('paste', (e) => {
  if (!$('#register').open) return;
  const item = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
  if (item) { e.preventDefault(); setThumb(item.getAsFile()); }
});
function suggest() {
  const q = $('#regTitle').value.trim();
  const list = $('#suggest');
  if (normalizeSearch(q).length < 2) return list.replaceChildren();
  const works = allWorks.filter((w) => matchesQuery(w, q)).slice(0, 5);
  list.replaceChildren(
    ...works.map((w) => {
      const li = el('li', { textContent: `이미 등록된 작품: ${w.title} (${w.author})` });
      li.addEventListener('click', () => { $('#register').close(); openDetail(w); });
      return li;
    })
  );
}
$('#regTitle').addEventListener('input', suggest);

async function imagePayload() {
  if (!thumbFile) return {};
  const objectUrl = URL.createObjectURL(thumbFile);
  let bitmap = null;
  try {
    try {
      bitmap = await createImageBitmap(thumbFile, { imageOrientation: 'from-image' });
    } catch {
      bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'));
        img.src = objectUrl;
      });
    }
    const srcW = bitmap.width || bitmap.naturalWidth;
    const srcH = bitmap.height || bitmap.naturalHeight;
    if (!srcW || !srcH) throw new Error('이미지를 읽지 못했습니다.');
    const scale = Math.min(1, 600 / srcW);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지를 줄이지 못했습니다.'))), 'image/jpeg', 0.85));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
    const baseName = (thumbFile.name || 'capture').replace(/\.[^.]*$/, '') || 'capture';
    return { filename: `${baseName}.jpg`, mimeType: 'image/jpeg', imageBase64: btoa(bin) };
  } finally {
    if (bitmap && bitmap.close) bitmap.close();
    URL.revokeObjectURL(objectUrl);
  }
}

$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const path = regPath();
  const title = $('#regTitle').value.trim();
  const author = $('#regAuthor').value.trim();
  if (!title || !author) return setMsg('제목과 작가명은 필수입니다.', 'error');

  let payload;
  if (path === 'kakao') {
    if (!thumbFile) return setMsg('판매중지 표시가 있는 썸네일을 넣어 주세요.', 'error');
    const wayback = $('#regWayback').value.trim();
    if (wayback && !isHttpUrl(wayback)) return setMsg('웨이백 링크는 http로 시작해야 합니다.', 'error');
    payload = {
      action: 'register', path, title, author,
      platform: '카카오웹툰', cause: '판매중지', evidence_url: '',
      kp_id: String($('#regKp').value || '').match(/\d{6,}/)?.[0] || '',
      wayback_url: wayback, note: $('#regNote').value.trim(),
    };
  } else {
    const platform = $('#regPlatform').value.includes('(직접 입력)')
      ? $('#regPlatformOther').value.trim()
      : $('#regPlatform').value;
    if (!platform) return setMsg('연재처를 적어 주세요.', 'error');
    const evidence = $('#regEvidence').value.trim();
    if (evidence && !isHttpUrl(evidence)) return setMsg('링크는 http로 시작해야 합니다.', 'error');
    payload = {
      action: 'register', path, title, author,
      platform, cause: $('#regCause').value, evidence_url: evidence,
      kp_id: '', wayback_url: '', note: $('#regPeriodNote').value.trim(),
    };
  }
  try {
    await postJson({ ...payload, ...(await imagePayload()) });
    e.target.reset();
    document.querySelector('input[name="regPath"][value="kakao"]').checked = true;
    applyRegPath();
    thumbFile = null;
    $('#preview').hidden = true;
    $('#suggest').replaceChildren();
    setMsg('제보되었습니다. 확인 후 공개됩니다.', 'ok');
  } catch (err) {
    setMsg(err.message, 'error');
  }
});

// 권리자 문의
const openInquiry = () => $('#inquiry').showModal();
$('#openInquiry').addEventListener('click', openInquiry);
$('#openInquiryFooter').addEventListener('click', openInquiry);
$('#inquiryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#inqMsg');
  try {
    await postJson({
      action: 'inquiry',
      name: $('#inqName').value.trim(),
      relation: $('#inqRelation').value.trim(),
      email: $('#inqEmail').value.trim(),
      title: $('#inqTitle').value.trim(),
      request_type: $('#inqType').value,
      message: $('#inqMessage').value.trim(),
    });
    e.target.reset();
    msg.className = 'ok';
    msg.textContent = '접수되었습니다. 적어 주신 이메일로 답변드립니다.';
  } catch (err) {
    msg.className = 'error';
    msg.textContent = err.message;
  }
});

applyRegPath();

// 에이전트 지시문: 사이트 주소는 config.js의 SITE_URL 한 곳에서 가져온다.
const agentPromptText = `'사라진 웹툰' 사이트에 올릴 자료를 만들어 주세요.
작품 제목: (여기에 작품 제목을 적기)

1. 먼저 ${window.SITE_URL} 에서 이 작품이 이미 등록돼 있는지 제목으로 검색합니다. 이미 있으면 "이미 등록된 작품"이라고만 알려 주고 끝냅니다.
2. 카카오페이지에 로그인된 브라우저에서 '작품 제목 + 카카오웹툰'으로 검색하고, 검색 결과의 카카오웹툰 링크를 엽니다. 카카오페이지의 해당 작품 페이지로 자동 연결됩니다.
3. 주소창의 page.kakao.com/content/ 뒤 숫자가 작품 번호입니다. 적어 둡니다.
4. 썸네일 왼쪽 위에 '판매중지' 표시가 있는지 확인합니다.
   - 표시가 없으면 캡처하지 말고 "판매중지 표시 없음"이라고 알려 주세요.
5. 표시가 있으면 썸네일 부분만 캡처합니다. 표시가 잘리지 않게, 주변 화면은 들어가지 않게 합니다.
6. 파일 이름을 작품번호_제목.png 로 저장합니다. (예: 71010799_백조만화방.png)
   제목에 파일 이름으로 쓸 수 없는 문자( \ / : * ? " < > | )가 있으면 뺍니다.
7. 아래 내용을 정리해서 캡처 파일과 함께 저에게 주세요.
   - 제목 (화면에 보이는 그대로)
   - 작가명 (화면에 보이는 그대로)
   - 작품 번호
   - 카카오페이지 주소
   - 캡처 파일 이름

제목과 작가명은 추측해서 채우지 말고, 페이지가 열리지 않으면 본 내용을 그대로 알려 주세요.`;
const agentPromptEl = document.querySelector('#agentPrompt');
if (agentPromptEl) agentPromptEl.textContent = agentPromptText;
const copyBtn = document.querySelector('#copyAgentPrompt');
if (copyBtn) copyBtn.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(agentPromptText); copyBtn.textContent = '복사됨'; }
  catch { copyBtn.textContent = '복사 실패'; }
  setTimeout(() => { copyBtn.textContent = '복사'; }, 2000);
});

// ===== 설명 글: 문구는 여기 한 곳에서만 고친다 =====
const CHECK_HOWTO = {
  intro: '판매중지된 작품은 카카오페이지 안에서 검색해도 나오지 않습니다. 작품 페이지는 남아 있지만 찾아 들어가는 길이 막혀 있기 때문입니다. 아래 방법으로 확인할 수 있습니다.',
  here: '이곳에 실린 작품: 작품 화면의 \'카카오페이지 작품 페이지\' 링크를 누르면 바로 열립니다.',
  elsewhere: '그 밖의 작품:',
  steps: [
    '카카오페이지에 로그인합니다.',
    '검색 사이트에서 \'작품 제목 + 카카오웹툰\'으로 검색합니다.',
    '검색 결과의 카카오웹툰 링크를 누르면 카카오페이지의 해당 작품 페이지로 자동 연결됩니다.',
    '썸네일에 \'판매중지\' 표시가 있으면 판매중지된 작품입니다.',
  ],
  outro: '로그인하지 않으면 작품 페이지가 열리지 않을 수 있습니다.',
};
function checkHowtoNode() {
  const box = el('div', {});
  box.append(
    el('p', { textContent: CHECK_HOWTO.intro }),
    el('p', { textContent: '· ' + CHECK_HOWTO.here }),
    el('p', { textContent: '· ' + CHECK_HOWTO.elsewhere }),
    el('ol', {}, ...CHECK_HOWTO.steps.map((s) => el('li', { textContent: s }))),
    el('p', { textContent: CHECK_HOWTO.outro })
  );
  return box;
}

const TAB_TEXT = {
  lost: { desc: '사라진 작품: 판매중지가 확인된 작품입니다. 썸네일의 \'판매중지\' 표시는 카카오페이지에서 캡처한 것입니다.',
          empty: ['아직 등록된 작품이 없습니다.'] },
  seeking: { desc: '다시 보고 싶은데 어디에서도 찾을 수 없는 웹툰을 모읍니다. 카카오웹툰 통합과 관계없이, 어느 플랫폼에서 연재됐든 제보할 수 있습니다. 사라졌다는 근거가 아직 확인되지 않은 작품이 이곳에 실리고, 근거가 확인되면 \'사라진 작품\'으로, 다시 볼 수 있는 곳이 확인되면 \'돌아온 작품\'으로 옮깁니다.',
             empty: ['아직 등록된 작품이 없습니다.', '기억나는 제목과 작가만으로도 제보할 수 있습니다.'], emptyButton: true },
  returned: { desc: '돌아온 작품: 판매가 재개됐거나 다른 곳에서 다시 볼 수 있게 된 작품입니다. 작품을 누르면 볼 수 있는 곳이 나옵니다.',
              empty: ['아직 돌아온 작품이 없습니다.', '사라진 작품을 다시 볼 수 있는 곳을 발견하면 작품 화면에서 알려 주세요.'] },
  searchEmpty: '검색 결과가 없습니다.',
};
const ABOUT = {
  title: '사라진 웹툰',
  intro: [
    '2026년 11월, 카카오웹툰이 카카오페이지로 통합되면서 60편이 넘는 웹툰이 \'판매중지\' 상태가 되었습니다. 통합 직전까지 볼 수 있던 작품들로 추정됩니다. 이미 구매한 회차가 아니면 이제 읽을 방법이 없습니다.',
    '이곳은 그렇게 사라진 웹툰을 기록하는 곳입니다. 어떤 작품이 사라졌는지 남겨 두고, 다시 볼 수 있게 되면 그 소식도 함께 기록합니다.',
  ],
  sections: [
    { heading: '무엇을 기록하나요', lines: [
      '· 사라진 작품: 판매중지가 확인된 작품입니다. 통합 카카오페이지에서 확인 가능한 썸네일의 \'판매중지\' 표시를 근거로 삼습니다.',
      '· 돌아온 작품: 판매가 재개됐거나 다른 곳에서 다시 볼 수 있게 된 작품입니다.',
      '· 찾고 있어요: 다시 보고 싶지만 사라졌다는 근거가 아직 확인되지 않은 작품입니다. 어느 플랫폼의 작품이든 제보할 수 있습니다.',
    ] },
    { heading: '직접 확인하는 법', howto: true },
    { heading: '함께해 주세요', lines: [
      { before: '· 목록에 없는 사라진 작품을 알고 있다면 ', action: 'register', label: '사라진 작품 제보', after: '로 알려 주세요.' },
      '· 사라진 작품을 다시 볼 수 있는 곳을 발견했다면 작품 화면에서 알려 주세요.',
      '· 제보는 확인을 거친 뒤 공개됩니다.',
    ] },
    { heading: '알아 두실 점', lines: [
      '· 이곳은 작품 자체를 싣지 않습니다. 작품 정보와 기록 링크만 모읍니다.',
      '· 판매중지의 이유는 대부분 확인되지 않았습니다. 추측은 적지 않습니다.',
      '· 불법 유통 사이트는 \'다시 볼 수 있는 곳\'으로 받지 않습니다.',
    ] },
    { heading: '작가와 권리자께', lines: [
      { before: '썸네일 삭제, 정보 수정, 작품의 사정을 알리고 싶으시면 ', action: 'inquiry', label: '권리자 문의', after: '로 연락해 주세요. 내용은 공개되지 않습니다.' },
    ] },
  ],
  makerBefore: '만든 사람: 만화평론가 조익상 (한겨레21에 [',
  makerLinkText: '칸새에서',
  makerLinkUrl: 'https://h21.hani.co.kr/arti/SERIES/3338',
  makerAfter: '] 칼럼을 연재하고 있습니다.)',
};
function aboutLine(line) {
  if (typeof line === 'string') return el('p', { textContent: line });
  const a = el('a', { href: '#', textContent: line.label });
  a.addEventListener('click', (e) => {
    e.preventDefault();
    $('#about').close();
    if (line.action === 'register') { applyRegPath(); $('#register').showModal(); }
    else $('#inquiry').showModal();
  });
  return el('p', {}, document.createTextNode(line.before), a, document.createTextNode(line.after));
}
function renderAbout() {
  const body = $('#aboutBody');
  body.replaceChildren(el('h2', { textContent: ABOUT.title }),
    ...ABOUT.intro.map((t) => el('p', { textContent: t })));
  for (const sec of ABOUT.sections) {
    body.append(el('h3', {}, el('strong', { textContent: sec.heading })));
    if (sec.howto) body.append(checkHowtoNode());
    else body.append(...sec.lines.map(aboutLine));
  }
  body.append(el('p', {}, document.createTextNode(ABOUT.makerBefore),
    link(ABOUT.makerLinkUrl, ABOUT.makerLinkText), document.createTextNode(ABOUT.makerAfter)));
  const reg = $('#checkHowtoRegister');
  if (reg) reg.replaceChildren(checkHowtoNode());
}
renderAbout();
$('#openAbout').addEventListener('click', () => { const d = $('#about'); if (!d.open) d.showModal(); });
// 바깥 누르기 닫기 (모든 팝업)
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
});
// 첫 방문 자동 표시
try {
  if (!localStorage.getItem('aboutSeen')) {
    $('#about').showModal();
    $('#about').addEventListener('close', () => {
      try { localStorage.setItem('aboutSeen', '1'); } catch {}
    }, { once: true });
  }
} catch { /* 저장 불가 환경에서는 자동 표시 안 함 */ }

loadWorks();
