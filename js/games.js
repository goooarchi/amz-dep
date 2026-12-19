// ===== AMZ DEP: игры =====
// Правки 18.12.2026 (точечные, остальные игры не тронуты):
// 1) RTP не влияет на коэффициенты; коэффициент нигде не бывает меньше 1;
// 2) HILO: верный ответ — коэффициент СКЛАДЫВАЕТСЯ, та же карта — сохраняется без прибавления;
// 3) РУЛЕТКА: при выпадении ZERO ставка умножается на 14.

function rtp() { return Store.rtp(); } // больше нигде не вызывается — оставлена для совместимости
function betVal(id) { const v = Math.floor(parseFloat(document.getElementById(id).value)); return isNaN(v) ? 0 : v; }
function chip(containerId, text, cls) {
  const h = document.getElementById(containerId);
  if (!h) return;
  const c = document.createElement('span');
  c.className = 'chip ' + (cls || 'neutral');
  c.textContent = text;
  h.prepend(c);
  while (h.children.length > 14) h.lastChild.remove();
}

// ================= КРАШ =================
const Crash = {
  running: false, m: 1, crashAt: 0, bet: 0, pts: [], raf: 0, t0: 0,
  start() {
    if (this.running) return;
    const bet = betVal('crashBet');
    if (!canBet(bet)) return;
    this.bet = bet; takeBet(bet);
    const u = Math.random();
    this.crashAt = Math.max(1.00, Math.round(1 / (1 - u) * 100) / 100); // [FIX-1] честная точка краша, минимум 1.00
    this.running = true; this.m = 1; this.pts = []; this.t0 = performance.now();
    document.getElementById('crashStart').disabled = true;
    document.getElementById('crashCash').disabled = false;
    document.getElementById('crashMult').className = 'big-mult';
    document.getElementById('crashStatus').textContent = 'Ракета в полёте...';
    this.raf = requestAnimationFrame(ts => this.tick(ts));
  },
  tick(ts) {
    if (!this.running) return;
    const t = (ts - this.t0) / 1000;
    this.m = Math.exp(0.10 * t + 0.065 * t * t);
    if (this.m >= this.crashAt) { this.m = this.crashAt; this.crashed(); return; }
    this.pts.push([t, this.m]);
    document.getElementById('crashMult').textContent = this.m.toFixed(2) + 'x';
    this.draw();
    this.raf = requestAnimationFrame(t2 => this.tick(t2));
  },
  draw() {
    const c = document.getElementById('crashCanvas'), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    const maxT = Math.max(4, this.pts.length ? this.pts[this.pts.length - 1][0] : 4);
    const maxM = Math.max(2, this.m * 1.15);
    ctx.strokeStyle = '#232b45'; ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(0, c.height * i / 5); ctx.lineTo(c.width, c.height * i / 5); ctx.stroke();
    }
    if (!this.pts.length) return;
    const logM = m => Math.log(m) / Math.log(maxM);
    ctx.beginPath(); ctx.strokeStyle = '#00e5a0'; ctx.lineWidth = 3;
    this.pts.forEach((p, i) => {
      const x = p[0] / maxT * c.width;
      const y = c.height * (1 - 0.92 * logM(p[1]));
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    const last = this.pts[this.pts.length - 1];
    const x = last[0] / maxT * c.width, y = c.height * (1 - 0.92 * logM(last[1]));
    ctx.fillStyle = '#00e5a0'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
  },
  cashOut() {
    if (!this.running) return;
    const win = this.bet * this.m;
    this.running = false;
    cancelAnimationFrame(this.raf);
    addWin(win);
    chip('crashHistory', this.m.toFixed(2) + 'x', 'win');
    document.getElementById('crashStatus').textContent = 'Забрано: +' + fmt(win) + ' монет';
    this.finish();
  },
  crashed() {
    this.running = false;
    chip('crashHistory', this.m.toFixed(2) + 'x', 'lose');
    const el = document.getElementById('crashMult');
    el.className = 'big-mult crashed';
    el.textContent = this.m.toFixed(2) + 'x';
    document.getElementById('crashStatus').textContent = '💥 Краш! Ставка сгорела';
    this.finish();
  },
  finish() {
    document.getElementById('crashStart').disabled = false;
    document.getElementById('crashCash').disabled = true;
    this.draw();
  }
};

// ================= МОНЕТА =================
const Coin = {
  stake: 0, busy: false, rot: 0,
  pick(side) {
    if (this.busy) return;
    if (this.stake === 0) {
      const bet = betVal('coinBet');
      if (!canBet(bet)) return;
      this.stake = bet; takeBet(bet);
    }
    this.busy = true;
    document.getElementById('coinHeads').disabled = true;
    document.getElementById('coinTails').disabled = true;
    const win = Math.random() < 0.5; // [FIX-1] честные 50/50 без RTP
    const result = win ? side : (side === 'heads' ? 'tails' : 'heads');
    this.spinTo(result, () => this.resolve(win));
  },
  spinTo(result, cb) {
    const el = document.getElementById('coin');
    const final = result === 'heads' ? 0 : 180;
    let target = Math.ceil(this.rot / 360) * 360 + final;
    while (target < this.rot + 1080) target += 360;
    const from = this.rot, dur = 1400, t0 = performance.now();
    const step = ts => {
      const k = Math.min(1, (ts - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      el.style.transform = 'rotateY(' + (from + (target - from) * e) + 'deg)';
      if (k < 1) requestAnimationFrame(step); else { this.rot = target; cb(); }
    };
    requestAnimationFrame(step);
  },
  resolve(win) {
    this.busy = false;
    if (win) {
      this.stake *= 2;
      document.getElementById('coinCash').disabled = false;
      chip('coinHistory', 'x2', 'win');
      this.info('🏆 Победа! На кону: ' + fmt(this.stake) + ' монет. Забрать или продолжить?');
    } else {
      chip('coinHistory', '✖', 'lose');
      this.stake = 0;
      document.getElementById('coinCash').disabled = true;
      this.info('💀 Проигрыш. Ставка сгорела.');
    }
    document.getElementById('coinHeads').disabled = false;
    document.getElementById('coinTails').disabled = false;
  },
  cashOut() {
    if (this.stake === 0 || this.busy) return;
    const w = this.stake;
    addWin(w);
    chip('coinHistory', '+' + fmt(w), 'win');
    this.info('Забрано: +' + fmt(w) + ' монет');
    this.stake = 0;
    document.getElementById('coinCash').disabled = true;
  },
  info(t) { document.getElementById('coinInfo').textContent = t; }
};

// ================= МИНЁР =================
const Miner = {
  mines: 3, revealed: 0, stake: 0, board: [], active: false,
  newRound() {
    if (this.active) return;
    const bet = betVal('minerBet');
    if (!canBet(bet)) return;
    this.mines = parseInt(document.getElementById('minerMines').value) || 3;
    takeBet(bet); this.stake = bet;
    this.board = Array(25).fill(0);
    const idx = [...Array(25).keys()];
    for (let i = 24; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    for (let i = 0; i < this.mines; i++) this.board[idx[i]] = 1;
    this.revealed = 0; this.active = true;
    document.getElementById('minerStart').disabled = true;
    document.getElementById('minerCash').disabled = true;
    this.render();
    this.info('Мин на поле: ' + this.mines + '. Первый множитель: ' + this.mult().toFixed(2) + 'x');
  },
  mult() {
    const g = 25 - this.mines, k = this.revealed;
    if (k === 0) return 1; // [FIX-1] без RTP, минимум 1
    let f = 1;
    for (let i = 0; i < k; i++) f *= (25 - i) / (g - i);
    return Math.max(1, f); // [FIX-1] честная комбинаторика, не ниже 1
  },
  render() {
    const grid = document.getElementById('minerGrid');
    grid.innerHTML = '';
    this.board.forEach((b, i) => {
      const c = document.createElement('button');
      c.className = 'cell'; c.id = 'mcell' + i;
      c.onclick = () => this.click(i);
      grid.append(c);
    });
  },
  click(i) {
    if (!this.active) return;
    const c = document.getElementById('mcell' + i);
    if (c.classList.contains('open')) return;
    c.classList.add('open');
    if (this.board[i]) {
      c.textContent = '💣'; c.classList.add('bomb');
      this.lose();
    } else {
      c.textContent = '💎'; c.classList.add('gem');
      this.revealed++;
      document.getElementById('minerCash').disabled = false;
      if (this.revealed === 25 - this.mines) {
        const w = this.stake * this.mult();
        addWin(w);
        this.revealAll();
        this.info('🏆 Все алмазы открыты! Выигрыш: +' + fmt(w) + ' монет');
        this.endRound();
      } else {
        this.info('Открыто: ' + this.revealed + ' • Множитель: ' + this.mult().toFixed(2) + 'x • Забрать: ' + fmt(this.stake * this.mult()));
      }
    }
  },
  revealAll() {
    this.board.forEach((b, i) => {
      const c = document.getElementById('mcell' + i);
      if (!c.classList.contains('open')) {
        c.classList.add('open', 'ghost');
        c.textContent = b ? '💣' : '💎';
      }
    });
  },
  lose() {
    this.active = false;
    this.revealAll();
    this.info('💥 Мина! Ставка сгорела.');
    this.endRound();
  },
  cashOut() {
    if (!this.active || this.revealed === 0) return;
    const w = this.stake * this.mult();
    addWin(w);
    this.active = false;
    this.revealAll();
    this.info('Забрано: +' + fmt(w) + ' монет (x' + this.mult().toFixed(2) + ')');
    this.endRound();
  },
  endRound() {
    document.getElementById('minerStart').disabled = false;
    document.getElementById('minerCash').disabled = true;
  },
  info(t) { document.getElementById('minerInfo').textContent = t; }
};

// ================= АПГРЕЙДЕР =================
const Upg = {
  chance: 50, spinning: false, arrow: null, hlTimer: 0,
  setChance(v) {
    if (this.spinning) return; // во время раунда коэффициент не меняется
    this.chance = parseInt(v); this.refreshLabels(); this.drawWheel();
  },
  refreshLabels() {
    const p = this.chance / 100;
    const l1 = document.getElementById('upgChanceLbl');
    const l2 = document.getElementById('upgMultLbl');
    if (l1) l1.textContent = this.chance + '%';
    if (l2) l2.textContent = Math.max(1, 1 / p).toFixed(2) + 'x'; // [FIX-1] множитель = 1/шанс, не ниже 1
  },
  ensureArrow() {
    const c = document.getElementById('upgWheel');
    if (!c) return;
    const wrap = c.parentElement;
    const st = wrap.querySelector('.pointer'); // статичная стрелка из HTML не нужна
    if (st) st.style.display = 'none';
    if (!this.arrow) {
      const a = document.createElement('div');
      a.style.cssText = 'position:absolute;top:0;left:0;width:260px;height:260px;pointer-events:none;z-index:6;';
      a.innerHTML = '<div style="position:absolute;top:0;left:50%;transform:translateX(-50%);width:0;height:0;'
        + 'border-left:13px solid transparent;border-right:13px solid transparent;border-top:24px solid #ffc93c;'
        + 'filter:drop-shadow(0 0 8px rgba(255,201,60,.8))"></div>';
      wrap.appendChild(a);
      this.arrow = a;
    }
  },
  drawWheel(hl) {
    this.ensureArrow();
    const c = document.getElementById('upgWheel'); if (!c) return;
    const ctx = c.getContext('2d');
    const R = 120, cx = 130, cy = 130, p = this.chance / 100;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + p * 2 * Math.PI); ctx.closePath();
    ctx.fillStyle = '#00b374'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, -Math.PI / 2 + p * 2 * Math.PI, -Math.PI / 2 + 2 * Math.PI); ctx.closePath();
    ctx.fillStyle = '#ff4d6d'; ctx.fill();
    ctx.strokeStyle = '#0b0e17'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
    if (hl !== undefined) { // подсветка выпавшего сектора
      const span = (hl ? p : 1 - p) * 2 * Math.PI;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + span); ctx.closePath();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.stroke();
    }
  },
  spin() {
    if (this.spinning) return;
    const bet = betVal('upgBet');
    if (!canBet(bet)) return;
    takeBet(bet);
    this.spinning = true;
    const btn = document.getElementById('upgSpin');
    const rng = document.getElementById('upgChance');
    if (btn) btn.disabled = true;
    if (rng) { rng.disabled = true; rng.style.opacity = .5; } // блокируем коэффициент
    this.drawWheel();
    document.getElementById('upgInfo').textContent = 'Крутим...';
    const p = this.chance / 100;
    const win = Math.random() < p;
    const span = p * 360;
    // угол, куда должна встать стрелка: внутри зелёного при победе, внутри красного при проигрыше
    const phi = win ? Math.random() * span : span + Math.random() * (360 - span);
    const target = 360 * 6 + phi; // по часовой, 6 оборотов
    const dur = 4000, t0 = performance.now();
    const step = ts => {
      const k = Math.min(1, (ts - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      this.arrow.style.transform = 'rotate(' + (target * e) + 'deg)';
      if (k < 1) requestAnimationFrame(step); else this.resolve(win, bet);
    };
    requestAnimationFrame(step);
  },
  resolve(win, bet) {
    this.spinning = false;
    this.drawWheel(win); // подсветить выпавший сектор
    clearTimeout(this.hlTimer);
    this.hlTimer = setTimeout(() => this.drawWheel(), 1500);
    const btn = document.getElementById('upgSpin');
    const rng = document.getElementById('upgChance');
    if (btn) btn.disabled = false;
    if (rng) { rng.disabled = false; rng.style.opacity = ''; }
    const m = Math.max(1, 1 / (this.chance / 100)); // [FIX-1] без RTP, не ниже 1
    if (win) {
      addWin(bet * m);
      chip('upgHistory', '+' + m.toFixed(2) + 'x', 'win');
      document.getElementById('upgInfo').textContent = '🎉 Выигрыш: +' + fmt(bet * m) + ' монет (x' + m.toFixed(2) + ')';
    } else {
      chip('upgHistory', '✖', 'lose');
      document.getElementById('upgInfo').textContent = '💀 Проигрыш. Ставка сгорела';
    }
  }
};

// ================= HILO =================
const Hilo = {
  stake: 0, mult: 1, card: 0, active: false, busy: false,
  suits: ['♠', '♥', '♦', '♣'],
  start() {
    if (this.busy || this.active) return;
    const bet = betVal('hiloBet');
    if (!canBet(bet)) return;
    takeBet(bet);
    this.stake = bet; this.mult = 1;
    this.card = 2 + Math.floor(Math.random() * 13);
    this.active = true; this.busy = false;
    document.getElementById('hiloStart').disabled = true;
    this.renderCard(this.card);
    this.updateButtons();
    this.info('Ставка: ' + fmt(bet) + '. Угадайте, следующая карта выше или ниже.');
  },
  probHi() { return (14 - this.card) / 13; },
  probLo() { return (this.card - 2) / 13; },
  updateButtons() {
    const hi = document.getElementById('hiloHi'), lo = document.getElementById('hiloLo');
    document.getElementById('hiloHiM').textContent = 'x' + (this.probHi() > 0 ? Math.max(1, 1 / this.probHi()).toFixed(2) : '1.00'); // [FIX-1]
    document.getElementById('hiloLoM').textContent = 'x' + (this.probLo() > 0 ? Math.max(1, 1 / this.probLo()).toFixed(2) : '1.00'); // [FIX-1]
    hi.disabled = !this.active || this.probHi() <= 0;
    lo.disabled = !this.active || this.probLo() <= 0;
    document.getElementById('hiloCash').disabled = !this.active || this.mult <= 1;
    document.getElementById('hiloMult').textContent = 'x' + this.mult.toFixed(2);
  },
  guess(dir) {
    if (!this.active || this.busy) return;
    const p = dir === 'hi' ? this.probHi() : this.probLo();
    if (p <= 0) return;
    this.busy = true;
    const m = 1 / p; // [FIX-1] шаг коэффициента = 1/вероятность, без RTP
    const next = 2 + Math.floor(Math.random() * 13);
    const same = next === this.card; // [FIX-2] та же карта
    const win = dir === 'hi' ? next > this.card : next < this.card;
    const el = document.getElementById('hiloCard');
    el.classList.add('flip');
    setTimeout(() => {
      this.renderCard(next);
      el.classList.remove('flip');
      setTimeout(() => this.resolve(win, next, m, same), 300);
    }, 280);
  },
  renderCard(v) {
    const el = document.getElementById('hiloCard');
    const suit = this.suits[Math.floor(Math.random() * 4)];
    const red = suit === '♥' || suit === '♦';
    el.className = 'pcard' + (red ? ' red' : '');
    el.innerHTML = '<span>' + this.rank(v) + '</span><span style="font-size:34px">' + suit + '</span>';
  },
  rank(v) { return v === 14 ? 'A' : v === 13 ? 'K' : v === 12 ? 'Q' : v === 11 ? 'J' : String(v); },
  resolve(win, next, m, same) {
    this.busy = false;
    if (same) { // [FIX-2] та же карта: коэффициент сохраняется без прибавления, раунд продолжается
      this.card = next;
      chip('hiloHistory', next + ' =', 'neutral');
      this.info('Та же карта — коэффициент сохраняется: x' + this.mult.toFixed(2) + ' • Забрать: ' + fmt(this.stake * this.mult));
      this.updateButtons();
      return;
    }
    if (win) {
      this.mult += m; // [FIX-2] верный ответ: коэффициент СКЛАДЫВАЕТСЯ
      this.card = next;
      chip('hiloHistory', 'x' + this.mult.toFixed(2), 'win');
      this.info('Верно! Общий множитель: x' + this.mult.toFixed(2) + ' • Забрать: ' + fmt(this.stake * this.mult));
      this.updateButtons();
    } else {
      chip('hiloHistory', '✖', 'lose');
      this.active = false;
      this.info('Не угадали. Ставка сгорела.');
      this.updateButtons();
      document.getElementById('hiloStart').disabled = false;
    }
  },
  cashOut() {
    if (!this.active || this.mult <= 1) return;
    const w = this.stake * this.mult;
    addWin(w);
    this.active = false;
    chip('hiloHistory', '+' + fmt(w), 'win');
    this.info('Забрано: +' + fmt(w) + ' монет');
    this.updateButtons();
    document.getElementById('hiloStart').disabled = false;
  },
  info(t) { document.getElementById('hiloInfo').textContent = t; }
};

// ================= РУЛЕТКА =================
const Rou = {
  betOn: null, spinning: false, rot: 0,
  colorOf(i) { return i === 0 ? 'green' : (i % 2 ? 'red' : 'black'); },
  multOf(col) { return col === 'zero' ? 14 : 2; }, // [FIX-3] ZERO x14, красное/чёрное x2, без RTP
  place(col) {
    if (this.spinning) return;
    this.betOn = col;
    ['rouRed', 'rouBlack', 'rouZero'].forEach(id => document.getElementById(id).style.outline = '');
    document.getElementById(col === 'red' ? 'rouRed' : col === 'black' ? 'rouBlack' : 'rouZero')
      .style.outline = '2px solid #ffc93c';
    this.info('Выбрано: ' + (col === 'zero' ? 'ZERO' : col === 'red' ? 'красное' : 'чёрное') +
      ' • Множитель: x' + this.multOf(col).toFixed(2));
  },
  refreshMultLabels() { if (this.betOn) this.place(this.betOn); },
  spin() {
    if (this.spinning) return;
    if (!this.betOn) { toast('Сначала выберите: красное, чёрное или zero', 'err'); return; }
    const bet = betVal('rouBet');
    if (!canBet(bet)) return;
    takeBet(bet);
    this.spinning = true;
    document.getElementById('rouSpin').disabled = true;
    this.info('Крутим...');
    const i = Math.floor(Math.random() * 15);
    const col = this.colorOf(i);
    const phi = (i + 0.5) * 24 - 90;
    const R = ((270 - phi) % 360 + 360) % 360;
    const target = this.rot + 360 * 6 + ((R - this.rot) % 360 + 360) % 360;
    const from = this.rot, dur = 4000, t0 = performance.now();
    const c = document.getElementById('rouWheel');
    const step = ts => {
      const k = Math.min(1, (ts - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      c.style.transform = 'rotate(' + (from + (target - from) * e) + 'deg)';
      if (k < 1) requestAnimationFrame(step); else { this.rot = target; this.resolve(i, col, bet); }
    };
    requestAnimationFrame(step);
  },
  resolve(i, col, bet) {
    this.spinning = false;
    document.getElementById('rouSpin').disabled = false;
    const colName = col === 'green' ? 'ZERO' : col === 'red' ? 'красное' : 'чёрное';
    chip('rouHistory', i + '·' + colName, col === 'green' ? 'neutral' : col);
    const landed = col === 'green' ? 'zero' : col; // [FIX-3] выпавшее green = ставка zero, теперь совпадает
    if (landed === this.betOn) {
      const w = bet * this.multOf(this.betOn);
      addWin(w);
      this.info('🎉 Выпало ' + i + ' (' + colName + ')! Выигрыш: +' + fmt(w) + ' монет');
    } else {
      this.info('Выпало: ' + i + ' (' + colName + '). Ставка сгорела.');
    }
  },
  info(t) { document.getElementById('rouInfo').textContent = t; },
  drawWheel() {
    const c = document.getElementById('rouWheel'), ctx = c.getContext('2d');
    const cx = 130, cy = 130, R = 120;
    ctx.clearRect(0, 0, 260, 260);
    for (let s = 0; s < 15; s++) {
      const a0 = s * 24 * Math.PI / 180 - Math.PI / 2;
      const a1 = (s + 1) * 24 * Math.PI / 180 - Math.PI / 2;
      const col = this.colorOf(s);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath();
      ctx.fillStyle = col === 'green' ? '#00c26e' : col === 'red' ? '#e0324b' : '#1c2233';
      ctx.fill();
      ctx.strokeStyle = '#0b0e17'; ctx.lineWidth = 2; ctx.stroke();
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a0 + 12 * Math.PI / 180);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 14px Arial'; ctx.textAlign = 'center';
      ctx.fillText(String(s), R * 0.78, 5);
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(cx, cy, 26, 0, 7);
    ctx.fillStyle = '#121829'; ctx.fill();
    ctx.strokeStyle = '#232b45'; ctx.stroke();
  }
};

// ================= ИНИЦИАЛИЗАЦИЯ ИГР =================
window.addEventListener('DOMContentLoaded', () => {
  const sel = document.getElementById('minerMines');
  for (let i = 1; i <= 24; i++) {
    const o = document.createElement('option');
    o.value = i; o.textContent = i;
    if (i === 3) o.selected = true;
    sel.append(o);
  }
  Upg.drawWheel(); Upg.refreshLabels();
  Rou.drawWheel();
  Crash.draw();
});
