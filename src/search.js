// =========================================================================
// Fast Rhyme Search & Grouping Engine
// =========================================================================

import {
  analyzeReading,
  matchPattern,
  normalizeVowelSeq,
  sanitizePattern,
  toHiragana
} from './phonetics.js';

export function resolveQuery(state, dict) {
  const rawWord = state.wordQuery.trim();
  let queryReading = '';
  let queryPhon = null;
  let resolvedFromDict = false;

  if (rawWord) {
    const exactEntry = dict.getBySurface(rawWord);
    if (exactEntry) {
      queryReading = exactEntry.reading;
      queryPhon = analyzeReading(queryReading);
      resolvedFromDict = true;
    } else {
      const est = dict.estimateLineMora(rawWord);
      if (est.reading) {
        queryReading = est.reading;
        queryPhon = analyzeReading(queryReading);
      }
    }
  }

  const activePatternStr = state.useManualVowel
    ? sanitizePattern(state.vowelPattern)
    : (queryPhon ? queryPhon.vowelStr : sanitizePattern(state.vowelPattern));

  return { rawWord, queryReading, queryPhon, resolvedFromDict, activePatternStr };
}

/**
 * 辞書全体に対して高速に韻検索・絞り込み・スコアリングを実行する。
 * 正規化済み母音列を高速比較し、ヒットしたエントリのみ元モーラ位置を計算する。
 */
export function executeSearch(state, dict) {
  const info = resolveQuery(state, dict);
  const opts = { longVowel: state.optLongVowel, skipNQ: state.optSkipNQ };
  const patNorm = normalizeVowelSeq(info.activePatternStr, opts).seq;
  const hasPattern = patNorm.length > 0;

  const hasMoraFilter = state.moraFilters.size > 0;
  const posFilter = state.posFilter;
  const originFilter = state.originFilter;
  const keywordRaw = (state.resultKeyword || '').trim();
  const keywordHira = keywordRaw ? toHiragana(keywordRaw) : '';
  const matchMode = state.matchMode;
  const minMatch = state.minMatch;

  const useFastNormL = opts.longVowel && !opts.skipNQ;
  const useRawVowel = !opts.longVowel && !opts.skipNQ;

  const qMoraCount = info.queryPhon ? info.queryPhon.moraCount : -1;
  const qFams = info.queryPhon && !state.useManualVowel ? info.queryPhon.families : null;
  const qFirstFam = qFams && qFams.length ? qFams[0] : '';
  const qLastFam = qFams && qFams.length ? qFams[qFams.length - 1] : '';

  const entries = dict.entries;
  const results = [];

  for (let i = 0; i < entries.length; i++) {
    const item = entries[i];

    if (hasMoraFilter) {
      const mKey = item.moraCount >= 8 ? '8+' : String(item.moraCount);
      if (!state.moraFilters.has(mKey)) continue;
    }
    if (posFilter !== 'all' && item.pos !== posFilter) continue;
    if (originFilter !== 'all' && item.origin !== originFilter) continue;
    if (keywordRaw) {
      if (!item.surface.includes(keywordRaw) && !item.reading.includes(keywordHira)) {
        continue;
      }
    }

    if (hasPattern) {
      let candSeq;
      if (useFastNormL) {
        candSeq = item.normL;
      } else if (useRawVowel) {
        candSeq = item.vowelStr;
      } else {
        candSeq = normalizeVowelSeq(item.vowelStr, opts).seq;
      }

      const m = matchPattern(patNorm, candSeq, matchMode, minMatch);
      if (!m) continue;

      let score = m.matchedLen * 100;
      if (qMoraCount > 0 && item.moraCount === qMoraCount) score += 35;
      if (m.matchedLen === item.moraCount) score += 20;
      if (qFams) {
        if (matchMode === 'end' && qLastFam && item.lastFamily === qLastFam) score += 12;
        else if (matchMode === 'start' && qFirstFam && item.firstFamily === qFirstFam) score += 12;
      }
      // 厳選語彙・カスタム語彙・高頻度語をわずかに優遇して自然な候補を上へ
      if (item.layer === 'custom') score += 8;
      else if (item.rank < 750) score += 6;
      else if (item.rank < 12000) score += 3;

      // 入力語そのものは少し後ろへ
      if (info.rawWord && (item.surface === info.rawWord || item.reading === info.queryReading)) {
        score -= 60;
      }

      results.push({
        item,
        score,
        matchedLen: m.matchedLen,
        matchStart: m.start,
        matchLen: m.length
      });
    } else {
      const baseScore = item.layer === 'custom' ? 20 : (item.rank < 750 ? 15 : 10);
      results.push({
        item,
        score: baseScore,
        matchedLen: 0,
        matchStart: 0,
        matchLen: 0
      });
    }
  }

  // 並び替え
  if (state.sortOrder === 'score') {
    results.sort((a, b) => b.score - a.score || a.item.rank - b.item.rank || a.item.reading.localeCompare(b.item.reading, 'ja'));
  } else if (state.sortOrder === 'mora') {
    results.sort((a, b) => a.item.moraCount - b.item.moraCount || b.score - a.score || a.item.rank - b.item.rank);
  } else {
    results.sort((a, b) => a.item.reading.localeCompare(b.item.reading, 'ja') || a.item.rank - b.item.rank);
  }

  // 音数ごとにグルーピング
  const groups = new Map();
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const m = r.item.moraCount;
    let list = groups.get(m);
    if (!list) {
      list = [];
      groups.set(m, list);
    }
    list.push(r);
  }

  const moraKeys = Array.from(groups.keys()).sort((a, b) => a - b);
  const targetMora = info.queryPhon ? info.queryPhon.moraCount : null;
  if (state.sortOrder === 'score' && targetMora && groups.has(targetMora)) {
    moraKeys.splice(moraKeys.indexOf(targetMora), 1);
    moraKeys.unshift(targetMora);
  }

  return { info, results, groups, moraKeys, targetMora, opts };
}

/**
 * 描画する行に対して、元モーラ位置のヒットインデックス集合を計算する。
 * （画面に表示される数十〜数百行分だけ計算するので極めて高速）
 */
export function computeHitIndices(resultEntry, opts) {
  const hitIndices = new Set();
  if (!resultEntry.matchLen) return hitIndices;
  const { origIndices } = normalizeVowelSeq(resultEntry.item.vowelStr, opts);
  const end = resultEntry.matchStart + resultEntry.matchLen;
  for (let k = resultEntry.matchStart; k < end; k++) {
    if (origIndices[k] !== undefined) hitIndices.add(origIndices[k]);
  }
  return hitIndices;
}
