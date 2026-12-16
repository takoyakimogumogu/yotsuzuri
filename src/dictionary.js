// =========================================================================
// Dictionary Store (Core + Extended + Custom, with IndexedDB cache)
// =========================================================================

import { analyzeReading, KANA_VOWEL_MAP, normalizeVowelSeq, toHiragana } from './phonetics.js';

const IDB_NAME = 'yotsuzuri_dict_cache';
const IDB_STORE = 'tsv_files';
const IDB_VERSION = 1;
const DICT_CACHE_VERSION = '2026-12-v2-freq';
const CUSTOM_DICT_KEY = 'yotsuzuri_custom_dict_v1';

// IndexedDB helper (gracefully falls back to fetch if unavailable)
function openCacheDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getCachedTsv(key) {
  try {
    const db = await openCacheDB();
    return await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function setCachedTsv(key, value) {
  try {
    const db = await openCacheDB();
    await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cache write errors (private browsing, quota, etc.)
  }
}

async function fetchTsvWithCache(url, cacheKey) {
  const fullKey = `${DICT_CACHE_VERSION}:${cacheKey}`;
  const cached = await getCachedTsv(fullKey);
  if (typeof cached === 'string' && cached.length > 0) {
    return cached;
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`辞書の読み込みに失敗しました (${res.status})`);
  }
  const text = await res.text();
  setCachedTsv(fullKey, text);
  return text;
}

/**
 * 辞書エントリを1件生成する。
 * メモリ節約と高速検索のため、正規化母音列はオンデマンドキャッシュしつつ
 * 基本の4パターンを軽量に保持する。
 */
function createEntry(surface, reading, pos, origin, layer, rank, freq = 0) {
  const phon = analyzeReading(reading);
  if (phon.moraCount === 0) return null;

  // 最も利用頻度の高い既定設定（longVowel=true, skipNQ=false）のみ事前計算
  const normL = normalizeVowelSeq(phon.vowelStr, { longVowel: true, skipNQ: false }).seq;

  return {
    id: `${surface}_${reading}`,
    surface,
    reading,
    pos,
    origin,
    layer, // 'core' | 'ext' | 'custom'
    rank,  // 登録順
    freq,  // 日常頻出度 (0-99, wordfreq Zipf * 10)
    moraCount: phon.moraCount,
    vowelStr: phon.vowelStr,
    normL,
    firstFamily: phon.families[0] || 'V',
    lastFamily: phon.families[phon.families.length - 1] || 'V'
  };
}

export class DictionaryStore {
  constructor() {
    this.coreEntries = [];
    this.extEntries = [];
    this.customEntries = [];
    this.extLoaded = false;
    this.extEnabled = false;

    this.entries = [];
    this.surfaceMap = new Map();
    this.idMap = new Map();
    this.maxSurfaceLen = 10;
    this.seenKeys = new Set();
  }

  parseTsv(rawText, layer, startRank = 0, existingSeen = null) {
    const seen = existingSeen || new Set();
    const out = [];
    const lines = rawText.split(/\r?\n/);
    let rank = startRank;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.charCodeAt(0) === 35) continue; // '#'

      let parts;
      if (line.includes('\t')) parts = line.split('\t');
      else if (line.includes('|')) parts = line.split('|');
      else parts = line.split(',');

      const surface = (parts[0] || '').trim();
      const reading = toHiragana((parts[1] || parts[0] || '').trim());
      if (!surface || !reading) continue;

      const key = `${surface}|${reading}`;
      if (seen.has(key)) continue;

      const pos = (parts[2] || 'n').trim() || 'n';
      const origin = (parts[3] || (/[ァ-ヶー]/.test(surface) ? 'g' : 'w')).trim() || 'w';
      const parsedFreq = parts[4] !== undefined && parts[4].trim() !== ''
        ? Number(parts[4].trim())
        : (layer === 'custom' ? 45 : 20);
      const freq = Number.isFinite(parsedFreq) ? Math.max(0, Math.min(99, parsedFreq)) : 20;

      const entry = createEntry(surface, reading, pos, origin, layer, rank++, freq);
      if (!entry) continue;

      seen.add(key);
      out.push(entry);
    }
    return out;
  }

  rebuildIndex() {
    const merged = [];
    const sMap = new Map();
    const iMap = new Map();
    let maxLen = 1;

    // カスタム辞書 → 標準辞書 → （有効なら）拡張辞書の順で統合
    const sources = [this.customEntries, this.coreEntries];
    if (this.extEnabled && this.extEntries.length > 0) {
      sources.push(this.extEntries);
    }

    const seen = new Set();
    for (const list of sources) {
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const key = `${entry.surface}|${entry.reading}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(entry);
        if (!sMap.has(entry.surface)) sMap.set(entry.surface, entry);
        iMap.set(entry.id, entry);
        if (entry.surface.length > maxLen) maxLen = entry.surface.length;
      }
    }

    this.entries = merged;
    this.surfaceMap = sMap;
    this.idMap = iMap;
    this.maxSurfaceLen = Math.min(maxLen, 16);
    this.seenKeys = seen;
  }

  async loadCore() {
    const text = await fetchTsvWithCache('./data/dict-core.tsv', 'dict-core');
    this.coreEntries = this.parseTsv(text, 'core', 0);
    this.loadSavedCustom();
    this.rebuildIndex();
    return this.entries.length;
  }

  async setExtendedEnabled(enabled) {
    const next = Boolean(enabled);
    if (next && !this.extLoaded) {
      const text = await fetchTsvWithCache('./data/dict-ext.tsv', 'dict-ext');
      this.extEntries = this.parseTsv(text, 'ext', 100000);
      this.extLoaded = true;
    }
    this.extEnabled = next;
    this.rebuildIndex();
    return this.entries.length;
  }

  loadSavedCustom() {
    try {
      const saved = localStorage.getItem(CUSTOM_DICT_KEY);
      if (!saved) {
        this.customEntries = [];
        return;
      }
      this.customEntries = this.parseTsv(saved, 'custom', -10000);
    } catch {
      this.customEntries = [];
    }
  }

  saveCustom() {
    try {
      const lines = this.customEntries.map(
        e => `${e.surface}\t${e.reading}\t${e.pos}\t${e.origin}`
      );
      if (lines.length === 0) {
        localStorage.removeItem(CUSTOM_DICT_KEY);
      } else {
        localStorage.setItem(CUSTOM_DICT_KEY, lines.join('\n'));
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  addCustomTsv(rawText) {
    const existingKeys = new Set(this.entries.map(e => `${e.surface}|${e.reading}`));
    const added = this.parseTsv(rawText, 'custom', -10000 + this.customEntries.length, existingKeys);
    if (added.length > 0) {
      this.customEntries = [...added, ...this.customEntries];
      this.saveCustom();
      this.rebuildIndex();
    }
    return added.length;
  }

  clearCustom() {
    this.customEntries = [];
    this.saveCustom();
    this.rebuildIndex();
  }

  getById(id) {
    return this.idMap.get(id) || null;
  }

  getBySurface(surface) {
    return this.surfaceMap.get(surface) || null;
  }

  getStats() {
    return {
      total: this.entries.length,
      core: this.coreEntries.length,
      ext: this.extEnabled ? this.extEntries.length : 0,
      custom: this.customEntries.length
    };
  }

  /**
   * 1行のテキストから音数と読みを高速に推定する（O(文字数 × 最大語長)）。
   */
  estimateLineMora(line) {
    const cleaned = line.replace(/[\s　、。,.！？!?「」『』（）()・―—…\-]/g, '');
    if (!cleaned) return { morae: 0, unknownKanji: 0, reading: '' };

    let i = 0;
    let reading = '';
    let unknownKanji = 0;
    const len = cleaned.length;
    const maxLen = this.maxSurfaceLen;
    const sMap = this.surfaceMap;

    while (i < len) {
      const ch = cleaned[i];
      const hiraCh = toHiragana(ch);
      if (KANA_VOWEL_MAP[hiraCh] || ch === 'ー') {
        reading += hiraCh;
        i++;
        continue;
      }

      // 最長一致で辞書表記を検索（O(maxLen)）
      let matched = false;
      const limit = Math.min(maxLen, len - i);
      for (let subLen = limit; subLen >= 1; subLen--) {
        const sub = cleaned.slice(i, i + subLen);
        const entry = sMap.get(sub);
        if (entry) {
          reading += entry.reading;
          i += subLen;
          matched = true;
          break;
        }
      }

      if (!matched) {
        if (/[\u4E00-\u9FFF々]/.test(ch)) unknownKanji++;
        i++;
      }
    }

    const phon = analyzeReading(reading);
    return { morae: phon.moraCount, unknownKanji, reading };
  }
}
