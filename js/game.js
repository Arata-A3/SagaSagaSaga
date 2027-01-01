'use strict';
// ゲームの進行・描画・入力

const APP_VERSION = '0.12';
const SAVE_KEY = 'sss_save';
const SETTINGS_KEY = 'sss_settings';
const SAVE_VERSION = 2;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
let OVERLAY_GUARD_MS = 400;

const $ = (s) => document.querySelector(s);
const canvas = $('#map');
const ctx = canvas.getContext('2d');
let tile = 40, dpr = 1;
const colors = {};
let settings = loadSettings();
let game = null;
const ui = {
    mode: 'title', sel: null, origin: null, reach: null, action: null, targets: [], target: null,
    danger: false, inspect: null, focus: null, cursor: null, hover: null, hoverUnit: null, combat: null,
};
let floats = [];
let resetting = false;

const key = (x, y) => y * COLS + x;
const unkey = (k) => [k % COLS, Math.floor(k / COLS)];
const inMap = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
let viewMap = 'ch1';
const curRows = () => MAPS[game ? game.map : viewMap].rows;
const terrAt = (x, y) => TERRAIN[curRows()[y][x]];
const speedMul = () => (settings.speed === 'fast' ? 0.45 : 1);
const wait = (ms) => new Promise(r => setTimeout(r, ms * speedMul()));
const living = (team) => game.units.filter(u => u.alive && (!team || u.team === team));
const unitAt = (x, y) => game.units.find(u => u.alive && u.x === x && u.y === y) || null;
const mov = (u) => CLASSES[u.cls].mov;
const costAt = (u, x, y) => terrAt(x, y).cost[CLASSES[u.cls].move];

// ---------- アイコン ----------
function iconSvg(name) {
    return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON_PATHS[name]}"/></svg>`;
}
function fillIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach(el => { if (!el.firstElementChild) el.innerHTML = iconSvg(el.dataset.icon); });
}
const pathCache = {};
const iconPath = (name) => pathCache[name] || (pathCache[name] = new Path2D(ICON_PATHS[name]));

// ---------- 設定と明るさ ----------
function loadSettings() {
    const d = { appearance: 'system', speed: 'normal', sound: 'on' };
    try {
        const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
        if (['system', 'light', 'dark'].includes(p.appearance)) d.appearance = p.appearance;
        if (['normal', 'fast'].includes(p.speed)) d.speed = p.speed;
        if (['on', 'off'].includes(p.sound)) d.sound = p.sound;
    } catch (e) { }
    return d;
}
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { } }
function readColors() {
    const cs = getComputedStyle(document.documentElement);
    ['bg', 'text', 'blue', 'blue2', 'red', 'red2', 'gray', 'gray2', 'hp', 'hpBack', 't-plain', 't-grass', 't-forest', 't-hill', 't-water', 't-wave',
        't-bridge', 't-fort', 't-gate', 't-mark', 'move', 'attack', 'heal', 'danger', 'grid', 'cursor']
        .forEach(n => { colors[n] = cs.getPropertyValue('--' + n).trim(); });
}
function applyTheme() {
    const r = document.documentElement;
    if (settings.appearance === 'system') delete r.dataset.theme; else r.dataset.theme = settings.appearance;
    readColors();
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = colors.bg;
    document.querySelectorAll('[data-appearance]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.appearance === settings.appearance)));
    document.querySelectorAll('[data-speed]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.speed === settings.speed)));
    document.querySelectorAll('[data-sound]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sound === settings.sound)));
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// ---------- セーブ ----------
// 記録は拠点の状態（camp）と、途中の戦い（battle）をまとめて 1 つにする
function battleSnapshot() {
    if (!game || game.over) return null;
    return {
        map: game.map, turn: game.turn, phase: game.phase, sortie: game.sortie, sup: game.sup,
        units: game.units.map(u => ({ id: u.id, lv: u.lv, exp: u.exp, hp: u.hp, x: u.x, y: u.y, s: u.s, weapon: u.weapon, items: u.items, acted: u.acted, alive: u.alive })),
    };
}
function saveGame() {
    if (resetting || !camp) return;
    SaveStore.write(JSON.stringify({ saveVersion: SAVE_VERSION, appVersion: APP_VERSION, ...camp, battle: battleSnapshot() }));
}
function validSave(raw) {
    try { parseSave(raw); return true; } catch (e) { return false; }
}
async function readSave() {
    const r = await SaveStore.read(validSave);
    if (!r) return null;
    const p = JSON.parse(r.raw);
    if (p.appVersion !== APP_VERSION) SaveStore.keepPrev(r.raw);
    if (r.from !== 'main') toast('予備の記録から戻しました');
    return parseSave(r.raw);
}
SaveStore.init({ key: SAVE_KEY });

// ---------- 記録の書き出しと読み込み ----------
async function currentSaveRaw() {
    saveGame();
    const r = await SaveStore.read(validSave);
    return r ? r.raw : null;
}
async function exportFile() {
    const raw = await currentSaveRaw();
    if (!raw) { toast('続きの記録がありません'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([SaveStore.toCode(raw)], { type: 'text/plain' }));
    a.download = `sss-save-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('書き出しました');
}
async function copyCode() {
    const raw = await currentSaveRaw();
    if (!raw) { toast('続きの記録がありません'); return; }
    try { await navigator.clipboard.writeText(SaveStore.toCode(raw)); toast('セーブコードをコピーしました'); }
    catch (e) { prompt('セーブコード', SaveStore.toCode(raw)); }
}
async function importSave(text) {
    const raw = SaveStore.fromCode(text);
    if (!raw || !validSave(raw)) { toast('読み込めない記録です'); return false; }
    if (ui.mode === 'busy') { toast('敵の番が終わってから読み込んでください'); return false; }
    if (!confirm('今の記録を、読み込んだ記録で置き換えますか？')) return false;
    const before = await currentSaveRaw();
    try {
        SaveStore.write(raw);
        $('#settingsDlg').close();
        hideOverlay('#result');
        await startGame(true);
        toast('記録を読み込みました');
        return true;
    } catch (e) {
        console.error(e);
        if (before) SaveStore.write(before);
        toast('読み込めませんでした');
        return false;
    }
}

// ---------- 通知 ----------
let toastTimer = 0;
function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    try { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); }
    catch (e) { el.classList.add('show'); }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { try { el.hidePopover(); } catch (e) { } el.classList.remove('show'); }, 2600);
}
setInterval(() => saveGame(), 10000);
window.addEventListener('beforeunload', () => saveGame());
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

// ---------- 移動範囲 ----------
function reachable(u, limit = mov(u)) {
    const dist = new Map([[key(u.x, u.y), 0]]);
    const prev = new Map();
    const open = [[0, u.x, u.y]];
    while (open.length) {
        open.sort((a, b) => a[0] - b[0]);
        const [d, x, y] = open.shift();
        if (d > dist.get(key(x, y))) continue;
        for (const [dx, dy] of DIRS) {
            const nx = x + dx, ny = y + dy;
            if (!inMap(nx, ny)) continue;
            const nd = d + costAt(u, nx, ny);
            if (!(nd <= limit)) continue;
            const o = unitAt(nx, ny);
            if (o && o.team !== u.team) continue;
            const k = key(nx, ny);
            if (!dist.has(k) || nd < dist.get(k)) { dist.set(k, nd); prev.set(k, key(x, y)); open.push([nd, nx, ny]); }
        }
    }
    const tiles = new Map();
    for (const [k, d] of dist) {
        const o = unitAt(...unkey(k));
        if (!o || o === u) tiles.set(k, d);
    }
    return { tiles, prev, dist };
}
function pathTo(reach, u, x, y) {
    const path = [];
    let k = key(x, y);
    const start = key(u.x, u.y);
    while (k !== undefined && k !== start) { path.unshift(unkey(k)); k = reach.prev.get(k); }
    path.unshift([u.x, u.y]);
    return path;
}
function rangeTiles(x, y, w, out = new Set()) {
    for (let dy = -w.max; dy <= w.max; dy++) {
        for (let dx = -w.max; dx <= w.max; dx++) {
            const r = Math.abs(dx) + Math.abs(dy);
            if (r >= w.min && r <= w.max && inMap(x + dx, y + dy)) out.add(key(x + dx, y + dy));
        }
    }
    return out;
}
function dangerTiles(list) {
    const set = new Set();
    for (const e of list) {
        const w = WEAPONS[e.weapon];
        const from = e.ai === 'hold' ? [key(e.x, e.y)] : [...reachable(e).tiles.keys()];
        for (const k of from) rangeTiles(...unkey(k), w, set);
    }
    return set;
}

// ---------- 戦闘の計算 ----------
// 隣にいる味方の数（連携の上限まで）
function linkCount(u, x = u.x, y = u.y) {
    return Math.min(LINK_MAX, living(u.team).filter(v => v !== u && manhattan(v.x, v.y, x, y) === 1).length);
}
// 連携で上がる命中・回避。絆が深い相手ほど大きい
function linkBonus(u, x = u.x, y = u.y) {
    const vs = living(u.team).filter(v => v !== u && manhattan(v.x, v.y, x, y) === 1).map(v => LINK_BONUS + SUPPORT_BONUS * supportLv(u, v)).sort((p, q) => q - p);
    return vs.slice(0, LINK_MAX).reduce((p, q) => p + q, 0);
}
// a が d を攻撃するときの数。o.ap / o.dp は仮の位置、o.init は仕掛けた側、o.moved は仕掛けた側が動いたマス数
function calc(a, d, r, o = {}) {
    const w = WEAPONS[a.weapon];
    if (w.staff || r < w.min || r > w.max) return null;
    const ap = o.ap || a, dp = o.dp || d, dTerr = terrAt(dp.x, dp.y);
    const notes = [];
    let dmgUp = 0, defUp = 0, hitUp = linkBonus(a, ap.x, ap.y), avoidUp = linkBonus(d, dp.x, dp.y), critUp = 0;
    if (a.skill === 'rally' && a.hp * 2 <= a.s.hp) { dmgUp += 3; notes.push([a, 'rally']); }
    if (a.skill === 'charge' && o.init === a && o.moved > 0) { dmgUp += Math.min(4, o.moved); notes.push([a, 'charge']); }
    if (a.skill === 'aim' && o.init === a && !o.moved) { hitUp += 20; critUp += 10; notes.push([a, 'aim']); }
    if (a.skill === 'backswing' && o.init && o.init !== a) { dmgUp += 3; notes.push([a, 'backswing']); }
    if (d.skill === 'guard' && o.init && o.init !== d) { defUp += 4; notes.push([d, 'guard']); }
    if (a.skill === 'focus' && !linkCount(a, ap.x, ap.y)) { hitUp += 15; critUp += 10; notes.push([a, 'focus']); }
    if (d.skill === 'sidestep' && o.init && o.init !== d) { avoidUp += 20; notes.push([d, 'sidestep']); }
    const atk = w.magic ? a.s.mag : a.s.str, guard = w.magic ? d.s.res : d.s.def;
    return {
        dmg: Math.max(0, atk + w.might + dmgUp - (guard + dTerr.def + defUp)),
        hit: clamp(a.s.skl * 2 + Math.floor(a.s.lck / 2) + w.hit + hitUp - (d.s.spd * 2 + d.s.lck + dTerr.avoid + avoidUp), 0, 100),
        crit: clamp(Math.floor(a.s.skl / 2) + w.crit + critUp - d.s.lck, 0, 100),
        doubles: a.s.spd >= d.s.spd + 4,
        notes,
    };
}
// a が d に仕掛けるとき、a の隣から援護攻撃する味方。相手との距離は問わない（ap は a の仮の位置）
function supportFor(a, d, ap = a) {
    let best = null;
    for (const v of living(a.team)) {
        if (v === a || manhattan(v.x, v.y, ap.x, ap.y) !== 1) continue;
        if (WEAPONS[v.weapon].staff) continue;
        const st = calc(v, d, WEAPONS[v.weapon].min, { ap: v });
        if (!st || st.dmg <= 0) continue;
        const s2 = { ...st, dmg: Math.max(1, Math.floor(st.dmg / 2)), doubles: false };
        if (!best || s2.dmg * s2.hit > best.st.dmg * best.st.hit) best = { u: v, st: s2 };
    }
    return best;
}
function expFor(p, e, killed, didDamage) {
    if (p.lv >= MAX_LV) return 0;
    const diff = e.lv + (e.boss ? 3 : 0) - p.lv;
    let x = didDamage ? Math.max(1, 10 + diff * 2) : 1;
    if (killed) x += Math.max(5, 20 + diff * 3) + (e.boss ? 30 : 0);
    return Math.min(100, x);
}

// ---------- 演出 ----------
function tween(dur, fn) {
    return new Promise(res => {
        const t0 = performance.now();
        const total = Math.max(1, dur * speedMul());
        const step = (now) => {
            const k = Math.min(1, (now - t0) / total);
            fn(k);
            if (k < 1) requestAnimationFrame(step); else res();
        };
        requestAnimationFrame(step);
    });
}
async function animateMove(u, path) {
    for (let i = 1; i < path.length; i++) {
        const [fx, fy] = path[i - 1], [tx, ty] = path[i];
        await tween(70, k => { u.ax = fx + (tx - fx) * k; u.ay = fy + (ty - fy) * k; });
    }
    const [lx, ly] = path[path.length - 1];
    u.x = lx; u.y = ly; delete u.ax; delete u.ay;
}
async function lunge(a, d) {
    const dx = Math.sign(d.x - a.x) * 0.3, dy = Math.sign(d.y - a.y) * 0.3;
    await tween(180, k => { const s = Math.sin(k * Math.PI); a.ox = dx * s; a.oy = dy * s; });
    a.ox = 0; a.oy = 0;
}
function addFloat(x, y, text, kind) { floats.push({ x, y, text, kind, t0: performance.now() }); }
// 武器ごとの当たりの絵。effects は描くたびに時間で消える
let effects = [], shakeAt = 0;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
function addFx(kind, from, to, dur = 320, color = '') {
    effects.push({ kind, fx: from.x, fy: from.y, tx: to.x, ty: to.y, t0: performance.now(), dur: dur * speedMul(), color });
}
function hitKind(x) {
    const w = WEAPONS[x.weapon];
    if (w.magic) return x.weapon === 'thunder' ? 'bolt' : 'burst';
    return { lance: 'thrust', bow: 'pierce' }[w.type] || 'slash';
}
const magicColor = (x) => (x.weapon === 'thunder' ? '#ffe066' : x.weapon === 'fire' ? '#ff922b' : '#b197fc');
// 離れた相手へは矢や魔法の玉を飛ばす
async function shoot(a, d) {
    const w = WEAPONS[a.weapon];
    addFx(w.magic ? 'orb' : 'arrow', a, d, 240, w.magic ? magicColor(a) : '');
    await wait(240);
}
async function dodge(u, from) {
    if (reduceMotion.matches) return;
    const dx = Math.sign(u.x - from.x), dy = Math.sign(u.y - from.y);
    const px = dy ? 0.22 : 0, py = dx ? 0.22 : 0;
    await tween(200, k => { const s = Math.sin(k * Math.PI); u.ox = px * s; u.oy = py * s; });
    u.ox = 0; u.oy = 0;
}

// ---------- 効果音 ----------
// 音のファイルは使わず、その場で作って鳴らす
let actx = null;
const sfxLog = [];
function audio() {
    if (!actx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try { actx = new AC(); } catch (e) { return null; }
    }
    if (actx.state === 'suspended') actx.resume().catch(() => { });
    return actx;
}
function tone(c, t, { type = 'sine', f0, f1 = f0, dur, vol = 0.2, delay = 0 }) {
    const o = c.createOscillator(), g = c.createGain(), s = t + delay;
    o.type = type;
    o.frequency.setValueAtTime(f0, s); o.frequency.exponentialRampToValueAtTime(f1, s + dur);
    g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(0.001, s + dur);
    o.connect(g).connect(c.destination); o.start(s); o.stop(s + dur + 0.02);
}
function noise(c, t, { dur, vol = 0.2, freq = 1200, q = 1, delay = 0 }) {
    const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), s = t + delay;
    src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(0.001, s + dur);
    src.connect(f).connect(g).connect(c.destination); src.start(s);
}
const SFX = {
    swing: (c, t) => noise(c, t, { dur: 0.12, vol: 0.12, freq: 2500, q: 0.8 }),
    shoot: (c, t) => noise(c, t, { dur: 0.1, vol: 0.1, freq: 4000, q: 2 }),
    magic: (c, t) => tone(c, t, { f0: 300, f1: 900, dur: 0.22, vol: 0.12 }),
    hit: (c, t) => { tone(c, t, { type: 'triangle', f0: 180, f1: 60, dur: 0.15, vol: 0.3 }); noise(c, t, { dur: 0.08, vol: 0.15, freq: 900 }); },
    crit: (c, t) => { tone(c, t, { type: 'triangle', f0: 220, f1: 50, dur: 0.25, vol: 0.35 }); noise(c, t, { dur: 0.15, vol: 0.2, freq: 1500 }); tone(c, t, { type: 'square', f0: 1320, dur: 0.18, vol: 0.06, delay: 0.02 }); },
    miss: (c, t) => noise(c, t, { dur: 0.15, vol: 0.08, freq: 3000, q: 1.5 }),
    heal: (c, t) => [523, 659, 784].forEach((f, i) => tone(c, t, { f0: f, dur: 0.25, vol: 0.1, delay: i * 0.07 })),
    level: (c, t) => [523, 659, 784, 1047].forEach((f, i) => tone(c, t, { type: 'triangle', f0: f, dur: 0.3, vol: 0.12, delay: i * 0.08 })),
    down: (c, t) => tone(c, t, { type: 'sawtooth', f0: 300, f1: 70, dur: 0.4, vol: 0.08 }),
};
function sfx(name) {
    if (settings.sound === 'off') return;
    sfxLog.push(name); if (sfxLog.length > 50) sfxLog.shift();
    const c = audio();
    if (!c) return;
    try { SFX[name](c, c.currentTime); } catch (e) { }
}
window.addEventListener('pointerdown', () => { if (actx && actx.state === 'suspended') actx.resume().catch(() => { }); }, true);

function banner(title, sub, team) {
    const b = $('#banner');
    b.className = 'banner show ' + team;
    b.innerHTML = `<b>${title}</b><span>${sub}</span>`;
    return wait(1000).then(() => { b.className = 'banner'; });
}

// ---------- 重ねて出す画面 ----------
const overlayOpened = new Map();
function showOverlay(sel) { const el = $(sel); el.hidden = false; overlayOpened.set(el, performance.now()); }
function hideOverlay(sel) { $(sel).hidden = true; }
document.querySelectorAll('.overlay').forEach(el => {
    ['pointerdown', 'pointerup', 'click'].forEach(type => el.addEventListener(type, (e) => {
        if (performance.now() - (overlayOpened.get(el) || 0) < OVERLAY_GUARD_MS) { e.preventDefault(); e.stopPropagation(); }
    }, true));
});

// ---------- 戦闘 ----------
async function strike(x, y, st) {
    const hit = Math.random() * 100 < st.hit;
    const crit = hit && Math.random() * 100 < st.crit;
    const w = WEAPONS[x.weapon];
    if (w.magic || w.type === 'bow' || manhattan(x.x, x.y, y.x, y.y) > 1) { sfx(w.magic ? 'magic' : 'shoot'); await shoot(x, y); }
    else { sfx('swing'); await lunge(x, y); }
    let dmg = 0;
    if (hit) {
        dmg = st.dmg * (crit ? 3 : 1);
        y.hp = Math.max(0, y.hp - dmg);
        addFloat(y.x, y.y, crit ? `必殺 ${dmg}` : String(dmg), crit ? 'crit' : 'dmg');
        y.flash = performance.now();
        addFx(hitKind(x), x, y);
        if (crit) { addFx('crit', x, y, 380); shakeAt = performance.now(); }
        sfx(crit ? 'crit' : 'hit');
        renderPanel();
        await wait(450);
    } else {
        addFloat(y.x, y.y, 'ミス', 'miss');
        sfx('miss');
        renderPanel();
        await Promise.all([dodge(y, x), wait(450)]);
    }
    return dmg;
}
async function killUnit(u) {
    sfx('down');
    await tween(450, k => { u.fade = 1 - k; });
    u.alive = false; delete u.fade;
}
async function doCombat(a, d, moved = 0) {
    const r = manhattan(a.x, a.y, d.x, d.y);
    const o = { init: a, moved };
    const A = calc(a, d, r, o), D = calc(d, a, r, o);
    const sup = supportFor(a, d);
    const seq = [[a, d, A]];
    if (sup) seq.push([sup.u, d, sup.st]);
    if (D) seq.push([d, a, D]);
    if (A.doubles) seq.push([a, d, A]);
    if (D && D.doubles) seq.push([d, a, D]);
    if (sup && a.team === 'player') addSup(a, sup.u, 2);
    const dealt = new Set();
    let killer = null;
    ui.combat = { a, d };
    renderPanel();
    await wait(250);
    for (const [x, y, st] of seq) {
        if (x.hp <= 0 || y.hp <= 0) break;
        if (await strike(x, y, st) > 0) dealt.add(x);
        if (y.hp <= 0) killer = x;
    }
    for (const u of [a, d]) if (u.hp <= 0) await killUnit(u);
    ui.combat = null;
    // 経験値は戦った自軍のユニットそれぞれに入る。援護した味方は少なめ
    const e = a.team === 'enemy' ? a : d;
    const ps = [a.team === 'player' ? a : d];
    if (sup && sup.u.team === 'player') ps.push(sup.u);
    for (const p of ps) {
        if (!p.alive) continue;
        let x = expFor(p, e, killer === p, dealt.has(p));
        if (sup && p === sup.u && killer !== p) x = Math.ceil(x / 2);
        await gainExp(p, x);
    }
    checkOver();
}
async function doHeal(h, t) {
    const amt = Math.min(t.s.hp - t.hp, WEAPONS[h.weapon].heal + h.s.mag);
    t.hp += amt;
    addFloat(t.x, t.y, `+${amt}`, 'heal');
    addFx('heal', h, t, 600);
    sfx('heal');
    renderPanel();
    await wait(550);
    await gainExp(h, 12);
}
async function gainExp(u, amt) {
    if (amt <= 0 || u.lv >= MAX_LV) return;
    addFloat(u.x, u.y, `EXP +${amt}`, 'exp');
    u.exp += amt;
    renderPanel();
    await wait(600);
    while (u.exp >= 100 && u.lv < MAX_LV) { u.exp -= 100; await levelUp(u); }
    if (u.lv >= MAX_LV) u.exp = 0;
}
function rollGrowth(u) {
    const gains = {};
    STAT_KEYS.forEach(k => { gains[k] = Math.random() * 100 < (u.g[k] || 0) ? 1 : 0; });
    if (!STAT_KEYS.some(k => gains[k])) gains.hp = 1;
    return gains;
}
function levelUp(u) {
    const gains = rollGrowth(u);
    u.lv++;
    STAT_KEYS.forEach(k => { u.s[k] += gains[k]; });
    u.hp = Math.min(u.s.hp, u.hp + gains.hp);
    return showGrowth('レベルアップ', `${u.name} Lv ${u.lv}`, u.s, gains);
}
// 能力の伸びを見せる画面。レベルアップと昇格で使う
function showGrowth(label, title, s, gains, mv) {
    $('#levelup .lu-label').textContent = label;
    $('#luTitle').textContent = title;
    $('#luStats').innerHTML = STAT_KEYS.map(k =>
        `<div class="${gains[k] ? 'up' : ''}"><span>${STAT_NAMES[k]}</span><b>${s[k]}</b><i>${gains[k] ? '+' + gains[k] : ''}</i></div>`).join('')
        + (mv ? `<div class="up"><span>移動</span><b>${mv.to}</b><i>+${mv.to - mv.from}</i></div>` : '');
    showOverlay('#levelup');
    sfx('level');
    return new Promise(res => { levelUpDone = () => { hideOverlay('#levelup'); levelUpDone = null; res(); }; });
}
let levelUpDone = null;
$('#levelup').addEventListener('click', () => { if (levelUpDone) levelUpDone(); });

function addSup(a, b, n) {
    const k = pairKey(a.id, b.id);
    if (SUPPORTS[k]) game.sup[k] = (game.sup[k] || 0) + n;
}
function checkOver() {
    if (game.over) return true;
    const lord = game.units.find(u => u.lord);
    if (!lord.alive) game.over = 'lose';
    else if (MAPS[game.map].goal === 'boss' ? !game.units.find(u => u.boss).alive : !living('enemy').length) game.over = 'win';
    if (game.over) { finishBattle(); showResult(); return true; }
    return false;
}
// 勝てば、育ち・持ち物・絆と褒賞を拠点の記録に入れる。負けたときは戦いの前のまま
let afterBattle = null;
function finishBattle() {
    const map = MAPS[game.map];
    afterBattle = { win: game.over === 'win', outro: null, joined: [], seal: false };
    if (afterBattle.win) {
        for (const u of game.units.filter(v => v.team === 'player')) {
            const r = camp.roster[u.id];
            r.lv = u.lv; r.exp = u.exp; r.s = { ...u.s }; r.items = [...u.items];
        }
        camp.gold = Math.min(999999, camp.gold + map.reward);
        for (const k of Object.keys(game.sup)) { const s = supportOf(k); s.pts = Math.min(SUPPORT_NEED[SUPPORT_NEED.length - 1], s.pts + game.sup[k]); }
        if (STORY.indexOf(game.map) === camp.chapter) {
            const before = [...camp.joined];
            camp.chapter++;
            camp.seals = Math.min(99, camp.seals + 1);
            afterBattle.seal = true;
            joinUpTo(camp);
            afterBattle.outro = map.outro || null;
            afterBattle.joined = camp.joined.filter(id => !before.includes(id));
        }
    }
    saveGame();
}
function showResult() {
    ui.mode = 'over';
    const win = game.over === 'win', map = MAPS[game.map];
    $('#resultTitle').textContent = win ? '勝利' : '敗北';
    $('#resultTitle').className = win ? 'win' : 'lose';
    $('#resultText').textContent = win ? `${game.turn} ターンで${map.winText}` : `${HEROES[LORD_ID].name}が倒れた`;
    $('#resultReward').textContent = win ? `褒賞 ${map.reward} ゴールド${afterBattle && afterBattle.seal ? '・昇格の証 1 個' : ''}` : '';
    $('#resultReward').hidden = !win;
    $('#btnAgain').hidden = win;
    renderAll();
    showOverlay('#result');
}
async function toHub() {
    hideOverlay('#result');
    const a = afterBattle;
    afterBattle = null;
    if (a && a.outro) { game = null; renderAll(); await playScript(a.outro); }
    showHub();
    if (a) a.joined.forEach(id => toast(`${HEROES[id].name}が仲間になった`));
}

// ---------- 自軍の番 ----------
function clearSel() {
    ui.sel = null; ui.origin = null; ui.reach = null; ui.action = null; ui.targets = []; ui.target = null;
    ui.autoMove = false; ui.lastHover = null;
}
async function phaseHeal(team) {
    let any = false;
    for (const u of living(team)) {
        const h = terrAt(u.x, u.y).heal;
        if (h && u.hp < u.s.hp) {
            const amt = Math.min(u.s.hp - u.hp, Math.ceil(u.s.hp * h / 100));
            u.hp += amt; addFloat(u.x, u.y, `+${amt}`, 'heal'); any = true;
        }
    }
    if (any) { renderPanel(); await wait(650); }
}
async function circleHeal(team) {
    let any = false;
    for (const h of living(team).filter(u => u.skill === 'circle')) {
        for (const v of living(team)) {
            if (v === h || manhattan(v.x, v.y, h.x, h.y) !== 1 || v.hp >= v.s.hp) continue;
            const amt = Math.min(v.s.hp - v.hp, 3);
            v.hp += amt; addFloat(v.x, v.y, `+${amt}`, 'heal'); any = true;
        }
    }
    if (any) { renderPanel(); await wait(650); }
}
async function beginPlayerPhase(fresh) {
    game.phase = 'player';
    ui.mode = 'busy'; clearSel(); renderAll();
    if (fresh) living('player').forEach(u => { u.acted = false; });
    await banner(`ターン ${game.turn}`, '自軍の番', 'player');
    if (fresh) { await phaseHeal('player'); await circleHeal('player'); }
    if (fresh && game.turn >= 2) {
        const ps = living('player');
        ps.forEach((p, i) => ps.slice(i + 1).forEach(q => { if (manhattan(p.x, p.y, q.x, q.y) === 1) addSup(p, q, 1); }));
    }
    saveGame();
    ui.mode = 'idle';
    renderAll();
}
function selectUnit(u) {
    clearSel();
    ui.sel = u; ui.origin = { x: u.x, y: u.y }; ui.reach = reachable(u);
    ui.mode = 'move'; ui.inspect = null; ui.focus = u;
    renderAll();
}
// 移動範囲の中から、相手 t を攻撃（回復）できる立ち位置を選ぶ
function spotsFor(u, t) {
    const w = WEAPONS[u.weapon];
    if (w.staff ? (t.team !== 'player' || t === u || t.hp >= t.s.hp) : t.team !== 'enemy') return [];
    const out = [];
    for (const k of ui.reach.tiles.keys()) {
        const [x, y] = unkey(k);
        const o = unitAt(x, y);
        if (o && o !== u) continue;
        const r = manhattan(x, y, t.x, t.y);
        if (r >= w.min && r <= w.max) out.push(k);
    }
    return out;
}
function pickSpot(u, t) {
    const spots = spotsFor(u, t);
    if (!spots.length) return null;
    if (ui.lastHover && spots.includes(ui.lastHover)) return ui.lastHover;
    const here = key(u.x, u.y);
    if (spots.includes(here)) return here;
    const score = (k) => { const tr = terrAt(...unkey(k)); return tr.avoid + tr.def * 10 - ui.reach.tiles.get(k) * 0.1; };
    return spots.reduce((a, b) => score(b) > score(a) ? b : a);
}
async function moveAndTarget(t) {
    const u = ui.sel, [x, y] = unkey(pickSpot(u, t));
    ui.mode = 'busy'; renderAll();
    if (x !== u.x || y !== u.y) await animateMove(u, pathTo(ui.reach, u, x, y));
    const a = actionsFor(u).find(v => v.targets);
    ui.autoMove = true; ui.action = a.id; ui.targets = a.targets; ui.target = t; ui.mode = 'confirm';
    renderAll();
}
async function moveSelected(x, y) {
    const u = ui.sel;
    ui.mode = 'busy'; renderAll();
    await animateMove(u, pathTo(ui.reach, u, x, y));
    ui.mode = 'action';
    renderAll();
}
function actionsFor(u) {
    const w = WEAPONS[u.weapon];
    const list = [];
    if (w.staff) {
        const t = living('player').filter(v => v !== u && v.hp < v.s.hp && manhattan(u.x, u.y, v.x, v.y) === 1);
        if (t.length) list.push({ id: 'heal', label: '回復', icon: 'heart', targets: t });
    } else {
        const t = living('enemy').filter(e => calc(u, e, manhattan(u.x, u.y, e.x, e.y), { init: u }));
        if (t.length) list.push({ id: 'attack', label: '攻撃', icon: CLASSES[u.cls].icon, targets: t });
    }
    const it = u.items.find(i => ITEMS[i] && ITEMS[i].heal);
    if (it && u.hp < u.s.hp) list.push({ id: 'item', label: ITEMS[it].name, icon: ITEMS[it].icon, item: it });
    list.push({ id: 'wait', label: '待機', icon: 'check' });
    return list;
}
function chooseAction(id) {
    const a = actionsFor(ui.sel).find(v => v.id === id);
    if (!a) return;
    if (id === 'wait') return finishUnit(ui.sel);
    if (id === 'item') return useItem(ui.sel, a.item);
    ui.action = id; ui.targets = a.targets; ui.target = a.targets.length === 1 ? a.targets[0] : null;
    ui.mode = ui.target ? 'confirm' : 'target';
    renderAll();
}
async function execute() {
    const u = ui.sel, t = ui.target;
    if (!u || !t) return;
    ui.mode = 'busy'; renderAll();
    if (ui.action === 'attack') await doCombat(u, t, manhattan(ui.origin.x, ui.origin.y, u.x, u.y));
    else await doHeal(u, t);
    if (game.over) return;
    finishUnit(u);
}
async function useItem(u, it) {
    ui.mode = 'busy'; renderAll();
    const amt = Math.min(u.s.hp - u.hp, ITEMS[it].heal);
    u.hp += amt;
    u.items.splice(u.items.indexOf(it), 1);
    addFloat(u.x, u.y, `+${amt}`, 'heal');
    addFx('heal', u, u, 600);
    sfx('heal');
    renderPanel();
    await wait(550);
    finishUnit(u);
}
function finishUnit(u) {
    if (u.alive) u.acted = true;
    clearSel();
    ui.focus = u.alive ? u : null;
    saveGame();
    if (!living('player').some(v => !v.acted)) { beginEnemyPhase(true); return; }
    ui.mode = 'idle';
    renderAll();
}
function cancel() {
    if (ui.mode === 'move') { clearSel(); ui.mode = 'idle'; }
    else if (ui.mode === 'action') {
        const u = ui.sel;
        u.x = ui.origin.x; u.y = ui.origin.y;
        ui.reach = reachable(u); ui.mode = 'move';
    } else if (ui.mode === 'target' || ui.mode === 'confirm') {
        ui.action = null; ui.targets = []; ui.target = null;
        if (ui.autoMove) {
            const u = ui.sel;
            u.x = ui.origin.x; u.y = ui.origin.y;
            ui.reach = reachable(u); ui.mode = 'move'; ui.autoMove = false;
        } else ui.mode = 'action';
    } else if (ui.mode === 'idle') { ui.inspect = null; ui.danger = false; }
    renderAll();
}
function onTap(x, y) {
    if (!game || game.over) return;
    const u = unitAt(x, y);
    switch (ui.mode) {
        case 'idle':
            ui.cursor = { x, y };
            if (u && u.team === 'player' && !u.acted) return selectUnit(u);
            ui.inspect = u && u.team === 'enemy' && ui.inspect !== u ? u : null;
            ui.focus = u;
            return renderAll();
        case 'move':
            ui.cursor = { x, y };
            if (u === ui.sel || (!u && ui.reach.tiles.has(key(x, y)))) return moveSelected(x, y);
            if (u && pickSpot(ui.sel, u)) return moveAndTarget(u);
            if (u && u.team === 'player' && !u.acted) return selectUnit(u);
            clearSel(); ui.mode = 'idle'; ui.focus = u;
            ui.inspect = u && u.team === 'enemy' ? u : null;
            return renderAll();
        case 'action': {
            const a = actionsFor(ui.sel).find(v => v.targets && v.targets.includes(u));
            if (!a) return;
            ui.action = a.id; ui.targets = a.targets; ui.target = u; ui.mode = 'confirm';
            return renderAll();
        }
        case 'target':
        case 'confirm': {
            const t = ui.targets.find(v => v.x === x && v.y === y);
            if (!t) return;
            if (ui.mode === 'confirm' && ui.target === t) return ui.touch ? undefined : execute();
            ui.target = t; ui.mode = 'confirm';
            return renderAll();
        }
    }
}

// ---------- 敵の番 ----------
async function beginEnemyPhase(fresh) {
    game.phase = 'enemy';
    ui.mode = 'busy'; clearSel(); ui.inspect = null; renderAll();
    if (fresh) living('enemy').forEach(u => { u.acted = false; });
    await banner(`ターン ${game.turn}`, '敵軍の番', 'enemy');
    if (fresh) await phaseHeal('enemy');
    saveGame();
    for (const e of living('enemy')) {
        if (game.over) return;
        if (!e.alive || e.acted) continue;
        ui.focus = e; renderPanel();
        await enemyAct(e);
        if (game.over) return;
        e.acted = true;
        saveGame();
    }
    game.turn++;
    living('enemy').forEach(u => { u.acted = false; });
    ui.focus = null;
    await beginPlayerPhase(true);
}
function bestAttack(e, reach) {
    let best = null;
    for (const k of reach.tiles.keys()) {
        const [tx, ty] = unkey(k);
        for (const p of living('player')) {
            const r = manhattan(tx, ty, p.x, p.y);
            const o = { ap: { x: tx, y: ty }, init: e, moved: manhattan(e.x, e.y, tx, ty) };
            const A = calc(e, p, r, o);
            if (!A || A.dmg <= 0) continue;
            const D = calc(p, e, r, { dp: { x: tx, y: ty }, init: e });
            const sup = supportFor(e, p, { x: tx, y: ty });
            const times = A.doubles ? 2 : 1;
            const sd = sup ? sup.st.dmg * sup.st.hit / 100 : 0;
            let score = A.dmg * A.hit / 100 * times + sd + (A.dmg * times + (sup ? sup.st.dmg : 0) >= p.hp ? 50 : 0) + A.hit * 0.05;
            if (D) score -= D.dmg * D.hit / 100 * (D.doubles ? 2 : 1) * 0.4;
            score += terrAt(tx, ty).avoid * 0.05 - (reach.tiles.get(k) || 0) * 0.01;
            if (!best || score > best.score) best = { x: tx, y: ty, target: p, score };
        }
    }
    return best;
}
function approachTile(e) {
    const full = reachable(e, 999);
    const near = reachable(e);
    const w = WEAPONS[e.weapon];
    let goal = null, gd = Infinity;
    for (const [k, d] of full.tiles) {
        const [x, y] = unkey(k);
        if (d < gd && living('player').some(p => { const r = manhattan(x, y, p.x, p.y); return r >= w.min && r <= w.max; })) { goal = k; gd = d; }
    }
    if (goal === null) return null;
    let k = goal, pick = null;
    while (k !== undefined) {
        if (near.tiles.has(k) && (!pick || near.tiles.get(k) > near.tiles.get(pick))) pick = k;
        k = full.prev.get(k);
    }
    return pick === null ? null : { tile: unkey(pick), reach: near };
}
async function enemyAct(e) {
    const reach = e.ai === 'hold' ? { tiles: new Map([[key(e.x, e.y), 0]]), prev: new Map() } : reachable(e);
    const plan = bestAttack(e, reach);
    if (plan) {
        const moved = manhattan(e.x, e.y, plan.x, plan.y);
        if (plan.x !== e.x || plan.y !== e.y) await animateMove(e, pathTo(reach, e, plan.x, plan.y));
        await wait(150);
        await doCombat(e, plan.target, moved);
        return;
    }
    if (e.ai === 'charge') {
        const a = approachTile(e);
        if (a && (a.tile[0] !== e.x || a.tile[1] !== e.y)) { await animateMove(e, pathTo(a.reach, e, ...a.tile)); await wait(120); }
    }
}

// ---------- 描画 ----------
function resize() {
    const wrap = $('#mapWrap');
    const w = wrap.clientWidth, h = wrap.clientHeight;
    tile = Math.max(16, Math.floor(Math.min(w / COLS, h / ROWS)));
    dpr = window.devicePixelRatio || 1;
    const cw = Math.round(COLS * tile * dpr), ch = Math.round(ROWS * tile * dpr);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    canvas.style.width = COLS * tile + 'px';
    canvas.style.height = ROWS * tile + 'px';
}
function hash(x, y) { return ((x * 73856093) ^ (y * 19349663)) >>> 0; }
function drawTerrain(x, y) {
    const rows = curRows(), t = rows[y][x], s = tile, px = x * s, py = y * s;
    const fill = (c) => { ctx.fillStyle = c; ctx.fillRect(px, py, s, s); };
    ctx.lineWidth = Math.max(1, s / 22);
    if (t === 'W' || t === 'B') {
        fill(colors['t-water']);
        ctx.strokeStyle = colors['t-wave'];
        ctx.beginPath();
        for (const fy of [0.32, 0.7]) {
            const yy = py + s * fy, off = (hash(x, y) % 3) * 0.1;
            ctx.moveTo(px + s * (0.12 + off), yy);
            ctx.quadraticCurveTo(px + s * (0.3 + off), yy - s * 0.08, px + s * (0.48 + off), yy);
        }
        ctx.stroke();
        if (t === 'B') {
            ctx.fillStyle = colors['t-bridge'];
            const vertical = x > 0 && rows[y][x - 1] === 'W';
            if (vertical) ctx.fillRect(px + s * 0.18, py, s * 0.64, s); else ctx.fillRect(px, py + s * 0.18, s, s * 0.64);
            ctx.strokeStyle = colors['t-mark'];
            ctx.beginPath();
            for (let i = 1; i < 4; i++) {
                if (vertical) { ctx.moveTo(px + s * 0.18, py + s * i / 4); ctx.lineTo(px + s * 0.82, py + s * i / 4); }
                else { ctx.moveTo(px + s * i / 4, py + s * 0.18); ctx.lineTo(px + s * i / 4, py + s * 0.82); }
            }
            ctx.stroke();
        }
        return;
    }
    fill(t === 'H' ? colors['t-hill'] : t === 'G' ? colors['t-gate'] : colors['t-plain']);
    if (t === 'P') {
        const h = hash(x, y);
        ctx.strokeStyle = colors['t-grass'];
        ctx.beginPath();
        for (let i = 0; i < 2; i++) {
            const gx = px + s * (0.2 + ((h >> (i * 4)) % 7) * 0.09), gy = py + s * (0.3 + ((h >> (i * 4 + 8)) % 6) * 0.09);
            ctx.moveTo(gx - s * 0.05, gy - s * 0.06); ctx.lineTo(gx, gy); ctx.lineTo(gx + s * 0.05, gy - s * 0.06);
        }
        ctx.stroke();
    } else if (t === 'F') {
        ctx.fillStyle = colors['t-forest'];
        for (const [fx, fy, r] of [[0.3, 0.38, 0.2], [0.68, 0.33, 0.18], [0.5, 0.7, 0.21]]) {
            ctx.beginPath(); ctx.arc(px + s * fx, py + s * fy, s * r, 0, Math.PI * 2); ctx.fill();
        }
    } else if (t === 'H') {
        ctx.strokeStyle = colors['t-mark'];
        ctx.lineWidth = Math.max(1.5, s / 14);
        ctx.beginPath();
        ctx.moveTo(px + s * 0.12, py + s * 0.78); ctx.lineTo(px + s * 0.42, py + s * 0.3); ctx.lineTo(px + s * 0.6, py + s * 0.56);
        ctx.lineTo(px + s * 0.72, py + s * 0.42); ctx.lineTo(px + s * 0.9, py + s * 0.78);
        ctx.stroke();
    } else if (t === 'S') {
        ctx.fillStyle = colors['t-fort'];
        ctx.fillRect(px + s * 0.15, py + s * 0.3, s * 0.7, s * 0.55);
        for (let i = 0; i < 3; i++) ctx.fillRect(px + s * (0.15 + i * 0.27), py + s * 0.16, s * 0.16, s * 0.16);
        ctx.fillStyle = colors['t-mark'];
        ctx.fillRect(px + s * 0.42, py + s * 0.55, s * 0.16, s * 0.3);
    } else if (t === 'G') {
        ctx.fillStyle = colors['t-mark'];
        ctx.beginPath();
        ctx.moveTo(px + s * 0.28, py + s * 0.9); ctx.lineTo(px + s * 0.28, py + s * 0.45);
        ctx.arc(px + s * 0.5, py + s * 0.45, s * 0.22, Math.PI, 0); ctx.lineTo(px + s * 0.72, py + s * 0.9); ctx.closePath();
        ctx.fill();
    }
}
function fillTiles(set, color) {
    ctx.fillStyle = color;
    for (const k of set) { const [x, y] = unkey(k); ctx.fillRect(x * tile + 1, y * tile + 1, tile - 2, tile - 2); }
}
function drawOverlays() {
    if (!game) return;
    if (ui.danger) fillTiles(dangerTiles(living('enemy')), colors.danger);
    else if (ui.inspect && ui.inspect.alive && (ui.mode === 'idle')) {
        const e = ui.inspect;
        const reach = e.ai === 'hold' ? new Set([key(e.x, e.y)]) : new Set(reachable(e).tiles.keys());
        const atk = dangerTiles([e]);
        reach.forEach(k => atk.delete(k));
        fillTiles(reach, colors.move); fillTiles(atk, colors.attack);
    }
    if (ui.mode === 'move' && ui.reach) {
        const u = ui.sel, w = WEAPONS[u.weapon];
        const moveSet = new Set(ui.reach.tiles.keys());
        const atk = new Set();
        moveSet.forEach(k => rangeTiles(...unkey(k), w, atk));
        moveSet.forEach(k => atk.delete(k));
        fillTiles(moveSet, colors.move);
        fillTiles(atk, w.staff ? colors.heal : colors.attack);
    }
    if ((ui.mode === 'target' || ui.mode === 'confirm') && ui.targets.length) {
        fillTiles(new Set(ui.targets.map(t => key(t.x, t.y))), ui.action === 'heal' ? colors.heal : colors.attack);
    }
}
function drawGrid() {
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < COLS; x++) { ctx.moveTo(x * tile + 0.5, 0); ctx.lineTo(x * tile + 0.5, ROWS * tile); }
    for (let y = 1; y < ROWS; y++) { ctx.moveTo(0, y * tile + 0.5); ctx.lineTo(COLS * tile, y * tile + 0.5); }
    ctx.stroke();
}
function drawCursorRect(x, y, color, now, pulse) {
    const a = pulse ? 0.55 + 0.45 * Math.sin(now / 160) : 1;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, tile / 14);
    const m = ctx.lineWidth / 2 + 1;
    ctx.strokeRect(x * tile + m, y * tile + m, tile - m * 2, tile - m * 2);
    ctx.restore();
}
function drawUnit(u, now) {
    const s = tile;
    const ux = (u.ax ?? u.x) + (u.ox || 0), uy = (u.ay ?? u.y) + (u.oy || 0);
    const cx = ux * s + s / 2, cy = uy * s + s * 0.45, r = s * 0.36;
    ctx.save();
    ctx.globalAlpha = u.fade ?? 1;
    const done = u.team === 'player' && u.acted && game.phase === 'player';
    const base = done ? colors.gray : u.team === 'player' ? colors.blue : colors.red;
    const rim = done ? colors.gray2 : u.team === 'player' ? colors.blue2 : colors.red2;
    ctx.fillStyle = base;
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(1.5, s / 16);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (u.flash && now - u.flash < 220) {
        ctx.fillStyle = 'rgba(255,255,255,.7)';
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }
    const icon = CLASSES[u.cls].icon;
    const sc = (r * 1.25) / 24;
    ctx.translate(cx - 12 * sc, cy - 12 * sc);
    ctx.scale(sc, sc);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.stroke(iconPath(icon));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = u.fade ?? 1;
    if (u.boss) {
        const cs = s * 0.3 / 24;
        ctx.translate(cx + r * 0.35, cy - r * 1.25);
        ctx.scale(cs, cs);
        ctx.fillStyle = '#f2c230'; ctx.strokeStyle = '#7a5a00'; ctx.lineWidth = 2;
        ctx.fill(iconPath('crown')); ctx.stroke(iconPath('crown'));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const bw = s * 0.7, bh = Math.max(3, s * 0.09), bx = ux * s + (s - bw) / 2, by = uy * s + s * 0.86;
    ctx.fillStyle = colors.hpBack; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = colors.hp; ctx.fillRect(bx, by, bw * clamp(u.hp / u.s.hp, 0, 1), bh);
    ctx.restore();
}
function drawFloats(now) {
    const s = tile;
    floats = floats.filter(f => now - f.t0 < 1000);
    for (const f of floats) {
        const k = (now - f.t0) / 1000;
        const size = Math.max(12, s * (f.kind === 'crit' ? 0.42 : 0.36));
        ctx.font = `800 ${size}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const x = f.x * s + s / 2, y = f.y * s + s * 0.3 - k * s * 0.5;
        ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
        ctx.lineWidth = Math.max(3, size / 4);
        ctx.strokeStyle = 'rgba(0,0,0,.75)';
        ctx.strokeText(f.text, x, y);
        ctx.fillStyle = { dmg: '#ffffff', crit: '#ffd43b', miss: '#cfd4e0', heal: '#8ce99a', exp: '#a5d8ff' }[f.kind];
        ctx.fillText(f.text, x, y);
        ctx.globalAlpha = 1;
    }
}
function drawFx(now) {
    const s = tile;
    effects = effects.filter(e => now - e.t0 < e.dur);
    const mid = (x, y) => [x * s + s / 2, y * s + s * 0.45];
    for (const e of effects) {
        const k = (now - e.t0) / e.dur;
        const [fx, fy] = mid(e.fx, e.fy), [tx, ty] = mid(e.tx, e.ty);
        const len = Math.hypot(tx - fx, ty - fy) || 1, ux = (tx - fx) / len, uy = (ty - fy) / len;
        ctx.save();
        ctx.lineCap = 'round';
        if (e.kind === 'arrow') {
            const x = fx + (tx - fx) * k, y = fy + (ty - fy) * k;
            ctx.strokeStyle = '#f1f3f5'; ctx.lineWidth = Math.max(2, s / 18);
            ctx.beginPath(); ctx.moveTo(x - ux * s * 0.35, y - uy * s * 0.35); ctx.lineTo(x, y); ctx.stroke();
        } else if (e.kind === 'orb') {
            const x = fx + (tx - fx) * k, y = fy + (ty - fy) * k;
            ctx.shadowColor = e.color; ctx.shadowBlur = s * 0.4; ctx.fillStyle = e.color;
            ctx.beginPath(); ctx.arc(x, y, s * 0.13, 0, Math.PI * 2); ctx.fill();
        } else {
            ctx.globalAlpha = 1 - k * k;
            if (e.kind === 'slash') {
                const a0 = Math.atan2(uy, ux) - 2.2;
                ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(3, s / 10);
                ctx.beginPath(); ctx.arc(tx, ty, s * 0.4, a0, a0 + 2.6 * Math.min(1, k * 2.5)); ctx.stroke();
            } else if (e.kind === 'thrust') {
                const r = Math.min(1, k * 3);
                ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(3, s / 10);
                ctx.beginPath(); ctx.moveTo(tx - ux * s * 0.55, ty - uy * s * 0.55); ctx.lineTo(tx - ux * s * 0.55 + ux * s * 0.9 * r, ty - uy * s * 0.55 + uy * s * 0.9 * r); ctx.stroke();
            } else if (e.kind === 'pierce' || e.kind === 'crit') {
                ctx.strokeStyle = e.kind === 'crit' ? '#ffd43b' : '#ffffff'; ctx.lineWidth = Math.max(2, s / 14);
                const r0 = s * 0.15, r1 = s * (e.kind === 'crit' ? 0.7 : 0.45) * (0.5 + k / 2);
                for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.3; ctx.beginPath(); ctx.moveTo(tx + Math.cos(a) * r0, ty + Math.sin(a) * r0); ctx.lineTo(tx + Math.cos(a) * r1, ty + Math.sin(a) * r1); ctx.stroke(); }
            } else if (e.kind === 'burst') {
                ctx.strokeStyle = '#ff922b'; ctx.fillStyle = 'rgba(255,146,43,.35)'; ctx.lineWidth = Math.max(2, s / 12);
                ctx.beginPath(); ctx.arc(tx, ty, s * (0.15 + 0.4 * k), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            } else if (e.kind === 'bolt') {
                ctx.strokeStyle = '#ffe066'; ctx.lineWidth = Math.max(2, s / 12);
                ctx.shadowColor = '#ffe066'; ctx.shadowBlur = s * 0.3;
                ctx.beginPath(); ctx.moveTo(tx + s * 0.1, ty - s * 0.9);
                [[-0.15, -0.55], [0.12, -0.35], [-0.1, -0.05], [0.05, 0.1]].forEach(([dx, dy]) => ctx.lineTo(tx + dx * s, ty + dy * s));
                ctx.stroke();
            } else if (e.kind === 'heal') {
                ctx.strokeStyle = '#8ce99a'; ctx.lineWidth = Math.max(2, s / 14);
                ctx.beginPath(); ctx.arc(tx, ty, s * (0.2 + 0.3 * k), 0, Math.PI * 2); ctx.stroke();
                ctx.fillStyle = '#8ce99a';
                for (let i = 0; i < 3; i++) { const x = tx + (i - 1) * s * 0.25, y = ty - s * 0.2 - k * s * 0.4 - (i % 2) * s * 0.1; ctx.fillRect(x - s * 0.04, y - s * 0.1, s * 0.08, s * 0.2); ctx.fillRect(x - s * 0.1, y - s * 0.04, s * 0.2, s * 0.08); }
            }
        }
        ctx.restore();
    }
    const sk = (now - shakeAt) / 280;
    canvas.style.translate = sk < 1 && !reduceMotion.matches ? `${(Math.random() - 0.5) * tile * 0.16 * (1 - sk)}px ${(Math.random() - 0.5) * tile * 0.16 * (1 - sk)}px` : '';
}
function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, COLS * tile, ROWS * tile);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTerrain(x, y);
    drawOverlays();
    drawGrid();
    if (!game) return;
    if (ui.hover && ['idle', 'move', 'target', 'confirm'].includes(ui.mode)) drawCursorRect(ui.hover.x, ui.hover.y, colors.cursor, now, false);
    if (ui.sel && ui.mode !== 'busy') drawCursorRect(ui.sel.x, ui.sel.y, colors.cursor, now, true);
    if (ui.mode === 'move' && ui.hover) {
        const h = unitAt(ui.hover.x, ui.hover.y), k = h && h !== ui.sel && pickSpot(ui.sel, h);
        if (k) { const [sx, sy] = unkey(k); drawCursorRect(sx, sy, '#ffffff', now, true); }
    }
    if (ui.target && ui.mode === 'confirm') {
        drawCursorRect(ui.target.x, ui.target.y, '#ffffff', now, true);
        const sup = ui.action === 'attack' && supportFor(ui.sel, ui.target);
        if (sup) drawCursorRect(sup.u.x, sup.u.y, '#8ce99a', now, true);
    }
    game.units.filter(u => u.alive).sort((a, b) => (a.ay ?? a.y) - (b.ay ?? b.y)).forEach(u => drawUnit(u, now));
    drawFx(now);
    drawFloats(now);
}
function loop(now) { draw(now); requestAnimationFrame(loop); }

// ---------- 横の欄（情報・行動・予測） ----------
function bar(cls, value, max, label) {
    return `<div class="bar ${cls}"><i style="width:${clamp(value / max, 0, 1) * 100}%"></i><span>${label}</span></div>`;
}
function unitCard(u) {
    const w = WEAPONS[u.weapon], t = terrAt(u.x, u.y);
    const wInfo = w.staff ? `回復 ${w.heal + u.s.mag}` : `威力 ${w.might}・命中 ${w.hit}・射程 ${w.min === w.max ? w.min : w.min + '〜' + w.max}`;
    return `<div class="card">
        <div class="u-head"><span class="badge ${u.team}">${iconSvg(CLASSES[u.cls].icon)}</span>
          <div><b>${u.name}</b><small>${CLASSES[u.cls].name}・Lv ${u.lv}${u.acted && u.team === 'player' ? '<em class="done">行動済み</em>' : ''}</small></div></div>
        ${bar('hp', u.hp, u.s.hp, `HP ${u.hp} / ${u.s.hp}`)}
        ${u.team === 'player' ? bar('exp', u.exp, 100, `EXP ${u.exp} / 100`) : ''}
        <div class="stats">${STAT_KEYS.filter(k => k !== 'hp').map(k => `<div><span>${STAT_NAMES[k]}</span><b>${u.s[k]}</b></div>`).join('')}
          <div><span>移動</span><b>${mov(u)}</b></div></div>
        <div class="line">${iconSvg(CLASSES[u.cls].icon)}<span>${w.name}</span><small>${wInfo}</small></div>
        ${u.skill ? `<div class="line"><b class="sk">${SKILLS[u.skill].name}</b><small>${SKILLS[u.skill].desc}</small></div>` : ''}
        ${(u.items || []).length ? `<div class="line">${iconSvg('flask')}<span>${u.items.map(i => ITEMS[i].name).join('・')}</span></div>` : ''}
        <div class="line">${terrainText(t)}</div>
      </div>`;
}
function terrainText(t) {
    const fx = [];
    if (t.avoid) fx.push(`回避 +${t.avoid}`);
    if (t.def) fx.push(`守備 +${t.def}`);
    if (t.heal) fx.push(`毎ターン HP ${t.heal}% 回復`);
    if (t.cost.foot === NO) fx.push('通れない');
    return `<span class="terr">${t.name}</span><small>${fx.join('・') || '効果なし'}</small>`;
}
function goalText(map) { return map.goal === 'boss' ? `${map.enemies.find(e => e.boss).name}を倒す` : '敵をすべて倒す'; }
function goalCard() {
    const left = living('enemy').length;
    return `<div class="card goal">
        <div class="row"><span class="tag win">勝利</span>${goalText(MAPS[game.map])}</div>
        <div class="row"><span class="tag lose">敗北</span>${HEROES[LORD_ID].name}が倒れる</div>
        <div class="row muted">残りの敵 ${left} 人</div>
        ${ui.cursor ? `<div class="line">${terrainText(terrAt(ui.cursor.x, ui.cursor.y))}</div>` : ''}
      </div>`;
}
function forecastCard() {
    const u = ui.sel, t = ui.target;
    if (ui.action === 'heal') {
        const amt = Math.min(t.s.hp - t.hp, WEAPONS[u.weapon].heal + u.s.mag);
        return `<div class="card fc">
            <div class="fc-title">${iconSvg('heart')}<b>${t.name}</b>を回復</div>
            <div class="fc-heal">HP ${t.hp} → <b>${t.hp + amt}</b> / ${t.s.hp}</div>
        </div>`;
    }
    const r = manhattan(u.x, u.y, t.x, t.y);
    const o = { init: u, moved: ui.origin ? manhattan(ui.origin.x, ui.origin.y, u.x, u.y) : 0 };
    const A = calc(u, t, r, o), D = calc(t, u, r, o);
    const sup = supportFor(u, t);
    const col = (st) => st ? [`${st.dmg}${st.doubles ? '<i>×2</i>' : ''}`, st.hit, st.crit] : ['—', '—', '—'];
    const a = col(A), d = col(D);
    const notes = [...A.notes, ...(D ? D.notes : [])];
    const tags = (v) => [linkBonus(v) ? `連携+${linkBonus(v)}` : '', ...notes.filter(n => n[0] === v).map(n => SKILLS[n[1]].name)].filter(Boolean).map(x => `<span class="sk">${x}</span>`).join('');
    const extra = `<div class="fc-tags"><div>${tags(u)}</div><div>${tags(t)}</div></div>`
        + (sup ? `<div class="fc-sup">${iconSvg(CLASSES[sup.u.cls].icon)}<span><b>${sup.u.name}</b>の援護</span><small>威力 ${sup.st.dmg}・命中 ${sup.st.hit}</small></div>` : '');
    return `<div class="card fc">
        <table><thead><tr><th></th><th class="p">${u.name}</th><th class="e">${t.name}</th></tr></thead>
        <tbody>
          <tr><th>HP</th><td>${u.hp}</td><td>${t.hp}</td></tr>
          <tr><th>威力</th><td>${a[0]}</td><td>${d[0]}</td></tr>
          <tr><th>命中</th><td>${a[1]}</td><td>${d[1]}</td></tr>
          <tr><th>必殺</th><td>${a[2]}</td><td>${d[2]}</td></tr>
        </tbody></table>
        ${extra}
        </div>`;
}
function combatCard() {
    const { a, d } = ui.combat;
    const side = (u) => `<div class="cb ${u.team}"><b>${u.name}</b>${bar('hp', u.hp, u.s.hp, `HP ${u.hp} / ${u.s.hp}`)}</div>`;
    return `<div class="card combat">${side(a)}${side(d)}</div>`;
}
function renderPanel() {
    const p = $('#panel');
    if (!game) { p.innerHTML = ''; return; }
    let html = '';
    if (ui.combat) html = combatCard();
    else if (ui.mode === 'confirm') html = forecastCard();
    else if (ui.mode === 'action' || ui.mode === 'target') html = unitCard(ui.sel);
    else {
        const u = (ui.hoverUnit && ui.hoverUnit.alive && ui.hoverUnit) || (ui.focus && ui.focus.alive && ui.focus) || null;
        html = u ? unitCard(u) : goalCard();
    }
    p.innerHTML = html;
}
// マップの上、動かしているユニットのすぐ横に出すメニュー
function renderPop() {
    const pop = $('#pop');
    let html = '', at = null;
    if (game && ui.sel && ui.mode === 'action') {
        at = ui.sel;
        html = actionsFor(ui.sel).map(a => `<button data-act="${a.id}">${iconSvg(a.icon)}<span>${a.label}</span></button>`).join('')
            + `<button data-act="back">${iconSvg('back')}<span>もどる</span></button>`;
    } else if (game && ui.sel && ui.mode === 'target') {
        at = ui.sel;
        html = `<div class="pop-title">${ui.action === 'heal' ? '回復する相手' : '攻撃する相手'}</div><button data-act="back">${iconSvg('back')}<span>もどる</span></button>`;
    } else if (game && ui.target && ui.mode === 'confirm') {
        at = ui.target;
        const heal = ui.action === 'heal';
        html = `<button class="primary" data-act="go">${iconSvg(heal ? 'heart' : CLASSES[ui.sel.cls].icon)}<span>${heal ? '回復する' : '攻撃する'}</span></button>`
            + `<button data-act="back">${iconSvg('back')}<span>もどる</span></button>`;
    }
    if (!at) { pop.hidden = true; pop.innerHTML = ''; return; }
    if (pop.hidden || pop.innerHTML !== html) popOpened = performance.now();
    pop.innerHTML = html;
    pop.hidden = false;
    const wrap = $('#mapWrap').getBoundingClientRect(), c = canvas.getBoundingClientRect();
    const ox = c.left - wrap.left, oy = c.top - wrap.top;
    const pw = pop.offsetWidth, ph = pop.offsetHeight, gap = 6;
    const [left, top] = popSpot(at, ox, oy, pw, ph, gap);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
}
// メニューを置く位置。関わるユニット（行動する味方・相手・援護する味方）に重ならず、ほかのユニットもなるべく隠さない所を選ぶ
function popKeepTiles(at) {
    const keep = [at];
    if (ui.sel && ui.sel !== at) keep.push(ui.sel);
    if (ui.mode === 'confirm' && ui.action === 'attack') {
        const sup = supportFor(ui.sel, ui.target);
        if (sup) keep.push(sup.u);
    }
    return keep;
}
function popSpot(at, ox, oy, pw, ph, gap) {
    const W = COLS * tile, H = ROWS * tile;
    const cx = ox + at.x * tile, cy = oy + at.y * tile;
    const midY = cy + tile / 2 - ph / 2, midX = cx + tile / 2 - pw / 2;
    const cands = [
        [cx + tile + gap, midY], [cx - gap - pw, midY],
        [midX, cy + tile + gap], [midX, cy - gap - ph],
        [cx + tile + gap, cy + tile + gap - ph], [cx - gap - pw, cy + tile + gap - ph],
        [cx + tile + gap, cy - gap], [cx - gap - pw, cy - gap],
    ];
    const keep = popKeepTiles(at);
    let best = null, bestCost = Infinity;
    cands.forEach(([l, t], i) => {
        const L = clamp(l, ox, ox + W - pw), T = clamp(t, oy, oy + H - ph);
        let cost = i * 0.01 + (Math.abs(L - l) + Math.abs(T - t)) / tile;
        for (const k of game.units) {
            if (k.hp <= 0) continue;
            const kx = ox + k.x * tile, ky = oy + k.y * tile;
            const w = Math.min(L + pw, kx + tile) - Math.max(L, kx), h = Math.min(T + ph, ky + tile) - Math.max(T, ky);
            if (w > 0 && h > 0) cost += (keep.includes(k) ? 10 : 1) * (w * h) / (tile * tile);
        }
        if (cost < bestCost) { bestCost = cost; best = [L, T]; }
    });
    return best;
}
function renderHeader() {
    $('#turn').textContent = game ? `ターン ${game.turn}` : '';
    const ph = $('#phase');
    ph.textContent = game ? (game.phase === 'player' ? '自軍' : '敵軍') : '';
    ph.className = 'phase ' + (game ? game.phase : '');
    const free = ui.mode === 'idle' || ui.mode === 'move';
    $('#btnEnd').disabled = !free;
    $('#btnDanger').disabled = !game || ui.mode === 'title';
    $('#btnDanger').setAttribute('aria-pressed', String(ui.danger));
    $('#btnRestart').disabled = $('#btnRetreat').disabled = ui.mode === 'busy';
    $('#battleSec').hidden = !game || !!game.over;
}
function renderAll() { renderHeader(); renderPanel(); renderPop(); }

function onMenuClick(e) {
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'back') return cancel();
    if (act === 'go') return execute();
    if (act === 'pick') { ui.target = ui.targets[+b.dataset.i]; ui.mode = 'confirm'; return renderAll(); }
    if (ui.mode === 'action') chooseAction(act);
}
$('#panel').addEventListener('click', onMenuClick);
$('#pop').addEventListener('click', onMenuClick);
let popOpened = 0;
['pointerdown', 'pointerup', 'click'].forEach(type => $('#pop').addEventListener(type, (e) => {
    if (performance.now() - popOpened < OVERLAY_GUARD_MS) { e.preventDefault(); e.stopPropagation(); }
}, true));

// ---------- 入力 ----------
function tileFromEvent(e) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) / tile), y = Math.floor((e.clientY - r.top) / tile);
    return inMap(x, y) ? { x, y } : null;
}
const TAP_MOVE_PX = 10, TAP_MAX_MS = 700;
let touchDown = null, touchCount = 0;
canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 2) { e.preventDefault(); cancel(); return; }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    ui.touch = e.pointerType !== 'mouse';
    if (!ui.touch) { const t = tileFromEvent(e); if (t) onTap(t.x, t.y); return; }
    touchCount++;
    // 2 本指で触れたら、どちらも押したことにしない
    touchDown = touchCount === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), tile: tileFromEvent(e) } : null;
});
window.addEventListener('pointermove', (e) => {
    if (touchDown && touchDown.id === e.pointerId && Math.hypot(e.clientX - touchDown.x, e.clientY - touchDown.y) >= TAP_MOVE_PX) touchDown.moved = true;
});
window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') return;
    touchCount = Math.max(0, touchCount - 1);
    const d = touchDown;
    if (!d || d.id !== e.pointerId) return;
    touchDown = null;
    const t = tileFromEvent(e);
    const still = !d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_MOVE_PX && performance.now() - d.at < TAP_MAX_MS;
    if (still && t && d.tile && t.x === d.tile.x && t.y === d.tile.y) onTap(t.x, t.y);
});
window.addEventListener('pointercancel', (e) => { if (e.pointerType !== 'mouse') { touchCount = Math.max(0, touchCount - 1); touchDown = null; } });
window.addEventListener('blur', () => { touchCount = 0; touchDown = null; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !game) return;
    const t = tileFromEvent(e);
    ui.hover = t;
    const u = t ? unitAt(t.x, t.y) : null;
    if (ui.mode === 'move' && t && (!u || u === ui.sel) && ui.reach.tiles.has(key(t.x, t.y))) ui.lastHover = key(t.x, t.y);
    if (u !== ui.hoverUnit) { ui.hoverUnit = u; if (ui.mode === 'idle' || ui.mode === 'move') renderPanel(); }
});
canvas.addEventListener('pointerleave', () => {
    ui.hover = null;
    if (ui.hoverUnit) { ui.hoverUnit = null; if (ui.mode === 'idle' || ui.mode === 'move') renderPanel(); }
});
// Space で直前に押したボタンがもう一度押されないようにする
window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') e.preventDefault(); });
window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (game && !['busy', 'title', 'over', 'hub'].includes(ui.mode)) cancel();
});
let endArmed = 0;
function disarmEnd() {
    endArmed = 0;
    $('#btnEnd').classList.remove('armed');
    $('#btnEnd .lbl').textContent = 'ターン終了';
}
$('#btnEnd').addEventListener('click', () => {
    if (ui.mode !== 'idle' && ui.mode !== 'move') return;
    const left = living('player').filter(u => !u.acted).length;
    const now = performance.now();
    if (left && !(endArmed && now - endArmed > OVERLAY_GUARD_MS && now - endArmed < 3000)) {
        if (endArmed && now - endArmed <= OVERLAY_GUARD_MS) return;
        endArmed = now;
        $('#btnEnd').classList.add('armed');
        $('#btnEnd .lbl').textContent = '終了する？';
        setTimeout(() => { if (endArmed === now) disarmEnd(); }, 3000);
        return;
    }
    disarmEnd();
    beginEnemyPhase(true);
});
$('#btnDanger').addEventListener('click', () => { ui.danger = !ui.danger; ui.inspect = null; renderHeader(); });
function openSettings() { renderHeader(); $('#settingsDlg').showModal(); }
$('#btnSettings').addEventListener('click', openSettings);
$('#settingsDlg').addEventListener('click', (e) => {
    const dlg = $('#settingsDlg');
    if (e.target === dlg) { dlg.close(); return; }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.appearance) { settings.appearance = b.dataset.appearance; saveSettings(); applyTheme(); }
    else if (b.dataset.speed) { settings.speed = b.dataset.speed; saveSettings(); applyTheme(); }
    else if (b.dataset.sound) { settings.sound = b.dataset.sound; saveSettings(); applyTheme(); if (settings.sound === 'on') sfx('heal'); }
    else if (b.id === 'btnCloseSettings') dlg.close();
    else if (b.id === 'btnExport') exportFile();
    else if (b.id === 'btnCopyCode') copyCode();
    else if (b.id === 'btnImportFile') $('#importFile').click();
    else if (b.id === 'btnPasteCode') { const t = prompt('セーブコードを貼り付けてください'); if (t) importSave(t); }
    else if (b.id === 'btnRestart') {
        if (!game || ui.mode === 'busy' || !confirm('この戦いを最初からやり直しますか？')) return;
        dlg.close();
        startBattle(game.map, game.sortie);
    } else if (b.id === 'btnRetreat') {
        if (!game || ui.mode === 'busy' || !confirm('戦いをやめて拠点へ戻りますか？この戦いで得たものは残りません')) return;
        dlg.close();
        game = null;
        saveGame();
        showHub();
    }
});

// ---------- 起動 ----------
// 出撃した仲間を並べて戦いを始める
async function startBattle(mapId, sortie) {
    hideOverlay('#result'); hideHub();
    game = buildBattle(mapId, sortie, camp);
    viewMap = mapId;
    afterBattle = null;
    ui.danger = false; ui.inspect = null; ui.focus = null; ui.cursor = null;
    renderAll();
    await beginPlayerPhase(true);
}
async function startGame(cont) {
    hideOverlay('#title');
    const r = cont ? await readSave() : null;
    if (!r) {
        camp = newCamp();
        return startBattle(STORY[0], defaultSortie(STORY[0]));
    }
    camp = r.camp;
    if (!r.battle) { saveGame(); return showHub(); }
    hideHub();
    game = r.battle;
    viewMap = game.map;
    ui.danger = false; ui.inspect = null; ui.focus = null; ui.cursor = null;
    renderAll();
    if (game.phase === 'enemy') await beginEnemyPhase(false);
    else await beginPlayerPhase(false);
}
async function showTitle() {
    ui.mode = 'title';
    $('#btnContinue').hidden = true;
    showOverlay('#title');
    $('#btnContinue').hidden = !(await readSave());
}
$('#btnNew').addEventListener('click', () => {
    if (!$('#btnContinue').hidden && !confirm('今の記録は消えます。はじめからにしますか？')) return;
    startGame(false);
});
$('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) importSave(await f.text());
});
$('#btnContinue').addEventListener('click', () => startGame(true));
$('#btnAgain').addEventListener('click', () => { if (game) startBattle(game.map, game.sortie); });
$('#btnToHub').addEventListener('click', toHub);

initHub();
fillIcons();
applyTheme();
new ResizeObserver(() => { resize(); renderPop(); }).observe($('#mapWrap'));
resize();
requestAnimationFrame(loop);
if (window.VersionHistory) VersionHistory.attach($('#ver'), 'version.json');
$('#ver').textContent = 'v' + APP_VERSION;
renderAll();
showTitle();

// ホーム画面に追加したときと、オフラインで開けるようにする
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) navigator.serviceWorker.register('sw.js').catch(() => { });
