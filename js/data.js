'use strict';
// マップ・地形・武器・兵種・ユニット・物語の定義

const COLS = 10, ROWS = 12;

const NO = Infinity;
const TERRAIN = {
    P: { name: '平地', avoid: 0, def: 0, heal: 0, cost: { foot: 1, armor: 1, cav: 1 } },
    F: { name: '林', avoid: 20, def: 1, heal: 0, cost: { foot: 2, armor: 2, cav: 3 } },
    H: { name: '丘', avoid: 30, def: 2, heal: 0, cost: { foot: 3, armor: NO, cav: NO } },
    W: { name: '川', avoid: 0, def: 0, heal: 0, cost: { foot: NO, armor: NO, cav: NO } },
    B: { name: '橋', avoid: 0, def: 0, heal: 0, cost: { foot: 1, armor: 1, cav: 1 } },
    S: { name: '砦', avoid: 20, def: 2, heal: 20, cost: { foot: 1, armor: 1, cav: 1 } },
    G: { name: '門', avoid: 20, def: 2, heal: 20, cost: { foot: 1, armor: 1, cav: 1 } },
};

// type は使える兵種の種類。magic は魔力で攻撃し、魔防で受ける
const WEAPONS = {
    sword: { name: '鉄の剣', type: 'sword', might: 5, hit: 90, crit: 0, min: 1, max: 1 },
    steelSword: { name: '鋼の剣', type: 'sword', might: 8, hit: 80, crit: 0, min: 1, max: 1 },
    edgeSword: { name: '鋭い剣', type: 'sword', might: 6, hit: 85, crit: 25, min: 1, max: 1 },
    lance: { name: '鉄の槍', type: 'lance', might: 7, hit: 80, crit: 0, min: 1, max: 1 },
    steelLance: { name: '鋼の槍', type: 'lance', might: 10, hit: 70, crit: 0, min: 1, max: 1 },
    javelin: { name: '手槍', type: 'lance', might: 5, hit: 70, crit: 0, min: 1, max: 2 },
    bow: { name: '鉄の弓', type: 'bow', might: 6, hit: 85, crit: 0, min: 2, max: 2 },
    steelBow: { name: '鋼の弓', type: 'bow', might: 9, hit: 75, crit: 0, min: 2, max: 2 },
    axe: { name: '鉄の斧', type: 'axe', might: 8, hit: 70, crit: 0, min: 1, max: 1 },
    steelAxe: { name: '鋼の斧', type: 'axe', might: 11, hit: 65, crit: 0, min: 1, max: 1 },
    fire: { name: '炎の書', type: 'tome', might: 5, hit: 90, crit: 0, min: 1, max: 2, magic: true },
    thunder: { name: '雷の書', type: 'tome', might: 8, hit: 75, crit: 5, min: 1, max: 2, magic: true },
    staff: { name: '回復の杖', type: 'staff', heal: 10, min: 1, max: 1, staff: true },
    bigStaff: { name: '癒しの大杖', type: 'staff', heal: 18, min: 1, max: 1, staff: true },
};
const WTYPE_NAMES = { sword: '剣', lance: '槍', bow: '弓', axe: '斧', tome: '魔道書', staff: '杖' };
// 持ち物（1 人 ITEM_MAX 個まで）
const ITEMS = {
    potion: { name: '傷薬', heal: 10, icon: 'flask' },
};
const ITEM_MAX = 3;
// 出入りの商人が売るもの
const SHOP = [['potion', 50], ['steelSword', 600], ['edgeSword', 900], ['steelLance', 650], ['javelin', 500], ['steelBow', 650], ['thunder', 700], ['bigStaff', 800]];

const CLASSES = {
    lord: { name: '剣士', move: 'foot', mov: 5, icon: 'sword', wtype: 'sword' },
    knight: { name: '重騎士', move: 'armor', mov: 4, icon: 'shield', wtype: 'lance' },
    cav: { name: '槍騎兵', move: 'cav', mov: 7, icon: 'lance', wtype: 'lance' },
    archer: { name: '弓兵', move: 'foot', mov: 5, icon: 'bow', wtype: 'bow' },
    priest: { name: '僧侶', move: 'foot', mov: 5, icon: 'staff', wtype: 'staff' },
    mage: { name: '魔道士', move: 'foot', mov: 5, icon: 'book', wtype: 'tome' },
    bandit: { name: '山賊', move: 'foot', mov: 5, icon: 'axe', wtype: 'axe' },
    hunter: { name: '狩人', move: 'foot', mov: 5, icon: 'bow', wtype: 'bow' },
    soldier: { name: '槍兵', move: 'foot', mov: 5, icon: 'lance', wtype: 'lance' },
    chief: { name: '頭目', move: 'foot', mov: 5, icon: 'axe', wtype: 'axe' },
    merc: { name: '傭兵', move: 'foot', mov: 5, icon: 'sword', wtype: 'sword' },
    captain: { name: '傭兵長', move: 'foot', mov: 5, icon: 'sword', wtype: 'sword' },
    sorcerer: { name: '術士', move: 'foot', mov: 5, icon: 'book', wtype: 'tome' },
    // 昇格したあとの兵種
    blade: { name: '剣将', move: 'foot', mov: 6, icon: 'sword', wtype: 'sword' },
    fortress: { name: '城塞騎士', move: 'armor', mov: 5, icon: 'shield', wtype: 'lance' },
    paladin: { name: '槍騎将', move: 'cav', mov: 8, icon: 'lance', wtype: 'lance' },
    sniper: { name: '狙撃手', move: 'foot', mov: 6, icon: 'bow', wtype: 'bow' },
    bishop: { name: '司祭', move: 'foot', mov: 6, icon: 'staff', wtype: 'staff' },
    sage: { name: '賢者', move: 'foot', mov: 6, icon: 'book', wtype: 'tome' },
};
// 昇格: PROMO_LV から、王都の「昇格の証」を 1 個使って上の兵種になる。bonus は上がる能力
const PROMO_LV = 10;
const PROMO = {
    lord: { to: 'blade', bonus: { hp: 4, str: 2, skl: 2, spd: 2, def: 2, res: 1 } },
    knight: { to: 'fortress', bonus: { hp: 4, str: 2, skl: 1, spd: 1, def: 3, res: 2 } },
    cav: { to: 'paladin', bonus: { hp: 3, str: 2, skl: 2, spd: 2, def: 2, res: 2 } },
    archer: { to: 'sniper', bonus: { hp: 3, str: 2, skl: 3, spd: 2, def: 1, res: 1 } },
    priest: { to: 'bishop', bonus: { hp: 3, mag: 2, skl: 1, spd: 2, def: 1, res: 3 } },
    mage: { to: 'sage', bonus: { hp: 3, mag: 3, skl: 2, spd: 1, def: 1, res: 2 } },
};

// スキル（1 人 1 つ）
const SKILLS = {
    rally: { name: '奮起', desc: 'HP が半分以下のとき、与えるダメージ+3' },
    guard: { name: '守りの構え', desc: '攻撃を仕掛けられたとき、守備+4' },
    charge: { name: '突撃', desc: '動いたマス数だけ与えるダメージが上がる。最大+4' },
    aim: { name: '狙い撃ち', desc: '動かずに攻撃すると、命中+20・必殺+10' },
    circle: { name: '癒しの輪', desc: '自軍の番のはじめに、隣の味方の HP を 3 回復' },
    backswing: { name: '返し斧', desc: '反撃のとき、与えるダメージ+3' },
    focus: { name: '集中', desc: '隣に味方がいないとき、命中+15・必殺+10' },
    sidestep: { name: '見切り', desc: '攻撃を仕掛けられたとき、回避+20' },
};
// 連携: 隣の味方 1 人につき命中・回避が上がる。攻撃を仕掛けると、隣の味方が援護攻撃する
const LINK_BONUS = 10, LINK_MAX = 2;
// 会話で深まった絆 1 段ごとに、連携の命中・回避がさらに上がる。段を上げる会話に要る点（一緒に戦うとたまる）
const SUPPORT_BONUS = 5, SUPPORT_NEED = [8, 20];

const STAT_KEYS = ['hp', 'str', 'mag', 'skl', 'spd', 'lck', 'def', 'res'];
const STAT_NAMES = { hp: 'HP', str: '力', mag: '魔力', skl: '技', spd: '速さ', lck: '幸運', def: '守備', res: '魔防' };
const MAX_LV = 20;

// 仲間。join は何章を終えたら加わるか（0 ははじめから）
const HEROES = {
    rio: { name: 'リオ', cls: 'lord', skill: 'rally', lv: 1, weapon: 'sword', items: ['potion'], lord: true, join: 0,
      s: { hp: 20, str: 6, mag: 1, skl: 7, spd: 8, lck: 6, def: 5, res: 2 },
      g: { hp: 70, str: 45, mag: 10, skl: 50, spd: 55, lck: 50, def: 30, res: 25 } },
    gard: { name: 'ガルド', cls: 'knight', skill: 'guard', lv: 2, weapon: 'lance', items: ['potion'], join: 0,
      s: { hp: 24, str: 8, mag: 0, skl: 4, spd: 2, lck: 2, def: 11, res: 0 },
      g: { hp: 80, str: 50, mag: 5, skl: 35, spd: 20, lck: 25, def: 55, res: 10 } },
    sena: { name: 'セナ', cls: 'cav', skill: 'charge', lv: 1, weapon: 'lance', items: [], join: 0,
      s: { hp: 19, str: 6, mag: 0, skl: 5, spd: 7, lck: 4, def: 6, res: 1 },
      g: { hp: 65, str: 40, mag: 5, skl: 40, spd: 45, lck: 35, def: 30, res: 15 } },
    mina: { name: 'ミナ', cls: 'archer', skill: 'aim', lv: 1, weapon: 'bow', items: [], join: 0,
      s: { hp: 16, str: 5, mag: 0, skl: 7, spd: 6, lck: 4, def: 3, res: 1 },
      g: { hp: 55, str: 40, mag: 5, skl: 55, spd: 45, lck: 40, def: 20, res: 20 } },
    yuno: { name: 'ユノ', cls: 'priest', skill: 'circle', lv: 1, weapon: 'staff', items: [], join: 0,
      s: { hp: 15, str: 0, mag: 5, skl: 3, spd: 5, lck: 7, def: 1, res: 6 },
      g: { hp: 45, str: 5, mag: 50, skl: 30, spd: 40, lck: 55, def: 15, res: 45 } },
    tio: { name: 'ティオ', cls: 'mage', skill: 'focus', lv: 3, weapon: 'fire', items: [], join: 1,
      s: { hp: 17, str: 1, mag: 7, skl: 6, spd: 6, lck: 4, def: 2, res: 6 },
      g: { hp: 50, str: 5, mag: 55, skl: 45, spd: 45, lck: 35, def: 15, res: 40 } },
};
const HERO_IDS = Object.keys(HEROES);
const LORD_ID = 'rio';
// 会話に出るだけの人
const NPCS = {
    zain: { name: 'ザイン', cls: 'captain' },
};
// 訓練場の相手がレベルを合わせるときの伸び方
const ENEMY_GROWTH = { hp: 70, str: 40, mag: 40, skl: 35, spd: 35, lck: 20, def: 30, res: 15 };

// マップ。地形の文字: P 平地 / F 林 / H 丘 / W 川 / B 橋 / S 砦 / G 門
// goal: boss = ボスを倒す / rout = 敵をすべて倒す。start は自軍の並ぶマス（数が出撃できる人数）
// 敵の ai: charge = 近くの相手へ向かう / range = 届く相手がいれば攻める / hold = その場から動かない
const MAPS = {
    ch1: {
        name: '砦の門', chapter: 1, goal: 'boss', reward: 800, winText: '砦を取り戻した',
        rows: [
            'HHFPGPFHHH',
            'HFPPPPPFHH',
            'FPPSPPFPFH',
            'PPFPPWWWBW',
            'PFPPWWPPFP',
            'WWBWWPPFPP',
            'PPPFPPPPHP',
            'PFPPPFPSPP',
            'FPHPPPPPFP',
            'PPPFPPHPPP',
            'PSPPPFPPFP',
            'PPPPPPPPPF',
        ],
        start: [[4, 11], [3, 10], [6, 11], [2, 11], [5, 10]],
        enemies: [
            { id: 'e1', name: '山賊', cls: 'bandit', lv: 2, x: 1, y: 6, weapon: 'axe', ai: 'charge',
              s: { hp: 20, str: 6, mag: 0, skl: 2, spd: 3, lck: 0, def: 3, res: 0 } },
            { id: 'e2', name: '槍兵', cls: 'soldier', lv: 3, x: 7, y: 7, weapon: 'lance', ai: 'charge',
              s: { hp: 21, str: 6, mag: 0, skl: 4, spd: 4, lck: 1, def: 5, res: 0 } },
            { id: 'e3', name: '狩人', cls: 'hunter', lv: 2, x: 8, y: 6, weapon: 'bow', ai: 'range',
              s: { hp: 17, str: 5, mag: 0, skl: 4, spd: 4, lck: 1, def: 2, res: 0 } },
            { id: 'e4', name: '山賊', cls: 'bandit', lv: 2, x: 6, y: 4, weapon: 'axe', ai: 'range',
              s: { hp: 20, str: 6, mag: 0, skl: 2, spd: 3, lck: 0, def: 3, res: 0 } },
            { id: 'e5', name: '山賊', cls: 'bandit', lv: 3, x: 3, y: 2, weapon: 'axe', ai: 'range',
              s: { hp: 22, str: 7, mag: 0, skl: 3, spd: 3, lck: 0, def: 4, res: 0 } },
            { id: 'e6', name: '狩人', cls: 'hunter', lv: 3, x: 7, y: 1, weapon: 'bow', ai: 'range',
              s: { hp: 18, str: 6, mag: 0, skl: 5, spd: 5, lck: 1, def: 2, res: 0 } },
            { id: 'e7', name: '山賊', cls: 'bandit', lv: 3, x: 1, y: 1, weapon: 'axe', ai: 'range',
              s: { hp: 22, str: 7, mag: 0, skl: 3, spd: 3, lck: 0, def: 4, res: 0 } },
            { id: 'boss', skill: 'backswing', name: 'ボルグ', cls: 'chief', lv: 6, x: 4, y: 0, weapon: 'steelAxe', ai: 'hold', boss: true,
              s: { hp: 28, str: 9, mag: 0, skl: 5, spd: 5, lck: 2, def: 5, res: 1 } },
        ],
        intro: [
            ['rio', '門の上に、ボルグの旗が立っている。'],
            ['gard', '数は向こうが上です。離れずに進みましょう。'],
        ],
        outro: [
            ['rio', '砦は取り戻した。みんな、よくやってくれた。'],
            ['gard', '隊長、地下の倉に人が閉じ込められていました。'],
            ['tio', '助かりました。わたしはティオ。古い記録を調べて旅をしている者です。'],
            ['tio', '山賊たちは、わたしが書き写した地図を奪っていきました。霧の渡しで誰かに渡すと話していました。'],
            ['rio', '山賊に地図を奪わせた者がいる……。砦を立て直したら、渡しへ向かおう。'],
            ['tio', 'わたしも行きます。炎の書なら、少しは役に立てます。'],
        ],
    },
    ch2: {
        name: '霧の渡し', chapter: 2, goal: 'boss', reward: 1000, winText: '渡しを押さえた',
        rows: [
            'FFHPSPPHFF',
            'FPPPPPFPPH',
            'PPFPHPPPFP',
            'PFPPPPPFPP',
            'WWBWWWWBWW',
            'WWBWWWWBWW',
            'PPPFPPFPPP',
            'FPPPPHPPFP',
            'PPHPFPPPPF',
            'PFPPPPFPHP',
            'PPPSPPPPPP',
            'HPPPPPPPFP',
        ],
        start: [[4, 11], [3, 11], [5, 11], [3, 10], [5, 10]],
        enemies: [
            { id: 'm1', name: '傭兵', cls: 'merc', lv: 4, x: 2, y: 7, weapon: 'sword', ai: 'charge',
              s: { hp: 22, str: 7, mag: 0, skl: 7, spd: 7, lck: 2, def: 4, res: 1 } },
            { id: 'm2', name: '傭兵', cls: 'merc', lv: 4, x: 7, y: 8, weapon: 'sword', ai: 'charge',
              s: { hp: 22, str: 7, mag: 0, skl: 7, spd: 7, lck: 2, def: 4, res: 1 } },
            { id: 'm3', name: '狩人', cls: 'hunter', lv: 4, x: 5, y: 7, weapon: 'bow', ai: 'range',
              s: { hp: 19, str: 6, mag: 0, skl: 6, spd: 5, lck: 1, def: 3, res: 0 } },
            { id: 'm4', name: '槍兵', cls: 'soldier', lv: 5, x: 2, y: 3, weapon: 'lance', ai: 'range',
              s: { hp: 24, str: 8, mag: 0, skl: 5, spd: 5, lck: 1, def: 6, res: 0 } },
            { id: 'm5', name: '槍兵', cls: 'soldier', lv: 5, x: 7, y: 3, weapon: 'lance', ai: 'range',
              s: { hp: 24, str: 8, mag: 0, skl: 5, spd: 5, lck: 1, def: 6, res: 0 } },
            { id: 'm6', name: '術士', cls: 'sorcerer', lv: 5, x: 4, y: 2, weapon: 'fire', ai: 'range',
              s: { hp: 18, str: 0, mag: 7, skl: 5, spd: 5, lck: 1, def: 2, res: 5 } },
            { id: 'm7', name: '狩人', cls: 'hunter', lv: 5, x: 8, y: 1, weapon: 'bow', ai: 'range',
              s: { hp: 20, str: 7, mag: 0, skl: 6, spd: 6, lck: 1, def: 3, res: 0 } },
            { id: 'm8', name: '傭兵', cls: 'merc', lv: 5, x: 1, y: 1, weapon: 'sword', ai: 'range',
              s: { hp: 23, str: 8, mag: 0, skl: 7, spd: 7, lck: 2, def: 5, res: 1 } },
            { id: 'zain', skill: 'sidestep', name: 'ザイン', cls: 'captain', lv: 8, x: 4, y: 0, weapon: 'steelSword', ai: 'hold', boss: true,
              s: { hp: 30, str: 10, mag: 0, skl: 9, spd: 9, lck: 4, def: 7, res: 2 } },
        ],
        intro: [
            ['sena', '渡しの向こう岸に、傭兵の旗が見えます。'],
            ['mina', '山賊とは動きが違う。よく鍛えられてる。'],
            ['tio', '率いているのはザイン。お金で動く傭兵隊の長です。'],
            ['rio', '地図を取り返して、誰に頼まれたのか聞き出す。橋を渡るぞ。'],
        ],
        outro: [
            ['zain', '……負けは負けだ。地図は返す。'],
            ['rio', '誰に頼まれた。'],
            ['zain', '顔は知らん。手紙の封に、三つ重ねの輪が押してあった。'],
            ['tio', '三つ重ねの輪……。古い記録で見たことがあります。'],
            ['rio', '話を聞かせてくれ。いったん砦に戻ろう。'],
        ],
    },
    drill: {
        name: '訓練場', goal: 'rout', reward: 150, winText: '模擬戦に勝った', scale: true,
        rows: [
            'PPPFPPFPPP',
            'PFPPPPPPHP',
            'PPPHPPFPPP',
            'PPPPPFPPPP',
            'FPPPPPPPPF',
            'PPHPPPPHPP',
            'PPPPFPPPPP',
            'PFPPPPPPFP',
            'PPPPPHPPPP',
            'PPFPPPPFPP',
            'PPPPSPPPPP',
            'HPPPPPPPPH',
        ],
        start: [[4, 11], [3, 11], [5, 11], [4, 10]],
        enemies: [
            { id: 'd1', name: '模擬兵', cls: 'merc', lv: 2, x: 2, y: 1, weapon: 'sword', ai: 'charge',
              s: { hp: 18, str: 5, mag: 0, skl: 4, spd: 4, lck: 0, def: 3, res: 0 } },
            { id: 'd2', name: '模擬兵', cls: 'soldier', lv: 2, x: 7, y: 1, weapon: 'lance', ai: 'charge',
              s: { hp: 19, str: 6, mag: 0, skl: 3, spd: 3, lck: 0, def: 4, res: 0 } },
            { id: 'd3', name: '模擬兵', cls: 'hunter', lv: 2, x: 4, y: 3, weapon: 'bow', ai: 'charge',
              s: { hp: 16, str: 5, mag: 0, skl: 4, spd: 3, lck: 0, def: 2, res: 0 } },
            { id: 'd4', name: '模擬兵', cls: 'bandit', lv: 2, x: 8, y: 3, weapon: 'axe', ai: 'charge',
              s: { hp: 20, str: 6, mag: 0, skl: 2, spd: 2, lck: 0, def: 3, res: 0 } },
        ],
    },
};
// 物語の章の順番
const STORY = ['ch1', 'ch2'];

// 仲間同士の会話。キーは 2 人の id を並べたもの。段ごとに 1 つ
const SUPPORTS = {
    'gard+rio': [
        [['gard', '隊長、前に出すぎです。'], ['rio', 'ガルドが後ろにいると思うと、つい。'], ['gard', '……なら、離れずについていきます。']],
        [['gard', '先代の隊長も、同じことを言っていました。'], ['rio', '父さんが？'], ['gard', 'はい。だから盾を持つ者がいるのだ、と。'], ['rio', 'これからも頼む、ガルド。']],
    ],
    'rio+yuno': [
        [['yuno', 'リオ、また腕に傷が。じっとしてください。'], ['rio', 'かすり傷だよ。'], ['yuno', 'かすり傷を放っておく人が、いちばん危ないんです。']],
        [['rio', 'ユノはどうして守備隊に？'], ['yuno', '村を山賊から守ってくれたのが、この隊でしたから。'], ['rio', 'じゃあ、今度はユノが守る番だ。'], ['yuno', 'ええ。みんなの傷は、わたしが引き受けます。']],
    ],
    'mina+sena': [
        [['sena', 'ミナの矢、ぼくの槍より先に届くんだもんな。'], ['mina', 'セナが突っ込むから、道を空けてるだけ。'], ['sena', 'おかげで助かってる。']],
        [['mina', 'ねえ、合図を決めよう。手を上げたら、わたしが撃つ。'], ['sena', 'じゃあ、手を下ろしたらぼくが突っ込む。'], ['mina', '……ちゃんと見ててよ。']],
    ],
    'gard+sena': [
        [['sena', 'ガルドさん、その鎧、重くないんですか。'], ['gard', '重い。だから、足の速い者に先を任せる。'], ['sena', '任されました！']],
        [['gard', 'セナ、馬の足を休ませているか。'], ['sena', 'あっ……'], ['gard', '乗り手より先に、馬が倒れる。覚えておけ。'], ['sena', 'はい。今夜は念入りに手入れします。']],
    ],
    'mina+yuno': [
        [['mina', 'ユノの杖、光るときれいだね。'], ['yuno', 'ミナの弓も。引くときの音が好きです。'], ['mina', '……そんなこと言われたの、初めて。']],
        [['yuno', 'ミナ、夜に一人で練習していますね。'], ['mina', '見てたの？'], ['yuno', '疲れたら、わたしのところへ。お茶くらいは出せます。'], ['mina', 'じゃあ、明日行く。']],
    ],
    'rio+tio': [
        [['tio', 'リオさん、この砦は三百年前の記録にも出てきます。'], ['rio', 'そんなに古いのか。'], ['tio', 'ええ。何度も奪われて、何度も取り戻されて。']],
        [['rio', 'ティオはどうして記録を追うんだ。'], ['tio', '同じことがくり返されるなら、どこかで止められるはずだから。'], ['rio', 'なら、止めよう。一緒に。']],
    ],
};

// アイコンの形（24×24、線で描く）
const ICON_PATHS = {
    sword: 'M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2',
    lance: 'M3 21 14 10M12 8 21 3 16 12Z',
    bow: 'M6 3c7 2 10 6 10 9s-3 7-10 9M6 3v18M3 12h17M17 9l3 3-3 3',
    axe: 'M5 21 15 7M11 5c4-3 9-1 10 4l-6 1z',
    staff: 'M12 22V9M9 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0M8 14h8',
    shield: 'M12 3 20 6v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
    hourglass: 'M6 2h12M6 22h12M7 2v4l5 6 5-6V2M7 22v-4l5-6 5 6v4',
    sliders: 'M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M7 16v4',
    back: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
    crown: 'M3 19h18M4 16 3 7l5 4 4-6 4 6 5-4-1 9z',
    heart: 'M12 20s-8-5-8-11a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z',
    check: 'M5 12l5 5L20 7',
    close: 'M6 6l12 12M18 6 6 18',
    book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7',
    flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7.5 14h9',
    map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
    target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2',
    users: 'M9 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8M2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
    bag: 'M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2',
    chat: 'M4 5h16v11H9l-5 4z',
    down: 'M6 9l6 6 6-6',
    star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z',
};
