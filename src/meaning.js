// =========================================================================
// On-demand Japanese Word Meaning Lookup (Wiktionary + Wikipedia fallback)
// =========================================================================

const meaningCache = new Map();

const WIKTIONARY_API = 'https://ja.wiktionary.org/w/api.php';
const WIKIPEDIA_SUMMARY_API = 'https://ja.wikipedia.org/api/rest_v1/page/summary/';

/**
 * Wiktionary 日本語版のプレーンテキスト抽出結果から、日本語セクションの語釈を整形する。
 */
function parseWiktionaryJapanese(extract) {
  if (!extract || typeof extract !== 'string') return [];

  const lines = extract.split(/\r?\n/).map(l => l.trim());
  const POS_HEADINGS = new Set([
    '名詞', '動詞', '形容詞', '形容動詞', '副詞', '連体詞', '接続詞', '感動詞',
    '代名詞', '数詞', '接頭辞', '接尾辞', '成句', '慣用句', 'ことわざ', '語義', '意義'
  ]);
  const STOP_HEADINGS = new Set([
    '発音', '翻訳', '関連語', '類義語', '対義語', '派生語', '複合語', '熟語',
    '語源', '由来', '活用', '表記', '参照', '参考文献', '脚注', '外部リンク', '異表記', '漢字'
  ]);

  let inJapaneseSection = false;
  let hasLangHeading = lines.some(l => l === '日本語');
  if (!hasLangHeading) inJapaneseSection = true;

  let currentPos = '';
  let inDefinitionArea = false;
  const items = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    // 他言語セクションに入ったら終了
    if (hasLangHeading) {
      if (line === '日本語') {
        inJapaneseSection = true;
        continue;
      }
      if (inJapaneseSection && /^(中国語|朝鮮語|韓国語|英語|フランス語|ドイツ語|ベトナム語|琉球語|古日本語|漢文|古典日本語)$/.test(line)) {
        break;
      }
      if (!inJapaneseSection) continue;
    }

    if (POS_HEADINGS.has(line)) {
      currentPos = line;
      inDefinitionArea = true;
      continue;
    }

    if (STOP_HEADINGS.has(line)) {
      inDefinitionArea = false;
      continue;
    }

    // 見出し語行や読みだけの行はスキップ
    if (!inDefinitionArea) continue;
    if (line.length < 4) continue;
    if (/^[ぁ-ゖァ-ヺー・\s（）()「」【】\[\]]+$/.test(line) && line.length < 20) continue;
    // 用例行っぽいものを軽く除外
    if (/^(例[:：]|―|—|「.*」$)/.test(line)) continue;

    const cleaned = line.replace(/^\d+[\.．\)]\s*/, '').trim();
    if (cleaned.length >= 4) {
      items.push({ pos: currentPos, text: cleaned });
      if (items.length >= 6) break;
    }
  }

  return items;
}

async function fetchWiktionary(term) {
  const url = `${WIKTIONARY_API}?action=query&titles=${encodeURIComponent(term)}&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1&format=json&origin=*`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  const pages = data?.query?.pages;
  if (!pages) return null;
  const page = Object.values(pages)[0];
  if (!page || page.missing !== undefined || !page.extract) return null;

  const definitions = parseWiktionaryJapanese(page.extract);
  if (definitions.length === 0) return null;

  return {
    source: 'Wiktionary（日本語版）',
    sourceUrl: `https://ja.wiktionary.org/wiki/${encodeURIComponent(page.title || term)}`,
    definitions
  };
}

async function fetchWikipediaSummary(term) {
  const url = `${WIKIPEDIA_SUMMARY_API}${encodeURIComponent(term)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || data.type === 'disambiguation' || !data.extract) return null;

  const text = String(data.extract).trim();
  if (!text) return null;

  return {
    source: 'Wikipedia（日本語版）',
    sourceUrl: data.content_urls?.desktop?.page || `https://ja.wikipedia.org/wiki/${encodeURIComponent(term)}`,
    definitions: [{ pos: '概要', text }]
  };
}

/**
 * 単語の意味を Wiktionary → Wikipedia の順に取得する（メモリキャッシュ付き）。
 */
export async function lookupMeaning(surface, reading) {
  const cacheKey = `${surface}|${reading}`;
  if (meaningCache.has(cacheKey)) {
    return meaningCache.get(cacheKey);
  }

  try {
    // 1. 表記で Wiktionary を検索
    let result = await fetchWiktionary(surface);

    // 2. 見つからず読みが表記と異なる場合は読みで Wiktionary を検索
    if (!result && reading && reading !== surface) {
      result = await fetchWiktionary(reading);
    }

    // 3. それでもなければ Wikipedia 日本語版の概要にフォールバック
    if (!result) {
      result = await fetchWikipediaSummary(surface);
    }

    const finalResult = result || {
      source: null,
      sourceUrl: null,
      definitions: []
    };
    meaningCache.set(cacheKey, finalResult);
    return finalResult;
  } catch {
    return {
      source: null,
      sourceUrl: null,
      definitions: [],
      networkError: true
    };
  }
}

export function buildExternalDictLinks(surface) {
  const q = encodeURIComponent(surface);
  return [
    { label: 'コトバンク', url: `https://kotobank.jp/word/${q}` },
    { label: 'Weblio辞書', url: `https://www.weblio.jp/content/${q}` },
    { label: 'Wiktionary', url: `https://ja.wiktionary.org/wiki/${q}` }
  ];
}
