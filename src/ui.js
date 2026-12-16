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
  const summaryEl = document.getElementById('resultSummary');
  const jumpEl = document.getElementById('moraJumpBar');
  const container = document.getElementById('resultsContainer');
  if (summaryEl) summaryEl.textContent = message;
  if (jumpEl) jumpEl.innerHTML = '';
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
  const summaryEl = document.getElementById('resultSummary');
  const jumpEl = document.getElementById('moraJumpBar');
  const container = document.getElementById('resultsContainer');
  if (summaryEl) summaryEl.textContent = '辞書を読み込めませんでした';
  if (jumpEl) jumpEl.innerHTML = '';
  if (container) {
    container.innerHTML = `
      <div class="empty-state is-error" role="alert">
        <p><strong>${escapeHtml(message)}</strong></p>
        <p>ローカルのファイル直接開き（file://）では辞書ファイルが読み込めない場合があります。Webサーバー経由（GitHub Pages 等）で開いてください。</p>
      </div>
    `;
  }
}

export function renderWordAnalysis(info) {
  const bar = document.getElementById('wordAnalysisBar');
  if (!bar) return;
  if (!info.rawWord) {
    bar.innerHTML = '';
    return;
  }
  if (!info.queryPhon || info.queryPhon.moraCount === 0) {
    bar.innerHTML = `<span class="analysis-error">未登録の漢字です。ひらがなで入力するか響き（母音）を指定してください。</span>`;
    return;
  }
  bar.innerHTML = `
    <span>読み: <span class="analysis-strong">${escapeHtml(info.queryReading)}</span></span>
    <span class="tabular">音数: <span class="analysis-strong">${info.queryPhon.moraCount}音</span></span>
    <span>響き: <span class="analysis-strong mono-inline">${info.queryPhon.vowels.join('-')}</span></span>
  `;
}

function renderResultRowHtml(resEntry, opts, pinnedIds) {
  const { item } = resEntry;
  const isPinned = pinnedIds.has(item.id);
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
          <button type="button" class="row-btn act-insert" data-surface="${escapeHtml(item.surface)}">挿入</button>
          <button type="button" class="row-btn act-pin ${isPinned ? 'is-pinned' : ''}" data-id="${escapeHtml(item.id)}" aria-pressed="${isPinned ? 'true' : 'false'}">${isPinned ? '控え済' : '控える'}</button>
          <button type="button" class="row-btn act-copy" data-surface="${escapeHtml(item.surface)}">複写</button>
          <button type="button" class="row-btn act-requery" data-surface="${escapeHtml(item.surface)}">検索</button>
        </div>
      </td>
    </tr>
  `;
}

export function renderSearchResults(searchOut, state, groupLimits) {
  const { info, results, groups, moraKeys, targetMora, opts } = searchOut;
  const summaryEl = document.getElementById('resultSummary');
  const jumpEl = document.getElementById('moraJumpBar');
  const container = document.getElementById('resultsContainer');

  const patDisplay = info.activePatternStr ? `響き「${info.activePatternStr}」の候補` : '蔵書一覧';
  const kwNote = state.resultKeyword.trim() ? `（文字「${state.resultKeyword.trim()}」で絞込）` : '';
  summaryEl.textContent = `${patDisplay}${kwNote}：${results.length.toLocaleString()}件`;

  if (results.length === 0) {
    jumpEl.innerHTML = '';
    const hint = state.resultKeyword.trim()
      ? '結果内の文字絞り込みを消去するか、一致する音数を「2音以上」に下げてみてください。'
      : '一致する音数を「2音以上」に下げるか、「ん・っ無視」「おう≒おお」「拡張辞書」を有効にして探してみてください。';
    container.innerHTML = `
      <div class="empty-state">
        <p><strong>この条件に重なる響きは、まだ書棚に見当たりません。</strong></p>
        <p>${hint}</p>
      </div>
    `;
    return;
  }

  // 音数クイックジャンプ（2グループ以上ある場合のみ表示）
  if (moraKeys.length >= 2) {
    jumpEl.innerHTML = moraKeys.map(mora => {
      const count = groups.get(mora).length;
      const isSame = targetMora === mora;
      return `<button type="button" class="jump-link tabular ${isSame ? 'is-same' : ''}" data-jump-mora="${mora}">${mora}音 <span class="jump-count">${count.toLocaleString()}</span></button>`;
    }).join('');
  } else {
    jumpEl.innerHTML = '';
  }

  const pinnedIds = new Set(state.pinned.map(p => p.id));
  const defaultLimit = moraKeys.length === 1 ? 100 : 50;

  container.innerHTML = moraKeys.map(mora => {
    const list = groups.get(mora);
    const limit = groupLimits.get(mora) || defaultLimit;
    const visibleList = list.slice(0, limit);
    const remaining = list.length - visibleList.length;

    const isSameMora = targetMora === mora;
    const tankaNote = (mora === 5 || mora === 7) ? '・五七音' : '';
    const sameNote = isSameMora ? ' — 入力語と同じ音数' : '';

    const rowsHtml = visibleList.map(r => renderResultRowHtml(r, opts, pinnedIds)).join('');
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
          <span class="mora-group-sub">${list.length.toLocaleString()}語${tankaNote}</span>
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

export function appendMoreRowsForMora(mora, searchOut, state, prevLimit, nextLimit) {
  const list = searchOut.groups.get(mora);
  if (!list) return;
  const tbody = document.querySelector(`tbody[data-tbody-mora="${mora}"]`);
  const groupEl = document.getElementById(`mora-group-${mora}`);
  if (!tbody || !groupEl) return;

  const pinnedIds = new Set(state.pinned.map(p => p.id));
  const slice = list.slice(prevLimit, nextLimit);
  const html = slice.map(r => renderResultRowHtml(r, searchOut.opts, pinnedIds)).join('');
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

export function renderMemoStats(state, dict) {
  const ta = document.getElementById('memoTextarea');
  if (!ta) return;
  const text = ta.value;
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const lineMorae = lines.map(l => dict.estimateLineMora(l).morae);
  const totalMora = lineMorae.reduce((a, b) => a + b, 0);
  const charCount = text.replace(/\s/g, '').length;

  const lineSummary = lineMorae.length > 0 ? `（各行：${lineMorae.join(' / ')}音）` : '';
  document.getElementById('memoLineStats').textContent = `合計 ${totalMora}音・${charCount}文字 ${lineSummary}`;
  document.getElementById('dockSummary').textContent = `${totalMora}音 / 控え ${state.pinned.length}件`;
}

export function renderPinned(state, dict) {
  const el = document.getElementById('pinnedList');
  document.getElementById('pinCountLabel').textContent = `(${state.pinned.length}件)`;

  if (state.pinned.length === 0) {
    el.innerHTML = `<span class="muted-note">気になる響きを、ここに控えておけます。</span>`;
  } else {
    el.innerHTML = state.pinned.map(p => `
      <span class="pin-item">
        <button type="button" class="pin-insert tabular" data-surface="${escapeHtml(p.surface)}">${escapeHtml(p.surface)} (${p.moraCount}音)</button>
        <button type="button" class="pin-remove" data-id="${escapeHtml(p.id)}" aria-label="${escapeHtml(p.surface)}の保存を外す">×</button>
      </span>
    `).join('');
  }
  renderMemoStats(state, dict);
}

export function countActiveDetailFilters(state) {
  let count = 0;
  if (state.useManualVowel && state.vowelPattern.trim()) count++;
  if (state.moraFilters.size > 0) count++;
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

  document.querySelectorAll('.mora-chip').forEach(btn => {
    const val = btn.dataset.mora;
    const active = val === 'all' ? state.moraFilters.size === 0 : state.moraFilters.has(val);
    btn.setAttribute('aria-pressed', String(active));
  });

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

  // モバイル詳細条件（母音パッド＋フィルタ群）の開閉状態と適用件数
  const collapsible = document.getElementById('collapsibleControls');
  const filterToggleBtn = document.getElementById('mobileFilterToggle');
  if (collapsible && filterToggleBtn) {
    collapsible.classList.toggle('is-open', state.mobileFiltersOpen);
    filterToggleBtn.setAttribute('aria-expanded', String(state.mobileFiltersOpen));
    const activeCount = countActiveDetailFilters(state);
    filterToggleBtn.classList.toggle('has-active', activeCount > 0);
    if (state.mobileFiltersOpen) {
      filterToggleBtn.textContent = '閉じる';
    } else {
      filterToggleBtn.textContent = activeCount > 0 ? `条件(${activeCount})` : '条件';
    }
  }
}

export function renderMeaningModalHeader(entry, isPinned) {
  document.getElementById('meaningModalTitle').textContent = entry.surface;
  document.getElementById('meaningModalReading').textContent = entry.reading;
  document.getElementById('meaningModalMeta').textContent =
    `${entry.moraCount}音 ・ 響き ${entry.vowelStr} ・ ${ORIGIN_LABEL[entry.origin] || '和語'} / ${POS_LABEL[entry.pos] || '他'}`;

  const pinBtn = document.getElementById('meaningPinBtn');
  if (pinBtn) {
    pinBtn.textContent = isPinned ? '控え済' : '控える';
    pinBtn.classList.toggle('is-pinned', isPinned);
    pinBtn.setAttribute('aria-pressed', String(isPinned));
  }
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
      ? `<p class="meaning-source">出典：<a href="${escapeHtml(result.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(result.source)}</a></p>`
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
    `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-compact">${escapeHtml(link.label)}で調べる ↗</a>`
  ).join('');
}

