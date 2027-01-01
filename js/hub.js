'use strict';
// 拠点（施設・出撃の準備・兵舎・商人・会話）と、戦いをまたいで残る記録
// game.js より先に読み込む。読み込んだ時点では何も動かさず、initHub() で画面につなぐ

let camp = null;

const intOr = (v, d) => (Number.isFinite(v) ? Math.floor(v) : d);
const pairKey = (a, b) => [a, b].sort().join('+');
const weaponFits = (cls, w) => !!WEAPONS[w] && WEAPONS[w].type === CLASSES[cls].wtype;

// ---------- 記録の形 ----------
function joinHero(c, id) {
    if (c.joined.includes(id)) return;
    const d = HEROES[id];
    c.joined.push(id);
    c.roster[id] = { cls: d.cls, lv: d.lv, exp: 0, s: { ...d.s }, weapon: d.weapon, items: [...(d.items || [])] };
}
function joinUpTo(c) { HERO_IDS.filter(id => HEROES[id].join <= c.chapter).forEach(id => joinHero(c, id)); }
function newCamp() {
    const c = { chapter: 0, gold: 0, seals: 0, joined: [], roster: {}, stock: { weapons: {}, items: {} }, supports: {}, lastSortie: [] };
    joinUpTo(c);
    return c;
}
function sanitizeCamp(p) {
    if (!p || typeof p !== 'object' || !p.roster || typeof p.roster !== 'object') throw new Error('bad camp');
    const c = newCamp();
    c.chapter = Math.max(0, Math.min(STORY.length, intOr(p.chapter, 0)));
    joinUpTo(c);
    c.gold = Math.max(0, Math.min(999999, intOr(p.gold, 0)));
    c.seals = Math.max(0, Math.min(99, intOr(p.seals, 0)));
    for (const id of c.joined) {
        const s = p.roster[id], r = c.roster[id];
        if (!s || typeof s !== 'object') continue;
        if (PROMO[r.cls] && s.cls === PROMO[r.cls].to) r.cls = s.cls;
        r.lv = Math.max(1, Math.min(MAX_LV, intOr(s.lv, r.lv)));
        r.exp = Math.max(0, Math.min(99, intOr(s.exp, 0)));
        if (s.s) STAT_KEYS.forEach(k => { if (Number.isFinite(s.s[k])) r.s[k] = Math.max(0, Math.floor(s.s[k])); });
        if (weaponFits(r.cls, s.weapon)) r.weapon = s.weapon;
        if (Array.isArray(s.items)) r.items = s.items.filter(i => ITEMS[i]).slice(0, ITEM_MAX);
    }
    const st = p.stock || {};
    for (const [kind, table] of [['weapons', WEAPONS], ['items', ITEMS]]) {
        const src = st[kind] || {};
        for (const k of Object.keys(table)) { const n = intOr(src[k], 0); if (n > 0) c.stock[kind][k] = Math.min(99, n); }
    }
    const sp = p.supports || {};
    for (const k of Object.keys(SUPPORTS)) {
        const v = sp[k];
        if (v) c.supports[k] = { pts: Math.max(0, Math.min(SUPPORT_NEED[SUPPORT_NEED.length - 1], intOr(v.pts, 0))), lv: Math.max(0, Math.min(SUPPORT_NEED.length, intOr(v.lv, 0))) };
    }
    if (Array.isArray(p.lastSortie)) c.lastSortie = p.lastSortie.filter(id => c.joined.includes(id));
    return c;
}

// ---------- 戦いのユニット ----------
function heroUnit(id, c, pos) {
    const d = HEROES[id], r = c.roster[id];
    return {
        id, name: d.name, cls: r.cls, team: 'player', lord: !!d.lord, skill: d.skill, g: d.g,
        lv: r.lv, exp: r.exp, s: { ...r.s }, weapon: r.weapon, items: [...r.items], hp: r.s.hp,
        x: pos[0], y: pos[1], acted: false, alive: true,
    };
}
function enemyUnit(d, lvTarget = 0) {
    const u = JSON.parse(JSON.stringify(d));
    const up = Math.max(0, lvTarget - d.lv);
    if (up) { u.lv = d.lv + up; STAT_KEYS.forEach(k => { u.s[k] += Math.floor(up * (ENEMY_GROWTH[k] || 0) / 100); }); }
    u.team = 'enemy'; u.hp = u.s.hp; u.exp = 0; u.items = []; u.acted = false; u.alive = true;
    return u;
}
// 出撃する仲間を並べ、敵を置いた戦いを作る。saved があれば途中の状態を重ねる
function buildBattle(mapId, sortie, c, saved) {
    const map = MAPS[mapId];
    const units = sortie.map((id, i) => heroUnit(id, c, map.start[i]));
    const avg = Math.round(units.reduce((a, u) => a + u.lv, 0) / units.length);
    map.enemies.forEach(d => units.push(enemyUnit(d, map.scale ? avg : 0)));
    const g = { map: mapId, turn: 1, phase: 'player', over: null, units, sortie: [...sortie], sup: {} };
    if (!saved) return g;
    for (const u of units) {
        const s = saved.units.find(v => v && v.id === u.id);
        if (!s) continue;
        ['lv', 'exp', 'hp', 'x', 'y'].forEach(k => { if (Number.isFinite(s[k])) u[k] = Math.floor(s[k]); });
        if (s.s) STAT_KEYS.forEach(k => { if (Number.isFinite(s.s[k])) u.s[k] = Math.max(0, Math.floor(s.s[k])); });
        if (weaponFits(u.cls, s.weapon)) u.weapon = s.weapon;
        if (Array.isArray(s.items)) u.items = s.items.filter(i => ITEMS[i]).slice(0, ITEM_MAX);
        u.lv = Math.max(1, Math.min(MAX_LV, u.lv));
        u.exp = Math.max(0, Math.min(99, u.exp));
        u.hp = Math.max(0, Math.min(u.s.hp, u.hp));
        u.acted = !!s.acted;
        u.alive = s.alive !== false && u.hp > 0;
        if (!(u.x >= 0 && u.y >= 0 && u.x < COLS && u.y < ROWS)) { const d = map.enemies.find(e => e.id === u.id); const p = d ? [d.x, d.y] : map.start[sortie.indexOf(u.id)]; u.x = p[0]; u.y = p[1]; }
    }
    g.turn = Math.max(1, intOr(saved.turn, 1));
    g.phase = saved.phase === 'enemy' ? 'enemy' : 'player';
    if (saved.sup && typeof saved.sup === 'object') for (const k of Object.keys(SUPPORTS)) { const n = intOr(saved.sup[k], 0); if (n > 0) g.sup[k] = n; }
    return g;
}
// 途中の戦いを戻す。終わっている・合わないものは null（拠点から続ける）
function restoreBattle(b, c) {
    if (!b || typeof b !== 'object' || !MAPS[b.map] || !Array.isArray(b.units)) return null;
    const map = MAPS[b.map];
    const sortie = [...new Set(Array.isArray(b.sortie) ? b.sortie : [])].filter(id => c.joined.includes(id)).slice(0, map.start.length);
    if (!sortie.includes(LORD_ID)) return null;
    const g = buildBattle(b.map, sortie, c, b);
    const lord = g.units.find(u => u.id === LORD_ID), foes = g.units.filter(u => u.team === 'enemy');
    if (!lord.alive) return null;
    if (map.goal === 'boss' ? !foes.find(u => u.boss).alive : !foes.some(u => u.alive)) return null;
    return g;
}
// 記録の文字列を読む。前の形（戦い 1 つだけ）の記録は、第 1 章の途中として読み替える
function parseSave(raw) {
    let p = JSON.parse(raw);
    if (!p || typeof p !== 'object') throw new Error('bad save');
    if (Array.isArray(p.units) && !p.roster) {
        if (!p.units.length) throw new Error('bad save');
        p = { chapter: 0, roster: {}, battle: { map: 'ch1', turn: p.turn, phase: p.phase, units: p.units, sortie: HERO_IDS.filter(id => HEROES[id].join === 0) } };
    }
    const c = sanitizeCamp(p);
    return { camp: c, battle: restoreBattle(p.battle, c) };
}

// ---------- 出撃の人選び ----------
function sortieSlots(mapId) { return MAPS[mapId].start.length; }
function defaultSortie(mapId, c = camp) {
    const order = [LORD_ID, ...c.lastSortie, ...c.joined];
    return [...new Set(order)].filter(id => c.joined.includes(id)).slice(0, sortieSlots(mapId));
}

// ---------- 絆 ----------
function supportOf(k) { return camp.supports[k] || (camp.supports[k] = { pts: 0, lv: 0 }); }
function supportLv(a, b) {
    if (!camp || a.team !== 'player' || b.team !== 'player') return 0;
    const s = camp.supports[pairKey(a.id, b.id)];
    return s ? s.lv : 0;
}
function talkReady(k) {
    const s = camp.supports[k] || { pts: 0, lv: 0 };
    return s.lv < SUPPORT_NEED.length && s.pts >= SUPPORT_NEED[s.lv];
}
function talkPairs() { return Object.keys(SUPPORTS).filter(k => k.split('+').every(id => camp.joined.includes(id))); }

// ---------- 会話の画面（章のはじめと終わり・食堂の会話） ----------
let talkState = null;
function speaker(id) {
    if (HEROES[id]) return { name: HEROES[id].name, team: 'player', icon: CLASSES[HEROES[id].cls].icon };
    const n = NPCS[id] || { name: id, cls: 'merc' };
    return { name: n.name, team: 'enemy', icon: CLASSES[n.cls].icon };
}
function playScript(lines) {
    if (!lines || !lines.length) return Promise.resolve();
    return new Promise(res => {
        talkState = { lines, i: 0, done: res };
        showOverlay('#talk');
        renderTalk();
    });
}
function renderTalk() {
    const { lines, i } = talkState, [who, text] = lines[i], sp = speaker(who);
    $('#talkWho').innerHTML = `<span class="badge ${sp.team}">${iconSvg(sp.icon)}</span><b>${sp.name}</b><small>${i + 1} / ${lines.length}</small>`;
    $('#talkText').textContent = text;
}
function talkNext() {
    if (!talkState) return;
    talkState.i++;
    if (talkState.i >= talkState.lines.length) talkEnd(); else renderTalk();
}
function talkEnd() {
    if (!talkState) return;
    const s = talkState;
    talkState = null;
    hideOverlay('#talk');
    s.done();
}

// ---------- 拠点の画面 ----------
let panel = null;
function showHub() {
    game = null;
    ui.mode = 'hub';
    clearSel(); ui.danger = false; ui.inspect = null; ui.focus = null;
    hideOverlay('#result');
    $('#hub').hidden = false;
    closePanel();
    renderAll();
    renderHub();
}
function hideHub() { $('#hub').hidden = true; closePanel(); }
function renderHub() {
    $('#hubName').textContent = camp.chapter === 0 ? '野営地' : '国境の砦';
    $('#hubGold').textContent = `${camp.gold} ゴールド`;
    const next = STORY[camp.chapter];
    const bs = $('[data-fac="sortie"]');
    bs.disabled = !next;
    $('#facSortie').textContent = next ? `第${MAPS[next].chapter}章 ${MAPS[next].name}` : '準備中';
    const n = talkPairs().filter(talkReady).length;
    $('#facTalk').textContent = n ? `新しい話 ${n} 件` : '仲間と話す';
    $('[data-fac="talk"]').classList.toggle('new', n > 0);
}
function openPanel(kind, opt = {}) {
    panel = { kind, ...opt };
    $('#hubPanel').hidden = false;
    renderPanelBody();
    $('#hpBody').scrollTop = 0;
}
function closePanel() { panel = null; $('#hubPanel').hidden = true; $('#hpBody').innerHTML = ''; }
function renderPanelBody() {
    if (!panel) return;
    const body = $('#hpBody');
    const keep = body.scrollTop;
    const f = { sortie: sortieHtml, units: unitsHtml, shop: shopHtml, talk: talkHtml }[panel.kind];
    const [title, html] = f();
    $('#hpTitle').textContent = title;
    body.innerHTML = html;
    body.scrollTop = keep;
    renderHub();
}
const heroCls = (id) => (camp && camp.roster[id] ? camp.roster[id].cls : HEROES[id].cls);
const heroBadge = (id) => `<span class="badge player">${iconSvg(CLASSES[heroCls(id)].icon)}</span>`;
function weaponText(w) {
    const d = WEAPONS[w];
    if (d.staff) return `回復 ${d.heal}`;
    return `威力 ${d.might}・命中 ${d.hit}${d.crit ? '・必殺 ' + d.crit : ''}・射程 ${d.min === d.max ? d.min : d.min + '〜' + d.max}`;
}

// 出撃の準備
function sortieHtml() {
    const map = MAPS[panel.map], slots = sortieSlots(panel.map), pick = panel.pick;
    const title = map.chapter ? `第${map.chapter}章 ${map.name}` : map.name;
    const boss = map.goal === 'boss' ? map.enemies.find(e => e.boss).name : '';
    const list = camp.joined.map(id => {
        const r = camp.roster[id], on = pick.includes(id), lord = id === LORD_ID;
        return `<button class="pick-unit" data-pick="${id}" aria-pressed="${on}" ${lord ? 'data-lock="1"' : ''}>
            ${heroBadge(id)}<span><b>${HEROES[id].name}</b><small>${CLASSES[r.cls].name}・Lv ${r.lv}</small></span>
            ${lord ? '<em class="must">必ず出撃</em>' : `<em class="chk">${on ? iconSvg('check') : ''}</em>`}</button>`;
    }).join('');
    return [title, `
        <div class="card goal">
          <div class="row"><span class="tag win">勝利</span>${boss ? `${boss}を倒す` : '敵をすべて倒す'}</div>
          <div class="row"><span class="tag lose">敗北</span>${HEROES[LORD_ID].name}が倒れる</div>
          <div class="row muted">褒賞 ${map.reward} ゴールド</div>
        </div>
        <div class="pick-list">${list}</div>
        <div class="hp-foot"><span class="count">出撃 ${pick.length} / ${slots} 人</span><button class="primary" data-go="1">${iconSvg('map')}<span>出撃する</span></button></div>`];
}
function togglePick(id) {
    if (id === LORD_ID) return;
    const pick = panel.pick, slots = sortieSlots(panel.map);
    if (pick.includes(id)) pick.splice(pick.indexOf(id), 1);
    else if (pick.length < slots) pick.push(id);
    else { toast(`出撃できるのは ${slots} 人までです`); return; }
    renderPanelBody();
}
async function goSortie() {
    const mapId = panel.map, pick = [...panel.pick];
    camp.lastSortie = pick;
    hideHub();
    const map = MAPS[mapId];
    if (map.intro && STORY.indexOf(mapId) === camp.chapter) await playScript(map.intro);
    startBattle(mapId, pick);
}

// 兵舎: 仲間の確認と装備
function unitsHtml() {
    const id = panel.unit && camp.joined.includes(panel.unit) ? panel.unit : camp.joined[0];
    panel.unit = id;
    const d = HEROES[id], r = camp.roster[id], cls = CLASSES[r.cls], promo = PROMO[r.cls];
    const list = camp.joined.map(k => `<button class="pick-unit" data-unit="${k}" aria-pressed="${k === id}">${heroBadge(k)}<span><b>${HEROES[k].name}</b><small>Lv ${camp.roster[k].lv}</small></span></button>`).join('');
    const owned = [r.weapon, ...Object.keys(camp.stock.weapons).filter(w => w !== r.weapon && camp.stock.weapons[w] > 0 && weaponFits(r.cls, w))];
    const promoRow = promo ? `<div class="row-item promo"><span class="ri-icon">${iconSvg('star')}</span><span class="ri-main"><b>${CLASSES[promo.to].name}へ昇格</b><small>${r.lv < PROMO_LV ? `Lv ${PROMO_LV} から` : `昇格の証 ${camp.seals} 個`}</small></span><button data-promote="${id}" ${r.lv >= PROMO_LV && camp.seals > 0 ? 'class="primary"' : 'disabled'}>昇格する</button></div>` : '';
    const weapons = owned.map(w => `<div class="row-item"><span class="ri-icon">${iconSvg(cls.icon)}</span><span class="ri-main"><b>${WEAPONS[w].name}</b><small>${weaponText(w)}</small></span>
        ${w === r.weapon ? '<em class="on">装備中</em>' : `<small class="ri-n">×${camp.stock.weapons[w]}</small><button data-equip="${w}">装備する</button>`}</div>`).join('');
    const carry = r.items.map((it, i) => `<div class="row-item"><span class="ri-icon">${iconSvg(ITEMS[it].icon)}</span><span class="ri-main"><b>${ITEMS[it].name}</b><small>HP ${ITEMS[it].heal} 回復</small></span><button data-take="${i}">預ける</button></div>`).join('');
    const stock = Object.keys(camp.stock.items).filter(k => camp.stock.items[k] > 0).map(k => `<div class="row-item"><span class="ri-icon">${iconSvg(ITEMS[k].icon)}</span><span class="ri-main"><b>${ITEMS[k].name}</b><small>倉庫に ${camp.stock.items[k]} 個</small></span><button data-give="${k}" ${r.items.length >= ITEM_MAX ? 'disabled' : ''}>持たせる</button></div>`).join('');
    return ['兵舎', `
        <div class="units-layout">
          <div class="pick-list ulist">${list}</div>
          <div class="udetail">
            <div class="card">
              <div class="u-head">${heroBadge(id)}<div><b>${d.name}</b><small>${cls.name}・Lv ${r.lv}</small></div></div>
              ${bar('hp', r.s.hp, r.s.hp, `HP ${r.s.hp}`)}
              ${bar('exp', r.exp, 100, `EXP ${r.exp} / 100`)}
              <div class="stats">${STAT_KEYS.filter(k => k !== 'hp').map(k => `<div><span>${STAT_NAMES[k]}</span><b>${r.s[k]}</b></div>`).join('')}<div><span>移動</span><b>${cls.mov}</b></div></div>
              <div class="line"><b class="sk">${SKILLS[d.skill].name}</b><small>${SKILLS[d.skill].desc}</small></div>
            </div>
            ${promoRow ? `<div class="rows">${promoRow}</div>` : ''}
            <h3>武器</h3><div class="rows">${weapons}</div>
            <h3>持ち物 ${r.items.length} / ${ITEM_MAX}</h3><div class="rows">${carry || '<p class="muted empty">持っていない</p>'}</div>
            ${stock ? `<h3>倉庫</h3><div class="rows">${stock}</div>` : ''}
          </div>
        </div>`];
}
function equip(w) {
    const r = camp.roster[panel.unit];
    if (!weaponFits(r.cls, w) || !(camp.stock.weapons[w] > 0)) return;
    camp.stock.weapons[w]--;
    if (!camp.stock.weapons[w]) delete camp.stock.weapons[w];
    camp.stock.weapons[r.weapon] = (camp.stock.weapons[r.weapon] || 0) + 1;
    r.weapon = w;
    saveGame(); renderPanelBody();
}
// 昇格の証を使って上の兵種にする
function promote(id) {
    const r = camp.roster[id], p = r && PROMO[r.cls];
    if (!p || r.lv < PROMO_LV || camp.seals < 1) return;
    camp.seals--;
    const from = r.cls;
    r.cls = p.to;
    STAT_KEYS.forEach(k => { r.s[k] += p.bonus[k] || 0; });
    saveGame(); renderPanelBody();
    showGrowth('昇格', `${HEROES[id].name} ${CLASSES[from].name}から${CLASSES[p.to].name}へ`, r.s, p.bonus, { from: CLASSES[from].mov, to: CLASSES[p.to].mov });
}
function takeItem(i) {
    const r = camp.roster[panel.unit], it = r.items[i];
    if (!it) return;
    r.items.splice(i, 1);
    camp.stock.items[it] = (camp.stock.items[it] || 0) + 1;
    saveGame(); renderPanelBody();
}
function giveItem(it) {
    const r = camp.roster[panel.unit];
    if (r.items.length >= ITEM_MAX || !(camp.stock.items[it] > 0)) return;
    camp.stock.items[it]--;
    if (!camp.stock.items[it]) delete camp.stock.items[it];
    r.items.push(it);
    saveGame(); renderPanelBody();
}

// 商人
function ownedCount(k) {
    if (ITEMS[k]) return (camp.stock.items[k] || 0) + camp.joined.reduce((a, id) => a + camp.roster[id].items.filter(i => i === k).length, 0);
    return (camp.stock.weapons[k] || 0) + camp.joined.filter(id => camp.roster[id].weapon === k).length;
}
function shopHtml() {
    const rows = SHOP.map(([k, price]) => {
        const it = ITEMS[k], w = WEAPONS[k];
        const icon = it ? it.icon : ({ sword: 'sword', lance: 'lance', bow: 'bow', axe: 'axe', tome: 'book', staff: 'staff' })[w.type];
        const sub = it ? `HP ${it.heal} 回復` : `${WTYPE_NAMES[w.type]}・${weaponText(k)}`;
        return `<div class="row-item"><span class="ri-icon">${iconSvg(icon)}</span><span class="ri-main"><b>${(it || w).name}</b><small>${sub}</small></span>
            <small class="ri-n">持っている数 ${ownedCount(k)}</small><button data-buy="${k}" ${camp.gold < price ? 'disabled' : ''}><span>${price} ゴールド</span></button></div>`;
    }).join('');
    return ['商人', `<div class="card shop-gold"><span>${iconSvg('bag')}所持金</span><b>${camp.gold} ゴールド</b></div><div class="rows">${rows}</div>`];
}
function buy(k) {
    const e = SHOP.find(s => s[0] === k);
    if (!e || camp.gold < e[1]) return;
    camp.gold -= e[1];
    const kind = ITEMS[k] ? 'items' : 'weapons';
    camp.stock[kind][k] = (camp.stock[kind][k] || 0) + 1;
    saveGame(); renderPanelBody();
    toast(`${(ITEMS[k] || WEAPONS[k]).name}を買いました`);
}

// 食堂: 仲間同士の会話
function talkHtml() {
    const rows = talkPairs().map(k => {
        const [a, b] = k.split('+'), s = camp.supports[k] || { pts: 0, lv: 0 }, max = s.lv >= SUPPORT_NEED.length;
        const need = max ? 1 : SUPPORT_NEED[s.lv], ready = talkReady(k);
        const pips = SUPPORT_NEED.map((_, i) => `<i class="${i < s.lv ? 'on' : ''}"></i>`).join('');
        return `<div class="row-item talk-row ${ready ? 'ready' : ''}"><span class="pair">${heroBadge(a)}${heroBadge(b)}</span>
            <span class="ri-main"><b>${HEROES[a].name}と${HEROES[b].name}</b><span class="pips" aria-label="絆 ${s.lv}">${pips}</span>
            ${max ? '' : `<span class="tbar"><i style="width:${Math.min(1, s.pts / need) * 100}%"></i></span>`}</span>
            ${max ? '<em class="on">相棒</em>' : `<button data-talk="${k}" ${ready ? 'class="primary"' : 'disabled'}>話す</button>`}</div>`;
    }).join('');
    return ['食堂', `<div class="rows">${rows}</div>`];
}
async function doTalk(k) {
    if (!talkReady(k)) return;
    const s = supportOf(k);
    await playScript(SUPPORTS[k][s.lv]);
    s.lv++;
    saveGame();
    renderPanelBody();
    const [a, b] = k.split('+');
    toast(`${HEROES[a].name}と${HEROES[b].name}の連携が強くなった`);
}

function initHub() {
    $('#hub').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b || b.disabled) return;
        if (b.dataset.fac === 'sortie') { const m = STORY[camp.chapter]; if (m) openPanel('sortie', { map: m, pick: defaultSortie(m) }); }
        else if (b.dataset.fac === 'drill') openPanel('sortie', { map: 'drill', pick: defaultSortie('drill') });
        else if (b.dataset.fac) openPanel(b.dataset.fac);
        else if (b.id === 'btnPanelBack') closePanel();
        else if (b.id === 'btnHubSettings') openSettings();
        else if (b.dataset.pick) togglePick(b.dataset.pick);
        else if (b.dataset.go) goSortie();
        else if (b.dataset.unit) { panel.unit = b.dataset.unit; renderPanelBody(); }
        else if (b.dataset.equip) equip(b.dataset.equip);
        else if (b.dataset.promote) promote(b.dataset.promote);
        else if (b.dataset.take) takeItem(+b.dataset.take);
        else if (b.dataset.give) giveItem(b.dataset.give);
        else if (b.dataset.buy) buy(b.dataset.buy);
        else if (b.dataset.talk) doTalk(b.dataset.talk);
    });
    $('#talk').addEventListener('click', (e) => {
        if (e.target.closest('#btnTalkSkip')) talkEnd(); else talkNext();
    });
}
