// =========================================================================
// Main Application Controller
// =========================================================================

import { DictionaryStore } from './dictionary.js';
import { buildExternalDictLinks, lookupMeaning } from './meaning.js';
import { executeSearch } from './search.js';
import {
  appendMoreRowsForMora,
  copyText,
  renderDictMeta,
  renderErrorState,
  renderLoadingState,
  renderMeaningModalHeader,
  renderMeaningModalLoading,
  renderMeaningModalResult,
  renderMemoStats,
  renderSearchResults,
  resolveActiveMora,
  showToast,
  syncControlStyles
} from './ui.js';

const STORAGE_KEY = 'yotsuzuri_v1';

const dict = new DictionaryStore();

const state = {
  wordQuery: 'さくら',
  vowelPattern: '',
  useManualVowel: false,
  matchMode: 'end',
  optLongVowel: true,
  optSkipNQ: false,
  minMatch: '2',
  selectedMora: null, // null = 自動（入力語と同音数）, 'all' = すべて, number = 指定音数
  posFilter: 'all',
  originFilter: 'all',
  sortOrder: 'score',
  resultKeyword: '',
  extDictEnabled: false,
  detailFiltersOpen: false,
  memoSerif: true,
  memoText: '',
  dockOpen: false,
  darkMode: true
};

let lastSearchOut = null;
const groupLimits = new Map();
let searchTimer = null;
let isDictReady = false;

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      memoText: state.memoText,
      memoSerif: state.memoSerif,
      darkMode: state.darkMode,
      extDictEnabled: state.extDictEnabled
    }));
  } catch {
    // Ignore storage errors
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.memoText === 'string') state.memoText = saved.memoText;
    if (typeof saved.memoSerif === 'boolean') state.memoSerif = saved.memoSerif;
    if (typeof saved.darkMode === 'boolean') state.darkMode = saved.darkMode;
    if (typeof saved.extDictEnabled === 'boolean') state.extDictEnabled = saved.extDictEnabled;
  } catch {
    // Ignore parse errors
  }
}

function insertIntoMemo(word) {
  const ta = document.getElementById('memoTextarea');
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const before = ta.value.slice(0, start);
  const after = ta.value.slice(end);
  const needLeadingSpace = before.length > 0 && !/[\s　、。（(「『【\[]$/.test(before);
  const needTrailingSpace = after.length > 0 && !/^[\s　、。）)」』】\]]/.test(after);
  const inserted = `${needLeadingSpace ? ' ' : ''}${word}${needTrailingSpace ? ' ' : ''}`;
  ta.value = before + inserted + after;
  const nextPos = start + (needLeadingSpace ? 1 : 0) + word.length;
  ta.setSelectionRange(nextPos, nextPos);
  state.memoText = ta.value;
  saveState();
  renderMemoStats(dict);
  showToast(`「${word}」をメモへ入れました`);
}

function runSearchNow() {
  if (!isDictReady) return;
  groupLimits.clear();
  const out = executeSearch(state, dict);
  lastSearchOut = out;

  if (!state.useManualVowel) {
    document.getElementById('vowelInput').value = out.info.activePatternStr;
  }
  renderSearchResults(out, state, groupLimits);
}

function scheduleSearch(delayMs = 60) {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchTimer = null;
    runSearchNow();
  }, delayMs);
}

function bindEvents() {
  const wordInput = document.getElementById('wordInput');
  const vowelInput = document.getElementById('vowelInput');
  const keywordInput = document.getElementById('resultKeywordInput');

  wordInput.addEventListener('input', () => {
    state.wordQuery = wordInput.value;
    state.useManualVowel = false;
    state.selectedMora = null;
    syncControlStyles(state);
    scheduleSearch(60);
  });

  document.getElementById('clearWordBtn').addEventListener('click', () => {
    wordInput.value = '';
    state.wordQuery = '';
    state.useManualVowel = false;
    state.selectedMora = null;
    vowelInput.value = '';
    state.vowelPattern = '';
    syncControlStyles(state);
    runSearchNow();
    wordInput.focus();
  });

  vowelInput.addEventListener('input', () => {
    state.useManualVowel = true;
    state.vowelPattern = vowelInput.value;
    syncControlStyles(state);
    scheduleSearch(60);
  });

  document.getElementById('clearVowelBtn').addEventListener('click', () => {
    vowelInput.value = '';
    state.vowelPattern = '';
    state.useManualVowel = true;
    syncControlStyles(state);
    runSearchNow();
    vowelInput.focus();
  });

  if (keywordInput) {
    keywordInput.addEventListener('input', () => {
      state.resultKeyword = keywordInput.value;
      syncControlStyles(state);
      scheduleSearch(80);
    });
  }

  document.getElementById('vowelPad').addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    state.useManualVowel = true;
    if (btn.id === 'vpadBackBtn') {
      vowelInput.value = vowelInput.value.slice(0, -1);
    } else if (btn.dataset.v) {
      vowelInput.value += btn.dataset.v;
    }
    state.vowelPattern = vowelInput.value;
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('matchModeGroup').addEventListener('click', e => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    state.matchMode = btn.dataset.mode;
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('optLongVowel').addEventListener('change', e => {
    state.optLongVowel = e.target.checked;
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('optSkipNQ').addEventListener('change', e => {
    state.optSkipNQ = e.target.checked;
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('minMatchSelect').addEventListener('change', e => {
    state.minMatch = e.target.value;
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('posFilter').addEventListener('change', e => {
    state.posFilter = e.target.value;
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('originFilter').addEventListener('change', e => {
    state.originFilter = e.target.value;
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('sortOrder').addEventListener('change', e => {
    state.sortOrder = e.target.value;
    runSearchNow();
  });

  // 拡張辞書トグル
  const extToggle = document.getElementById('extDictToggle');
  if (extToggle) {
    extToggle.addEventListener('change', async e => {
      const wantExt = e.target.checked;
      extToggle.disabled = true;
      state.extDictEnabled = wantExt;
      saveState();
      syncControlStyles(state);

      if (wantExt && !dict.extLoaded) {
        renderDictMeta(dict, true);
        showToast('拡張辞書（+5万語）を読み込んでいます…');
      }
      try {
        await dict.setExtendedEnabled(wantExt);
        renderDictMeta(dict, false);
        renderMemoStats(dict);
        runSearchNow();
        showToast(wantExt
          ? `拡張辞書を有効にしました（計 ${dict.getStats().total.toLocaleString()}語）`
          : `標準辞書に戻しました（計 ${dict.getStats().total.toLocaleString()}語）`
        );
      } catch (err) {
        state.extDictEnabled = false;
        extToggle.checked = false;
        saveState();
        renderDictMeta(dict, false);
        showToast(err.message || '拡張辞書の読み込みに失敗しました');
      } finally {
        extToggle.disabled = false;
        syncControlStyles(state);
      }
    });
  }

  // 詳細設定パネルの開閉トグル
  const detailFilterToggle = document.getElementById('detailFilterToggle');
  if (detailFilterToggle) {
    detailFilterToggle.addEventListener('click', () => {
      state.detailFiltersOpen = !state.detailFiltersOpen;
      syncControlStyles(state);
    });
  }

  document.getElementById('resetFiltersBtn').addEventListener('click', () => {
    state.matchMode = 'end';
    state.optLongVowel = true;
    state.optSkipNQ = false;
    state.minMatch = '2';
    state.selectedMora = null;
    state.posFilter = 'all';
    state.originFilter = 'all';
    state.sortOrder = 'score';
    state.resultKeyword = '';

    document.getElementById('optLongVowel').checked = true;
    document.getElementById('optSkipNQ').checked = false;
    document.getElementById('minMatchSelect').value = '2';
    document.getElementById('posFilter').value = 'all';
    document.getElementById('originFilter').value = 'all';
    document.getElementById('sortOrder').value = 'score';
    if (keywordInput) keywordInput.value = '';

    syncControlStyles(state);
    runSearchNow();
    showToast('絞り込み条件を初期化しました');
  });

  // 音数タブ切替（選んだ音数だけを表示、下にスクロールしていれば先頭へ戻す）
  document.getElementById('moraTabBar').addEventListener('click', e => {
    const btn = e.target.closest('button[data-mora-tab]');
    if (!btn || !lastSearchOut) return;
    const val = btn.dataset.moraTab;
    state.selectedMora = val === 'all' ? 'all' : Number(val);
    groupLimits.clear();
    renderSearchResults(lastSearchOut, state, groupLimits);

    const resultsEl = document.getElementById('resultsContainer');
    const tabBar = document.getElementById('moraTabBar');
    if (resultsEl && tabBar) {
      const tabBottom = tabBar.getBoundingClientRect().bottom;
      const resultsTop = resultsEl.getBoundingClientRect().top;
      if (resultsTop < tabBottom - 4) {
        const targetY = window.scrollY + resultsTop - tabBottom - 4;
        window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
      }
    }
  });

  // 結果テーブル内の操作（単語タップで意味表示・メモへ・さらに表示）
  let activeMeaningEntry = null;
  let meaningReqSeq = 0;
  let lastMeaningOpener = null;
  const meaningModal = document.getElementById('meaningModal');

  const closeMeaningModal = (restoreFocus = true) => {
    meaningModal.classList.remove('is-open');
    activeMeaningEntry = null;
    if (restoreFocus && lastMeaningOpener && typeof lastMeaningOpener.focus === 'function') {
      lastMeaningOpener.focus();
    }
    lastMeaningOpener = null;
  };

  const openMeaningModal = async entry => {
    if (!entry) return;
    lastMeaningOpener = document.activeElement;
    activeMeaningEntry = entry;
    const reqId = ++meaningReqSeq;
    const extLinks = buildExternalDictLinks(entry.surface);

    renderMeaningModalHeader(entry);
    renderMeaningModalLoading(extLinks);
    meaningModal.classList.add('is-open');
    document.getElementById('closeMeaningBtn').focus();

    const result = await lookupMeaning(entry.surface, entry.reading);
    if (reqId !== meaningReqSeq || !meaningModal.classList.contains('is-open')) return;
    renderMeaningModalResult(result, extLinks);
  };

  document.getElementById('closeMeaningBtn').addEventListener('click', () => closeMeaningModal(true));
  meaningModal.addEventListener('click', e => {
    if (e.target === meaningModal) closeMeaningModal(true);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && meaningModal.classList.contains('is-open')) closeMeaningModal(true);
  });

  document.getElementById('meaningInsertBtn').addEventListener('click', () => {
    if (!activeMeaningEntry) return;
    insertIntoMemo(activeMeaningEntry.surface);
  });

  document.getElementById('meaningCopyBtn').addEventListener('click', () => {
    if (!activeMeaningEntry) return;
    copyText(activeMeaningEntry.surface);
  });

  document.getElementById('meaningRequeryBtn').addEventListener('click', () => {
    if (!activeMeaningEntry) return;
    const surface = activeMeaningEntry.surface;
    closeMeaningModal();
    wordInput.value = surface;
    state.wordQuery = surface;
    state.useManualVowel = false;
    state.selectedMora = null;
    runSearchNow();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('resultsContainer').addEventListener('click', e => {
    const wordTrigger = e.target.closest('button.word-trigger');
    if (wordTrigger) {
      const entry = dict.getById(wordTrigger.dataset.meaningId);
      openMeaningModal(entry);
      return;
    }

    const moreBtn = e.target.closest('button[data-more-mora]');
    if (moreBtn && lastSearchOut) {
      const mora = Number(moreBtn.dataset.moreMora);
      const activeMora = resolveActiveMora(lastSearchOut, state);
      const defaultLimit = activeMora === 'all' ? 40 : 80;
      const prevLimit = groupLimits.get(mora) || defaultLimit;
      const nextLimit = prevLimit + 60;
      groupLimits.set(mora, nextLimit);
      appendMoreRowsForMora(mora, lastSearchOut, prevLimit, nextLimit);
      return;
    }

    const insertBtn = e.target.closest('button.act-insert');
    if (insertBtn) {
      insertIntoMemo(insertBtn.dataset.surface);
    }
  });

  // メモ
  const memoTa = document.getElementById('memoTextarea');
  memoTa.addEventListener('input', () => {
    state.memoText = memoTa.value;
    saveState();
    renderMemoStats(dict);
  });

  document.getElementById('fontToggleBtn').addEventListener('click', () => {
    state.memoSerif = !state.memoSerif;
    saveState();
    syncControlStyles(state);
  });

  document.getElementById('searchSelectionBtn').addEventListener('click', () => {
    const sel = memoTa.value.substring(memoTa.selectionStart, memoTa.selectionEnd).trim();
    if (!sel) {
      showToast('メモ内のことばを範囲選択してから押してください');
      return;
    }
    wordInput.value = sel;
    state.wordQuery = sel;
    state.useManualVowel = false;
    state.selectedMora = null;
    runSearchNow();
    if (window.innerWidth < 768) {
      state.dockOpen = false;
      syncControlStyles(state);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const handleCopyMemo = () => {
    if (!memoTa.value.trim()) {
      showToast('メモが空です');
      return;
    }
    copyText(memoTa.value, 'メモをクリップボードにコピーしました');
  };
  document.getElementById('copyMemoBtn').addEventListener('click', handleCopyMemo);
  document.getElementById('dockQuickCopyBtn').addEventListener('click', handleCopyMemo);

  document.getElementById('clearMemoBtn').addEventListener('click', () => {
    if (!memoTa.value) return;
    if (confirm('メモの内容をすべて消去しますか？')) {
      memoTa.value = '';
      state.memoText = '';
      saveState();
      renderMemoStats(dict);
      showToast('メモを消去しました');
    }
  });

  document.getElementById('memoDockToggle').addEventListener('click', () => {
    state.dockOpen = !state.dockOpen;
    syncControlStyles(state);
  });

  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    state.darkMode = !state.darkMode;
    saveState();
    syncControlStyles(state);
  });

  // 辞書追加モーダル
  const modal = document.getElementById('importModal');
  const importTa = document.getElementById('importTextarea');
  const importFileInput = document.getElementById('importFileInput');
  const importFileStatus = document.getElementById('importFileStatus');
  const customDictStatus = document.getElementById('customDictStatus');
  const clearCustomDictBtn = document.getElementById('clearCustomDictBtn');

  const updateCustomModalStatus = () => {
    const customCount = dict.getStats().custom;
    if (customDictStatus) {
      customDictStatus.textContent = customCount > 0
        ? `現在、追加済みの自作語彙：${customCount.toLocaleString()}語（このブラウザに保存中）`
        : '追加済みの自作語彙はありません。';
    }
    if (clearCustomDictBtn) {
      clearCustomDictBtn.hidden = customCount === 0;
    }
  };

  let lastImportOpener = null;
  const openModal = () => {
    lastImportOpener = document.activeElement;
    updateCustomModalStatus();
    modal.classList.add('is-open');
    importTa.focus();
  };
  const closeModal = () => {
    modal.classList.remove('is-open');
    importFileInput.value = '';
    importFileStatus.textContent = '';
    if (lastImportOpener && typeof lastImportOpener.focus === 'function') {
      lastImportOpener.focus();
    }
    lastImportOpener = null;
  };

  document.getElementById('openImportBtn').addEventListener('click', openModal);
  document.getElementById('closeImportBtn').addEventListener('click', closeModal);
  document.getElementById('cancelImportBtn').addEventListener('click', closeModal);

  // モバイルヘッダーメニュー（蔵書数・辞書追加）
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const mobileHeaderMenu = document.getElementById('mobileHeaderMenu');
  const mobileOpenImportBtn = document.getElementById('mobileOpenImportBtn');
  const closeMobileMenu = () => {
    if (!mobileHeaderMenu || !mobileMenuBtn) return;
    mobileHeaderMenu.hidden = true;
    mobileMenuBtn.setAttribute('aria-expanded', 'false');
    mobileMenuBtn.setAttribute('aria-label', 'メニューを開く');
  };
  if (mobileMenuBtn && mobileHeaderMenu) {
    mobileMenuBtn.addEventListener('click', () => {
      const nextOpen = mobileHeaderMenu.hidden;
      mobileHeaderMenu.hidden = !nextOpen;
      mobileMenuBtn.setAttribute('aria-expanded', String(nextOpen));
      mobileMenuBtn.setAttribute('aria-label', nextOpen ? 'メニューを閉じる' : 'メニューを開く');
    });
    document.addEventListener('click', e => {
      if (!mobileHeaderMenu.hidden && !e.target.closest('.site-header')) {
        closeMobileMenu();
      }
    });
  }
  if (mobileOpenImportBtn) {
    mobileOpenImportBtn.addEventListener('click', () => {
      closeMobileMenu();
      openModal();
    });
  }

  modal.addEventListener('click', e => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modal.classList.contains('is-open')) closeModal();
  });

  importFileInput.addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importTa.value = String(reader.result || '');
      importFileStatus.textContent = `${file.name} を読み込みました`;
    };
    reader.readAsText(file, 'UTF-8');
  });

  document.getElementById('confirmImportBtn').addEventListener('click', () => {
    const raw = importTa.value.trim();
    if (!raw) {
      showToast('追加する語彙を入力するか、ファイルを選択してください');
      return;
    }
    const added = dict.addCustomTsv(raw);
    importTa.value = '';
    closeModal();
    renderDictMeta(dict, false);
    renderMemoStats(dict);
    runSearchNow();
    showToast(`${added.toLocaleString()}語を辞書に追加し、保存しました`);
  });

  if (clearCustomDictBtn) {
    clearCustomDictBtn.addEventListener('click', () => {
      if (confirm('追加した自作語彙をすべて消去しますか？')) {
        dict.clearCustom();
        updateCustomModalStatus();
        renderDictMeta(dict, false);
        renderMemoStats(dict);
        runSearchNow();
        showToast('自作語彙を消去しました');
      }
    });
  }
}

async function init() {
  loadState();
  document.getElementById('memoTextarea').value = state.memoText;
  syncControlStyles(state);
  renderMemoStats(dict);
  bindEvents();
  renderLoadingState('書棚を開いています…（標準辞書 約4万語）');

  try {
    await dict.loadCore();
    if (state.extDictEnabled) {
      renderDictMeta(dict, true);
      await dict.setExtendedEnabled(true);
    }
    isDictReady = true;
    renderDictMeta(dict, false);
    renderMemoStats(dict);
    runSearchNow();
  } catch (err) {
    renderErrorState(err.message || '辞書の読み込みに失敗しました');
  }
}

init();
