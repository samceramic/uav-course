/* 無人機初學者入門：登入與學員管理（Firebase Authentication + Cloud Firestore）
   設定請改 firebase-config.js；資料庫權限見 firestore.rules。 */
import { firebaseConfig, STUDENT_EMAIL_DOMAIN, TEACHER_EMAIL_DOMAIN } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, updatePassword } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, onSnapshot, Timestamp, writeBatch, increment, serverTimestamp, addDoc, query, orderBy, limit, getDocs } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const $ = id => document.getElementById(id);
const box = $('acc'), msg = $('accMsg'), act = $('accAct'), tMsg = $('tMsg');
const say = (t, cls) => { msg.textContent = t; box.className = 'acc' + (cls ? ' ' + cls : ''); };
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const left = exp => Math.round((new Date(exp + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 864e5);
/* 期限＝該日 23:59:59（台灣時間） */
const expTs = s => Timestamp.fromDate(new Date(s + 'T23:59:59+08:00'));
const expStr = ts => { if (!ts || !ts.toDate) return ''; const d = new Date(ts.toDate().getTime() + 8 * 3600e3); return d.toISOString().slice(0, 10); };
const AL = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const rnd = n => [...crypto.getRandomValues(new Uint32Array(n))].map(x => AL[x % AL.length]).join('');
const sidOk = s => /^[A-Za-z0-9_-]{1,20}$/.test(s);
const sidKey = s => s.toUpperCase();
const errText = x => {
  const c = (x && x.code) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return '帳號或密碼不正確。';
  if (/too-many-requests/.test(c)) return '嘗試太多次，請過幾分鐘再試。';
  if (/network-request-failed|unavailable/.test(c)) return '網路連線失敗，請檢查網路後再試。';
  if (/permission-denied/.test(c)) return '沒有權限。';
  if (/weak-password/.test(c)) return '密碼至少要 6 個字。';
  if (/requires-recent-login/.test(c)) return '為了安全，請先登出再重新登入，然後馬上修改密碼。';
  return '發生錯誤，請稍後再試。（' + (c || (x && x.message) || '未知') + '）';
};

if (!firebaseConfig || !firebaseConfig.apiKey || /請填入/.test(firebaseConfig.apiKey)) {
  say('網站尚未完成設定：請管理者依 README 把 Firebase 設定填入 firebase-config.js。', 'warn');
  throw new Error('firebase-config.js 尚未設定');
}
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
/* 第二個 App 實例：老師新增學員帳號時用，避免老師自己被登出 */
let maker = null;
const makerAuth = () => (maker || (maker = getAuth(initializeApp(firebaseConfig, 'creator'))));

let mode = 's', role = null, teacherReady = false, unsubs = [];

/* ---------- 瀏覽次數：每個瀏覽器分頁階段算一次（總數＋當日） ---------- */
(function countView() {
  try { if (sessionStorage.getItem('uavV')) return; sessionStorage.setItem('uavV', '1'); } catch (x) {}
  const d = 'd' + today().replace(/-/g, '');
  setDoc(doc(db, 'stats', 'views'), { n: increment(1) }, { merge: true }).catch(() => {});
  setDoc(doc(db, 'stats', d), { n: increment(1) }, { merge: true }).catch(() => {});
})();

/* ---------- 線上人數：登入後每 60 秒回報一次 ---------- */
let beat = null;
function presence(user, info) {
  clearInterval(beat);
  const ping = () => { if (document.hidden) return; setDoc(doc(db, 'presence', user.uid), { name: info.name || '', sid: info.sid || '', role: info.role, at: serverTimestamp() }).catch(() => {}); };
  ping(); beat = setInterval(ping, 60000);
  document.addEventListener('visibilitychange', ping);
}

/* ---------- 登入紀錄：IP 與概略地區（由 ipwho.is 查詢；查不到就只記時間與裝置） ---------- */
async function logLogin(user, info) {
  try { if (sessionStorage.getItem('uavL') === user.uid) return; sessionStorage.setItem('uavL', user.uid); } catch (x) {}
  let g = {};
  try { const r = await fetch('https://ipwho.is/?fields=ip,success,country,region,city', { cache: 'no-store' }); const j = await r.json(); if (j && j.success !== false) g = j; } catch (x) {}
  const cut = (v, n) => String(v || '').slice(0, n);
  addDoc(collection(db, 'loginlog'), { uid: user.uid, sid: cut(info.sid, 20), name: cut(info.name, 40), role: info.role, at: serverTimestamp(), ip: cut(g.ip, 45), country: cut(g.country, 40), region: cut(g.region, 60), city: cut(g.city, 60), ua: cut(navigator.userAgent, 200) }).catch(() => {});
}

/* ---------- 登入表單 ---------- */
function loginForm(m) {
  mode = m;
  $('sBtn').classList.toggle('on', m === 's'); $('tBtn').classList.toggle('on', m === 't');
  say(m === 's' ? '學員請用老師給的「學號」和「密碼」登入。' : '老師請輸入帳號和密碼登入。');
  act.textContent = '';
  const f = document.createElement('div'); f.className = 'codein lgin';
  const mk = (id, lbl, type, ph, ac) => { const l = document.createElement('label'); l.htmlFor = id; l.textContent = lbl; const i = document.createElement('input'); i.id = id; i.type = type; i.placeholder = ph; i.autocomplete = ac; f.append(l, i); return i; };
  const u = m === 's' ? mk('lgU', '學號', 'text', '例如：A001', 'username') : mk('lgU', '帳號', 'text', '例如：admin', 'username');
  const p = mk('lgP', '密碼', 'password', '', 'current-password');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'on'; b.textContent = '登入';
  const e = document.createElement('p'); e.className = 'gerr'; e.setAttribute('role', 'alert');
  f.append(b); act.append(f, e);
  const go = async () => {
    e.textContent = ''; const uv = u.value.trim(), pv = p.value;
    if (!uv || !pv) { e.textContent = m === 's' ? '請輸入學號和密碼。' : '請輸入帳號和密碼。'; return; }
    b.disabled = true; e.textContent = '登入中…';
    try {
      let email = uv.includes('@') ? uv : uv.toLowerCase() + '@' + (TEACHER_EMAIL_DOMAIN || 'uav-cours.firebaseapp.com');
      if (m === 's') {
        if (!sidOk(uv)) { throw { code: 'auth/invalid-credential' }; }
        const L = await getDoc(doc(db, 'logins', sidKey(uv)));
        if (!L.exists()) throw { code: 'auth/invalid-credential' };
        email = L.data().email;
      }
      await signInWithEmailAndPassword(auth, email, pv);
      e.textContent = '';
    } catch (x) { console.warn(x); e.textContent = errText(x); }
    b.disabled = false;
  };
  b.onclick = go; [u, p].forEach(i => i.onkeydown = ev => { if (ev.key === 'Enter') go(); });
  u.focus();
}
$('sBtn').onclick = () => { if (!role) loginForm('s'); };
$('tBtn').onclick = () => { if (!role) loginForm('t'); else if (role === 'teacher') { const on = $('tch').hidden; $('tch').hidden = !on; $('tBtn').textContent = on ? '👩‍🏫 收起學員管理' : '👩‍🏫 學員管理'; } };
$('oBtn').onclick = async () => { tMsg.textContent = '登出中…'; await signOut(auth); location.reload(); };
$('pwBtn').onclick = () => {
  act.textContent = '';
  const f = document.createElement('div'); f.className = 'codein lgin';
  const l = document.createElement('label'); l.htmlFor = 'npw'; l.textContent = '新密碼';
  const i = document.createElement('input'); i.id = 'npw'; i.type = 'password'; i.autocomplete = 'new-password'; i.placeholder = '至少 8 個字';
  const l2 = document.createElement('label'); l2.htmlFor = 'npw2'; l2.textContent = '再輸入一次';
  const i2 = document.createElement('input'); i2.id = 'npw2'; i2.type = 'password'; i2.autocomplete = 'new-password';
  const b = document.createElement('button'); b.type = 'button'; b.className = 'on'; b.textContent = '儲存新密碼';
  const c = document.createElement('button'); c.type = 'button'; c.textContent = '取消';
  const e = document.createElement('p'); e.className = 'gerr'; e.setAttribute('role', 'alert');
  f.append(l, i, l2, i2, b, c); act.append(f, e); i.focus();
  c.onclick = () => { act.textContent = ''; };
  b.onclick = async () => {
    if (i.value.length < 8) { e.textContent = '新密碼至少 8 個字。'; return; }
    if (i.value !== i2.value) { e.textContent = '兩次輸入的密碼不一樣。'; return; }
    b.disabled = true;
    try { await updatePassword(auth.currentUser, i.value); act.textContent = ''; tMsg.textContent = '密碼已更新，下次請用新密碼登入。'; }
    catch (x) { e.textContent = errText(x); b.disabled = false; }
  };
};

/* ---------- 讀取受保護內容 ---------- */
async function loadContent() {
  const meta = await getDoc(doc(db, 'content', 'meta'));
  if (!meta.exists()) return null;
  const n = meta.data().n || 0; let html = '';
  for (let k = 0; k < n; k++) { const p = await getDoc(doc(db, 'content', 'p' + String(k).padStart(2, '0'))); html += p.exists() ? p.data().t : ''; }
  return html;
}
async function openContent() {
  try {
    const html = await loadContent();
    if (html == null) { act.textContent = ''; const p = document.createElement('p'); p.textContent = role === 'teacher' ? '資料庫還沒有課程內容：請在下方「學員管理」最底下上傳 content.html。' : '老師還沒有上傳課程內容，請稍後再來。'; act.appendChild(p); return; }
    window.__uavUnlock(html);
  } catch (x) { console.error(x); say(x && x.code === 'permission-denied' ? '你的帳號目前沒有觀看權限（可能已過期），請洽老師。' : '讀取課程內容失敗：' + errText(x), 'warn'); }
}

/* ---------- 登入狀態 ---------- */
onAuthStateChanged(auth, async user => {
  unsubs.forEach(u => u()); unsubs = [];
  if (!user) { clearInterval(beat); role = null; $('oBtn').hidden = true; $('pwBtn').hidden = true; $('sBtn').hidden = false; $('tBtn').textContent = '👩‍🏫 老師登入'; loginForm(mode); return; }
  act.textContent = ''; say('確認權限中…');
  try {
    const a = await getDoc(doc(db, 'admins', user.uid));
    $('oBtn').hidden = false; $('pwBtn').hidden = false; $('sBtn').hidden = true;
    if (a.exists()) {
      role = 'teacher'; $('tBtn').textContent = '👩‍🏫 學員管理'; $('tBtn').classList.add('on');
      say('已用老師身分登入（' + String(user.email || '').replace('@' + TEACHER_EMAIL_DOMAIN, '') + '），可以查看全部內容；按「學員管理」新增、修改、刪除學員。', 'ok');
      if (!teacherReady) { teacherReady = true; teacherUI(); }
      { const tn = String(user.email || '').replace('@' + TEACHER_EMAIL_DOMAIN, ''); presence(user, { name: tn, sid: '', role: 'teacher' }); logLogin(user, { name: tn, sid: '', role: 'teacher' }); }
      openContent(); return;
    }
    const s = await getDoc(doc(db, 'students', user.uid));
    if (!s.exists()) { role = 'none'; $('tBtn').hidden = true; say('這個帳號已被老師移除或沒有開通，請洽老師。', 'warn'); return; }
    const d = s.data(), exp = expStr(d.exp), n = left(exp);
    role = 'student'; $('tBtn').hidden = true;
    if (!exp || n < 0) { say('你的使用期限已於 ' + (exp || '—') + ' 到期，請洽老師延長。', 'warn'); return; }
    say('已用學生身分登入：' + (d.name || d.sid) + '（學號 ' + d.sid + '），使用期限至 ' + exp + '，還有 ' + n + ' 天。', 'ok');
    openContent(); track(user, d);
    presence(user, { name: d.name, sid: d.sid, role: 'student' }); logLogin(user, { name: d.name, sid: d.sid, role: 'student' });
    if (window.__uavWatermark) window.__uavWatermark((d.name || '') + ' ' + d.sid + ' ' + today());
  } catch (x) { console.error(x); say('確認權限失敗：' + errText(x), 'warn'); }
});

/* ---------- 老師：學員管理 ---------- */
function teacherUI() {
  let rows = [], edit = null, prog = {}; const open = {};
  $('gExp').value = addDays(90);
  document.querySelectorAll('.gquick button').forEach(b => b.onclick = () => { $('gExp').value = addDays(+b.dataset.d); });
  const E = $('gErr');
  const ok = t => { E.textContent = t; E.className = 'gerr ok'; };
  const bad = t => { E.textContent = t; E.className = 'gerr'; };
  function reset() { edit = null; ['gSid', 'gName', 'gCls'].forEach(i => $(i).value = ''); $('gSid').disabled = false; $('gExp').value = addDays(90); $('gSave').textContent = '新增學員'; $('gCancel').hidden = true; }
  $('gCancel').onclick = () => { reset(); bad(''); };

  async function createAccount() {
    const pw = rnd(10), email = 'stu-' + rnd(12).toLowerCase() + '@' + STUDENT_EMAIL_DOMAIN;
    const A = makerAuth(); const cred = await createUserWithEmailAndPassword(A, email, pw);
    const uid = cred.user.uid; await signOut(A);
    return { uid, email, pw };
  }
  $('gSave').onclick = async () => {
    bad('');
    const sid = $('gSid').value.trim(), name = $('gName').value.trim().slice(0, 40), cls = $('gCls').value.trim().slice(0, 40), exp = $('gExp').value;
    if (!edit && !sidOk(sid)) { bad('學號請用英文字母、數字、- 或 _，最多 20 個字。'); $('gSid').focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exp)) { bad('請設定使用期限。'); return; }
    $('gSave').disabled = true;
    try {
      if (edit) {
        await updateDoc(doc(db, 'students', edit), { name, cls, exp: expTs(exp) });
        const keep = '已儲存修改。'; reset(); ok(keep);
      } else {
        const key = sidKey(sid);
        if ((await getDoc(doc(db, 'logins', key))).exists()) { bad('學號「' + key + '」已經有人使用。'); $('gSave').disabled = false; return; }
        bad('建立帳號中…');
        const a = await createAccount();
        const b = writeBatch(db);
        b.set(doc(db, 'students', a.uid), { sid: key, name, cls, exp: expTs(exp), email: a.email, createdAt: Timestamp.now(), by: auth.currentUser.uid });
        b.set(doc(db, 'logins', key), { email: a.email, uid: a.uid });
        await b.commit();
        reset(); ok('已新增學員 ' + key + (name ? '（' + name + '）' : '') + '。初始密碼：' + a.pw + '（只顯示這一次，請抄給學員）');
      }
    } catch (x) { console.error(x); bad(errText(x)); }
    $('gSave').disabled = false;
  };

  async function resetPw(g, btn) {
    btn.disabled = true; bad('重設密碼中…');
    try {
      const a = await createAccount();
      const b = writeBatch(db);
      b.set(doc(db, 'students', a.uid), { sid: g.sid, name: g.name || '', cls: g.cls || '', exp: g.exp, email: a.email, createdAt: g.createdAt || Timestamp.now(), by: auth.currentUser.uid });
      b.set(doc(db, 'logins', g.sid), { email: a.email, uid: a.uid });
      b.delete(doc(db, 'students', g.id));
      const op = prog[g.id]; if (op) { const cp = Object.assign({}, op); delete cp.id; b.set(doc(db, 'progress', a.uid), cp); b.delete(doc(db, 'progress', g.id)); }
      await b.commit();
      ok('學號 ' + g.sid + ' 的新密碼：' + a.pw + '（只顯示這一次，舊密碼已失效）');
    } catch (x) { console.error(x); bad(errText(x)); btn.disabled = false; }
  }

  function render() {
    const T = $('gRows'); T.textContent = '';
    const list = rows.slice().sort((a, b) => (a.sid || '').localeCompare(b.sid || ''));
    if (!list.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = 7; td.textContent = '還沒有學員，用上面的表單新增。'; tr.appendChild(td); T.appendChild(tr); return; }
    list.forEach(g => {
      const tr = document.createElement('tr'), exp = expStr(g.exp), n = left(exp);
      const c = t => { const td = document.createElement('td'); td.textContent = t; tr.appendChild(td); return td; };
      c(g.sid || '—'); c(g.name || '—'); c(g.cls || '—'); c(exp || '—');
      const P = prog[g.id] || {}, seen = ITEMS.filter(k => P.items && P.items[k]).length;
      const pc = c(''); pc.className = 'pcell'; const bar = document.createElement('span'); bar.className = 'pbar'; const fill = document.createElement('i'); fill.style.width = Math.round(seen / ITEMS.length * 100) + '%'; bar.appendChild(fill);
      const pt = document.createElement('span'); pt.textContent = seen + '/' + ITEMS.length + ' 項' + (P.last && P.last.toDate ? '・' + P.last.toDate().toLocaleDateString('zh-TW') : '・尚未登入');
      const pb = document.createElement('button'); pb.type = 'button'; pb.className = 'plink'; pb.textContent = open[g.id] ? '收起' : '詳情'; pb.onclick = () => { open[g.id] = !open[g.id]; render(); };
      pc.append(bar, pt, pb);
      const st = c(n < 0 ? '已到期' : n <= 14 ? '剩 ' + n + ' 天' : '有效（剩 ' + n + ' 天）'); st.className = n < 0 ? 'st-x' : n <= 14 ? 'st-soon' : 'st-ok';
      const a = document.createElement('td'); a.className = 'act';
      const eb = document.createElement('button'); eb.type = 'button'; eb.textContent = '修改';
      eb.onclick = () => { edit = g.id; $('gSid').value = g.sid || ''; $('gSid').disabled = true; $('gName').value = g.name || ''; $('gCls').value = g.cls || ''; $('gExp').value = exp || addDays(90); $('gSave').textContent = '儲存修改'; $('gCancel').hidden = false; bad('正在修改學號 ' + g.sid + '（學號不能改）'); $('gForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
      const rb = document.createElement('button'); rb.type = 'button'; rb.textContent = '重設密碼'; rb.onclick = () => resetPw(g, rb);
      const db_ = document.createElement('button'); db_.type = 'button'; db_.textContent = '刪除'; db_.className = 'del';
      db_.onclick = () => {
        a.textContent = ''; const q = document.createElement('span'); q.textContent = '確定刪除？';
        const y = document.createElement('button'); y.type = 'button'; y.textContent = '刪除'; y.className = 'del';
        const nn = document.createElement('button'); nn.type = 'button'; nn.textContent = '取消';
        y.onclick = async () => { y.disabled = true; try { const b = writeBatch(db); b.delete(doc(db, 'students', g.id)); b.delete(doc(db, 'logins', g.sid)); if (prog[g.id]) b.delete(doc(db, 'progress', g.id)); await b.commit(); if (edit === g.id) reset(); ok('已刪除學號 ' + g.sid + '。'); } catch (x) { bad(errText(x)); render(); } };
        nn.onclick = render; a.append(q, y, nn);
      };
      a.append(eb, rb, db_); tr.appendChild(a); T.appendChild(tr);
      if (open[g.id]) { const r2 = document.createElement('tr'); r2.className = 'pdet'; const td = document.createElement('td'); td.colSpan = 7; detail(td, P); r2.appendChild(td); T.appendChild(r2); }
    });
  }
  unsubs.push(onSnapshot(collection(db, 'students'), sn => { rows = sn.docs.map(d => Object.assign({ id: d.id }, d.data())); render(); }, x => { $('gRows').innerHTML = '<tr><td colspan="7">無法讀取學員名單。</td></tr>'; console.error(x); }));
  unsubs.push(onSnapshot(collection(db, 'progress'), sn => { prog = {}; sn.docs.forEach(d => { prog[d.id] = d.data(); }); render(); }, x => console.error(x)));

  /* 瀏覽統計、線上人數、登入紀錄 */
  let views = 0, todayV = 0, pres = [], logs = [];
  const TW = { taipei: '台北市', 'new taipei': '新北市', taoyuan: '桃園市', taichung: '台中市', tainan: '台南市', kaohsiung: '高雄市', keelung: '基隆市', hsinchu: '新竹', miaoli: '苗栗縣', changhua: '彰化縣', nantou: '南投縣', yunlin: '雲林縣', chiayi: '嘉義', pingtung: '屏東縣', yilan: '宜蘭縣', hualien: '花蓮縣', taitung: '台東縣', penghu: '澎湖縣', kinmen: '金門縣', lienchiang: '連江縣', matsu: '連江縣', taiwan: '台灣', japan: '日本', china: '中國', 'hong kong': '香港', macao: '澳門', 'united states': '美國', singapore: '新加坡', 'south korea': '韓國', vietnam: '越南', thailand: '泰國', malaysia: '馬來西亞', philippines: '菲律賓', indonesia: '印尼' };
  const zh = v => { const k = String(v || '').toLowerCase().replace(/\b(city|county|district)\b/g, '').replace(/\s+/g, ' ').trim(); return TW[k] || String(v || '').trim(); };
  const place = l => { const out = []; [l.city, l.region, l.country].map(zh).forEach(v => { if (v && !out.includes(v)) out.push(v); }); return out.join('，') || '—'; };
  const shortIp = ip => { ip = String(ip || ''); if (!ip) return '—'; if (ip.indexOf(':') < 0) return ip; const p = ip.split(':'); return p.length > 4 ? p.slice(0, 4).join(':') + ':…' : ip; };
  const fmt = ts => ts && ts.toDate ? ts.toDate().toLocaleString('zh-TW', { hour12: false }) : '—';
  const stat = () => {
    const now = Date.now(), seenK = new Set(), on = pres.filter(p => p.at && p.at.toDate && now - p.at.toDate().getTime() < 150000).filter(p => { const k = p.role + (p.sid || p.name); if (seenK.has(k)) return false; seenK.add(k); return true; });
    $('stV').textContent = views; $('stT').textContent = todayV; $('stO').textContent = on.length;
    $('stOl').textContent = on.length ? '線上：' + on.map(p => (p.role === 'teacher' ? '👩‍🏫' : '') + (p.name || p.sid) + (p.sid ? '（' + p.sid + '）' : '')).join('、') : '目前沒有人在線上。';
    const T = $('lgRows'); T.textContent = '';
    if (!logs.length) { T.innerHTML = '<tr><td colspan="5">還沒有登入紀錄。</td></tr>'; return; }
    logs.forEach(l => { const tr = document.createElement('tr'); [fmt(l.at), (l.name || '') + (l.sid ? '（' + l.sid + '）' : l.role === 'teacher' ? '（老師）' : ''), shortIp(l.ip), place(l), /Mobi|Android|iPhone|iPad/.test(l.ua || '') ? '手機／平板' : '電腦'].forEach((v, i) => { const td = document.createElement('td'); td.textContent = v; if (i === 2) { td.className = 'ipc'; if (l.ip) td.title = l.ip; } tr.appendChild(td); }); T.appendChild(tr); });
  };
  unsubs.push(onSnapshot(doc(db, 'stats', 'views'), d => { views = d.exists() ? d.data().n || 0 : 0; stat(); }, x => console.error(x)));
  unsubs.push(onSnapshot(doc(db, 'stats', 'd' + today().replace(/-/g, '')), d => { todayV = d.exists() ? d.data().n || 0 : 0; stat(); }, x => console.error(x)));
  unsubs.push(onSnapshot(collection(db, 'presence'), sn => { pres = sn.docs.map(d => d.data()); stat(); }, x => console.error(x)));
  unsubs.push(onSnapshot(query(collection(db, 'loginlog'), orderBy('at', 'desc'), limit(100)), sn => { logs = sn.docs.map(d => d.data()); stat(); }, x => console.error(x)));
  const stTick = setInterval(stat, 30000); unsubs.push(() => clearInterval(stTick));

  /* ---------- 模擬考弱點分析 ---------- */
  const MKN = { gen: '普通操作證學科', pro: '專業操作證學科', ren: '屆期換證學科' }, CHN = ['', '民用航空法及相關法規', '基礎飛行原理', '氣象', '緊急處置與飛行決策'];
  let QB = null, qbP = null, waRows = [];
  const loadQB = () => qbP || (qbP = fetch('qbank.json').then(r => r.json()).then(j => { QB = j; return j; }).catch(e => { qbP = null; throw e; }));
  const pickRows = () => { const c = $('waCls').value; return rows.filter(g => !c || (g.cls || '') === c); };
  function clsOpts() { const sel = $('waCls'), v = sel.value, cs = [...new Set(rows.map(g => g.cls || '').filter(Boolean))].sort(); sel.textContent = ''; [['', '全部梯次'], ...cs.map(c => [c, c])].forEach(([val, t]) => { const o = document.createElement('option'); o.value = val; o.textContent = t; sel.appendChild(o); }); sel.value = cs.includes(v) ? v : ''; }
  function analyse() {
    const t = $('waType').value, list = pickRows(), ch = { 1: [0, 0], 2: [0, 0], 3: [0, 0], 4: [0, 0] }, qn = {}, qw = {}; let ppl = 0, exams = 0;
    list.forEach(g => { const P = prog[g.id] || {}; const m = P.mock && P.mock[t]; if (m && m.n) { ppl++; exams += m.n; }
      const c = P.chs && P.chs[t]; if (c) for (const k of [1, 2, 3, 4]) { const x = c['c' + k]; if (x) { ch[k][0] += x.ok || 0; ch[k][1] += x.n || 0; } }
      const a = P.qn && P.qn[t], w = (P.qw && P.qw[t]) || {}; if (a) for (const k in a) { qn[k] = (qn[k] || 0) + (a[k] || 0); qw[k] = (qw[k] || 0) + (w[k] || 0); } });
    waRows = Object.keys(qn).filter(k => qn[k] >= 2 && qw[k] > 0).map(k => [k, qw[k], qn[k], qw[k] / qn[k]]).sort((a, b) => b[3] - a[3] || b[1] - a[1]);
    $('waSum').textContent = list.length ? MKN[t] + '：' + ppl + ' 位學員考過，共 ' + exams + ' 次。' : '這個梯次還沒有學員。';
    const C = $('waCh'); C.textContent = '';
    for (const k of [1, 2, 3, 4]) { const [o, n] = ch[k], r = n ? o / n : null, d = document.createElement('div'); d.className = 'warow';
      const b = document.createElement('b'); b.textContent = CHN[k]; const bar = document.createElement('span'); bar.className = 'wabarr'; const i = document.createElement('i'); i.style.width = (r == null ? 0 : Math.round(r * 100)) + '%'; i.className = r == null ? '' : r < .7 ? 'lo' : r < .85 ? 'mid' : 'hi'; bar.appendChild(i);
      const s = document.createElement('span'); s.className = 'wapct'; s.textContent = r == null ? '尚無資料' : '答對率 ' + Math.round(r * 100) + '%（' + o + '／' + n + ' 題）'; d.append(b, bar, s); C.appendChild(d); }
    const Q = $('waQ'); Q.textContent = '';
    if (!waRows.length) { const li = document.createElement('li'); li.className = 'waempty'; li.textContent = '還沒有足夠的逐題紀錄。學員在新版考試頁考過之後就會出現。'; Q.appendChild(li); return; }
    const draw = () => { Q.textContent = ''; waRows.slice(0, 15).forEach(([k, w, n, r]) => { const q = QB && (k[0] === 'r' ? QB.ren : QB.pro)[+k.slice(1)]; const li = document.createElement('li'); const det = document.createElement('details'); const sm = document.createElement('summary');
      const tag = document.createElement('span'); tag.className = 'watag'; tag.textContent = '錯 ' + Math.round(r * 100) + '%（' + w + '／' + n + '）'; sm.append(tag, document.createTextNode(q ? '［' + CHN[q[0]].slice(0, 4) + '］' + q[1] : '題目 ' + k)); det.appendChild(sm);
      if (q) { const ol = document.createElement('ol'); ol.className = 'waopt'; q[2].forEach((o, j) => { const x = document.createElement('li'); x.textContent = '(' + 'ABCD'[j] + ') ' + o + (j === q[3] ? '　✔ 正確答案' : ''); if (j === q[3]) x.className = 'ok'; ol.appendChild(x); }); det.appendChild(ol); }
      li.appendChild(det); Q.appendChild(li); }); };
    draw(); if (!QB) loadQB().then(draw).catch(() => {});
  }
  $('waType').onchange = analyse; $('waCls').onchange = analyse;
  $('waBox').addEventListener('toggle', () => { if ($('waBox').open) { clsOpts(); analyse(); } });
  const waTick = () => { if ($('waBox').open) { clsOpts(); analyse(); } };
  unsubs.push(onSnapshot(collection(db, 'progress'), () => setTimeout(waTick, 50), () => {}));

  /* ---------- 匯出 CSV（Excel 開啟不會亂碼；開頭是 = + - @ 的文字加 ' 防止被當公式） ---------- */
  const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function saveCsv(name, data) { const b = new Blob(['﻿' + data.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name + '_' + today() + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
  const exMsg = (t, ok_) => { $('exMsg').textContent = t; $('exMsg').className = 'gerr' + (ok_ ? ' ok' : ''); };
  $('exStu').onclick = () => {
    const H = ['學號', '姓名', '梯次', '使用期限', '狀態', '已讀項目', '最後登入', '普通學科最高', '普通學科最近', '普通學科次數', '專業學科最高', '專業學科最近', '專業學科次數', '換證學科最高', '換證學科最近', '換證學科次數', '未讀項目'];
    const out = [H]; rows.slice().sort((a, b) => (a.sid || '').localeCompare(b.sid || '')).forEach(g => { const exp = expStr(g.exp), n = left(exp), P = prog[g.id] || {}, it = P.items || {}, mk = P.mock || {};
      const m = t => mk[t] ? [mk[t].best, mk[t].last, mk[t].n] : ['', '', 0];
      out.push([g.sid, g.name, g.cls, exp, n < 0 ? '已到期' : '有效', ITEMS.filter(k => it[k]).length + '/' + ITEMS.length, P.last && P.last.toDate ? P.last.toDate().toLocaleString('zh-TW', { hour12: false }) : '', ...m('gen'), ...m('pro'), ...m('ren'), ITEMS.map((k, i) => it[k] ? '' : (i + 1)).filter(Boolean).join(' ')]); });
    saveCsv('學員名單與成績', out); exMsg('已下載 ' + (out.length - 1) + ' 位學員。', true);
  };
  $('exLog').onclick = async () => { exMsg('讀取登入紀錄中…');
    try { const sn = await getDocs(query(collection(db, 'loginlog'), orderBy('at', 'desc'), limit(5000)));
      const out = [['登入時間', '學號', '姓名', '身分', 'IP', '城市', '地區', '國家', '裝置']]; sn.docs.forEach(d => { const l = d.data(); out.push([l.at && l.at.toDate ? l.at.toDate().toLocaleString('zh-TW', { hour12: false }) : '', l.sid, l.name, l.role === 'teacher' ? '老師' : '學員', l.ip, l.city, l.region, l.country, /Mobi|Android|iPhone|iPad/.test(l.ua || '') ? '手機／平板' : '電腦']); });
      saveCsv('登入紀錄', out); exMsg('已下載 ' + (out.length - 1) + ' 筆登入紀錄。', true); } catch (x) { console.error(x); exMsg('匯出失敗：' + errText(x)); } };
  $('exWa').onclick = async () => { const t = $('waType').value; analyse(); try { await loadQB(); } catch (x) {}
    const out = [['考試類別', MKN[t]], ['梯次', $('waCls').value || '全部'], [], ['章節', '答對', '題數', '答對率']];
    $('waCh').querySelectorAll('.warow').forEach((d, i) => { const m = d.querySelector('.wapct').textContent.match(/(\d+)%（(\d+)／(\d+)/); out.push([CHN[i + 1], m ? m[2] : '', m ? m[3] : '', m ? m[1] + '%' : '']); });
    out.push([], ['答錯率', '答錯次數', '被考次數', '章節', '題目', '正確答案']);
    waRows.forEach(([k, w, n, r]) => { const q = QB && (k[0] === 'r' ? QB.ren : QB.pro)[+k.slice(1)]; out.push([Math.round(r * 100) + '%', w, n, q ? CHN[q[0]] : '', q ? q[1] : k, q ? '(' + 'ABCD'[q[3]] + ') ' + q[2][q[3]] : '']); });
    saveCsv('模擬考弱點分析', out); exMsg('已下載弱點分析。', true); };

  /* 課程內容上傳：切成多段存（每段 ≤ 25 萬字，避開單筆 1 MiB 上限） */
  const info = () => getDoc(doc(db, 'content', 'meta')).then(m => { $('cInfo').textContent = m.exists() ? '（目前版本上傳於 ' + m.data().at.toDate().toLocaleString('zh-TW') + '）' : '（目前還沒有內容）'; }).catch(() => {});
  info();
  $('cUp').onclick = async () => {
    const M = $('cMsg'); M.className = 'gerr'; const f = $('cFile').files[0];
    if (!f) { M.textContent = '請先選取 content.html。'; return; }
    const t = await f.text();
    if (!/data-uav-content/.test(t)) { M.textContent = '這不是課程內容檔（找不到 data-uav-content 標記），請選 content.html。'; return; }
    $('cUp').disabled = true; M.textContent = '上傳中…';
    try {
      const S = 250000, parts = []; for (let i = 0; i < t.length; i += S) parts.push(t.slice(i, i + S));
      const old = await getDoc(doc(db, 'content', 'meta')); const oldN = old.exists() ? old.data().n || 0 : 0;
      const b = writeBatch(db);
      parts.forEach((p, k) => b.set(doc(db, 'content', 'p' + String(k).padStart(2, '0')), { t: p }));
      for (let k = parts.length; k < oldN; k++) b.delete(doc(db, 'content', 'p' + String(k).padStart(2, '0')));
      b.set(doc(db, 'content', 'meta'), { n: parts.length, at: Timestamp.now(), by: auth.currentUser.uid });
      await b.commit();
      M.className = 'gerr ok'; M.textContent = '已上傳（' + parts.length + ' 段）。重新整理頁面即可看到新內容。'; info();
    } catch (x) { console.error(x); M.textContent = '上傳失敗：' + errText(x); }
    $('cUp').disabled = false;
  };
}

/* ---------- 學習進度 ---------- */
const ITEMS = ['i1','i2','i3','i4','i5','i6','i7','i8','i9','i10','i11','i12','i13'];
const QUIZ = { q5: '第 5 項 開關機順序', q10: '第 10 項 緊急處置' };
const itemName = k => { const el = document.querySelector('#' + k + ' > summary strong'); return el ? el.textContent : k; };
function detail(td, P) {
  const it = P.items || {}, qz = P.quiz || {};
  const h = document.createElement('div'); h.className = 'pgrid';
  ITEMS.forEach((k, n) => { const s = document.createElement('span'); s.className = it[k] ? 'pok' : 'pno'; s.textContent = (it[k] ? '✓ ' : '・') + (n + 1) + ' ' + itemName(k); s.title = it[k] && it[k].toDate ? '第一次看：' + it[k].toDate().toLocaleString('zh-TW') : '還沒看'; h.appendChild(s); });
  const q = document.createElement('p'); q.className = 'pq';
  const parts = Object.keys(QUIZ).map(id => { const r = Object.keys(qz).filter(k => k.indexOf(id + '_') === 0); if (!r.length) return QUIZ[id] + '：未作答'; const okN = r.filter(k => qz[k]).length; return QUIZ[id] + '：第一次作答答對 ' + okN + '/' + r.length + ' 題'; });
  q.textContent = '小測驗　' + parts.join('　｜　');
  const sv = document.createElement('p'); sv.className = 'pq'; const sc = P.sim || {}; const sk = Object.keys(sc);
  sv.textContent = '術科流程打勾　' + (sk.length ? sk.map(k => k + ' ' + sc[k]).join('　｜　') : '尚未打勾');
  const MK = { gen: '普通', pro: '專業', ren: '屆期換證' }, mk = P.mock || {}, mp = document.createElement('p'); mp.className = 'pq';
  mp.textContent = '學科模擬考　' + (Object.keys(mk).length ? Object.keys(MK).filter(k => mk[k]).map(k => MK[k] + '：最高 ' + mk[k].best + ' 分、最近 ' + mk[k].last + ' 分（考 ' + mk[k].n + ' 次）').join('　｜　') : '尚未考過');
  td.append(h, q, sv, mp);
}
function track(user, d) {
  const ref = doc(db, 'progress', user.uid);
  let pend = {}, tm = 0, data = { items: {}, quiz: {}, sim: {}, mock: {} };
  const flush = () => { tm = 0; const p = pend; pend = {}; p.last = Timestamp.now(); p.sid = d.sid || ''; p.name = d.name || '';
    setDoc(ref, p, { merge: true }).catch(x => console.warn('進度儲存失敗', x)); };
  const queue = (path, val) => { const [a, b] = path; pend[a] = pend[a] || {}; pend[a][b] = val; if (!tm) tm = setTimeout(flush, 1500); };
  const mark = () => { ITEMS.forEach(k => { const el = document.getElementById(k); if (el) el.classList.toggle('seen', !!data.items[k]); });
    const n = ITEMS.filter(k => data.items[k]).length; let b = document.getElementById('pBadge');
    if (!b) { b = document.createElement('span'); b.id = 'pBadge'; b.className = 'pbadge'; $('tMsg').after(b); }
    b.textContent = '📘 學習進度 ' + n + '/' + ITEMS.length + ' 項'; };
  getDoc(ref).then(x => { if (x.exists()) { const v = x.data(); data.items = v.items || {}; data.quiz = v.quiz || {}; data.sim = v.sim || {}; data.mock = v.mock || {}; } mark();
    ITEMS.forEach(k => { const el = document.getElementById(k); if (el && el.open && !data.items[k]) { data.items[k] = Timestamp.now(); queue(['items', k], data.items[k]); } }); mark();
  }).catch(x => console.warn(x));
  document.addEventListener('toggle', e => { const el = e.target; if (!(el instanceof HTMLDetailsElement) || !el.open || ITEMS.indexOf(el.id) < 0 || data.items[el.id]) return;
    data.items[el.id] = Timestamp.now(); queue(['items', el.id], data.items[el.id]); mark(); }, true);
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#q5 button, #q10 button'); if (!b) return;
    const box = b.closest('#q5, #q10'), qd = b.closest('#q5 > div, #q10 > div'), idx = [...box.children].indexOf(qd), key = box.id + '_' + idx;
    if (key in data.quiz) return; setTimeout(() => { const r = qd.querySelector('p:last-child'); data.quiz[key] = !!(r && r.className === 'ok'); queue(['quiz', key], data.quiz[key]); }, 0); }, true);
  document.addEventListener('change', e => { const cb = e.target; if (!cb.matches || !cb.matches('#flowT .fsteps input[type=checkbox]')) return;
    const tab = document.querySelector('#flowT .ftabs .on'), name = tab ? tab.textContent : '術科';
    const all = document.querySelectorAll('#flowT .fsteps input'), done = [...all].filter(x => x.checked).length;
    const v = done + '/' + all.length; if ((data.sim[name] || '0/1').split('/')[0] * 1 >= done) return; data.sim[name] = v; queue(['sim', name], v); }, true);
  document.addEventListener('uavmock', e => { const t = e.detail.type, sc = e.detail.score, m = data.mock[t] || { best: 0, n: 0 };
    m.n = (m.n || 0) + 1; m.best = Math.max(m.best || 0, sc); m.last = sc; data.mock[t] = m; queue(['mock', t], m); });
  window.addEventListener('pagehide', () => { if (tm) { clearTimeout(tm); flush(); } });
}
