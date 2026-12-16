// =========================================================================
// Phonetics & Rhyme Matching Engine
// =========================================================================

export const KANA_VOWEL_MAP = {
  'あ':'a','か':'a','さ':'a','た':'a','な':'a','は':'a','ま':'a','や':'a','ら':'a','わ':'a',
  'が':'a','ざ':'a','だ':'a','ば':'a','ぱ':'a','ぁ':'a','ゃ':'a','ゎ':'a',
  'い':'i','き':'i','し':'i','ち':'i','に':'i','ひ':'i','み':'i','り':'i','ゐ':'i',
  'ぎ':'i','じ':'i','ぢ':'i','び':'i','ぴ':'i','ぃ':'i',
  'う':'u','く':'u','す':'u','つ':'u','ぬ':'u','ふ':'u','む':'u','ゆ':'u','る':'u',
  'ぐ':'u','ず':'u','づ':'u','ぶ':'u','ぷ':'u','ぅ':'u','ゅ':'u','ゔ':'u',
  'え':'e','け':'e','せ':'e','て':'e','ね':'e','へ':'e','め':'e','れ':'e','ゑ':'e',
  'げ':'e','ぜ':'e','で':'e','べ':'e','ぺ':'e','ぇ':'e',
  'お':'o','こ':'o','そ':'o','と':'o','の':'o','ほ':'o','も':'o','よ':'o','ろ':'o','を':'o',
  'ご':'o','ぞ':'o','ど':'o','ぼ':'o','ぽ':'o','ぉ':'o','ょ':'o',
  'ん':'N','っ':'Q'
};

export const SMALL_YOON = new Set(['ゃ','ゅ','ょ','ぁ','ぃ','ぅ','ぇ','ぉ','ゎ']);

export const KANA_CONS_FAMILY = {
  'あ':'V','い':'V','う':'V','え':'V','お':'V','ぁ':'V','ぃ':'V','ぅ':'V','ぇ':'V','ぉ':'V',
  'か':'K','き':'K','く':'K','け':'K','こ':'K','が':'K','ぎ':'K','ぐ':'K','げ':'K','ご':'K',
  'さ':'S','し':'S','す':'S','せ':'S','そ':'S','ざ':'S','じ':'S','ず':'S','ぜ':'S','ぞ':'S',
  'た':'T','ち':'T','つ':'T','て':'T','と':'T','だ':'T','ぢ':'T','づ':'T','で':'T','ど':'T',
  'ば':'P','び':'P','ぶ':'P','べ':'P','ぼ':'P','ぱ':'P','ぴ':'P','ぷ':'P','ぺ':'P','ぽ':'P','ゔ':'P',
  'は':'F','ひ':'F','ふ':'F','へ':'F','ほ':'F',
  'な':'N','に':'N','ぬ':'N','ね':'N','の':'N','ま':'N','み':'N','む':'N','め':'N','も':'N','ん':'N',
  'ら':'L','り':'L','る':'L','れ':'L','ろ':'L','や':'Y','ゆ':'Y','よ':'Y','わ':'Y','を':'V','っ':'Q'
};

export function toHiragana(str) {
  return str.replace(/[\u30A1-\u30F6]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function splitMorae(rawReading) {
  const hira = toHiragana(rawReading.trim());
  const morae = [];
  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    if (ch === 'ー') {
      morae.push('ー');
    } else if (KANA_VOWEL_MAP[ch]) {
      if (
        SMALL_YOON.has(ch) &&
        morae.length > 0 &&
        morae[morae.length - 1] !== 'ー' &&
        morae[morae.length - 1] !== 'ん' &&
        morae[morae.length - 1] !== 'っ'
      ) {
        morae[morae.length - 1] += ch;
      } else {
        morae.push(ch);
      }
    }
  }
  return morae;
}

export function analyzeReading(rawReading) {
  const morae = splitMorae(rawReading);
  const vowels = [];
  const families = [];
  for (let i = 0; i < morae.length; i++) {
    const m = morae[i];
    if (m === 'ー') {
      const prev = vowels.length > 0 ? vowels[vowels.length - 1] : 'a';
      vowels.push(prev === 'N' || prev === 'Q' ? 'a' : prev);
      families.push('V');
    } else {
      const lastCh = m[m.length - 1];
      const firstCh = m[0];
      vowels.push(KANA_VOWEL_MAP[lastCh] || 'a');
      families.push(KANA_CONS_FAMILY[firstCh] || 'V');
    }
  }
  return {
    morae,
    moraCount: morae.length,
    vowels,
    vowelStr: vowels.join(''),
    families
  };
}

/**
 * 母音列をオプションに応じて正規化する。
 * 文字列ベースで軽量に処理し、元モーラ位置へのマッピングも返す。
 */
export function normalizeVowelSeq(vowelStr, { longVowel, skipNQ }) {
  let seq = '';
  const origIndices = [];
  let prev = '';
  for (let i = 0; i < vowelStr.length; i++) {
    let v = vowelStr[i];
    if (skipNQ && (v === 'N' || v === 'Q')) continue;
    if (longVowel && seq.length > 0) {
      if (prev === 'o' && v === 'u') v = 'o';
      else if (prev === 'e' && v === 'i') v = 'e';
    }
    seq += v;
    origIndices.push(i);
    prev = v;
  }
  return { seq, origIndices };
}

export function sanitizePattern(str) {
  return str
    .replace(/[^aiueoAIUEOnNqQ*]/g, '')
    .replace(/[AIUEO]/g, c => c.toLowerCase())
    .replace(/n/g, 'N')
    .replace(/q/g, 'Q');
}

/**
 * パターン文字列 (patSeq) と候補母音文字列 (candSeq) を照合する。
 */
export function matchPattern(patSeq, candSeq, mode, minMatch) {
  const pLen = patSeq.length;
  const cLen = candSeq.length;
  if (pLen === 0 || cLen === 0) return null;

  if (mode === 'exact') {
    if (pLen !== cLen) return null;
    for (let i = 0; i < pLen; i++) {
      const p = patSeq[i];
      if (p !== '*' && p !== candSeq[i]) return null;
    }
    return { start: 0, length: cLen, matchedLen: cLen };
  }

  if (mode === 'contains') {
    if (pLen > cLen) return null;
    if (!patSeq.includes('*')) {
      const idx = candSeq.indexOf(patSeq);
      return idx >= 0 ? { start: idx, length: pLen, matchedLen: pLen } : null;
    }
    for (let i = 0; i <= cLen - pLen; i++) {
      let ok = true;
      for (let j = 0; j < pLen; j++) {
        const p = patSeq[j];
        if (p !== '*' && p !== candSeq[i + j]) {
          ok = false;
          break;
        }
      }
      if (ok) return { start: i, length: pLen, matchedLen: pLen };
    }
    return null;
  }

  if (mode === 'end') {
    const hasWild = patSeq.includes('*');
    if (hasWild || minMatch === 'all') {
      if (pLen > cLen) return null;
      for (let i = 0; i < pLen; i++) {
        const p = patSeq[pLen - 1 - i];
        if (p !== '*' && p !== candSeq[cLen - 1 - i]) return null;
      }
      return { start: cLen - pLen, length: pLen, matchedLen: pLen };
    }
    let matched = 0;
    const maxCheck = Math.min(pLen, cLen);
    while (matched < maxCheck && patSeq[pLen - 1 - matched] === candSeq[cLen - 1 - matched]) {
      matched++;
    }
    const req = Math.min(Number(minMatch), pLen);
    if (matched < req) return null;
    return { start: cLen - matched, length: matched, matchedLen: matched };
  }

  if (mode === 'start') {
    const hasWild = patSeq.includes('*');
    if (hasWild || minMatch === 'all') {
      if (pLen > cLen) return null;
      for (let i = 0; i < pLen; i++) {
        const p = patSeq[i];
        if (p !== '*' && p !== candSeq[i]) return null;
      }
      return { start: 0, length: pLen, matchedLen: pLen };
    }
    let matched = 0;
    const maxCheck = Math.min(pLen, cLen);
    while (matched < maxCheck && patSeq[matched] === candSeq[matched]) {
      matched++;
    }
    const req = Math.min(Number(minMatch), pLen);
    if (matched < req) return null;
    return { start: 0, length: matched, matchedLen: matched };
  }

  return null;
}
