// ===== AMZ DEP: ядро (облако Firestore, вход, баланс, админ) =====
// Правка от 19.12.2026 (вечер): хранение перенесено с Realtime Database
// (firebaseio.com — недоступен с российских провайдеров) на Cloud Firestore
// (firestore.googleapis.com — тот же канал, что и авторизация, он отвечает).
// Пароли — в Firebase Authentication, на серверах Google; в F12 их нет.

const ADMIN_EMAIL = 'aroslavlisnak9@gmail.com';
const ADMIN_HASH_SALT = 'amzdep::auth::v1::';
const ADMIN_LOGIN_HASH = 'f3947659b11d16e';
const ADMIN_PASS_HASH  = '80569f875427099b';
const GUEST_DOMAIN = 'guest.amzdep.app';

// Необратимый отпечаток строки: 3000 раундов перемешивания с солью.
// Обратного восстановления нет; на перебор админ-пароля по хэшу уйдут годы.
function hashSecret(str) {
  let s = ADMIN_HASH_SALT + String(str);
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let round = 0; round < 3000; round++) {
    for (let i = 0; i < s.length; i++) {
      h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0;
      h2 = Math.imul((h2 + s.charCodeAt(i) * (i + 1 + round)) >>> 0, 2654435761) >>> 0;
    }
    s = h1.toString(16) + h2.toString(16);
  }
  return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}

// Почта гостя в облаке синтетическая: один и тот же ник всегда даёт одну
// и ту же почту, поэтому дважды занять ник с разных устройств нельзя.
function guestEmail(login) { return 'g' + hashSecret(login) + '@' + GUEST_DOMAIN; }
function docId(login) { return String(login).split('/').join('_'); }

const firebaseConfig = {
  apiKey: "AIzaSyBx3AGtTv12Ycx50giGNDujS3kqgCLiB-M",
  authDomain: "amz-dep-69c24.firebaseapp.com",
  databaseURL: "https://amz-dep-69c24-default-rtdb.firebaseio.com",
  projectId: "amz-dep-69c24",
  storageBucket: "amz-dep-69c24.firebasestorage.app",
  messagingSenderId: "392381699317",
  appId: "1:392381699317:web:0e5e8fd3d175e21831e1bc"
};

const CLOUD = { ready: false };
let db = null;
let usersUnsub = null;
let myDocUnsub = null;
const cache = { users: {}, rtp: 0.95, loaded: false };

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => fail(new Error('load ' + src));
    document.head.appendChild(s);
  });
}

// ===== Хранилище: тот же синхронный фасад, что и раньше =====
const Store = {
  users() { return cache.users; },
  rtp() { const v = parseFloat(cache.rtp); return (v > 0.3 && v <= 1) ? v : 0.95; },
  setRtp(v) { if (v > 0.3 && v <= 1) setRtp(String(Math.round(v * 100))); },
  session() { try { return JSON.parse(localStorage.getItem('amzdep_session') || 'null'); } catch(e){ return null; } },
  saveSession(s) { localStorage.setItem('amzdep_session', JSON.stringify(s)); },
  clearSession() { localStorage.removeItem('amzdep_session'); },
  ensureUser(login) {
    if (!cache.users[login]) cache.users[login] = { balance: 0, blocked: false, created: Date.now() };
    return cache.users[login];
  },
  patchUser(login, patch) {
    const u = cache.users[login];
    if (!u) return;
    Object.assign(u, patch);
    if (db) cloudPatchUser(login, patch).catch(() => {});
  },
  deleteUser(login) {
    delete cache.users[login];
    if (db) cloudDeleteUser(login).catch(() => {});
  }
};

// Игроки из старого локального хранилища — для переноса балансов.
function legacyUsers() {
  try { return JSON.parse(localStorage.getItem('amzdep_users') || '{}'); } catch(e) { return {}; }
}

function cloudPatchUser(login, patch) { return db.collection('users').doc(docId(login)).set(patch, { merge: true }); }
function cloudDeleteUser(login) {
  const b = db.batch();
  b.delete(db.collection('users').doc(docId(login)));
  b.delete(db.collection('logins').doc(docId(login)));
  return b.commit();
}

let currentUser = null; // { login, balance, blocked }
let isAdmin = false;

function fmt(n) { return Math.floor(n).toLocaleString('ru-RU'); }
function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
function toast(msg, type) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (type ? ' ' + type : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.className = '', 2600);
}

// ===== Баланс =====
function renderBalance() {
  const el = document.getElementById('balanceValue');
  el.classList.toggle('infinite', isAdmin);
  el.textContent = isAdmin ? '∞' : fmt(currentUser.balance);
}
function persistUser() {
  if (!isAdmin && currentUser) cloudPatchUser(currentUser.login, { balance: currentUser.balance }).catch(() => {});
  renderBalance();
  renderAdminTable();
}
function canBet(amount) {
  if (isAdmin) return true;
  if (currentUser.blocked) { toast('⛔ Вы заблокированы администратором', 'err'); return false; }
  if (!(amount > 0)) { toast('Введите ставку', 'err'); return false; }
  if (currentUser.balance < amount) { toast('Недостаточно монет', 'err'); return false; }
  return true;
}
function takeBet(a) { if (!isAdmin) { currentUser.balance -= a; persistUser(); } }
function addWin(a)  { if (!isAdmin) { currentUser.balance += a; persistUser(); } }

// ===== Вход =====
const DEV_KEY = 'amzdep_device';
const DEV_SECRET = 'amzdep_device_secret';
function deviceLogin() { try { return localStorage.getItem(DEV_KEY) || ''; } catch (e) { return ''; } }
function setDeviceLogin(l) { try { localStorage.setItem(DEV_KEY, l); } catch (e) {} }
function clearDevice() { try { localStorage.removeItem(DEV_KEY); } catch (e) {} }
// Секретная метка устройства: по ней облако понимает, тот ли это браузер.
function deviceKey() {
  let k = null;
  try { k = localStorage.getItem(DEV_SECRET); } catch (e) {}
  if (!k) {
    k = 'd' + hashSecret(String(Math.random()) + String(Date.now()));
    try { localStorage.setItem(DEV_SECRET, k); } catch (e) {}
  }
  return k;
}

function askPass(msg) {
  const p = prompt(msg);
  return p === null ? '' : p;
}

function showAuth() {
  document.getElementById('authScreen').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
}
function enterApp() {
  document.getElementById('authScreen').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  document.getElementById('userBadge').textContent =
    isAdmin ? '🛠 Администратор' : '👤 ' + currentUser.login;
  document.getElementById('blockedBanner').classList.toggle('show', !isAdmin && currentUser.blocked);
  document.querySelectorAll('.nav-btn.adminOnly').forEach(b => b.style.display = isAdmin ? '' : 'none');
  renderBalance();
  initRtpControl();
  renderAdminTable();
  if (isAdmin) attachUsersListener();
  else if (currentUser) watchOwnDoc(currentUser.login);
  switchGame('crash');
}

// Слушатель своей карточки: баланс и блокировка обновляются мгновенно.
function watchOwnDoc(login) {
  if (myDocUnsub) { myDocUnsub(); myDocUnsub = null; }
  if (!db) return;
  myDocUnsub = db.collection('users').doc(docId(login)).onSnapshot(s => {
    if (!s.exists || !currentUser || isAdmin) return;
    const d = s.data();
    if (typeof d.balance === 'number') currentUser.balance = d.balance;
    const wasBlocked = currentUser.blocked;
    currentUser.blocked = !!d.blocked;
    renderBalance();
    if (wasBlocked !== currentUser.blocked) {
      document.getElementById('blockedBanner').classList.toggle('show', currentUser.blocked);
      if (currentUser.blocked) toast('⛔ Вы заблокированы администратором', 'err');
    }
  }, () => {});
}

// Слушатель всех игроков: только для администратора.
function attachUsersListener() {
  if (usersUnsub || !db) return;
  usersUnsub = db.collection('users').onSnapshot(snap => {
    const nu = {};
    snap.forEach(d => { const v = d.data(); if (v && v.login) nu[v.login] = v; });
    cache.users = nu;
    renderAdminTable();
  }, e => toast('Не удалось читать список игроков из облака', 'err'));
}

async function loginGuest() {
  const field = document.getElementById('guestLogin') || document.getElementById('guestLoginInput');
  if (!field) return;
  const l = field.value.trim();
  if (l.length < 2) { toast('Логин: минимум 2 символа', 'err'); return; }
  if (l.indexOf('/') !== -1) { toast('Символ / в логине не разрешён', 'err'); return; }
  if (hashSecret(l) === ADMIN_LOGIN_HASH) { toast('Этот логин зарезервирован', 'err'); return; }
  if (!CLOUD.ready || !db) { toast('Облако ещё не подключилось — подождите пару секунд и повторите', 'err'); return; }
  const dev = deviceLogin();
  if (dev && dev !== l) {
    toast('На этом устройстве уже есть аккаунт «' + dev + '». Войдите под ним', 'err');
    return;
  }
  const key = docId(l);
  try {
    const regDoc = await db.collection('logins').doc(key).get();
    if (regDoc.exists) {
      // Ник уже занят в облаке — нужен пароль (до 3 попыток).
      let signed = false;
      for (let tries = 3; tries > 0; tries--) {
        const p = askPass(tries === 3
          ? 'Введите пароль ника «' + l + '»'
          : 'Неверный пароль. Осталось попыток: ' + (tries - 1));
        if (p === null) return;
        try {
          await firebase.auth().signInWithEmailAndPassword(guestEmail(l), p);
          signed = true;
          break;
        } catch (e) { /* неверный пароль или сеть — следующая попытка */ }
      }
      if (!signed) { toast('Слишком много попыток. Вход закрыт', 'err'); return; }
    } else {
      // Регистрация ника.
      const p1 = askPass('Придумайте пароль для ника «' + l + '» (минимум 6 символов)');
      if (!p1 || p1.length < 6) { toast('Пароль: минимум 6 символов', 'err'); return; }
      const p2 = askPass('Повторите пароль');
      if (p1 !== p2) { toast('Пароли не совпадают', 'err'); return; }
      try {
        await firebase.auth().createUserWithEmailAndPassword(guestEmail(l), p1);
      } catch (e) {
        const c = (e && e.code) || '';
        if (c === 'auth/email-already-in-use') toast('Ник уже занят другим игроком', 'err');
        else if (c === 'auth/weak-password') toast('Пароль: минимум 6 символов', 'err');
        else toast('Не удалось создать аккаунт в облаке. Проверьте интернет', 'err');
        return;
      }
      const legacy = legacyUsers()[l];
      const uid = firebase.auth().currentUser.uid;
      await db.collection('logins').doc(key).set({ uid: uid, created: Date.now() });
      await db.collection('users').doc(key).set({
        login: l,
        uid: uid,
        balance: legacy && typeof legacy.balance === 'number' ? legacy.balance : 0,
        blocked: !!(legacy && legacy.blocked),
        created: Date.now(),
        device: deviceKey()
      });
      setDeviceLogin(l);
      currentUser = {
        login: l,
        balance: legacy && legacy.balance ? legacy.balance : 0,
        blocked: !!(legacy && legacy.blocked)
      };
      isAdmin = false;
      Store.saveSession({ login: l, admin: false });
      enterApp();
      return;
    }
    // Вход состоялся — проверяем привязку к устройству.
    const uDoc = await db.collection('users').doc(key).get();
    const d = uDoc.exists ? uDoc.data() : null;
    if (d && d.device && d.device !== deviceKey()) {
      await firebase.auth().signOut();
      toast('Ник «' + l + '» привязан к другому устройству', 'err');
      return;
    }
    const uid = firebase.auth().currentUser.uid;
    if (!d) {
      await db.collection('users').doc(key).set({
        login: l, uid: uid, balance: 0, blocked: false, created: Date.now(), device: deviceKey()
      });
      currentUser = { login: l, balance: 0, blocked: false };
    } else {
      if (!d.device || d.device !== deviceKey()) {
        await db.collection('users').doc(key).set({ device: deviceKey(), uid: uid }, { merge: true });
      }
      currentUser = { login: l, balance: d.balance || 0, blocked: !!d.blocked };
    }
    setDeviceLogin(l);
    isAdmin = false;
    Store.saveSession({ login: l, admin: false });
    enterApp();
  } catch (e) {
    toast('Не удалось подключиться к облаку. Проверьте интернет', 'err');
  }
}

async function loginAdmin() {
  const lField = document.getElementById('adminLogin') || document.getElementById('adminLoginInput');
  const pField = document.getElementById('adminPass') || document.getElementById('adminPassInput');
  if (!pField) return;
  if (!CLOUD.ready || !db) { toast('Облако ещё не подключилось — подождите пару секунд', 'err'); return; }
  try {
    await firebase.auth().signInWithEmailAndPassword(lField.value.trim(), pField.value);
  } catch (e) {
    toast('Неверный логин или пароль', 'err');
    return;
  }
  if (firebase.auth().currentUser.email !== ADMIN_EMAIL) {
    await firebase.auth().signOut();
    toast('Эта учётная запись не администратор', 'err');
    return;
  }
  isAdmin = true;
  currentUser = { login: 'Администратор', balance: Infinity, blocked: false };
  Store.saveSession({ admin: true });
  enterApp();
}

function logout() {
  Store.clearSession();
  currentUser = null;
  isAdmin = false;
  if (usersUnsub) { usersUnsub(); usersUnsub = null; }
  if (myDocUnsub) { myDocUnsub(); myDocUnsub = null; }
  if (db && firebase.auth().currentUser) firebase.auth().signOut();
  showAuth();
}

// ===== Навигация =====
function switchGame(id) {
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  const target = document.getElementById('game-' + id);
  if (target) target.classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.toggleAttribute('data-on', b.dataset.game === id));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.game === id));
  if (id === 'admin') renderAdminTable();
}

// ===== Админ-панель =====
function initRtpControl() {
  const r = document.getElementById('rtpRange');
  if (!r) return;
  r.value = Math.round(Store.rtp() * 100);
  document.getElementById('rtpLbl').textContent = Math.round(Store.rtp() * 100) + '%';
}
function setRtp(val) {
  const v = parseInt(val) / 100;
  cache.rtp = v;
  document.getElementById('rtpLbl').textContent = val + '%';
  toast('RTP установлен: ' + val + '%');
  if (db) db.collection('config').doc('rtp').set({ value: v, updated: Date.now() }).catch(() => {});
  if (typeof Upg !== 'undefined') Upg.refreshLabels();
  if (typeof Hilo !== 'undefined' && Hilo.active) Hilo.updateButtons();
  if (typeof Rou !== 'undefined') Rou.refreshMultLabels();
}
function renderAdminTable() {
  const wrap = document.getElementById('adminUsers');
  if (!wrap || !isAdmin) return;
  wrap.innerHTML = '';
  const users = Store.users();
  const logins = Object.keys(users);
  if (!logins.length) {
    wrap.innerHTML = '<p style="color:var(--muted)">Пока нет зарегистрированных гостей.</p>';
    return;
  }
  logins.forEach(login => {
    const u = users[login];
    const row = document.createElement('div');
    row.className = 'admin-row';

    const name = document.createElement('span');
    name.className = 'a-login';
    name.innerHTML = esc(login) + (u.blocked ? ' ⛔' : '');

    const bal = document.createElement('span');
    bal.className = 'a-bal';
    bal.textContent = fmt(u.balance);

    const inp = document.createElement('input');
    inp.type = 'number'; inp.min = 0; inp.value = 100; inp.className = 'a-amount';

    const plus = document.createElement('button');
    plus.className = 'btn ok'; plus.textContent = '+ Начислить';
    plus.onclick = () => {
      const v = Math.floor(parseFloat(inp.value)) || 0;
      if (v <= 0) { toast('Введите сумму больше 0', 'err'); return; }
      u.balance += v;
      cloudPatchUser(login, { balance: u.balance }).catch(() => {});
      bal.textContent = fmt(u.balance);
      if (currentUser && currentUser.login === login) { currentUser.balance = u.balance; renderBalance(); }
      toast('Начислено ' + fmt(v) + ' игроку ' + login);
    };

    const minus = document.createElement('button');
    minus.className = 'btn danger'; minus.textContent = '− Убавить';
    minus.onclick = () => {
      const v = Math.floor(parseFloat(inp.value)) || 0;
      if (v <= 0) { toast('Введите сумму больше 0', 'err'); return; }
      u.balance = Math.max(0, u.balance - v);
      cloudPatchUser(login, { balance: u.balance }).catch(() => {});
      bal.textContent = fmt(u.balance);
      if (currentUser && currentUser.login === login) { currentUser.balance = u.balance; renderBalance(); }
      toast('Списано ' + fmt(v) + ' у игрока ' + login);
    };

    const block = document.createElement('button');
    block.className = 'btn ' + (u.blocked ? 'ok' : 'danger');
    block.textContent = u.blocked ? '✔ Разблокировать' : '⛔ Заблокировать';
    block.onclick = () => {
      u.blocked = !u.blocked;
      cloudPatchUser(login, { blocked: u.blocked }).catch(() => {});
      renderAdminTable();
      if (currentUser && currentUser.login === login) {
        currentUser.blocked = u.blocked;
        document.getElementById('blockedBanner').classList.toggle('show', u.blocked);
      }
      toast(u.blocked ? 'Игрок ' + login + ' заблокирован' : 'Игрок ' + login + ' разблокирован');
    };

    const del = document.createElement('button');
    del.className = 'btn danger';
    del.textContent = '🗑 Удалить';
    del.onclick = () => {
      if (!confirm('Удалить игрока «' + login + '»? Восстановить будет нельзя.')) return;
      cloudDeleteUser(login).catch(() => {});
      if (deviceLogin() === login) clearDevice();
      if (currentUser && currentUser.login === login) { logout(); return; }
      toast('Игрок «' + login + '» удалён');
    };

    row.append(name, bal, inp, plus, minus, block, del);
    wrap.append(row);
  });
}

// ===== Массовая очистка игроков =====
function wipePlayers() {
  if (!isAdmin || !db) return;
  const logins = Object.keys(Store.users());
  if (!logins.length) { toast('Удалять нечего — список пуст'); return; }
  if (!confirm('Удалить всех игроков (' + logins.length + ' шт.)? Администратор останется.')) return;
  logins.forEach(l => cloudDeleteUser(l).catch(() => {}));
  clearDevice();
  toast('Удалено игроков: ' + logins.length);
}

// ===== Облако =====
function handleAuthUser(user) {
  if (!user || !db) return;
  const s = Store.session();
  if (!s) return; // вход в процессе — функции входа сами всё завершат
  if (s.admin) {
    if (user.email === ADMIN_EMAIL && !isAdmin) {
      isAdmin = true;
      currentUser = { login: 'Администратор', balance: Infinity, blocked: false };
      enterApp();
    }
    return;
  }
  if (isAdmin || (currentUser && currentUser.login === s.login)) return;
  db.collection('users').doc(docId(s.login)).get().then(d => {
    const data = d.exists ? d.data() : null;
    if (data && (!data.device || data.device === deviceKey()) && firebase.auth().currentUser) {
      currentUser = { login: s.login, balance: data.balance || 0, blocked: !!data.blocked };
      isAdmin = false;
      enterApp();
    } else {
      firebase.auth().signOut();
      showAuth();
    }
  }).catch(() => {});
}

async function initCloud() {
  try {
    await loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
    await loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js');
    await loadScript('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js');
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
    // Конфиг читается всеми (RTP клиент и так видит в игре), пишет админ.
    db.collection('config').doc('rtp').onSnapshot(s => {
      if (s.exists && typeof s.data().value === 'number') cache.rtp = s.data().value;
      if (!cache.loaded) { cache.loaded = true; CLOUD.ready = true; initRtpControl(); }
    }, () => toast('Не удалось подключиться к облаку. Проверьте интернет', 'err'));
    db.collection('users').onSnapshot(() => { cache.loaded = true; }, () => {});
    firebase.auth().onAuthStateChanged(handleAuthUser);
    setTimeout(() => { if (!cache.loaded) toast('Облако ещё подключается, подождите пару секунд', 'err'); }, 8000);
    setTimeout(() => { if (!cache.loaded) toast('Облако не отвечает. Напишите в чат — перейдём на другой сервер', 'err'); }, 30000);
  } catch (e) {
    toast('Не удалось загрузить облако. Проверьте интернет и обновите страницу', 'err');
  }
}

// ===== Инициализация =====
window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => switchGame(b.dataset.game)));
  const wb = document.getElementById('wipeBtn');
  if (wb) wb.addEventListener('click', wipePlayers);
  const s = Store.session();
  if (!s) showAuth();
  initCloud();
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && document.getElementById('authScreen').style.display !== 'none') {
      if (document.activeElement === document.getElementById('guestLogin')) loginGuest();
      if (document.activeElement === (document.getElementById('adminPass') || document.getElementById('adminPassInput'))) loginAdmin();
    }
  });
});
