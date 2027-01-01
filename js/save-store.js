'use strict';
// セーブを消えにくくする: localStorage（主）と IndexedDB（副）に書き、予備を数世代残す
const SaveStore = (() => {
    const DB = 'sss', ST = 'kv';
    let key = 'save', backupMs = 5 * 60 * 1000, gens = 3;
    let dbp = null;

    function db() {
        if (!dbp) {
            dbp = new Promise((res, rej) => {
                if (!window.indexedDB) { rej(new Error('no indexedDB')); return; }
                const r = indexedDB.open(DB, 1);
                r.onupgradeneeded = () => r.result.createObjectStore(ST);
                r.onsuccess = () => res(r.result);
                r.onerror = () => rej(r.error);
            });
            dbp.catch(() => { });
        }
        return dbp;
    }
    function idb(mode, fn) {
        return db().then(d => new Promise((res, rej) => {
            const tx = d.transaction(ST, mode);
            const req = fn(tx.objectStore(ST));
            tx.oncomplete = () => res(req ? req.result : undefined);
            tx.onerror = () => rej(tx.error);
        }));
    }
    const idbGet = (k) => idb('readonly', s => s.get(k)).catch(() => null);
    const idbSet = (k, v) => idb('readwrite', s => s.put(v, k)).catch(() => { });
    const idbDel = (k) => idb('readwrite', s => s.delete(k)).catch(() => { });
    const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
    const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
    const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) { } };
    const bakKey = (i) => `${key}_bak${i}`;

    function init(o = {}) {
        if (o.key) key = o.key;
        if (o.backupMs) backupMs = o.backupMs;
        if (o.generations) gens = o.generations;
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { }); } catch (e) { }
    }

    // 書く。一定時間ごとに予備をずらして残す
    function write(raw) {
        const ok = lsSet(key, raw);
        idbSet(key, raw);
        const last = Number(lsGet(key + '_bak_at')) || 0;
        if (Date.now() - last >= backupMs) {
            for (let i = gens; i > 1; i--) {
                const v = lsGet(bakKey(i - 1));
                if (v !== null) { lsSet(bakKey(i), v); idbSet(bakKey(i), v); }
            }
            lsSet(bakKey(1), raw); idbSet(bakKey(1), raw);
            lsSet(key + '_bak_at', String(Date.now()));
        }
        return ok;
    }

    // 読む。主が読めればそれを使い、だめなときだけ副 → 予備の順に探す
    async function read(isValid) {
        const main = lsGet(key);
        if (main !== null) {
            if (isValid(main)) return { raw: main, from: 'main' };
            lsSet(key + '_corrupted', main);
            lsDel(key);
        }
        const cands = [await idbGet(key)];
        for (let i = 1; i <= gens; i++) cands.push(lsGet(bakKey(i)), await idbGet(bakKey(i)));
        for (const raw of cands) {
            if (typeof raw === 'string' && isValid(raw)) { lsSet(key, raw); idbSet(key, raw); return { raw, from: 'backup' }; }
        }
        return null;
    }

    // 版が上がる前のセーブを残す
    function keepPrev(raw) { lsSet(key + '_prev', raw); idbSet(key + '_prev', raw); }

    // 戦いが終わったときなど、続きの記録をなくす
    function clear() {
        const keys = [key, key + '_bak_at'];
        for (let i = 1; i <= gens; i++) keys.push(bakKey(i));
        keys.forEach(lsDel);
        return Promise.all(keys.map(idbDel));
    }

    // セーブコード: 接頭辞 + UTF-8 を Base64 にしたもの
    const PREFIX = 'SSS1:';
    function toCode(raw) {
        const bytes = new TextEncoder().encode(raw);
        let bin = '';
        bytes.forEach(b => { bin += String.fromCharCode(b); });
        return PREFIX + btoa(bin);
    }
    function fromCode(text) {
        const t = String(text || '').trim();
        if (t.startsWith('{')) return t;
        if (!t.startsWith(PREFIX)) return null;
        try {
            const bin = atob(t.slice(PREFIX.length).replace(/\s+/g, ''));
            return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
        } catch (e) { return null; }
    }

    return { init, write, read, keepPrev, clear, toCode, fromCode };
})();
