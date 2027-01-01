// 自動テスト: node tests/run.mjs [スクリーンショットの出力フォルダ]
// Node の小さな HTTP サーバーで配信し、ヘッドレス Chrome を DevTools プロトコルで操作する。
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer((req, res) => {
    const p = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(ROOT) || !existsSync(p) || p === ROOT) { res.writeHead(404); res.end(); return; }
    const file = p.endsWith('\\') || p.endsWith('/') ? join(p, 'index.html') : p;
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, r));
const URL_BASE = `http://127.0.0.1:${server.address().port}/index.html`;

const port = 9400 + Math.floor(Math.random() * 400);
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'sss-'))}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let targets = [];
for (let i = 0; i < 50 && !targets.length; i++) {
    try { targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter(t => t.type === 'page'); } catch { }
    await sleep(200);
}
const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let mid = 0; const waits = new Map(); const errors = [];
ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waits.has(m.id)) { waits.get(m.id)(m); waits.delete(m.id); }
    if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
});
const send = (method, params = {}) => new Promise(r => { const i = ++mid; waits.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result.result.value;
};
await send('Page.enable'); await send('Runtime.enable');

let pass = 0, fail = 0;
const ok = (name, cond, info = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' ' + info : ''}`); };
async function setSize(w, h, mobile = false) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
}
let freshScript = null;
async function open(fresh = true) {
    await send('Page.navigate', { url: 'about:blank' }); await sleep(200);
    if (fresh) await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.getItem('sss_t')) { sessionStorage.setItem('sss_t', '1'); Object.keys(localStorage).filter(k => k.startsWith('sss_')).forEach(k => localStorage.removeItem(k)); indexedDB.deleteDatabase('sss'); }` }).then(r => freshScript = r.result.identifier);
    await send('Page.navigate', { url: URL_BASE }); await sleep(800);
    if (freshScript) { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: freshScript }); freshScript = null; await ev(`sessionStorage.removeItem('sss_t'); true`); }
    await ev(`OVERLAY_GUARD_MS = 0; settings.speed = 'fast'; true`);
}
async function waitFor(expr, ms = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(100); }
    return false;
}
async function clickAt(x, y) {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(60);
}
async function touch(points) {
    for (const [type, x, y] of points) await send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await sleep(80);
}
const tileXY = (tx, ty) => ev(`(()=>{ const r = canvas.getBoundingClientRect(); return [r.left + (${tx} + .5) * tile, r.top + (${ty} + .5) * tile]; })()`);
async function tapTile(tx, ty) { const [x, y] = await tileXY(tx, ty); await touch([['touchStart', x, y], ['touchEnd']]); }
async function clickTile(tx, ty) {
    const p = await ev(`(()=>{ const r = canvas.getBoundingClientRect(); return [r.left + (${tx} + .5) * tile, r.top + (${ty} + .5) * tile]; })()`);
    await clickAt(p[0], p[1]);
}
async function clickSel(sel) {
    const p = await ev(`(()=>{ const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; })()`);
    if (!p) throw new Error('no element ' + sel);
    await clickAt(p[0], p[1]);
}
async function shot(name) {
    if (!SHOTS) return;
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
}
const idle = `ui.mode === 'idle'`;

try {
    // 起動とタイトル
    await setSize(1366, 768);
    await open();
    ok('タイトルが出る', await ev(`!document.querySelector('#title').hidden`));
    await sleep(300);
    ok('つづきからは出ない', await ev(`document.querySelector('#btnContinue').hidden`));
    await shot('pc-title');
    await clickSel('#btnNew');
    ok('自軍の番になる', await waitFor(idle));
    ok('ユニットの数', await ev(`living('player').length === 5 && living('enemy').length === 8`));

    // 選んで動かす・もどる
    await clickTile(4, 11);
    ok('リオを選ぶと移動の範囲が出る', await ev(`ui.mode === 'move' && ui.sel.id === 'rio' && ui.reach.tiles.size > 5`));
    ok('川は移動の範囲に入らない', await ev(`[...ui.reach.tiles.keys()].every(k => curRows()[unkey(k)[1]][unkey(k)[0]] !== 'W')`));
    await shot('pc-move');
    await clickTile(4, 8);
    ok('動くと行動の選択になる', await waitFor(`ui.mode === 'action'`) && await ev(`ui.sel.x === 4 && ui.sel.y === 8`));
    ok('行動のメニューがマップの上に出る', await ev(`(()=>{ const p = document.querySelector('#pop'), r = p.getBoundingClientRect(), c = canvas.getBoundingClientRect(); return !p.hidden && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1; })()`));
    ok('横の欄にはボタンを出さない', await ev(`!document.querySelector('#panel button')`));
    await shot('pc-action');
    await clickSel('#pop button[data-act="back"]');
    ok('もどると元の位置', await ev(`ui.mode === 'move' && ui.sel.x === 4 && ui.sel.y === 11`));
    await clickTile(9, 0);
    ok('範囲の外を押すと選択が外れる', await ev(idle));

    // 移動の範囲の中の敵を押すと、隣へ動いて予測が出る
    await ev(`(()=>{ const r = game.units.find(u=>u.id==='rio'); r.x = 1; r.y = 9; renderAll(); })()`);
    await clickTile(1, 9);
    await clickTile(1, 6);
    ok('敵を押すと隣へ動いて予測が出る', await waitFor(`ui.mode === 'confirm' && ui.target.id === 'e1' && manhattan(ui.sel.x, ui.sel.y, 1, 6) === 1`));
    ok('決定のボタンが相手の横に出る', await ev(`!!document.querySelector('#pop button[data-act="go"]')`));
    await shot('pc-quick');
    await clickSel('#pop button[data-act="back"]');
    ok('もどると動く前の位置で移動の選択', await ev(`ui.mode === 'move' && ui.sel.x === 1 && ui.sel.y === 9`));
    await ev(`cancel(); (()=>{ const r = game.units.find(u=>u.id==='rio'); r.x = 4; r.y = 11; renderAll(); })()`);

    // 移動のコスト: 騎兵は丘に入れない
    ok('騎兵は丘に入れない', await ev(`(()=>{ const u = game.units.find(u=>u.id==='sena'); return costAt(u, 6, 9) === Infinity && costAt(game.units.find(u=>u.id==='rio'), 6, 9) === 3; })()`));

    // 攻撃: 敵の隣にリオを置いて攻撃する
    await ev(`(()=>{ const r = game.units.find(u=>u.id==='rio'); r.x = 1; r.y = 7; renderAll(); })()`);
    await clickTile(1, 7);
    await clickTile(1, 7);
    ok('その場で行動を選べる', await waitFor(`ui.mode === 'action'`));
    ok('攻撃が選べる', await ev(`!!document.querySelector('#pop button[data-act="attack"]')`));
    await clickSel('#pop button[data-act="attack"]');
    ok('相手が 1 人なら予測がすぐ出る', await ev(`ui.mode === 'confirm' && ui.target.id === 'e1'`));
    ok('予測の数が計算と合う', await ev(`(()=>{ const a = calc(ui.sel, ui.target, 1, { init: ui.sel, moved: 0 }); return document.querySelector('.fc tbody tr:nth-child(3) td').textContent == String(a.hit); })()`));
    await shot('pc-forecast');
    await ev(`Math.random = () => 0.5; true`);
    const hp0 = await ev(`game.units.find(u=>u.id==='e1').hp`);
    await clickTile(1, 6);
    await waitFor(`!document.querySelector('#levelup').hidden || ui.mode === 'idle'`);
    const hp1 = await ev(`game.units.find(u=>u.id==='e1').hp`);
    ok('攻撃でHPが減る', hp1 < hp0, `${hp0} -> ${hp1}`);
    ok('経験値が入る', await ev(`game.units.find(u=>u.id==='rio').exp > 0 || game.units.find(u=>u.id==='rio').lv > 1`));
    ok('行動済みになる', await waitFor(`${idle} && game.units.find(u=>u.id==='rio').acted`));

    // 連携とスキル（数の計算）
    ok('連携: 隣の味方で命中が上がる', await ev(`(()=>{ const U = id => game.units.find(u=>u.id===id); const r = U('rio'), g = U('gard'), e = U('e2'); const ox = [g.x, g.y]; g.x = 99; const a = calc(r, e, 1, { ap: { x: 7, y: 8 } }).hit; g.x = 6; g.y = 8; const b = calc(r, e, 1, { ap: { x: 7, y: 8 } }).hit; g.x = ox[0]; g.y = ox[1]; return b === Math.min(100, a + LINK_BONUS) || a === 100; })()`));
    ok('スキル: 奮起', await ev(`(()=>{ const r = game.units.find(u=>u.id==='rio'), e = game.units.find(u=>u.id==='e2'); const h = r.hp; const a = calc(r, e, 1).dmg; r.hp = 5; const b = calc(r, e, 1).dmg; r.hp = h; return b === a + 3; })()`));
    ok('スキル: 守りの構え', await ev(`(()=>{ const g = game.units.find(u=>u.id==='gard'), e = game.units.find(u=>u.id==='e2'); return calc(e, g, 1).dmg - calc(e, g, 1, { init: e }).dmg === Math.min(4, calc(e, g, 1).dmg); })()`));
    ok('スキル: 突撃', await ev(`(()=>{ const s = game.units.find(u=>u.id==='sena'), e = game.units.find(u=>u.id==='e2'); return calc(s, e, 1, { init: s, moved: 6 }).dmg === calc(s, e, 1, { init: s, moved: 0 }).dmg + 4; })()`));
    ok('スキル: 狙い撃ち', await ev(`(()=>{ const m = game.units.find(u=>u.id==='mina'), e = game.units.find(u=>u.id==='e2'); return calc(m, e, 2, { init: m, moved: 0 }).crit === calc(m, e, 2, { init: m, moved: 2 }).crit + 10; })()`));
    ok('スキル: 返し斧', await ev(`(()=>{ const b = game.units.find(u=>u.boss), r = game.units.find(u=>u.id==='rio'); return calc(b, r, 1, { init: r }).dmg === calc(b, r, 1).dmg + 3; })()`));
    ok('ユニットの欄にスキルが出る', await ev(`(()=>{ ui.focus = game.units.find(u=>u.id==='yuno'); renderPanel(); return document.querySelector('#panel').textContent.includes('癒しの輪'); })()`));

    // 援護攻撃: リオの隣のガルドが援護する
    await ev(`(()=>{ const U = id => game.units.find(u=>u.id===id); const e = U('e2'), r = U('rio'), g = U('gard'); r.acted = false; e.hp = e.s.hp; r.x = e.x; r.y = e.y + 1; g.x = e.x - 1; g.y = e.y + 1; g.hp = g.s.hp; renderAll(); window.__gexp = g.exp + g.lv * 100; })()`);
    await ev(`(()=>{ const g = game.units.find(u=>u.id==='gard'), e = game.units.find(u=>u.id==='e2'); g.x = e.x - 1; g.y = e.y + 1; renderAll(); })()`);
    await clickTile(...await ev(`[game.units.find(u=>u.id==='rio').x, game.units.find(u=>u.id==='rio').y]`));
    await clickTile(...await ev(`[game.units.find(u=>u.id==='e2').x, game.units.find(u=>u.id==='e2').y]`));
    ok('予測に援護が出る', await waitFor(`ui.mode === 'confirm' && !!document.querySelector('.fc-sup')`));
    await shot('pc-support');
    ok('メニューが関わるユニットに重ならない', await ev(`(()=>{ const p = document.querySelector('#pop').getBoundingClientRect(), c = canvas.getBoundingClientRect(); const s = supportFor(ui.sel, ui.target); return [ui.sel, ui.target, s && s.u].filter(Boolean).every(k => { const x = c.left + k.x * tile, y = c.top + k.y * tile; return p.right <= x + 1 || p.left >= x + tile - 1 || p.bottom <= y + 1 || p.top >= y + tile - 1; }); })()`));
    await ev(`Math.random = () => 0.01; true`);
    await clickSel('#pop button[data-act="go"]');
    await waitFor(`!document.querySelector('#levelup').hidden || ui.mode === 'idle'`, 20000);
    while (await ev(`!document.querySelector('#levelup').hidden`)) { await clickSel('#levelup button'); await sleep(200); }
    ok('援護した味方にも経験値が入る', await waitFor(`ui.mode === 'idle'`) && await ev(`(()=>{ const g = game.units.find(u=>u.id==='gard'); return g.exp + g.lv * 100 > window.__gexp; })()`));
    await ev(`(()=>{ game.units.filter(u=>u.team==='player').forEach(u=>{ u.acted = false; }); const U = id => game.units.find(u=>u.id===id); U('rio').x = 1; U('rio').y = 7; U('gard').x = 3; U('gard').y = 10; renderAll(); })()`);

    // レベルアップ
    await ev(`(()=>{ const m = game.units.find(u=>u.id==='mina'); m.exp = 99; window.__lu = gainExp(m, 5); })()`);
    ok('レベルアップの画面が出る', await waitFor(`!document.querySelector('#levelup').hidden`));
    await shot('pc-levelup');
    await clickSel('#levelup button');
    ok('閉じるとレベルが上がっている', await waitFor(`document.querySelector('#levelup').hidden`) && await ev(`game.units.find(u=>u.id==='mina').lv === 2`));

    // 回復
    await ev(`(()=>{ const y = game.units.find(u=>u.id==='yuno'), g = game.units.find(u=>u.id==='gard'); g.hp = 10; y.x = 3; y.y = 9; g.x = 3; g.y = 10; renderAll(); })()`);
    await clickTile(3, 9); await clickTile(3, 9);
    ok('回復が選べる', await waitFor(`!!document.querySelector('#pop button[data-act="heal"]')`));
    await clickSel('#pop button[data-act="heal"]');
    await clickSel('#pop button[data-act="go"]');
    ok('回復でHPが増える', await waitFor(`${idle} && game.units.find(u=>u.id==='gard').hp > 10`));

    // 敵の範囲
    await clickSel('#btnDanger');
    ok('敵の範囲を出せる', await ev(`ui.danger && dangerTiles(living('enemy')).size > 20`));
    await shot('pc-danger');
    await clickSel('#btnDanger');

    // セーブと続き
    const before = await ev(`JSON.stringify(game.units.map(u => [u.id, u.x, u.y, u.hp, u.acted]))`);
    await send('Page.navigate', { url: 'about:blank' }); await sleep(300);
    await send('Page.navigate', { url: URL_BASE }); await sleep(800);
    await ev(`OVERLAY_GUARD_MS = 0; settings.speed = 'fast'; true`);
    ok('つづきからが出る', await waitFor(`!document.querySelector('#btnContinue').hidden`, 3000));
    await clickSel('#btnContinue');
    await waitFor(idle);
    ok('続きの状態が同じ', await ev(`JSON.stringify(game.units.map(u => [u.id, u.x, u.y, u.hp, u.acted]))`) === before);

    // 敵の番を通してターン 2 へ
    await clickSel('#btnEnd');
    ok('動いていない味方がいると 1 回目では終わらない', await ev(`game.phase === 'player' && document.querySelector('#btnEnd').classList.contains('armed')`));
    await clickSel('#btnEnd');
    ok('敵の番が終わりターン 2 になる', await waitFor(`${idle} && game.turn === 2 && game.phase === 'player'`, 40000));
    ok('行動済みが戻る', await ev(`living('player').every(u => !u.acted)`));
    await shot('pc-turn2');

    // 勝ち: ボルグの HP を 1 にして隣から攻撃
    await ev(`(()=>{ const b = game.units.find(u=>u.boss), r = game.units.find(u=>u.id==='rio'); b.hp = 1; game.units.filter(u=>u.alive && u!==r && u.x===4 && u.y===1).forEach(u=>{u.x=9;u.y=11;}); r.x = 4; r.y = 1; r.acted = false; renderAll(); Math.random = () => 0; })()`);
    await clickTile(4, 1); await clickTile(4, 1);
    await waitFor(`ui.mode === 'action'`);
    await clickSel('#pop button[data-act="attack"]');
    await ev(`(()=>{ const b = game.units.find(u=>u.boss); if (ui.mode === 'target') { ui.target = b; ui.mode = 'confirm'; renderAll(); } })()`);
    await clickSel('#pop button[data-act="go"]');
    await waitFor(`!document.querySelector('#levelup').hidden || !document.querySelector('#result').hidden`);
    if (await ev(`!document.querySelector('#levelup').hidden`)) await clickSel('#levelup button');
    ok('ボルグを倒すと勝利', await waitFor(`!document.querySelector('#result').hidden && game.over === 'win'`));
    ok('勝つと褒賞が入り、戦いの記録はなくなる', await waitFor(`(()=>{ const p = JSON.parse(localStorage.getItem('sss_save') || 'null'); return p && p.battle === null && p.gold === 800 && p.chapter === 1; })()`, 3000));
    ok('勝ったときは「もう一度」を出さない', await ev(`document.querySelector('#btnAgain').hidden && document.querySelector('#resultReward').textContent.includes('800 ゴールド')`));
    ok('育ちが拠点の記録に残る', await ev(`camp.roster.rio.exp === game.units.find(u=>u.id==='rio').exp && camp.roster.rio.lv === game.units.find(u=>u.id==='rio').lv`));
    ok('章に勝つと昇格の証が届く', await ev(`camp.seals === 1 && document.querySelector('#resultReward').textContent.includes('昇格の証 1 個')`));
    await shot('pc-win');

    // 章の終わりの会話から拠点へ
    await clickSel('#btnToHub');
    ok('章の終わりの会話が出る', await waitFor(`!document.querySelector('#talk').hidden && document.querySelector('#talkText').textContent.length > 0`));
    await shot('pc-talk');
    await clickSel('#talk .talk-box');
    ok('押すと次の言葉へ進む', await ev(`talkState && talkState.i === 1`));
    await clickSel('#btnTalkSkip');
    ok('拠点が出る', await waitFor(`!document.querySelector('#hub').hidden && ui.mode === 'hub' && game === null`));
    ok('ティオが仲間になる', await ev(`camp.joined.includes('tio') && !!camp.roster.tio`));
    ok('拠点に所持金が出る', await ev(`document.querySelector('#hubGold').textContent === '800 ゴールド'`));
    ok('作戦室は第2章', await ev(`document.querySelector('#facSortie').textContent.includes('霧の渡し')`));
    await shot('pc-hub');

    // 商人
    await clickSel('[data-fac="shop"]');
    ok('商人の品が並ぶ', await ev(`document.querySelectorAll('#hpBody [data-buy]').length === SHOP.length`));
    await shot('pc-shop');
    await clickSel('[data-buy="steelSword"]');
    ok('買うとお金が減り倉庫に入る', await ev(`camp.gold === 200 && camp.stock.weapons.steelSword === 1`));
    ok('お金が足りない品は買えない', await ev(`document.querySelector('[data-buy="edgeSword"]').disabled`));
    await clickSel('[data-buy="potion"]');
    ok('傷薬を買える', await ev(`camp.gold === 150 && camp.stock.items.potion === 1`));
    await clickSel('#btnPanelBack');

    // 兵舎: 武器の持ち替えと持ち物
    await clickSel('[data-fac="units"]');
    await clickSel('[data-unit="rio"]');
    await clickSel('[data-equip="steelSword"]');
    ok('武器を持ち替えると前の武器は倉庫へ', await ev(`camp.roster.rio.weapon === 'steelSword' && camp.stock.weapons.sword === 1 && !camp.stock.weapons.steelSword`));
    await clickSel('[data-unit="gard"]');
    ok('合わない武器は出ない', await ev(`!document.querySelector('[data-equip="sword"]')`));
    await clickSel('[data-unit="sena"]');
    await clickSel('[data-give="potion"]');
    ok('傷薬を持たせる', await ev(`camp.roster.sena.items.includes('potion') && !camp.stock.items.potion`));
    await shot('pc-units');
    await clickSel('[data-take="0"]');
    ok('傷薬を預ける', await ev(`!camp.roster.sena.items.length && camp.stock.items.potion === 1`));
    // 昇格
    await clickSel('[data-unit="rio"]');
    ok('レベルが足りないと昇格できない', await ev(`document.querySelector('[data-promote="rio"]').disabled`));
    await ev(`(()=>{ camp.roster.rio.lv = PROMO_LV; renderPanelBody(); return true; })()`);
    const str0 = await ev(`camp.roster.rio.s.str`);
    await clickSel('[data-promote="rio"]');
    ok('昇格すると兵種と能力が上がり、証が減る', await ev(`camp.roster.rio.cls === 'blade' && camp.roster.rio.s.str === ${str0} + PROMO.lord.bonus.str && camp.seals === 0`));
    ok('昇格の画面が出る', await ev(`!document.querySelector('#levelup').hidden && document.querySelector('#levelup .lu-label').textContent === '昇格' && document.querySelector('#luStats').textContent.includes('移動')`));
    await shot('pc-promote');
    await clickSel('#levelup button');
    ok('昇格のあとは兵舎に新しい兵種が出る', await ev(`document.querySelector('#hpBody .udetail').textContent.includes('剣将') && !document.querySelector('[data-promote="rio"]')`));
    ok('証がないと昇格できない', await ev(`(()=>{ camp.roster.gard.lv = PROMO_LV; panel.unit = 'gard'; renderPanelBody(); const r = document.querySelector('[data-promote="gard"]').disabled; camp.roster.gard.lv = 2; panel.unit = 'sena'; renderPanelBody(); return r; })()`));
    await clickSel('#btnPanelBack');

    // 食堂: 絆がたまると会話でき、連携が強くなる
    await ev(`(()=>{ camp.supports['gard+rio'] = { pts: 8, lv: 0 }; renderHub(); return true; })()`);
    ok('新しい話の数が出る', await ev(`document.querySelector('#facTalk').textContent === '新しい話 1 件'`));
    await clickSel('[data-fac="talk"]');
    await shot('pc-dining');
    ok('絆が足りない組は話せない', await ev(`document.querySelector('[data-talk="rio+yuno"]').disabled`));
    await clickSel('[data-talk="gard+rio"]');
    ok('仲間の会話が出る', await waitFor(`!document.querySelector('#talk').hidden`));
    await clickSel('#btnTalkSkip');
    ok('会話を見ると絆が深まる', await waitFor(`camp.supports['gard+rio'].lv === 1 && !document.querySelector('[data-talk="gard+rio"]:not([disabled])')`));
    await clickSel('#btnPanelBack');

    // 作戦室: 出撃する仲間を選ぶ
    await clickSel('[data-fac="sortie"]');
    ok('出撃の人数は決まった数', await ev(`panel.pick.length === 5 && panel.pick[0] === 'rio'`));
    await clickSel('[data-pick="rio"]');
    ok('リオは外せない', await ev(`panel.pick.includes('rio')`));
    await clickSel('[data-pick="tio"]');
    ok('いっぱいのときは足せない', await ev(`!panel.pick.includes('tio')`));
    await clickSel('[data-pick="yuno"]');
    await clickSel('[data-pick="tio"]');
    ok('入れ替えられる', await ev(`panel.pick.includes('tio') && !panel.pick.includes('yuno')`));
    await shot('pc-sortie');
    await clickSel('[data-go="1"]');
    ok('章のはじめの会話が出る', await waitFor(`!document.querySelector('#talk').hidden`));
    await clickSel('#btnTalkSkip');
    ok('第2章が始まる', await waitFor(`${idle} && game.map === 'ch2' && game.units.some(u => u.id === 'zain' && u.boss)`));
    ok('選んだ仲間が出撃する', await ev(`game.units.some(u => u.id === 'tio') && !game.units.some(u => u.id === 'yuno')`));
    ok('昇格した兵種で出る', await ev(`game.units.find(u=>u.id==='rio').cls === 'blade' && mov(game.units.find(u=>u.id==='rio')) === 6`));
    ok('持ち替えた武器で出る', await ev(`game.units.find(u=>u.id==='rio').weapon === 'steelSword'`));
    ok('勝利の条件が章に合う', await ev(`(()=>{ ui.focus = null; renderPanel(); return document.querySelector('#panel').textContent.includes('ザインを倒す'); })()`));
    await shot('pc-ch2');

    // 戦いの計算: 魔法・集中・見切り・深まった連携
    ok('魔道書は魔力と魔防で計算', await ev(`(()=>{ const t = game.units.find(u=>u.id==='tio'), e = game.units.find(u=>u.id==='m1'); const d = calc(t, e, 1, { ap: { x: 99, y: 99 } }).dmg; return d === Math.max(0, t.s.mag + WEAPONS.fire.might - e.s.res - terrAt(e.x, e.y).def); })()`));
    ok('スキル: 集中', await ev(`(()=>{ const t = game.units.find(u=>u.id==='tio'), e = game.units.find(u=>u.id==='m1'); const alone = calc(t, e, 1, { ap: { x: 0, y: 6 } }); const r = game.units.find(u=>u.id==='rio'); const ox = [r.x, r.y]; r.x = 1; r.y = 6; const near = calc(t, e, 1, { ap: { x: 0, y: 6 } }); r.x = ox[0]; r.y = ox[1]; return alone.notes.some(n => n[1] === 'focus') && !near.notes.some(n => n[1] === 'focus'); })()`));
    ok('スキル: 見切り', await ev(`(()=>{ const z = game.units.find(u=>u.id==='zain'), r = game.units.find(u=>u.id==='rio'); return calc(r, z, 1, { init: r }).notes.some(n => n[1] === 'sidestep') && !calc(r, z, 1).notes.some(n => n[1] === 'sidestep'); })()`));
    ok('絆が深いと連携が強い', await ev(`(()=>{ const U = id => game.units.find(u=>u.id===id); const r = U('rio'), g = U('gard'), s = U('sena'); const o = [g.x, g.y, s.x, s.y]; g.x = 20; s.x = 0; s.y = 5; const a = linkBonus(r, 1, 5); s.x = 20; g.x = 0; g.y = 5; const b = linkBonus(r, 1, 5); g.x = o[0]; g.y = o[1]; s.x = o[2]; s.y = o[3]; return a === LINK_BONUS && b === LINK_BONUS + SUPPORT_BONUS; })()`));
    // 戦いの演出と効果音
    ok('攻撃すると武器に合った絵と音が出る', await ev(`(async()=>{ const t = game.units.find(u=>u.id==='tio'), r = game.units.find(u=>u.id==='rio'), e = game.units.find(u=>u.id==='m1'); const hp = e.hp; sfxLog.length = 0; const kinds = []; const spy = setInterval(() => effects.forEach(f => kinds.includes(f.kind) || kinds.push(f.kind)), 16); await strike(t, e, { hit: 100, crit: 0, dmg: 1 }); await strike(r, e, { hit: 100, crit: 100, dmg: 1 }); clearInterval(spy); e.hp = hp; return kinds.includes('orb') && kinds.includes('burst') && kinds.includes('slash') && kinds.includes('crit') && sfxLog.includes('magic') && sfxLog.includes('hit') && sfxLog.includes('crit') && shakeAt > 0; })()`));
    ok('外れると相手がよける', await ev(`(async()=>{ const r = game.units.find(u=>u.id==='rio'), e = game.units.find(u=>u.id==='m1'); let moved = false; const spy = setInterval(() => { if (e.ox || e.oy) moved = true; }, 16); await strike(r, e, { hit: 0, crit: 0, dmg: 1 }); clearInterval(spy); return moved && !e.ox && !e.oy && sfxLog.includes('miss'); })()`));
    for (const [who, ms, name] of [['tio', 90, 'pc-fx-orb'], ['tio', 160, 'pc-fx-burst'], ['rio', 140, 'pc-fx-slash']]) {
        await ev(`(()=>{ settings.speed = 'normal'; const e = game.units.find(u=>u.id==='m1'); window.__hp = e.hp; window.__p = strike(game.units.find(u=>u.id==='${who}'), e, { hit: 100, crit: ${who === 'rio' ? 100 : 0}, dmg: 0 }); return true; })()`);
        await sleep(ms + (who === 'tio' ? 240 : 180)); await shot(name);
        await ev(`window.__p.then(() => { settings.speed = 'fast'; return true; })`);
    }
    await clickSel('#btnSettings'); await clickSel('[data-sound="off"]');
    ok('効果音を切れる', await ev(`(async()=>{ sfxLog.length = 0; const r = game.units.find(u=>u.id==='rio'), e = game.units.find(u=>u.id==='m1'), hp = e.hp; await strike(r, e, { hit: 100, crit: 0, dmg: 1 }); e.hp = hp; return !sfxLog.length && JSON.parse(localStorage.getItem('sss_settings')).sound === 'off'; })()`));
    await clickSel('[data-sound="on"]');
    ok('効果音を戻せる', await ev(`settings.sound === 'on'`));
    await clickSel('#btnCloseSettings');

    // 傷薬
    await ev(`(()=>{ const r = game.units.find(u=>u.id==='rio'); r.hp = 5; r.x = 4; r.y = 11; renderAll(); })()`);
    await clickTile(4, 11); await clickTile(4, 11);
    ok('傷薬が選べる', await waitFor(`!!document.querySelector('#pop button[data-act="item"]')`));
    await clickSel('#pop button[data-act="item"]');
    ok('傷薬で回復して 1 個減る', await waitFor(`${idle} && game.units.find(u=>u.id==='rio').hp === 15 && !game.units.find(u=>u.id==='rio').items.length`));

    // 絆は隣り合って番を迎えるとたまる
    await ev(`(()=>{ const U = id => game.units.find(u=>u.id===id); U('rio').x = 4; U('rio').y = 11; U('tio').x = 3; U('tio').y = 11; game.units.filter(u=>u.team==='enemy').forEach(u=>{ u.ai = 'hold'; }); game.sup = {}; renderAll(); })()`);
    await clickSel('#btnEnd'); await clickSel('#btnEnd');
    ok('隣り合って番を迎えると絆がたまる', await waitFor(`${idle} && game.turn === 2 && game.sup['rio+tio'] === 1`, 40000));

    // 負け: 途中の育ちは残らず、「もう一度」と拠点を選べる
    await ev(`(()=>{ game.units.find(u=>u.id==='tio').exp = 90; const r = game.units.find(u=>u.id==='rio'); r.hp = 1; const z = game.units.find(u=>u.id==='m4'); z.ai = 'charge'; r.x = z.x; r.y = z.y + 1; Math.random = () => 0; renderAll(); })()`);
    await clickSel('#btnEnd'); await clickSel('#btnEnd');
    ok('リオが倒れると敗北', await waitFor(`!document.querySelector('#result').hidden && game.over === 'lose'`, 30000));
    ok('負けたときは「もう一度」を出す', await ev(`!document.querySelector('#btnAgain').hidden && document.querySelector('#resultReward').hidden`));
    ok('負けた戦いの育ちは残らない', await ev(`camp.roster.tio.exp === 0 && camp.chapter === 1 && camp.gold === 150`));
    await clickSel('#btnAgain');
    ok('もう一度で同じ顔ぶれの戦い', await waitFor(`${idle} && game.map === 'ch2' && game.turn === 1 && game.units.some(u=>u.id==='tio')`));
    await clickSel('#btnSettings');
    ok('戦いの中は設定に拠点へ戻るが出る', await ev(`!document.querySelector('#battleSec').hidden`));
    await clickSel('#btnRetreat');
    ok('拠点へ戻れる', await waitFor(`!document.querySelector('#hub').hidden && game === null && JSON.parse(localStorage.getItem('sss_save')).battle === null`));
    await clickSel('#btnHubSettings');
    ok('拠点では戦いの項目を出さない', await ev(`document.querySelector('#battleSec').hidden`));
    await clickSel('#btnCloseSettings');

    // 訓練場: 敵が味方のレベルに合う
    await ev(`(()=>{ camp.joined.forEach(id => { camp.roster[id].lv = 10; }); return true; })()`);
    await clickSel('[data-fac="drill"]');
    ok('訓練場は 4 人まで', await ev(`panel.pick.length === 4`));
    await clickSel('[data-go="1"]');
    ok('模擬戦の敵が味方に合わせて強い', await waitFor(`${idle} && game.map === 'drill' && game.units.filter(u=>u.team==='enemy').every(u => u.lv === 10 && u.s.hp > MAPS.drill.enemies.find(d=>d.id===u.id).s.hp)`));
    ok('敵をすべて倒すと勝利', await ev(`(()=>{ game.units.filter(u=>u.team==='enemy').forEach(u=>{ u.alive = false; }); checkOver(); return game.over === 'win' && camp.gold === 300 && camp.chapter === 1; })()`));
    await clickSel('#btnToHub');
    ok('訓練のあとは会話なしで拠点', await waitFor(`!document.querySelector('#hub').hidden && document.querySelector('#talk').hidden`));

    // 前の版の記録を読み替える
    await ev(`(()=>{ const old = { saveVersion: 1, appVersion: '0.8', turn: 4, phase: 'player', units: HERO_IDS.filter(id=>HEROES[id].join===0).map(id => ({ id, lv: 3, exp: 10, hp: 5, x: 4, y: 9, s: HEROES[id].s, acted: false, alive: true })).concat([{ id: 'e1', hp: 0, alive: false, x: 1, y: 6, s: {}, lv: 2 }]) }; window.__old = JSON.stringify(old); return true; })()`);
    ok('前の版の記録を第1章の途中として読む', await ev(`(()=>{ const r = parseSave(window.__old); return r.camp.chapter === 0 && r.camp.roster.rio.lv === HEROES.rio.lv && r.battle.units.find(u=>u.id==='rio').lv === 3 && r.battle && r.battle.map === 'ch1' && r.battle.turn === 4 && !r.battle.units.find(u=>u.id==='e1').alive && r.battle.sortie.length === 5; })()`));
    ok('昇格した兵種を読み、合わない兵種は戻す', await ev(`(()=>{ const r = parseSave(JSON.stringify({ chapter: 1, seals: 2, roster: { rio: { cls: 'blade', lv: 12 }, gard: { cls: 'sage' } } })); return r.camp.roster.rio.cls === 'blade' && r.camp.roster.gard.cls === 'knight' && r.camp.seals === 2 && r.camp.roster.tio.cls === 'mage'; })()`));
    ok('おかしな記録は読まない', await ev(`(()=>{ try { parseSave('{"roster":5}'); return false; } catch (e) { return true; } })()`));

    // 壊れたセーブ
    await send('Page.navigate', { url: 'about:blank' }); await sleep(200);
    await send('Page.navigate', { url: URL_BASE }); await sleep(500);
    await ev(`(resetting = true, SaveStore.clear()).then(() => { localStorage.setItem('sss_save', '{broken'); return true; })`);
    await send('Page.navigate', { url: 'about:blank' }); await sleep(200);
    await send('Page.navigate', { url: URL_BASE }); await sleep(800);
    ok('壊れたセーブでも起動し、退避される', await waitFor(`!document.querySelector('#title').hidden && document.querySelector('#btnContinue').hidden && localStorage.getItem('sss_save_corrupted') === '{broken'`, 3000));

    // 記録: 主が消えても副から戻る・壊れても戻る・版が上がる前を残す・書き出して読み込む
    await clickSel('#btnNew'); await ev(`OVERLAY_GUARD_MS = 0; settings.speed='fast'; true`); await waitFor(idle);
    await ev(`(()=>{ const r = game.units.find(u=>u.id==='rio'); r.x = 4; r.y = 10; game.turn = 3; saveGame(); return true; })()`);
    await sleep(500);
    await send('Page.navigate', { url: 'about:blank' }); await sleep(200);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.getItem('sss_k')) { sessionStorage.setItem('sss_k', '1'); localStorage.removeItem('sss_save'); }` }).then(r => freshScript = r.result.identifier);
    await send('Page.navigate', { url: URL_BASE }); await sleep(800);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: freshScript }); freshScript = null;
    ok('主が消えても副から戻る', await waitFor(`!document.querySelector('#btnContinue').hidden && !!localStorage.getItem('sss_save')`, 3000));
    ok('戻したことを知らせる', await ev(`document.querySelector('#toast').matches(':popover-open') && document.querySelector('#toast').textContent.includes('予備')`));
    await shot('pc-toast');
    await ev(`sessionStorage.removeItem('sss_k'); true`);

    await send('Page.navigate', { url: 'about:blank' }); await sleep(200);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.getItem('sss_k')) { sessionStorage.setItem('sss_k', '1'); localStorage.setItem('sss_save', '{bad'); }` }).then(r => freshScript = r.result.identifier);
    await send('Page.navigate', { url: URL_BASE }); await sleep(800);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: freshScript }); freshScript = null;
    ok('主が壊れても副から戻り、壊れた分は残る', await waitFor(`!document.querySelector('#btnContinue').hidden && localStorage.getItem('sss_save_corrupted') === '{bad' && JSON.parse(localStorage.getItem('sss_save')).battle.turn === 3`, 3000));
    await ev(`sessionStorage.removeItem('sss_k'); true`);

    await send('Page.navigate', { url: 'about:blank' }); await sleep(200);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.getItem('sss_k')) { sessionStorage.setItem('sss_k', '1'); const p = JSON.parse(localStorage.getItem('sss_save')); p.appVersion = '0.0'; localStorage.setItem('sss_save', JSON.stringify(p)); localStorage.removeItem('sss_save_prev'); }` }).then(r => freshScript = r.result.identifier);
    await send('Page.navigate', { url: URL_BASE }); await sleep(800);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: freshScript }); freshScript = null;
    ok('版が上がる前の記録を残す', await waitFor(`(JSON.parse(localStorage.getItem('sss_save_prev') || '{}').appVersion === '0.0')`, 3000));
    await ev(`sessionStorage.removeItem('sss_k'); OVERLAY_GUARD_MS = 0; settings.speed='fast'; true`);

    const code = await ev(`SaveStore.toCode(localStorage.getItem('sss_save'))`);
    ok('セーブコードが作れる', /^SSS1:/.test(code) && await ev(`SaveStore.fromCode(${JSON.stringify(code)}) === localStorage.getItem('sss_save')`));
    await clickSel('#btnNew'); await ev(`OVERLAY_GUARD_MS = 0; settings.speed='fast'; true`); await waitFor(idle);
    ok('はじめからでターン 1', await ev(`game.turn === 1`));
    await ev(`importSave(${JSON.stringify(code)}).then(() => true)`);
    ok('書き出したコードを読み込める', await waitFor(`${idle} && game.turn === 3 && game.units.find(u=>u.id==='rio').y === 10`, 5000));
    ok('壊れたコードは読み込まない', await ev(`importSave('SSS1:@@@').then(r => r === false && game.turn === 3)`));
    await clickSel('#btnSettings');
    await shot('pc-settings-save');
    await clickSel('#btnCloseSettings');
    await ev(`SaveStore.clear().then(() => true)`);

    // 明るさ
    await ev(`localStorage.removeItem('sss_save_corrupted'); true`);
    await clickSel('#btnNew'); await ev(`OVERLAY_GUARD_MS = 0; settings.speed='fast'; true`); await waitFor(idle);
    await clickSel('#btnSettings');
    await clickSel('[data-appearance="dark"]');
    ok('ダークにできる', await ev(`document.documentElement.dataset.theme === 'dark' && document.querySelector('meta[name="theme-color"]').content === '#12141c'`));
    await shot('pc-settings-dark');
    await clickSel('#btnCloseSettings');
    await shot('pc-dark');
    await clickSel('#btnSettings'); await clickSel('[data-appearance="light"]');
    ok('ライトにできる', await ev(`document.documentElement.dataset.theme === 'light'`));
    await clickSel('[data-appearance="system"]');
    ok('端末に合わせるに戻せる', await ev(`!document.documentElement.dataset.theme && JSON.parse(localStorage.getItem('sss_settings')).appearance === 'system'`));
    await clickSel('#btnCloseSettings');
    ok('head のスクリプトだけで明るさが当たる', await ev(`(()=>{ localStorage.setItem('sss_settings', JSON.stringify({appearance:'dark'})); delete document.documentElement.dataset.theme; new Function(document.head.querySelector('script').textContent)(); const r = document.documentElement.dataset.theme === 'dark'; localStorage.setItem('sss_settings', JSON.stringify(settings)); applyTheme(); return r; })()`));

    // 絵文字と括弧
    const emo = await ev(`(async()=>{ const t = [document.body.innerText, ...await Promise.all(['index.html','js/game.js','js/data.js','js/hub.js'].map(async f => (await fetch(f)).text()))]; return [...new Set(t.join('').match(/\\p{Extended_Pictographic}/gu) || [])]; })()`);
    ok('絵文字がない', emo.length === 0, emo.join(''));

    // 画面の大きさごと
    for (const [w, h] of [[390, 844], [360, 640], [844, 390], [667, 375], [1366, 768]]) {
        await setSize(w, h, w < 1000);
        await open();
        await shot(`${w}x${h}-title`);
        await clickSel('#btnNew'); await waitFor(idle);
        await clickTile(4, 11);
        await sleep(100);
        const fit = await ev(`(()=>{ const c = canvas.getBoundingClientRect(), p = document.querySelector('#panel').getBoundingClientRect(); return { cw: c.width, right: Math.max(c.right, p.right), bottom: Math.max(c.bottom, p.bottom), sw: document.documentElement.scrollWidth, tile }; })()`);
        ok(`${w}x${h} はみ出さない`, fit.right <= w + 1 && fit.bottom <= h + 1 && fit.sw <= w, JSON.stringify(fit));
        ok(`${w}x${h} マスが小さすぎない`, fit.tile >= 26, 'tile=' + fit.tile);
        await shot(`${w}x${h}-move`);
        await ev(`(()=>{ const r = game.units.find(u=>u.id==='rio'); clearSel(); ui.mode = 'idle'; r.x = 1; r.y = 7; renderAll(); })()`);
        await clickTile(1, 7); await clickTile(1, 7);
        await waitFor(`ui.mode === 'action'`);
        await shot(`${w}x${h}-action`);
        await clickSel('#pop button[data-act="attack"]');
        await shot(`${w}x${h}-forecast`);
        // 拠点の画面
        await ev(`(()=>{ camp.chapter = 1; camp.gold = 3000; joinUpTo(camp); camp.supports['gard+rio'] = { pts: 8, lv: 0 }; game = null; showHub(); return true; })()`);
        const hubFit = () => ev(`(()=>{ const bad = [...document.querySelectorAll('#hub *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className || e.tagName); const v = document.querySelector('#ver').getBoundingClientRect(); const sc = [...document.querySelectorAll('.hub-main, .hp-body')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect().bottom); if (sc.some(y => y > v.top + v.height / 2)) bad.push('ver'); return { sw: document.documentElement.scrollWidth, bad: bad.slice(0, 5) }; })()`);
        let hf = await hubFit();
        ok(`${w}x${h} 拠点がはみ出さない`, hf.sw <= w && !hf.bad.length, JSON.stringify(hf));
        await shot(`${w}x${h}-hub`);
        for (const fac of ['sortie', 'units', 'shop', 'talk']) {
            await clickSel(`[data-fac="${fac}"]`);
            if (fac === 'units') await clickSel('[data-unit="rio"]');
            hf = await hubFit();
            ok(`${w}x${h} ${fac} がはみ出さない`, hf.sw <= w && !hf.bad.length, JSON.stringify(hf));
            await shot(`${w}x${h}-${fac}`);
            await clickSel('#btnPanelBack');
        }
        await clickSel('[data-fac="talk"]'); await clickSel('[data-talk="gard+rio"]');
        await waitFor(`!document.querySelector('#talk').hidden`);
        const tb = await ev(`(()=>{ const r = document.querySelector('#talk .talk-box').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })()`);
        ok(`${w}x${h} 会話の枠が画面に入る`, tb);
        await shot(`${w}x${h}-talkbox`);
        await clickSel('#btnTalkSkip');
    }
    // 公開用のファイルと版がそろっているか
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const ver = JSON.parse(readFileSync(join(root, 'version.json'), 'utf8')).version;
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    const sw = readFileSync(join(root, 'sw.js'), 'utf8');
    const man = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
    ok('版がそろっている', await ev(`APP_VERSION`) === ver && [...html.matchAll(/\?v=([\d.]+)/g)].every(m => m[1] === ver) && sw.includes(`const V = '${ver}'`) && man.icons.every(i => i.src.endsWith('?v=' + ver)), ver);
    const pngSize = f => { const b = readFileSync(join(root, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
    ok('マニフェストの PNG の大きさ', man.icons.every(i => pngSize(i.src.split('?')[0]).join('x') === i.sizes) && pngSize('apple-touch-icon.png').join('x') === '180x180' && man.icons.some(i => i.purpose === 'maskable'));
    ok('説明がそろっている', html.includes(`content="${man.description}"`) && html.includes(`og:description" content="${man.description}"`));
    ok('古い保存は自分の分だけ消す', /startsWith\('sagasagasaga-'\)/.test(sw));
    // スマホの誤タップ
    await setSize(390, 844, true);
    await open();
    await clickSel('#btnNew'); await waitFor(idle);
    const [rx, ry] = await tileXY(4, 11);
    await touch([['touchStart', rx, ry], ['touchMove', rx, ry - 30], ['touchMove', rx, ry - 60], ['touchEnd']]);
    ok('なぞっただけでは選ばない', await ev(idle));
    await touch([['touchStart', rx, ry], ['touchMove', rx + 20, ry], ['touchMove', rx, ry], ['touchEnd']]);
    ok('指が動いたら選ばない', await ev(idle));
    await tapTile(4, 11);
    ok('触れると選べる', await ev(`ui.mode === 'move' && ui.sel.id === 'rio'`));
    await ev(`(()=>{ cancel(); ui.mode = 'idle'; const r = game.units.find(u=>u.id==='rio'); r.x = 1; r.y = 9; renderAll(); })()`);
    await tapTile(1, 9); await tapTile(1, 6);
    await waitFor(`ui.mode === 'confirm'`);
    const e1hp = await ev(`game.units.find(u=>u.id==='e1').hp`);
    await tapTile(1, 6);
    await sleep(300);
    ok('タッチでは相手をもう一度触れても攻撃しない', await ev(`ui.mode === 'confirm' && game.units.find(u=>u.id==='e1').hp === ${e1hp}`));
    await ev(`OVERLAY_GUARD_MS = 400; cancel(); renderAll(); true`);
    await tapTile(1, 6);
    await waitFor(`ui.mode === 'confirm'`);
    await clickSel('#pop button[data-act="go"]');
    ok('メニューが出た直後のタップは受け付けない', await ev(`ui.mode === 'confirm'`));
    await sleep(450);
    await clickSel('#pop button[data-act="go"]');
    ok('少し待てば押せる', await waitFor(`ui.mode !== 'confirm'`));
    await shot('390x844-touch');

    // Space で直前に押したボタンが押されない
    await ev(`(()=>{ window.__sp = 0; const b = document.querySelector('#btnDanger'); b.addEventListener('click', () => window.__sp++); b.focus(); return true; })()`);
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code: 'Space', key: ' ', text: type === 'keyDown' ? ' ' : undefined, windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
    await sleep(100);
    ok('Space でボタンがもう一度押されない', await ev(`window.__sp === 0`));

    // レベルアップなどの画面を開いた直後のタップは受け付けない
    await ev(`OVERLAY_GUARD_MS = 400; true`);
    await ev(`(()=>{ showOverlay('#levelup'); levelUpDone = () => { hideOverlay('#levelup'); levelUpDone = null; }; return true; })()`);
    await clickSel('#levelup button');
    ok('開いた直後の画面は閉じない', await ev(`!document.querySelector('#levelup').hidden`));
    await sleep(450);
    await clickSel('#levelup button');
    ok('少し待てば閉じられる', await waitFor(`document.querySelector('#levelup').hidden`, 3000));
    await ev(`OVERLAY_GUARD_MS = 0; true`);

    // オフラインでも開ける
    await setSize(1366, 768);
    await ev(`Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(r => setTimeout(() => r(false), 5000))])`);
    ok('オフライン用の保存ができる', await waitFor(`caches.match('./', { ignoreSearch: true }).then(r => !!r)`, 10000));
    server.closeAllConnections(); await new Promise(r => server.close(r));
    await send('Page.reload'); await sleep(1500);
    ok('オフラインでも開き直せる', await waitFor(`typeof startGame === 'function' && !document.querySelector('#title').hidden`, 5000));

    ok('ページのエラーがない', errors.length === 0, errors.join(' | '));
} catch (e) {
    fail++; console.log('FAIL 例外', e.stack || e);
} finally {
    console.log(`\n${pass} 件成功 / ${fail} 件失敗`);
    ws.close(); chrome.kill(); if (server.listening) server.close();
    process.exit(fail ? 1 : 0);
}
