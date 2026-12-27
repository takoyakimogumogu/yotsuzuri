// =========================================================================
// UI Rendering, Toast, Clipboard, and Memo Helpers
// =========================================================================

import { splitMorae } from './phonetics.js';
import { computeHitIndices } from './search.js';

export const POS_LABEL = { n: '名詞', v: '動詞', a: '形容', adv: '副詞' };
export const ORIGIN_LABEL = { w: '和語', k: '漢語', g: '外来' };

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

let toastTimer = null;
export function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2200);
}

function fallbackCopy(text, label) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast(label || `「${text}」をコピーしました`);
  } catch {
    showToast('コピーに失敗しました');
  }
  document.body.removeChild(ta);
}

export function copyText(text, label) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      showToast(label || `「${text}」をコピーしました`);
    }).catch(() => fallbackCopy(text, label));
  } else {
    fallbackCopy(text, label);
  }
}

export function renderDictMeta(dict, isLoadingExt = false) {
  const badges = [
    document.getElementById('dictCountBadge'),
    document.getElementById('mobileDictCountBadge')
  ].filter(Boolean);
  if (badges.length === 0) return;

  let text;
  if (isLoadingExt) {
    text = '拡張辞書を読み込み中…';
  } else {
    const stats = dict.getStats();
    const extNote = dict.extEnabled ? '（拡張含む）' : '';
    text = `蔵書 ${stats.total.toLocaleString()}語${extNote}`;
  }
  badges.forEach(el => { el.textContent = text; });
}

export function renderLoadingState(message = '書棚を開いています…') {
  const statusEl = document.getElementById('searchStatusBar');
  const tabEl = document.getElementById('moraTabBar');
  const container = document.getElementById('resultsContainer');
  if (statusEl) statusEl.textContent = message;
  if (tabEl) tabEl.innerHTML = '';
  if (container) {
    container.innerHTML = `
      <div class="empty-state" role="status">
        <p><strong>${escapeHtml(message)}</strong></p>
        <p>初回のみ数秒かかることがあります。読み込み後はすぐ検索できます。</p>
      </div>
    `;
  }
}

export function renderErrorState(message) {
  const statusEl = document.getElementById('searchStatusBar');
  const tabEl = document.getElementById('moraTabBar');
  const container = document.getElementById('resultsContainer');
  if (statusEl) statusEl.textContent = '辞書を読み込めませんでした';
  if (tabEl) tabEl.innerHTML = '';
  if (container) {
    container.innerHTML = `
      <div class="empty-state is-error" role="alert">
        <p><strong>${escapeHtml(message)}</strong></p>
        <p>ローカルのファイル直接開き（file://）では辞書ファイルが読み込めない場合があります。Webサーバー経由（GitHub Pages 等）で開いてください。</p>
      </div>
    `;
  }
}

function renderSearchStatusBar(info, count, state) {
  const statusEl = document.getElementById('searchStatusBar');
  if (!statusEl) return;

  const kwNote = state.resultKeyword.trim()
    ? ` <span class="status-sep">・</span><span>文字「${escapeHtml(state.resultKeyword.trim())}」</span>`
    : '';
  const countHtml = `<span class="status-sep">／</span><span class="status-count">${count.toLocaleString()}件</span>`;

  if (info.rawWord && (!info.queryPhon || info.queryPhon.moraCount === 0)) {
    statusEl.innerHTML = `<span class="analysis-error">未登録の漢字です。ひらがなで入力するか詳細設定から響き（母音）を指定してください。</span>`;
    return;
  }

  if (state.useManualVowel && info.activePatternStr) {
    statusEl.innerHTML = `
      <span>響き <span class="status-strong mono-inline">${escapeHtml(info.activePatternStr)}</span></span>${kwNote}${countHtml}
    `;
    return;
  }

  if (info.queryPhon && info.queryPhon.moraCount > 0) {
    statusEl.innerHTML = `
      <span><span class="status-strong">${escapeHtml(info.queryReading)}</span>（${info.queryPhon.moraCount}音・<span class="mono-inline">${info.queryPhon.vowels.join('-')}</span>）</span>${kwNote}${countHtml}
    `;
    return;
  }

  statusEl.innerHTML = `<span>蔵書一覧</span>${kwNote}${countHtml}`;
}

function renderResultRowHtml(resEntry, opts) {
  const { item } = resEntry;
  const hitIndices = computeHitIndices(resEntry, opts);

  // 母音列ハイライト
  const vowelHtml = Array.from(item.vowelStr).map((v, idx) =>
    hitIndices.has(idx) ? `<span class="vowel-hit">${v}</span>` : `<span>${v}</span>`
  ).join('');

  // 読みのモーラ単位ハイライト（どの音が韻を踏んでいるか直感的に見せる）
  const morae = splitMorae(item.reading);
  const readingHtml = morae.map((m, idx) =>
    hitIndices.has(idx)
      ? `<span class="reading-hit">${escapeHtml(m)}</span>`
      : escapeHtml(m)
  ).join('');

  const showReading = item.surface !== item.reading || hitIndices.size > 0;

  return `
    <tr class="result-row">
      <td class="word-cell">
        <button type="button" class="word-trigger" data-meaning-id="${escapeHtml(item.id)}" title="タップして意味を見る">
          <span class="word-surface">${escapeHtml(item.surface)}</span>
          ${showReading ? `<span class="word-reading">${readingHtml}</span>` : ''}
        </button>
      </td>
      <td class="vowel-cell" aria-label="響き ${escapeHtml(item.vowelStr)}">${vowelHtml}</td>
      <td class="meta-cell">${ORIGIN_LABEL[item.origin] || '和語'} / ${POS_LABEL[item.pos] || '他'}</td>
      <td class="action-cell">
        <div class="row-actions">
          <button type="button" class="row-btn act-insert" data-surface="${escapeHtml(item.surface)}" aria-label="「${escapeHtml(item.surface)}」をメモへ入れる">メモへ</button>
        </div>
      </td>
    </tr>
  `;
}

export function resolveActiveMora(searchOut, state) {
  const { groups, targetMora } = searchOut;
  if (state.selectedMora === 'all') return 'all';
  if (typeof state.selectedMora === 'number' && groups.has(state.selectedMora)) {
    return state.selectedMora;
  }
  if (targetMora && groups.has(targetMora)) {
    return targetMora;
  }
  return 'all';
}

export function renderSearchResults(searchOut, state, groupLimits) {
  const { info, results, groups, moraKeys, targetMora, opts } = searchOut;
  const tabEl = document.getElementById('moraTabBar');
  const container = document.getElementById('resultsContainer');

  renderSearchStatusBar(info, results.length, state);

  if (results.length === 0) {
    tabEl.innerHTML = '';
    const hint = state.resultKeyword.trim()
      ? '詳細設定の「結果内を絞る」を消去するか、一致する音数を「2音以上」に下げてみてください。'
      : '詳細設定から一致する音数を「2音以上」に下げるか、「ん・っ無視」「おう≒おお」「拡張辞書」を有効にして探してみてください。';
    container.innerHTML = `
      <div class="empty-state">
        <p><strong>この条件に重なる響きは、まだ書棚に見当たりません。</strong></p>
        <p>${hint}</p>
      </div>
    `;
    return;
  }

  const activeMora = resolveActiveMora(searchOut, state);

  // 音数切替タブ（すべて ＋ 各音数）
  const allTabHtml = `<button type="button" class="mora-tab tabular" data-mora-tab="all" aria-pressed="${activeMora === 'all' ? 'true' : 'false'}">すべて <span class="mora-tab-count">${results.length.toLocaleString()}</span></button>`;
  const moraTabsHtml = moraKeys.map(mora => {
    const count = groups.get(mora).length;
    const isActive = activeMora === mora;
    return `<button type="button" class="mora-tab tabular" data-mora-tab="${mora}" aria-pressed="${isActive ? 'true' : 'false'}">${mora}音 <span class="mora-tab-count">${count.toLocaleString()}</span></button>`;
  }).join('');
  tabEl.innerHTML = allTabHtml + moraTabsHtml;

  const visibleMoraKeys = activeMora === 'all' ? moraKeys : [activeMora];
  const defaultLimit = visibleMoraKeys.length === 1 ? 80 : 40;

  container.innerHTML = visibleMoraKeys.map(mora => {
    const list = groups.get(mora);
    const limit = groupLimits.get(mora) || defaultLimit;
    const visibleList = list.slice(0, limit);
    const remaining = list.length - visibleList.length;

    const isSameMora = targetMora === mora;
    const sameNote = isSameMora ? ' — 入力語と同じ音数' : '';

    const rowsHtml = visibleList.map(r => renderResultRowHtml(r, opts)).join('');
    const moreHtml = remaining > 0
      ? `<div class="load-more-row">
           <button type="button" class="btn btn-more" data-more-mora="${mora}">
             さらに${Math.min(60, remaining)}語を表示（残り ${remaining.toLocaleString()}語）
           </button>
         </div>`
      : '';

    return `
      <div class="mora-group" id="mora-group-${mora}" data-mora-group="${mora}">
        <h2 class="mora-group-heading tabular ${isSameMora ? 'is-same' : ''}">
          <span>${mora}音${sameNote}</span>
          <span class="mora-group-sub">${list.length.toLocaleString()}語</span>
        </h2>
        <div class="table-wrap">
          <table class="dict-table">
            <thead>
              <tr>
                <th scope="col">表記・読み</th>
                <th scope="col">響き</th>
                <th scope="col">語種 / 品詞</th>
                <th scope="col" class="col-right">操作</th>
              </tr>
            </thead>
            <tbody data-tbody-mora="${mora}">${rowsHtml}</tbody>
          </table>
        </div>
        ${moreHtml}
      </div>
    `;
  }).join('');
}

export function appendMoreRowsForMora(mora, searchOut, prevLimit, nextLimit) {
  const list = searchOut.groups.get(mora);
  if (!list) return;
  const tbody = document.querySelector(`tbody[data-tbody-mora="${mora}"]`);
  const groupEl = document.getElementById(`mora-group-${mora}`);
  if (!tbody || !groupEl) return;

  const slice = list.slice(prevLimit, nextLimit);
  const html = slice.map(r => renderResultRowHtml(r, searchOut.opts)).join('');
  tbody.insertAdjacentHTML('beforeend', html);

  const remaining = list.length - nextLimit;
  const moreRow = groupEl.querySelector('.load-more-row');
  if (moreRow) {
    if (remaining > 0) {
      const btn = moreRow.querySelector('.btn-more');
      if (btn) {
        btn.textContent = `さらに${Math.min(60, remaining)}語を表示（残り ${remaining.toLocaleString()}語）`;
      }
    } else {
      moreRow.remove();
    }
  }
}

export function renderMemoStats(dict) {
  const ta = document.getElementById('memoTextarea');
  if (!ta) return;
  const text = ta.value;
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const lineMorae = lines.map(l => dict.estimateLineMora(l).morae);
  const totalMora = lineMorae.reduce((a, b) => a + b, 0);
  const charCount = text.replace(/\s/g, '').length;

  const lineSummary = lineMorae.length > 0 ? `（各行：${lineMorae.join(' / ')}音）` : '';
  document.getElementById('memoLineStats').textContent = `合計 ${totalMora}音・${charCount}文字 ${lineSummary}`;
  document.getElementById('dockSummary').textContent = `${totalMora}音`;
}

export function countActiveDetailFilters(state) {
  let count = 0;
  if (state.useManualVowel && state.vowelPattern.trim()) count++;
  if (state.posFilter !== 'all') count++;
  if (state.originFilter !== 'all') count++;
  if (state.resultKeyword.trim()) count++;
  if (state.optSkipNQ) count++;
  if (!state.optLongVowel) count++;
  if (state.minMatch !== '2') count++;
  if (state.extDictEnabled) count++;
  return count;
}

export function syncControlStyles(state) {
  document.querySelectorAll('#matchModeGroup button').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === state.matchMode));
  });

  const clearWordBtn = document.getElementById('clearWordBtn');
  if (clearWordBtn) {
    clearWordBtn.hidden = !state.wordQuery;
  }

  const ta = document.getElementById('memoTextarea');
  const fontBtn = document.getElementById('fontToggleBtn');
  ta.classList.toggle('is-serif', state.memoSerif);
  fontBtn.textContent = state.memoSerif ? '明朝体' : 'ゴシック体';

  document.documentElement.classList.toggle('dark', state.darkMode);
  const themeBtn = document.getElementById('themeToggleBtn');
  const themeLabel = document.getElementById('themeToggleLabel');
  const nextThemeName = state.darkMode ? '昼の閲覧室' : '夜の書庫';
  if (themeLabel) themeLabel.textContent = nextThemeName;
  themeBtn.setAttribute('aria-label', `${nextThemeName}に切替`);
  themeBtn.setAttribute('aria-pressed', String(state.darkMode));

  const dock = document.getElementById('memoDock');
  const toggleBtn = document.getElementById('memoDockToggle');
  const toggleLabel = document.getElementById('dockToggleLabel');
  dock.classList.toggle('is-open', state.dockOpen);
  toggleBtn.setAttribute('aria-expanded', String(state.dockOpen));
  toggleLabel.textContent = state.dockOpen ? 'メモを閉じる ▼' : 'メモを開く ▲';

  const extToggle = document.getElementById('extDictToggle');
  if (extToggle) extToggle.checked = state.extDictEnabled;

  // 詳細設定パネル（母音パッド＋フィルタ群）の開閉状態と適用件数
  const collapsible = document.getElementById('collapsibleControls');
  const detailToggle = document.getElementById('detailFilterToggle');
  const detailLabel = document.getElementById('detailFilterLabel');
  const detailCaret = document.getElementById('detailFilterCaret');
  if (collapsible && detailToggle) {
    collapsible.classList.toggle('is-open', state.detailFiltersOpen);
    detailToggle.setAttribute('aria-expanded', String(state.detailFiltersOpen));
    const activeCount = countActiveDetailFilters(state);
    detailToggle.classList.toggle('has-active', activeCount > 0);
    if (detailLabel) {
      if (state.detailFiltersOpen) {
        detailLabel.textContent = activeCount > 0 ? `詳細設定を閉じる（${activeCount}件適用中）` : '詳細設定を閉じる';
      } else {
        detailLabel.textContent = activeCount > 0 ? `詳細設定（${activeCount}件適用中）` : '詳細設定（母音・品詞・並び順）';
      }
    }
    if (detailCaret) {
      detailCaret.textContent = state.detailFiltersOpen ? '▴' : '▾';
    }
  }
}

export function renderMeaningModalHeader(entry) {
  document.getElementById('meaningModalTitle').textContent = entry.surface;
  document.getElementById('meaningModalReading').textContent = entry.reading;
  document.getElementById('meaningModalMeta').textContent =
    `${entry.moraCount}音 ・ 響き ${entry.vowelStr} ・ ${ORIGIN_LABEL[entry.origin] || '和語'} / ${POS_LABEL[entry.pos] || '他'}`;
}

export function renderMeaningModalLoading(extLinks) {
  document.getElementById('meaningModalBody').innerHTML = `
    <p class="muted-note" role="status">意味を調べています…</p>
  `;
  renderMeaningExternalLinks(extLinks);
}

export function renderMeaningModalResult(result, extLinks) {
  const body = document.getElementById('meaningModalBody');
  if (result.definitions && result.definitions.length > 0) {
    const listHtml = result.definitions.map(def => `
      <li class="meaning-item">
        ${def.pos ? `<span class="meaning-pos">${escapeHtml(def.pos)}</span>` : ''}
        <span class="meaning-text">${escapeHtml(def.text)}</span>
      </li>
    `).join('');
    const sourceHtml = result.source
      ? `<p class="meaning-source">出典：<a href="${escapeHtml(result.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(result.source)}<span class="sr-only">（新しいタブを開きます）</span></a></p>`
      : '';
    body.innerHTML = `<ol class="meaning-list">${listHtml}</ol>${sourceHtml}`;
  } else if (result.networkError) {
    body.innerHTML = `
      <p class="muted-note">通信エラーのため意味を取得できませんでした。下の外部辞書リンクから確認できます。</p>
    `;
  } else {
    body.innerHTML = `
      <p class="muted-note">内蔵の辞書検索では解説が見つかりませんでした。下の外部辞書リンクから詳しく調べられます。</p>
    `;
  }
  renderMeaningExternalLinks(extLinks);
}

function renderMeaningExternalLinks(extLinks) {
  const el = document.getElementById('meaningExternalLinks');
  if (!el) return;
  el.innerHTML = extLinks.map(link =>
    `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">${escapeHtml(link.label)}で調べる <span aria-hidden="true">↗</span><span class="sr-only">（新しいタブを開きます）</span></a>`
  ).join('');
}

