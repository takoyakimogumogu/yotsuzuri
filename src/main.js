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
  renderPinned,
  renderSearchResults,
  renderWordAnalysis,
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
  moraFilters: new Set(),
  posFilter: 'all',
  originFilter: 'all',
  sortOrder: 'score',
  resultKeyword: '',
  extDictEnabled: false,
  mobileFiltersOpen: false,
  memoSerif: true,
  memoText: '',
  pinned: [],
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
      pinned: state.pinned,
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
    if (Array.isArray(saved.pinned)) state.pinned = saved.pinned;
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
  ta.value = ta.value.slice(0, start) + word + ta.value.slice(end);
  const nextPos = start + word.length;
  ta.setSelectionRange(nextPos, nextPos);
  state.memoText = ta.value;
  saveState();
  renderMemoStats(state, dict);
  showToast(`メモに「${word}」を挿入しました`);
}

function runSearchNow() {
  if (!isDictReady) return;
  groupLimits.clear();
  const out = executeSearch(state, dict);
  lastSearchOut = out;

  renderWordAnalysis(out.info);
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

function togglePin(id) {
  const idx = state.pinned.findIndex(p => p.id === id);
  if (idx >= 0) {
    state.pinned.splice(idx, 1);
  } else {
    const entry = dict.getById(id);
    if (entry) {
      state.pinned.unshift({
        id: entry.id,
        surface: entry.surface,
        reading: entry.reading,
        moraCount: entry.moraCount,
        vowelStr: entry.vowelStr
      });
    }
  }
  saveState();
  renderPinned(state, dict);

  // 全再検索せず該当ボタンの見た目だけ即時更新（大量結果でも高速）
  const isPinned = state.pinned.some(p => p.id === id);
  document.querySelectorAll(`.act-pin[data-id="${CSS.escape(id)}"]`).forEach(btn => {
    btn.classList.toggle('is-pinned', isPinned);
    btn.setAttribute('aria-pressed', String(isPinned));
    btn.textContent = isPinned ? '控え済' : '控える';
  });
}

function bindEvents() {
  const wordInput = document.getElementById('wordInput');
  const vowelInput = document.getElementById('vowelInput');
  const keywordInput = document.getElementById('resultKeywordInput');

  wordInput.addEventListener('input', () => {
    state.wordQuery = wordInput.value;
    state.useManualVowel = false;
    scheduleSearch(60);
  });

  document.getElementById('clearWordBtn').addEventListener('click', () => {
    wordInput.value = '';
    state.wordQuery = '';
    state.useManualVowel = false;
    vowelInput.value = '';
    state.vowelPattern = '';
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

  document.getElementById('moraFilterGroup').addEventListener('click', e => {
    const btn = e.target.closest('button[data-mora]');
    if (!btn) return;
    const val = btn.dataset.mora;
    if (val === 'all') {
      state.moraFilters.clear();
    } else if (state.moraFilters.has(val)) {
      state.moraFilters.delete(val);
    } else {
      state.moraFilters.add(val);
    }
    syncControlStyles(state);
    runSearchNow();
  });

  document.getElementById('tankaPresetBtn').addEventListener('click', () => {
    const isAlready57 = state.moraFilters.size === 2 && state.moraFilters.has('5') && state.moraFilters.has('7');
    state.moraFilters.clear();
    if (!isAlready57) {
      state.moraFilters.add('5');
      state.moraFilters.add('7');
    }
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
        renderMemoStats(state, dict);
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

  // モバイル詳細絞り込みトグル
  const mobileFilterToggle = document.getElementById('mobileFilterToggle');
  if (mobileFilterToggle) {
    mobileFilterToggle.addEventListener('click', () => {
      state.mobileFiltersOpen = !state.mobileFiltersOpen;
      syncControlStyles(state);
    });
  }

  document.getElementById('resetFiltersBtn').addEventListener('click', () => {
    state.matchMode = 'end';
    state.optLongVowel = true;
    state.optSkipNQ = false;
    state.minMatch = '2';
    state.moraFilters.clear();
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

  // 音数クイックジャンプ
  document.getElementById('moraJumpBar').addEventListener('click', e => {
    const btn = e.target.closest('button[data-jump-mora]');
    if (!btn) return;
    const target = document.getElementById(`mora-group-${btn.dataset.jumpMora}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // 結果テーブル内の操作（単語タップで意味表示・挿入・控える・複写・検索・さらに表示）
  let activeMeaningEntry = null;
  let meaningReqSeq = 0;
  const meaningModal = document.getElementById('meaningModal');

  const closeMeaningModal = () => {
    meaningModal.classList.remove('is-open');
    activeMeaningEntry = null;
  };

  const openMeaningModal = async entry => {
    if (!entry) return;
    activeMeaningEntry = entry;
    const reqId = ++meaningReqSeq;
    const isPinned = state.pinned.some(p => p.id === entry.id);
    const extLinks = buildExternalDictLinks(entry.surface);

    renderMeaningModalHeader(entry, isPinned);
    renderMeaningModalLoading(extLinks);
    meaningModal.classList.add('is-open');
    document.getElementById('closeMeaningBtn').focus();

    const result = await lookupMeaning(entry.surface, entry.reading);
    if (reqId !== meaningReqSeq || !meaningModal.classList.contains('is-open')) return;
    renderMeaningModalResult(result, extLinks);
  };

  document.getElementById('closeMeaningBtn').addEventListener('click', closeMeaningModal);
  meaningModal.addEventListener('click', e => {
    if (e.target === meaningModal) closeMeaningModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && meaningModal.classList.contains('is-open')) closeMeaningModal();
  });

  document.getElementById('meaningInsertBtn').addEventListener('click', () => {
    if (!activeMeaningEntry) return;
    insertIntoMemo(activeMeaningEntry.surface);
  });

  document.getElementById('meaningPinBtn').addEventListener('click', () => {
    if (!activeMeaningEntry) return;
    togglePin(activeMeaningEntry.id);
    const isPinned = state.pinned.some(p => p.id === activeMeaningEntry.id);
    renderMeaningModalHeader(activeMeaningEntry, isPinned);
  });

  const meaningCopyBtn = document.getElementById('meaningCopyBtn');
  if (meaningCopyBtn) {
    meaningCopyBtn.addEventListener('click', () => {
      if (!activeMeaningEntry) return;
      copyText(activeMeaningEntry.surface);
    });
  }

  document.getElementById('meaningRequeryBtn').addEventListener('click', () => {
    if (!activeMeaningEntry) return;
    const surface = activeMeaningEntry.surface;
    closeMeaningModal();
    wordInput.value = surface;
    state.wordQuery = surface;
    state.useManualVowel = false;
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
      const defaultLimit = lastSearchOut.moraKeys.length === 1 ? 100 : 50;
      const prevLimit = groupLimits.get(mora) || defaultLimit;
      const nextLimit = prevLimit + 60;
      groupLimits.set(mora, nextLimit);
      appendMoreRowsForMora(mora, lastSearchOut, state, prevLimit, nextLimit);
      return;
    }

    const btn = e.target.closest('button.row-btn');
    if (!btn) return;
    if (btn.classList.contains('act-insert')) {
      insertIntoMemo(btn.dataset.surface);
    } else if (btn.classList.contains('act-pin')) {
      togglePin(btn.dataset.id);
    } else if (btn.classList.contains('act-copy')) {
      copyText(btn.dataset.surface);
    } else if (btn.classList.contains('act-requery')) {
      wordInput.value = btn.dataset.surface;
      state.wordQuery = btn.dataset.surface;
      state.useManualVowel = false;
      runSearchNow();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  // 控えた語
  document.getElementById('pinnedList').addEventListener('click', e => {
    const ins = e.target.closest('.pin-insert');
    if (ins) {
      insertIntoMemo(ins.dataset.surface);
      return;
    }
    const rem = e.target.closest('.pin-remove');
    if (rem) togglePin(rem.dataset.id);
  });

  document.getElementById('clearPinsBtn').addEventListener('click', () => {
    if (state.pinned.length === 0) return;
    const prevIds = state.pinned.map(p => p.id);
    state.pinned = [];
    saveState();
    renderPinned(state, dict);
    prevIds.forEach(id => {
      document.querySelectorAll(`.act-pin[data-id="${CSS.escape(id)}"]`).forEach(btn => {
        btn.classList.remove('is-pinned');
        btn.setAttribute('aria-pressed', 'false');
        btn.textContent = '控える';
      });
    });
    showToast('控えた語をすべて外しました');
  });

  // メモ
  const memoTa = document.getElementById('memoTextarea');
  memoTa.addEventListener('input', () => {
    state.memoText = memoTa.value;
    saveState();
    renderMemoStats(state, dict);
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
      renderMemoStats(state, dict);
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

  const openModal = () => {
    updateCustomModalStatus();
    modal.classList.add('is-open');
    importTa.focus();
  };
  const closeModal = () => {
    modal.classList.remove('is-open');
    importFileInput.value = '';
    importFileStatus.textContent = '';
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
    renderMemoStats(state, dict);
    runSearchNow();
    showToast(`${added.toLocaleString()}語を辞書に追加し、保存しました`);
  });

  if (clearCustomDictBtn) {
    clearCustomDictBtn.addEventListener('click', () => {
      if (confirm('追加した自作語彙をすべて消去しますか？')) {
        dict.clearCustom();
        updateCustomModalStatus();
        renderDictMeta(dict, false);
        renderMemoStats(state, dict);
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
  renderPinned(state, dict);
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
    renderMemoStats(state, dict);
    runSearchNow();
  } catch (err) {
    renderErrorState(err.message || '辞書の読み込みに失敗しました');
  }
}

init();
