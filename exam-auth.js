/* 模擬考頁：學員登入中時，把成績記進學習進度 */
import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, Timestamp, increment } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getFirestore(app);
let me = null;
onAuthStateChanged(auth, async u => {
  me = null; if (!u) return;
  try { const s = await getDoc(doc(db, 'students', u.uid)); if (s.exists()) me = { uid: u.uid, d: s.data() }; } catch (e) { }
  const t = document.querySelector('.top .hint'); if (t && me) t.textContent = '已登入：' + (me.d.name || me.d.sid) + '，成績會記入學習進度';
});
document.addEventListener('uavmock', async e => {
  if (!me) return; const { type, score } = e.detail;
  try {
    const ref = doc(db, 'progress', me.uid), cur = await getDoc(ref);
    const m = (cur.exists() && cur.data().mock && cur.data().mock[type]) || { best: 0, n: 0 };
    const nm = { best: Math.max(m.best || 0, score), last: score, n: (m.n || 0) + 1 };
    /* 弱點分析用：各章答對／題數、每題被考次數與答錯次數（累加） */
    const { byc, qs } = e.detail, ch = {}, qn = {}, qw = {};
    if (byc) for (const c of [1, 2, 3, 4]) if (byc[c]) ch['c' + c] = { ok: increment(byc[c][0]), n: increment(byc[c][1]) };
    if (qs) qs.forEach(([k, right]) => { if (!/^[pr]\d+$/.test(k)) return; qn[k] = increment(1); if (!right) qw[k] = increment(1); });
    await setDoc(ref, { mock: { [type]: nm }, chs: { [type]: ch }, qn: { [type]: qn }, qw: { [type]: qw }, last: Timestamp.now(), sid: me.d.sid || '', name: me.d.name || '' }, { merge: true });
  } catch (x) { console.warn('成績儲存失敗', x); }
});
