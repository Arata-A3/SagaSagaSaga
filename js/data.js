'use strict';
// マップ・地形・武器・兵種・ユニットの定義

const COLS = 10, ROWS = 12;

// P 平地 / F 林 / H 丘 / W 川 / B 橋 / S 砦 / G 門
const MAP_ROWS = [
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
];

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

const WEAPONS = {
    sword: { name: '鉄の剣', might: 5, hit: 90, crit: 0, min: 1, max: 1 },
    lance: { name: '鉄の槍', might: 7, hit: 80, crit: 0, min: 1, max: 1 },
    bow: { name: '鉄の弓', might: 6, hit: 85, crit: 0, min: 2, max: 2 },
    axe: { name: '鉄の斧', might: 8, hit: 70, crit: 0, min: 1, max: 1 },
    steelAxe: { name: '鋼の斧', might: 11, hit: 65, crit: 0, min: 1, max: 1 },
    staff: { name: '回復の杖', heal: 10, min: 1, max: 1, staff: true },
};

const CLASSES = {
    lord: { name: '剣士', move: 'foot', mov: 5, icon: 'sword' },
    knight: { name: '重騎士', move: 'armor', mov: 4, icon: 'shield' },
    cav: { name: '槍騎兵', move: 'cav', mov: 7, icon: 'lance' },
    archer: { name: '弓兵', move: 'foot', mov: 5, icon: 'bow' },
    priest: { name: '僧侶', move: 'foot', mov: 5, icon: 'staff' },
    bandit: { name: '山賊', move: 'foot', mov: 5, icon: 'axe' },
    hunter: { name: '狩人', move: 'foot', mov: 5, icon: 'bow' },
    soldier: { name: '槍兵', move: 'foot', mov: 5, icon: 'lance' },
    chief: { name: '頭目', move: 'foot', mov: 5, icon: 'axe' },
};

// スキル（1 人 1 つ）
const SKILLS = {
    rally: { name: '奮起', desc: 'HP が半分以下のとき、与えるダメージ+3' },
    guard: { name: '守りの構え', desc: '攻撃を仕掛けられたとき、守備+4' },
    charge: { name: '突撃', desc: '動いたマス数だけ与えるダメージが上がる。最大+4' },
    aim: { name: '狙い撃ち', desc: '動かずに攻撃すると、命中+20・必殺+10' },
    circle: { name: '癒しの輪', desc: '自軍の番のはじめに、隣の味方の HP を 3 回復' },
    backswing: { name: '返し斧', desc: '反撃のとき、与えるダメージ+3' },
};
// 連携: 隣の味方 1 人につき命中・回避が上がる。攻撃を仕掛けると、隣の味方が援護攻撃する
const LINK_BONUS = 10, LINK_MAX = 2;

const STAT_KEYS = ['hp', 'str', 'mag', 'skl', 'spd', 'lck', 'def', 'res'];
const STAT_NAMES = { hp: 'HP', str: '力', mag: '魔力', skl: '技', spd: '速さ', lck: '幸運', def: '守備', res: '魔防' };
const MAX_LV = 20;

// ai: charge = 近くの相手へ向かう / range = 届く相手がいれば攻める / hold = その場から動かない
const UNIT_DEFS = [
    { id: 'rio', skill: 'rally', name: 'リオ', cls: 'lord', team: 'player', lv: 1, x: 4, y: 11, weapon: 'sword', lord: true,
      s: { hp: 20, str: 6, mag: 1, skl: 7, spd: 8, lck: 6, def: 5, res: 2 },
      g: { hp: 70, str: 45, mag: 10, skl: 50, spd: 55, lck: 50, def: 30, res: 25 } },
    { id: 'gard', skill: 'guard', name: 'ガルド', cls: 'knight', team: 'player', lv: 2, x: 3, y: 10, weapon: 'lance',
      s: { hp: 24, str: 8, mag: 0, skl: 4, spd: 2, lck: 2, def: 11, res: 0 },
      g: { hp: 80, str: 50, mag: 5, skl: 35, spd: 20, lck: 25, def: 55, res: 10 } },
    { id: 'sena', skill: 'charge', name: 'セナ', cls: 'cav', team: 'player', lv: 1, x: 6, y: 11, weapon: 'lance',
      s: { hp: 19, str: 6, mag: 0, skl: 5, spd: 7, lck: 4, def: 6, res: 1 },
      g: { hp: 65, str: 40, mag: 5, skl: 40, spd: 45, lck: 35, def: 30, res: 15 } },
    { id: 'mina', skill: 'aim', name: 'ミナ', cls: 'archer', team: 'player', lv: 1, x: 2, y: 11, weapon: 'bow',
      s: { hp: 16, str: 5, mag: 0, skl: 7, spd: 6, lck: 4, def: 3, res: 1 },
      g: { hp: 55, str: 40, mag: 5, skl: 55, spd: 45, lck: 40, def: 20, res: 20 } },
    { id: 'yuno', skill: 'circle', name: 'ユノ', cls: 'priest', team: 'player', lv: 1, x: 5, y: 10, weapon: 'staff',
      s: { hp: 15, str: 0, mag: 5, skl: 3, spd: 5, lck: 7, def: 1, res: 6 },
      g: { hp: 45, str: 5, mag: 50, skl: 30, spd: 40, lck: 55, def: 15, res: 45 } },

    { id: 'e1', name: '山賊', cls: 'bandit', team: 'enemy', lv: 2, x: 1, y: 6, weapon: 'axe', ai: 'charge',
      s: { hp: 20, str: 6, mag: 0, skl: 2, spd: 3, lck: 0, def: 3, res: 0 } },
    { id: 'e2', name: '槍兵', cls: 'soldier', team: 'enemy', lv: 3, x: 7, y: 7, weapon: 'lance', ai: 'charge',
      s: { hp: 21, str: 6, mag: 0, skl: 4, spd: 4, lck: 1, def: 5, res: 0 } },
    { id: 'e3', name: '狩人', cls: 'hunter', team: 'enemy', lv: 2, x: 8, y: 6, weapon: 'bow', ai: 'range',
      s: { hp: 17, str: 5, mag: 0, skl: 4, spd: 4, lck: 1, def: 2, res: 0 } },
    { id: 'e4', name: '山賊', cls: 'bandit', team: 'enemy', lv: 2, x: 6, y: 4, weapon: 'axe', ai: 'range',
      s: { hp: 20, str: 6, mag: 0, skl: 2, spd: 3, lck: 0, def: 3, res: 0 } },
    { id: 'e5', name: '山賊', cls: 'bandit', team: 'enemy', lv: 3, x: 3, y: 2, weapon: 'axe', ai: 'range',
      s: { hp: 22, str: 7, mag: 0, skl: 3, spd: 3, lck: 0, def: 4, res: 0 } },
    { id: 'e6', name: '狩人', cls: 'hunter', team: 'enemy', lv: 3, x: 7, y: 1, weapon: 'bow', ai: 'range',
      s: { hp: 18, str: 6, mag: 0, skl: 5, spd: 5, lck: 1, def: 2, res: 0 } },
    { id: 'e7', name: '山賊', cls: 'bandit', team: 'enemy', lv: 3, x: 1, y: 1, weapon: 'axe', ai: 'range',
      s: { hp: 22, str: 7, mag: 0, skl: 3, spd: 3, lck: 0, def: 4, res: 0 } },
    { id: 'boss', skill: 'backswing', name: 'ボルグ', cls: 'chief', team: 'enemy', lv: 6, x: 4, y: 0, weapon: 'steelAxe', ai: 'hold', boss: true,
      s: { hp: 28, str: 9, mag: 0, skl: 5, spd: 5, lck: 2, def: 5, res: 1 } },
];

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
};
