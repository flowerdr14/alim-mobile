var AV = '<span class="av"><svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/></svg></span>';
var IMG = '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>';
var DL = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
var BACK = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
var FILETYPES = { pdf: 'application/pdf', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown', json: 'application/json' };

var ROUTES = {
  home: 'Maple Alim-E',
  hospital: 'Maple Alim-E › 원내공지',
  dept: 'Maple Alim-E › 과별공지',
  refs: 'Maple Alim-E › 참고자료'
};

var STORE = { notices: [], images: [], docs: [] };
var STATUS = { notices: 'loading', images: 'loading', docs: 'loading' };
var ANS = { mine: {}, all: [] };
var ME = { id: null, name: '', editor: false, canAnswer: true };
var state = { hospital: { tab: 'all', q: '' }, dept: { tab: 'all', q: '' }, refs: { tab: 'img', q: '' } };
var WRITE_ENABLED = false; /* 이 앱에서는 공지·자료 작성과 삭제를 막아 둠 (읽기 전용) */
var db = null, assetsApi = null, INIT = false, saving = false, uidc = 0;
var route = 'home', lastList = 'hospital', curId = '';

var view = document.getElementById('view');
var drawer = document.getElementById('drawer');
var scrim = document.getElementById('scrim');
var sheet = document.getElementById('sheet');
var toastEl = document.getElementById('toast');
var toastTimer = 0;

function el(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function blob(id) { return typeof id === 'string' && /^[0-9a-f]{32}$/.test(id) ? '/_blob/' + id : ''; }
function fmt(ts) {
  var d = new Date(ts || 0);
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function size(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB'; }
function newId(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function byNew(a, b) { return (b.ts || 0) - (a.ts || 0); }
function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
function val(id) { var e = el(id); return e ? e.value.trim() : ''; }
function toast(msg) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
}
function errMsg(e) {
  var c = e && e.code;
  if (c === 'unsupported_type') return '지원하지 않는 파일 형식입니다.';
  if (c === 'too_large') return '파일이 너무 큽니다. (최대 20MB)';
  if (c === 'quota_exceeded' || c === 'quota_or_state') return '저장 공간이 가득 찼습니다.';
  if (c === 'invalid_argument' || c === 'not_granted') return '저장 권한이 없습니다.';
  return '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}
function use(name) {
  try {
    if (window.claude && window.claude.use) return window.claude.use(name).then(function (x) { return x || null; }, function () { return null; });
  } catch (e) {}
  return Promise.resolve(null);
}

function closeAll() { drawer.classList.remove('open'); sheet.hidden = true; scrim.hidden = true; }

/* ---------- views ---------- */
function emptyMsg(key, what) {
  var s = STATUS[key];
  if (s === 'nodb') return '데이터베이스에 연결할 수 없습니다.<br>로그인한 뒤 다시 열어 주세요.';
  if (s === 'error') return '데이터를 불러오지 못했습니다.';
  if (s === 'loading') return '불러오는 중…';
  if (s === 'slow') return '응답이 늦어지고 있습니다. 잠시만 기다려 주세요.';
  return '등록된 ' + what + '이(가) 없습니다.' + '';
}

function noticeCard(n) {
  return '<button class="card" data-open="' + esc(n.id) + '">' +
    (n.survey ? '<span class="badge">설문</span>' : '') +
    '<span class="t">' + esc(n.title) + '</span><span class="c">' + esc(n.content) + '</span>' +
    '<span class="m"><span class="who">' + AV + '<span>' + esc(n.author) + '</span></span><span class="date">' + fmt(n.ts) + '</span></span></button>';
}

function homeView() {
  var pins = STORE.notices.filter(function (n) { return n.pinned; }).sort(byNew).slice(0, 7);
  var rows = pins.length ? pins.map(function (n) {
    return '<button class="row" data-open="' + esc(n.id) + '"><span>' + esc(n.title) + '</span><span>' + esc(n.author) + '</span></button>';
  }).join('') : '<div class="empty">' + (STATUS.notices === 'ready' ? '주요공지가 없습니다.' : emptyMsg('notices', '공지')) + '</div>';
  return '<h2>바로가기</h2><div class="tiles">' +
    '<a class="tile" href="#hospital"><span class="disc"><svg viewBox="0 0 24 24"><path d="M3 10v4h3l7 4V6L6 10H3z"/><path d="M16 9a4 4 0 010 6"/></svg></span><b>원내<br>공지</b></a>' +
    '<a class="tile" href="#refs"><span class="disc"><svg viewBox="0 0 24 24"><path d="M8 3h8l4 4v12a2 2 0 01-2 2H8a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M9 12h7M9 16h7M9 8h3"/></svg></span><b>참고<br>자료</b></a>' +
    '</div><h2>주요공지</h2><div class="rows-head"><span>제목</span><span>작성자</span></div><div class="rows">' + rows + '</div>';
}

function searchBox(ph) {
  return '<label class="search"><input id="q" type="search" placeholder="' + ph + '" autocomplete="off" aria-label="검색"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></label>';
}
function tabs(a, b) {
  return '<div class="tabs" role="tablist">' +
    '<button class="tab" role="tab" data-tab="' + a[0] + '">' + a[1] + '</button>' +
    '<button class="tab" role="tab" data-tab="' + b[0] + '">' + b[1] + '</button></div>';
}
function noticeShell() { return tabs(['all', '전체'], ['survey', '설문']) + searchBox('제목, 내용, 작성자 검색') + '<div class="list" id="list"></div>'; }
function noticeList(key) {
  var st = state[key], q = st.q.trim().toLowerCase();
  var items = STORE.notices.filter(function (n) {
    if ((n.kind || 'hospital') !== key) return false;
    if (st.tab === 'survey' && !n.survey) return false;
    return !q || ((n.title || '') + (n.content || '') + (n.author || '')).toLowerCase().indexOf(q) > -1;
  }).sort(byNew);
  var box = el('list'); if (!box) return;
  var all = STORE.notices.some(function (n) { return (n.kind || 'hospital') === key; });
  box.innerHTML = items.length ? items.map(noticeCard).join('') :
    '<div class="empty">' + (all && STATUS.notices === 'ready' ? '조건에 맞는 공지가 없습니다.' : emptyMsg('notices', '공지')) + '</div>';
}

function refsShell() { return tabs(['img', '이미지'], ['doc', '문서']) + searchBox('제목, 작성자, 파일명 검색') + '<div id="list"></div>'; }
function refsList() {
  var st = state.refs, q = st.q.trim().toLowerCase(), html = '', box = el('list');
  if (!box) return;
  if (st.tab === 'img') {
    var im = STORE.images.filter(function (x) { return !q || ((x.title || '') + (x.author || '')).toLowerCase().indexOf(q) > -1; }).sort(byNew);
    html = im.length ? '<div class="grid2">' + im.map(function (x) {
      var u = blob(x.aid);
      return '<button class="imgcard" data-img="' + esc(x.id) + '"><span class="t">' + esc(x.title) + '</span><span class="who">' + AV + '<span>' + esc(x.author) + '</span></span>' +
        '<span class="ph">' + (u ? '<img src="' + u + '" alt="' + esc(x.title) + '" loading="lazy">' : IMG) + '</span>' +
        '<span class="date">' + fmt(x.ts) + '</span></button>';
    }).join('') + '</div>' : '<div class="empty">' + (STORE.images.length && STATUS.images === 'ready' ? '조건에 맞는 이미지가 없습니다.' : emptyMsg('images', '이미지')) + '</div>';
  } else {
    var dc = STORE.docs.filter(function (x) {
      return !q || ((x.title || '') + (x.author || '') + (x.files || []).map(function (f) { return f.n; }).join('')).toLowerCase().indexOf(q) > -1;
    }).sort(byNew);
    html = dc.length ? '<div class="list">' + dc.map(function (x) {
      return '<div class="doc"><div class="top"><span class="t">' + esc(x.title) + '</span>' + (WRITE_ENABLED && ME.editor ? '<button class="del" data-del="doc:' + esc(x.id) + '">삭제</button>' : '') + '</div>' +
        '<span class="who">' + AV + '<span>' + esc(x.author) + '</span></span>' +
        '<table class="tbl"><thead><tr><th>제목</th><th>용량</th><th></th></tr></thead><tbody>' +
        (x.files || []).map(function (f) {
          var u = blob(f.id);
          return '<tr><td>' + (u ? '<a href="' + u + '" target="_blank" rel="noopener">' + esc(f.n) + '</a>' : esc(f.n)) + '</td><td>' + size(f.s || 0) + '</td><td>' + (u ? '<a class="dl" href="' + u + '" target="_blank" rel="noopener" aria-label="' + esc(f.n) + ' 열기">' + DL + '</a>' : '') + '</td></tr>';
        }).join('') +
        '</tbody></table><span class="date">' + fmt(x.ts) + '</span></div>';
    }).join('') + '</div>' : '<div class="empty">' + (STORE.docs.length && STATUS.docs === 'ready' ? '조건에 맞는 문서가 없습니다.' : emptyMsg('docs', '문서')) + '</div>';
  }
  box.innerHTML = html;
}

function syncTabs(key) {
  var cur = state[key].tab;
  Array.prototype.forEach.call(view.querySelectorAll('.tab'), function (b) {
    b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === cur));
  });
}

/* ---------- notice detail ---------- */
function surveyBox(n) {
  var s = n.survey, mine = ANS.mine[n.id];
  var lock = !!mine || !ME.canAnswer;
  var h = '<form class="box survey" id="sv"><span class="q">' + esc(s.q) + '</span>' +
    (s.o || []).map(function (o, i) {
      return '<label class="opt" for="sv-' + i + '"><input type="radio" id="sv-' + i + '" name="sv" value="' + i + '"' + (mine === o ? ' checked' : '') + (lock ? ' disabled' : '') + '><span>' + esc(o) + '</span></label>';
    }).join('') +
    fld('sv-name', '이름 (필수)', '<input id="sv-name" type="text" maxlength="30" autocomplete="off" placeholder="응답하시는 분의 이름"' + (lock ? ' disabled' : '') + ' value="' + esc(savedName()) + '">') +
    '<span class="note">이름은 설문 결과를 확인하는 담당자에게 표시됩니다.</span>' +
    '<button class="btn" type="submit" id="svGo"' + (lock ? ' disabled' : '') + '>' + (mine ? '응답 완료' : '제출하기') + '</button>';
  if (!ME.canAnswer && !mine) h += '<span class="note">이 화면에서는 응답할 권한이 없습니다.</span>';
  if (ME.editor) {
    var got = ANS.all.filter(function (a) { return a.nid === n.id; });
    h += '<div class="res"><h4>응답 결과 · ' + got.length + '명</h4>' + (s.o || []).map(function (o) {
      var mem = got.filter(function (a) { return a.choice === o; }), c = mem.length;
      var p = got.length ? Math.round(c * 100 / got.length) : 0;
      return '<div class="rbar"><div class="l"><span>' + esc(o) + '</span><span>' + c + '명 (' + p + '%)</span></div><div class="tr"><i style="width:' + p + '%"></i></div>' +
        (c ? '<span class="note">' + mem.map(function (a) { return esc(a.name || '이름 없음'); }).join(', ') + '</span>' : '') + '</div>';
    }).join('') + '</div>';
  }
  return h + '</form>';
}

function detailHtml(n) {
  var att = '';
  if (n.att && n.att.type === 'table' && n.att.rows) {
    att = '<div class="box"><table class="tbl kv"><tbody>' + n.att.rows.map(function (r) { return '<tr><th scope="row">' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  } else if (n.att && n.att.type === 'image' && blob(n.att.id)) {
    att = '<div class="box"><img class="pic" src="' + blob(n.att.id) + '" alt="' + esc(n.title) + ' 첨부 이미지"></div>';
  }
  return '<div class="dt"><button class="back" id="backBtn">' + BACK + '나가기</button>' +
    '<h2 class="title">' + esc(n.title) + '</h2>' +
    '<div class="meta">' + AV + '<span>' + esc(n.author) + '</span><span class="date">' + fmt(n.ts) + '</span>' + (n.survey ? '<span class="tag">설문</span>' : '') + '</div>' +
    '<hr class="rule"><p class="body">' + esc(n.content) + '</p>' + att + (n.survey ? surveyBox(n) : '') +
    (WRITE_ENABLED && ME.editor ? '<button class="del" data-del="notice:' + esc(n.id) + '" style="align-self:flex-end">이 공지 삭제</button>' : '') + '</div>';
}

function renderDetail() {
  var n = find(STORE.notices, curId);
  if (!n) {
    var m = STATUS.notices === 'ready' ? '삭제되었거나 찾을 수 없는 공지입니다.' : emptyMsg('notices', '공지');
    view.innerHTML = '<div class="dt"><button class="back" id="backBtn">' + BACK + '나가기</button><div class="empty">' + m + '</div></div>';
    el('backBtn').onclick = function () { location.hash = lastList; };
    return;
  }
  view.innerHTML = detailHtml(n);
  el('backBtn').onclick = function () { location.hash = lastList; };
  var f = el('sv');
  if (f) f.onsubmit = function (e) {
    e.preventDefault();
    var c = f.querySelector('input:checked');
    if (!c) { toast('항목을 선택해 주세요.'); return; }
    var nm = el('sv-name').value.trim();
    if (!nm) { toast('이름을 입력해 주세요.'); el('sv-name').focus(); return; }
    answer(n, n.survey.o[+c.value], nm);
  };
}

/* 계정 없이 익명으로 응답을 저장하고, 이 기기에서 이미 응답했는지만 브라우저에 기억함 */
function loadMine() {
  try { ANS.mine = JSON.parse(localStorage.getItem('maple-alim-answers') || '{}') || {}; } catch (e) { ANS.mine = {}; }
}
function saveMine() {
  try { localStorage.setItem('maple-alim-answers', JSON.stringify(ANS.mine)); } catch (e) {}
}
function savedName() { try { return localStorage.getItem('maple-alim-name') || ''; } catch (e) { return ''; } }
function answer(n, choice, name) {
  if (!db || saving) return;
  saving = true;
  db.doc('answers/' + newId('a')).set({ nid: n.id, choice: choice, name: name, ts: Date.now() }).then(function () {
    try { localStorage.setItem('maple-alim-name', name); } catch (e) {}
    ANS.mine[n.id] = choice; saveMine(); saving = false; renderDetail(); toast('설문 응답이 접수되었습니다.');
  }, function (e) { saving = false; toast(errMsg(e)); });
}

/* ---------- compose ---------- */
function fld(id, label, inner) { return '<div class="fld"><label for="' + id + '">' + label + '</label>' + inner + '</div>'; }
function trow() {
  var i = ++uidc;
  return '<div class="trow"><input id="tk' + i + '" class="tk" type="text" placeholder="항목" aria-label="항목" maxlength="40"><input id="tv' + i + '" class="tv" type="text" placeholder="내용" aria-label="내용" maxlength="120"><button type="button" class="x" aria-label="행 삭제">×</button></div>';
}
function orow() {
  var i = ++uidc;
  return '<div class="trow"><input id="so' + i + '" class="so" type="text" placeholder="선택지" aria-label="선택지" maxlength="60"><button type="button" class="x" aria-label="선택지 삭제">×</button></div>';
}
function head(t) { return '<button class="back" id="backBtn" type="button">' + BACK + '취소</button><h2 class="title">' + t + '</h2>'; }
function authorFld() { return fld('f-author', '작성자', '<input id="f-author" type="text" maxlength="40" autocomplete="off" value="' + esc(ME.name) + '" placeholder="예: 총무팀 홍길동">'); }

function composeNotice(kind) {
  var canImg = !!assetsApi;
  return '<form class="dt form" id="cf" novalidate>' + head((kind === 'hospital' ? '원내공지' : '과별공지') + ' 쓰기') +
    fld('f-title', '제목', '<input id="f-title" type="text" maxlength="100" autocomplete="off">') +
    authorFld() +
    fld('f-content', '내용', '<textarea id="f-content" rows="7" maxlength="3000"></textarea>') +
    '<label class="chk" for="f-pin"><input id="f-pin" type="checkbox">홈의 주요공지에 표시</label>' +
    '<fieldset class="fs"><legend>하단 첨부</legend><div class="radios">' +
    '<label for="at-none"><input type="radio" id="at-none" name="att" value="none" checked>없음</label>' +
    '<label for="at-table"><input type="radio" id="at-table" name="att" value="table">표</label>' +
    (canImg ? '<label for="at-image"><input type="radio" id="at-image" name="att" value="image">이미지</label>' : '') + '</div>' +
    '<div id="p-table" hidden><div id="tbl-rows" data-min="1">' + trow() + trow() + trow() + '</div><button type="button" class="addrow" data-add="tbl">+ 행 추가</button></div>' +
    '<div id="p-image" hidden><input id="f-img" type="file" accept="image/png,image/jpeg,image/gif,image/webp" aria-label="이미지 파일"><img class="preview" id="pv" alt="" hidden></div></fieldset>' +
    '<fieldset class="fs"><legend>설문</legend><label class="chk" for="f-survey"><input id="f-survey" type="checkbox">설문 포함</label>' +
    '<div id="p-survey" hidden>' + fld('f-q', '질문', '<input id="f-q" type="text" maxlength="120" autocomplete="off">') +
    '<div id="opt-rows" data-min="2">' + orow() + orow() + '</div><button type="button" class="addrow" data-add="opt">+ 선택지 추가</button></div></fieldset>' +
    '<div class="formact"><button class="btn" type="submit" id="goBtn">등록</button></div></form>';
}
function composeImage() {
  return '<form class="dt form" id="cf" novalidate>' + head('이미지 올리기') +
    fld('f-title', '제목', '<input id="f-title" type="text" maxlength="100" autocomplete="off">') + authorFld() +
    fld('f-img', '이미지 (PNG, JPG, GIF, WebP · 20MB 이하)', '<input id="f-img" type="file" accept="image/png,image/jpeg,image/gif,image/webp"><img class="preview" id="pv" alt="" hidden>') +
    '<div class="formact"><button class="btn" type="submit" id="goBtn">등록</button></div></form>';
}
function composeDoc() {
  return '<form class="dt form" id="cf" novalidate>' + head('문서 올리기') +
    fld('f-title', '제목', '<input id="f-title" type="text" maxlength="100" autocomplete="off">') + authorFld() +
    fld('f-docs', '파일 (PDF, CSV, TXT, MD, JSON · 파일당 20MB 이하)', '<input id="f-docs" type="file" multiple accept=".pdf,.csv,.txt,.md,.json">') +
    '<div class="formact"><button class="btn" type="submit" id="goBtn">등록</button></div></form>';
}

function done(kind, msg) { saving = false; location.hash = kind; toast(msg); }
function fail(btn, e) { saving = false; btn.disabled = false; toast(errMsg(e)); }

function submitNotice(kind, btn) {
  var title = val('f-title'), content = val('f-content'), author = val('f-author') || '작성자';
  if (!title || !content) { toast('제목과 내용을 입력해 주세요.'); return; }
  var o = { kind: kind, title: title, content: content, author: author, ts: Date.now(), pinned: el('f-pin').checked };
  var at = document.querySelector('input[name="att"]:checked').value, file = null;
  if (at === 'table') {
    var rows = [];
    Array.prototype.forEach.call(document.querySelectorAll('#tbl-rows .trow'), function (r) {
      var k = r.querySelector('.tk').value.trim(), v = r.querySelector('.tv').value.trim();
      if (k && v) rows.push([k, v]);
    });
    if (!rows.length) { toast('표에 항목과 내용을 한 줄 이상 입력해 주세요.'); return; }
    o.att = { type: 'table', rows: rows };
  } else if (at === 'image') {
    file = el('f-img').files[0];
    if (!file) { toast('이미지 파일을 선택해 주세요.'); return; }
  }
  if (el('f-survey').checked) {
    var q = val('f-q'), opts = [];
    Array.prototype.forEach.call(document.querySelectorAll('#opt-rows .so'), function (i) {
      var t = i.value.trim(); if (t && opts.indexOf(t) < 0) opts.push(t);
    });
    if (!q || opts.length < 2) { toast('설문 질문과 서로 다른 선택지를 두 개 이상 입력해 주세요.'); return; }
    o.survey = { q: q, o: opts };
  }
  if (saving || !db) return;
  saving = true; btn.disabled = true;
  var step = file ? assetsApi.upload(file).then(function (r) { o.att = { type: 'image', id: r.id }; }) : Promise.resolve();
  step.then(function () { return db.doc('notices/' + newId('n')).set(o); }).then(function () { done(lastList, '공지를 등록했습니다.'); }, function (e) { fail(btn, e); });
}
function submitImage(btn) {
  var title = val('f-title'), file = el('f-img').files[0];
  if (!title || !file) { toast('제목을 입력하고 이미지를 선택해 주세요.'); return; }
  if (saving || !db || !assetsApi) return;
  saving = true; btn.disabled = true;
  assetsApi.upload(file).then(function (r) {
    return db.doc('images/' + newId('i')).set({ title: title, author: val('f-author') || '작성자', ts: Date.now(), aid: r.id });
  }).then(function () { done('refs', '이미지를 등록했습니다.'); }, function (e) { fail(btn, e); });
}
function submitDoc(btn) {
  var title = val('f-title'), list = Array.prototype.slice.call(el('f-docs').files);
  if (!title || !list.length) { toast('제목을 입력하고 파일을 선택해 주세요.'); return; }
  for (var i = 0; i < list.length; i++) {
    var ext = list[i].name.split('.').pop().toLowerCase();
    if (!FILETYPES[ext]) { toast('지원하지 않는 형식입니다: ' + list[i].name); return; }
  }
  if (saving || !db || !assetsApi) return;
  saving = true; btn.disabled = true;
  var files = [];
  list.reduce(function (p, f) {
    return p.then(function () {
      return assetsApi.upload(f, { type: FILETYPES[f.name.split('.').pop().toLowerCase()] }).then(function (r) { files.push({ n: f.name, s: r.sizeBytes, id: r.id }); });
    });
  }, Promise.resolve()).then(function () {
    return db.doc('docs/' + newId('f')).set({ title: title, author: val('f-author') || '작성자', ts: Date.now(), files: files });
  }).then(function () { done('refs', '문서를 등록했습니다.'); }, function (e) { fail(btn, e); });
}

/* ---------- delete ---------- */
function removeAsset(id) { if (assetsApi && id) assetsApi.delete(id).then(null, function () {}); }
function doDelete(spec) {
  var p = spec.split(':'), kind = p[0], id = p[1], ref, extra = function () {};
  if (kind === 'notice') {
    var n = find(STORE.notices, id); ref = db.doc('notices/' + id);
    extra = function () { if (n && n.att && n.att.type === 'image') removeAsset(n.att.id); };
  } else if (kind === 'image') {
    var im = find(STORE.images, id); ref = db.doc('images/' + id);
    extra = function () { if (im) removeAsset(im.aid); };
  } else {
    var d = find(STORE.docs, id); ref = db.doc('docs/' + id);
    extra = function () { if (d) (d.files || []).forEach(function (f) { removeAsset(f.id); }); };
  }
  ref.delete().then(function () {
    extra(); closeAll(); toast('삭제했습니다.');
    if (kind === 'notice') location.hash = lastList;
  }, function (e) { toast(errMsg(e)); });
}

function showImage(x) {
  var u = blob(x.aid);
  sheet.innerHTML = '<div class="grab"></div><h3>' + esc(x.title) + '</h3><div class="meta">' + AV + '<span>' + esc(x.author) + '</span><span>' + fmt(x.ts) + '</span></div>' +
    (u ? '<img class="pic" src="' + u + '" alt="' + esc(x.title) + '">' : '<span class="ph">' + IMG + '</span>') +
    '<div class="act">' + (WRITE_ENABLED && ME.editor ? '<button class="btn ghost del" data-del="image:' + esc(x.id) + '">삭제</button>' : '') + '<button class="btn ghost" data-close>닫기</button></div>';
  sheet.hidden = false; scrim.hidden = false;
}

/* ---------- render / refresh ---------- */
function setFab() {
  var f = el('fab');
  f.hidden = !(WRITE_ENABLED && ME.editor && db && (route === 'hospital' || route === 'dept' || route === 'refs'));
}

function render() {
  closeAll();
  var h = (location.hash || '#home').slice(1);
  Array.prototype.forEach.call(drawer.querySelectorAll('a'), function (a) { a.removeAttribute('aria-current'); });
  if (h.indexOf('notice-') === 0) {
    route = 'detail'; curId = h.slice(7);
    el('barTitle').textContent = 'Maple Alim-E › 공지보기';
    renderDetail(); view.scrollTop = 0; setFab(); return;
  }
  if (h.indexOf('write-') === 0) {
    route = 'write';
    el('barTitle').textContent = 'Maple Alim-E › 글쓰기';
    var w = h.slice(6);
    if (!INIT) view.innerHTML = '<div class="empty">불러오는 중…</div>';
    else if (!WRITE_ENABLED || !ME.editor || !db) view.innerHTML = '<div class="dt"><button class="back" id="backBtn">' + BACK + '나가기</button><div class="empty">이 앱에서는 글을 올릴 수 없습니다.</div></div>';
    else if (w === 'hospital' || w === 'dept') view.innerHTML = composeNotice(w);
    else if (w === 'image') view.innerHTML = composeImage();
    else view.innerHTML = composeDoc();
    var b = el('backBtn'); if (b) b.onclick = function () { location.hash = lastList; };
    view.scrollTop = 0; setFab(); return;
  }
  route = ROUTES[h] ? h : 'home';
  lastList = route;
  el('barTitle').textContent = ROUTES[route];
  Array.prototype.forEach.call(drawer.querySelectorAll('a'), function (a) {
    if (a.getAttribute('data-r') === route) a.setAttribute('aria-current', 'page');
  });
  if (route === 'home') view.innerHTML = homeView();
  else if (route === 'refs') { view.innerHTML = refsShell(); refsList(); syncTabs('refs'); }
  else { view.innerHTML = noticeShell(); noticeList(route); syncTabs(route); }
  var q = el('q'); if (q) q.value = state[route].q || '';
  view.scrollTop = 0; setFab();
}

function refresh() {
  if (route === 'home') view.innerHTML = homeView();
  else if (route === 'hospital' || route === 'dept') noticeList(route);
  else if (route === 'refs') refsList();
  else if (route === 'detail') {
    var f = el('sv');
    if (f && (f.querySelector('input:checked:not(:disabled)') || document.activeElement === el('sv-name'))) return;
    renderDetail();
  }
}

/* ---------- events ---------- */
el('menuBtn').onclick = function () { sheet.hidden = true; drawer.classList.add('open'); scrim.hidden = false; };
el('fab').onclick = function () {
  location.hash = route === 'hospital' ? 'write-hospital' : route === 'dept' ? 'write-dept' : (state.refs.tab === 'img' ? 'write-image' : 'write-doc');
};
scrim.onclick = closeAll;
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAll(); });

var armed = null;
function onDel(t) {
  var spec = t.getAttribute('data-del');
  if (armed === t) { armed = null; doDelete(spec); return; }
  if (armed) { armed.textContent = armed.getAttribute('data-label'); }
  armed = t; t.setAttribute('data-label', t.textContent); t.textContent = '한 번 더 누르면 삭제';
  setTimeout(function () { if (armed === t) { t.textContent = t.getAttribute('data-label'); armed = null; } }, 4000);
}
function onClick(e) {
  var t;
  if ((t = e.target.closest('[data-close]'))) { closeAll(); return; }
  if ((t = e.target.closest('[data-del]'))) { onDel(t); return; }
  if ((t = e.target.closest('[data-open]'))) { location.hash = 'notice-' + t.getAttribute('data-open'); return; }
  if ((t = e.target.closest('[data-img]'))) { var x = find(STORE.images, t.getAttribute('data-img')); if (x) showImage(x); return; }
  if ((t = e.target.closest('[data-tab]'))) {
    state[route].tab = t.getAttribute('data-tab'); syncTabs(route);
    if (route === 'refs') refsList(); else noticeList(route);
    return;
  }
  if ((t = e.target.closest('[data-add]'))) {
    var tbl = t.getAttribute('data-add') === 'tbl', wrap = el(tbl ? 'tbl-rows' : 'opt-rows');
    if (!tbl && wrap.children.length >= 8) { toast('선택지는 8개까지 추가할 수 있습니다.'); return; }
    if (tbl && wrap.children.length >= 10) { toast('표는 10줄까지 추가할 수 있습니다.'); return; }
    wrap.insertAdjacentHTML('beforeend', tbl ? trow() : orow());
    wrap.lastChild.querySelector('input').focus();
    return;
  }
  if ((t = e.target.closest('.x'))) {
    var row = t.closest('.trow'), box = row.parentNode;
    if (box.children.length > +box.getAttribute('data-min')) row.remove();
  }
}
view.addEventListener('click', onClick);
sheet.addEventListener('click', onClick);

view.addEventListener('input', function (e) {
  if (e.target.id !== 'q') return;
  state[route].q = e.target.value;
  if (route === 'refs') refsList(); else noticeList(route);
});
view.addEventListener('change', function (e) {
  var t = e.target;
  if (t.name === 'att') { el('p-table').hidden = t.value !== 'table'; el('p-image').hidden = t.value !== 'image'; }
  else if (t.id === 'f-survey') el('p-survey').hidden = !t.checked;
  else if (t.id === 'f-img') {
    var pv = el('pv'), f = t.files[0];
    if (f && pv) { pv.src = URL.createObjectURL(f); pv.hidden = false; } else if (pv) pv.hidden = true;
  }
});
view.addEventListener('submit', function (e) {
  if (e.target.id !== 'cf') return;
  e.preventDefault();
  var h = (location.hash || '').slice(7), btn = el('goBtn');
  if (h === 'hospital' || h === 'dept') submitNotice(h, btn);
  else if (h === 'image') submitImage(btn);
  else submitDoc(btn);
});
window.addEventListener('hashchange', render);

/* ---------- data ---------- */
function sub(coll, key) {
  var timer = setTimeout(function () { if (STATUS[key] === 'loading') { STATUS[key] = 'slow'; refresh(); } }, 10000);
  db.collection(coll).onSnapshot(function (s) {
    clearTimeout(timer);
    STORE[key] = s.docs.map(function (d) { var o = d.data() || {}; o.id = d.id; return o; });
    STATUS[key] = 'ready'; refresh();
  }, function () { clearTimeout(timer); STATUS[key] = 'error'; refresh(); });
}

render();
(function init() {
  Promise.all([use('user'), use('db'), use('assets')]).then(function (r) {
    var u = r[0]; db = r[1]; assetsApi = r[2];
    var p = u ? u.me().then(function (me) {
      ME.id = me.id; ME.name = me.name || ''; ME.editor = !!me.canEdit;
      return u.can('data.write').then(function (c) { ME.canAnswer = c !== false; });
    }, function () {}) : Promise.resolve();
    return p;
  }).then(function () {
    INIT = true;
    if (db) {
      sub('notices', 'notices'); sub('images', 'images'); sub('docs', 'docs');
      loadMine();
      if (ME.editor) db.collection('answers').onSnapshot(function (s) { ANS.all = s.docs.map(function (d) { return d.data() || {}; }); refresh(); }, function () {});
    } else { STATUS.notices = STATUS.images = STATUS.docs = 'nodb'; }
    render();
  });
})();
