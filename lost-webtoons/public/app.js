const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const thumbUrl = (w) => w.thumbId ? `https://drive.google.com/thumbnail?id=${w.thumbId}&sz=w400` : '';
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
  return data;
}
async function fetchWorks(status, q) {
  const data = await jsonp({ status, q });
  let works = data.works || [];
  // 구버전 배포는 전체 행을 주므로 화면에서 거른다.
  const counts = data.counts || {
    lost: works.filter((w) => w.status === 'lost').length,
    returned: works.filter((w) => w.status === 'returned').length,
  };
  if (!data.counts) {
    if (status !== 'all') works = works.filter((w) => w.status === status);
    if (q) works = works.filter((w) => (w.title + w.author).includes(q));
  }
  return { works, counts };
}
const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: text });

let currentStatus = 'lost';
async function loadGrid() {
  const q = $('#search').value.trim();
  const { works, counts } = await fetchWorks(currentStatus, q);
  $('#countLost').textContent = counts.lost || 0;
  $('#countReturned').textContent = counts.returned || 0;
  const grid = $('#grid');
  grid.replaceChildren(
    ...works.map((w) => {
      const card = el('button', { className: 'card', title: `${w.title} (${w.author})` },
        el('img', { src: thumbUrl(w), alt: `${w.title} 썸네일`, loading: 'lazy' }),
        el('span', { className: 'card-title', textContent: w.title }));
      if (w.status === 'returned') card.append(el('span', { className: 'badge', textContent: '판매 중' }));
      card.addEventListener('click', () => openDetail(w));
      return card;
    })
  );
  $('#empty').hidden = works.length > 0;
}
document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    currentStatus = tab.dataset.status;
    loadGrid();
  })
);
let searchTimer;
$('#search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadGrid, 250);
});
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

function openDetail(w) {
  const links = el('div', { className: 'links' });
  if (w.kp_id) links.append(link(`https://page.kakao.com/content/${w.kp_id}`, '카카오페이지 작품 페이지'));
  if (w.wayback_url) links.append(link(w.wayback_url, '웨이백 머신 기록 보기'));
  if (w.status === 'returned' && w.return_url) links.append(link(w.return_url, '지금 볼 수 있는 곳'));
  const body = $('#detailBody');
  body.replaceChildren(
    el('img', { className: 'detail-thumb', src: thumbUrl(w), alt: `${w.title} 썸네일` }),
    el('h2', { textContent: w.title }),
    el('p', { textContent: w.author }),
    el('p', { textContent: w.status === 'returned' ? '상태: 판매 중' : '상태: 판매중지' }),
    links
  );
  if (w.status === 'lost') {
    const msg = el('p', { className: 'msg' });
    msg.setAttribute('role', 'status');
    const url = el('input', { type: 'url', required: true, placeholder: '볼 수 있는 곳의 주소 (https://...)' });
    url.setAttribute('aria-label', '볼 수 있는 곳의 주소');
    const note = el('input', { placeholder: '메모 (선택)', maxLength: 1000 });
    note.setAttribute('aria-label', '메모');
    const form = el('form', { hidden: true }, url, note, el('button', { className: 'primary', type: 'submit', textContent: '제보 보내기' }));
    const toggle = el('button', { textContent: '다시 볼 수 있게 됐어요' });
    toggle.addEventListener('click', () => { form.hidden = false; toggle.hidden = true; url.focus(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await postJson({ action: 'report', kp_id: w.kp_id, title: w.title, url: url.value, note: note.value });
        form.hidden = true;
        msg.className = 'msg ok';
        msg.textContent = '제보 감사합니다. 확인 후 반영됩니다.';
      } catch (err) {
        msg.className = 'msg error';
        msg.textContent = err.message;
      }
    });
    body.append(toggle, form, msg);
  }
  $('#detail').showModal();
}

let thumbFile = null;
const regMsg = $('#regMsg');
const setMsg = (text, cls) => { regMsg.textContent = text; regMsg.className = cls || ''; };
function setThumb(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
    setMsg('PNG, JPG, WEBP 이미지만 올릴 수 있습니다.', 'error');
    return;
  }
  thumbFile = file;
  const preview = $('#preview');
  preview.src = URL.createObjectURL(file);
  preview.hidden = false;
  setMsg('');
  const m = (file.name || '').normalize('NFC').match(/^(\d{6,})[_\s-]+(.+)\.[a-z]+$/i);
  if (m) {
    if (!$('#regKp').value) $('#regKp').value = m[1];
    if (!$('#regTitle').value) { $('#regTitle').value = m[2]; suggest(); }
  }
}
$('#openRegister').addEventListener('click', () => $('#register').showModal());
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
let suggestTimer;
function suggest() {
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(async () => {
    const q = $('#regTitle').value.trim();
    const list = $('#suggest');
    if (q.length < 2) return list.replaceChildren();
    const { works } = await fetchWorks('all', q);
    list.replaceChildren(
      ...works.slice(0, 5).map((w) => {
        const li = el('li', { textContent: `이미 등록된 작품: ${w.title} (${w.author})` });
        li.addEventListener('click', () => { $('#register').close(); openDetail(w); });
        return li;
      })
    );
  }, 250);
}
$('#regTitle').addEventListener('input', suggest);
$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!thumbFile) return setMsg('판매중지 표시가 있는 썸네일을 넣어 주세요.', 'error');
  const form = e.target;
  const fd = new FormData(form);
  const buf = new Uint8Array(await thumbFile.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
  try {
    await postJson({ action: 'register', title: fd.get('title'), author: fd.get('author'),
      kp_id: String(fd.get('kakaopage') || '').match(/\d{6,}/)?.[0] || '',
      wayback_url: fd.get('wayback_url'), note: fd.get('note'),
      filename: thumbFile.name || 'capture.png', mimeType: thumbFile.type, imageBase64: btoa(bin) });
    form.reset();
    thumbFile = null;
    $('#preview').hidden = true;
    $('#suggest').replaceChildren();
    setMsg('등록되었습니다. 확인 후 공개됩니다.', 'ok');
  } catch (err) {
    setMsg(err.message, 'error');
  }
});
loadGrid();
