import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot, doc, updateDoc, deleteDoc,
  query, orderBy, serverTimestamp, writeBatch, getDoc, setDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { firebaseConfig } from "/firebase-config.js";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
const STORAGE_KEY = "takato-flashcards-v1";
const DRILL_STORAGE_KEY = "takato-flashcards-drill-v1";
const DEFAULT_DECK_ID = "default";
const MAX_UNDO_HISTORY = 20;
const BTN_ICONS = {
  check: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  cancel: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
};
const AI_FLASHCARD_PROMPT = `以下の【メモ書き】の内容を、暗記用の単語カードデータに変換して出力してください。

# 出力形式（厳守）
- 1カード1行の TSV（タブ区切り）形式で、そのままコピーできるコードブロック（\`\`\`tsv）で出力してください。
- 各行は「表のテキスト[TAB]裏のテキスト」の2列構成にしてください。
- ヘッダー行（front / back など）、連番、箇条書き記号、余計な解説は出力しないでください。
- カードの表または裏の内部に改行やタブを含める場合は、そのセル全体をダブルクォート（"..."）で囲み、文中のダブルクォートは "" にエスケープしてください。

# ハイライトのルール（最重要）
- 強調・暗記したい核心語句は、半角イコール2つで挟んで ==語句== の形式でハイライトしてください。
- Markdownの太字（**語句**）やHTMLタグ、全角の ＝＝ は使わず、必ず ==語句== のみに統一してください。
- ハイライトは入れ子（==a ==b== c==）や空欄（====）にしないでください。
- どこをハイライトするかの基準：
  - 文全体や長いフレーズを丸ごと囲まないでください。
  - 表：問題文の中で特に着目すべき条件・キーワード（1箇所まで、不要なら付けない）。
  - 裏：解答の核心となる単語、数値、結論、混同しやすいポイントだけをピンポイントでハイライト（1カードあたり1〜3箇所）。

# カード作成の方針
- 1カードにつき1つの知識（1問1答）になるよう、必要に応じてメモを分割・整理してください。
- 裏面は簡潔にまとめ、補足や具体例・覚え方を入れる場合はセル内改行を使って見やすく整理してください。

【メモ書き】
（ここにメモを貼り付け）`;

let cards = [];
let allCards = [];
let decks = [];
let currentDeckId = DEFAULT_DECK_ID;
let currentView = "decks";
let studyOrder = [];
let currentUser = null;
let unsubscribeCards = null;
let currentIndex = 0;
let showingBack = false;
let mode = "cards";
let studyDirection = "front";
let studyOrderMode = "normal";
let lastViewedCardId = null;
let pointerStartX = 0;
let pointerStartY = 0;
let pointerStartTime = 0;
let cardActivePointerId = null;
let pointerTracking = false;
let isDraggingCard = false;
let isCardBusy = false;
let flipTimer = null;
let dragCardId = null;
let undoStack = [];
let undoTimer = null;
let isRunningUndo = false;
let editingDeckId = null;
let confirmDeleteDeckId = null;
let listSearchQuery = "";
let listFilterType = "all";
let listShowHistory = true;
let isListSelectMode = false;
let selectedCardIds = new Set();
let bulkDeleteConfirming = false;
let deckSearchQuery = "";
let studyUnlearnedOnly = false;
let clozeMode = false;
let pendingFileImport = null;

// Drill (暗記モード) State
let drillState = {
  view: "start", // "start" | "play" | "set-result" | "complete"
  deckId: DEFAULT_DECK_ID,
  direction: "front",
  setSize: 10,
  pool: [],
  currentSet: [],
  roundCards: [],
  roundIndex: 0,
  roundNumber: 1,
  roundUnlearned: [],
  carryOverCards: [],
  completedCardIds: [],
  lastCarriedOverName: null,
  isReviewInterleaved: false,
  sessionStats: {
    totalAnswered: 0,
    firstTrySuccesses: 0,
    totalSuccesses: 0,
    totalFails: 0,
  },
  showingBack: false,
};

let drillPointerStartX = 0;
let drillPointerStartY = 0;
let drillPointerStartTime = 0;
let drillActivePointerId = null;
let drillPointerTracking = false;
let drillIsDragging = false;
let drillIsBusy = false;
let drillFlipTimer = null;

const els = {
  loginScreen: document.getElementById("login-screen"),
  mainContent: document.getElementById("main-content"),
  authArea: document.getElementById("auth-area"),
  loginBtn: document.getElementById("login-btn"),
  logoutBtn: document.getElementById("logout-btn"),
  userAvatar: document.getElementById("user-avatar"),
  userName: document.getElementById("user-name"),
  deckListPanel: document.getElementById("deck-list-panel"),
  studyPanel: document.getElementById("study-panel"),
  deckGlobalSearchInput: document.getElementById("deck-global-search-input"),
  deckGlobalSearchCount: document.getElementById("deck-global-search-count"),
  globalSearchResults: document.getElementById("global-search-results"),
  deckList: document.getElementById("deck-list"),
  backToDecksBtn: document.getElementById("back-to-decks-btn"),
  deckTitleRow: document.getElementById("deck-title-row"),
  deckTitle: document.getElementById("deck-title"),
  studyDeckRenameBtn: document.getElementById("study-deck-rename-btn"),
  studyDeckRenameCancelBtn: document.getElementById("study-deck-rename-cancel-btn"),
  deckForm: document.getElementById("deck-form"),
  deckNameInput: document.getElementById("deck-name-input"),
  deckRenameForm: document.getElementById("deck-rename-form"),
  deckRenameInput: document.getElementById("deck-rename-input"),
  deleteDeckFooterBtn: document.getElementById("delete-deck-footer-btn"),
  cardCount: document.getElementById("card-count"),
  knownCount: document.getElementById("known-count"),
  knownRate: document.getElementById("known-rate"),
  knownRateBar: document.getElementById("known-rate-bar"),
  directionSelect: document.getElementById("direction-select"),
  studyOrderSelect: document.getElementById("study-order-select"),
  studyUnlearnedCheckbox: document.getElementById("study-unlearned-checkbox"),
  clozeModeCheckbox: document.getElementById("cloze-mode-checkbox"),
  progressText: document.getElementById("progress-text"),
  prevCard: document.getElementById("prev-card"),
  nextCard: document.getElementById("next-card"),
  flashcard: document.getElementById("flashcard"),
  swipeHintLeft: document.getElementById("swipe-hint-left"),
  swipeHintRight: document.getElementById("swipe-hint-right"),
  cardKnownTag: document.getElementById("card-known-tag"),
  cardQuickEditBtn: document.getElementById("card-quick-edit-btn"),
  cardSide: document.getElementById("card-side"),
  cardMain: document.getElementById("card-main"),
  cardSub: document.getElementById("card-sub"),
  cardUndoBtn: document.getElementById("card-undo-btn"),
  cardEditBtn: document.getElementById("card-edit-btn"),
  shuffleBtn: document.getElementById("shuffle-btn"),
  resetKnownBtn: document.getElementById("reset-known-btn"),
  cardEditModal: document.getElementById("card-edit-modal"),
  cardEditCloseBtn: document.getElementById("card-edit-close-btn"),
  cardEditCancelBtn: document.getElementById("card-edit-cancel-btn"),
  cardEditForm: document.getElementById("card-edit-form"),
  editModalFront: document.getElementById("edit-modal-front"),
  editModalBack: document.getElementById("edit-modal-back"),
  cardEditDeleteBtn: document.getElementById("card-edit-delete-btn"),
  cardEditSaveBtn: document.getElementById("card-edit-save-btn"),
  addForm: document.getElementById("add-form"),
  frontInput: document.getElementById("front-input"),
  backInput: document.getElementById("back-input"),
  bulkInput: document.getElementById("bulk-input"),
  bulkAddBtn: document.getElementById("bulk-add-btn"),
  bulkPreview: document.getElementById("bulk-preview"),
  bulkPreviewCount: document.getElementById("bulk-preview-count"),
  termCustomInput: document.getElementById("term-custom-input"),
  cardCustomInput: document.getElementById("card-custom-input"),
  duplicateSkipCheckbox: document.getElementById("duplicate-skip-checkbox"),
  listSearchInput: document.getElementById("list-search-input"),
  listFilterSelect: document.getElementById("list-filter-select"),
  listShowHistoryCheckbox: document.getElementById("list-show-history-checkbox"),
  listFilterCount: document.getElementById("list-filter-count"),
  listSelectToggleBtn: document.getElementById("list-select-toggle-btn"),
  bulkSelectionBar: document.getElementById("bulk-selection-bar"),
  bulkSelectAllBtn: document.getElementById("bulk-select-all-btn"),
  bulkClearAllBtn: document.getElementById("bulk-clear-all-btn"),
  bulkSelectedCount: document.getElementById("bulk-selected-count"),
  bulkTargetDeckSelect: document.getElementById("bulk-target-deck-select"),
  bulkMoveBtn: document.getElementById("bulk-move-btn"),
  bulkCopyBtn: document.getElementById("bulk-copy-btn"),
  bulkDeleteBtn: document.getElementById("bulk-delete-btn"),
  cardList: document.getElementById("card-list"),
  editAddBtn: document.getElementById("edit-add-btn"),
  editAddPanel: document.getElementById("edit-add-panel"),
  duplicateWarning: document.getElementById("duplicate-warning"),
  exportBtn: document.getElementById("export-btn"),
  exportScope: document.getElementById("export-scope"),
  importFile: document.getElementById("import-file"),
  fileImportPreviewBox: document.getElementById("file-import-preview-box"),
  fileImportFilename: document.getElementById("file-import-filename"),
  fileImportSummary: document.getElementById("file-import-summary"),
  fileImportPreviewList: document.getElementById("file-import-preview-list"),
  fileImportCancelBtn: document.getElementById("file-import-cancel-btn"),
  fileImportConfirmBtn: document.getElementById("file-import-confirm-btn"),
  syncStatus: document.getElementById("sync-status"),
  globalUndoBtn: document.getElementById("global-undo-btn"),
  globalUndoHint: document.getElementById("global-undo-hint"),
  undoToast: document.getElementById("undo-toast"),
  undoMessage: document.getElementById("undo-message"),
  undoBtn: document.getElementById("undo-btn"),
  selectionHighlightPopover: document.getElementById("selection-highlight-popover"),
  popoverHighlightBtn: document.getElementById("popover-highlight-btn"),

  // AI Prompt Elements
  deckAiPromptCopyBtn: document.getElementById("deck-ai-prompt-copy-btn"),
  deckAiPromptDetailBtn: document.getElementById("deck-ai-prompt-detail-btn"),
  bulkAiPromptCopyBtn: document.getElementById("bulk-ai-prompt-copy-btn"),
  bulkAiPromptDetailBtn: document.getElementById("bulk-ai-prompt-detail-btn"),
  aiPromptModal: document.getElementById("ai-prompt-modal"),
  aiPromptCloseBtn: document.getElementById("ai-prompt-close-btn"),
  aiPromptCancelBtn: document.getElementById("ai-prompt-cancel-btn"),
  aiPromptResetBtn: document.getElementById("ai-prompt-reset-btn"),
  aiPromptCopyBtn: document.getElementById("ai-prompt-copy-btn"),
  aiPromptTextarea: document.getElementById("ai-prompt-textarea"),
  aiPromptFeedbackMsg: document.getElementById("ai-prompt-feedback-msg"),

  // Combine Decks Elements
  openCombineBtn: document.getElementById("open-combine-btn"),
  combineStudyBtn: document.getElementById("combine-study-btn"),
  combineModal: document.getElementById("combine-modal"),
  combineCloseBtn: document.getElementById("combine-close-btn"),
  combineCancelBtn: document.getElementById("combine-cancel-btn"),
  combineForm: document.getElementById("combine-form"),
  combineDeckList: document.getElementById("combine-deck-list"),
  combineSelectionSummary: document.getElementById("combine-selection-summary"),
  combineNameInput: document.getElementById("combine-name-input"),
  combineSelectAllBtn: document.getElementById("combine-select-all-btn"),
  combineClearAllBtn: document.getElementById("combine-clear-all-btn"),
  combineSkipDuplicates: document.getElementById("combine-skip-duplicates"),
  combineKeepOriginals: document.getElementById("combine-keep-originals"),
  combineInheritProgress: document.getElementById("combine-inherit-progress"),
  combineSubmitBtn: document.getElementById("combine-submit-btn"),

  // Export / Share Elements
  openDeckExportBtn: document.getElementById("open-deck-export-btn"),
  exportModal: document.getElementById("export-modal"),
  exportCloseBtn: document.getElementById("export-close-btn"),
  exportModalDesc: document.getElementById("export-modal-desc"),
  exportDeckScope: document.getElementById("export-deck-scope"),
  exportDeckScopeFixed: document.getElementById("export-deck-scope-fixed"),
  exportFormatSelect: document.getElementById("export-format-select"),
  exportMultiDeckBox: document.getElementById("export-multi-deck-box"),
  exportMultiDeckList: document.getElementById("export-multi-deck-list"),
  exportMultiAllBtn: document.getElementById("export-multi-all-btn"),
  exportMultiClearBtn: document.getElementById("export-multi-clear-btn"),
  exportIncludeHighlight: document.getElementById("export-include-highlight"),
  exportUnlearnedOnly: document.getElementById("export-unlearned-only"),
  exportDedupeLabel: document.getElementById("export-dedupe-label"),
  exportDedupe: document.getElementById("export-dedupe"),
  exportPreviewCount: document.getElementById("export-preview-count"),
  exportPreviewFormatTip: document.getElementById("export-preview-format-tip"),
  exportPreviewTextarea: document.getElementById("export-preview-textarea"),
  exportFeedbackMsg: document.getElementById("export-feedback-msg"),
  exportShareBtn: document.getElementById("export-share-btn"),
  exportCopyBtn: document.getElementById("export-copy-btn"),
  exportDownloadBtn: document.getElementById("export-download-btn"),

  // Drill Mode Elements
  drillStartView: document.getElementById("drill-start-view"),
  drillPlayView: document.getElementById("drill-play-view"),
  drillSetResultView: document.getElementById("drill-set-result-view"),
  drillCompleteView: document.getElementById("drill-complete-view"),
  drillDeckRate: document.getElementById("drill-deck-rate"),
  drillDeckCount: document.getElementById("drill-deck-count"),
  drillCatMastered: document.getElementById("drill-cat-mastered"),
  drillCatLearning: document.getElementById("drill-cat-learning"),
  drillCatWeak: document.getElementById("drill-cat-weak"),
  drillCatUnseen: document.getElementById("drill-cat-unseen"),
  drillDirectionSelect: document.getElementById("drill-direction-select"),
  drillSetSizeSelect: document.getElementById("drill-set-size-select"),
  drillScopeSelect: document.getElementById("drill-scope-select"),
  drillClozeCheckbox: document.getElementById("drill-cloze-checkbox"),
  drillResumeBox: document.getElementById("drill-resume-box"),
  drillResumeText: document.getElementById("drill-resume-text"),
  drillResumeBtn: document.getElementById("drill-resume-btn"),
  drillRestartBtn: document.getElementById("drill-restart-btn"),
  drillStartBtn: document.getElementById("drill-start-btn"),
  drillFocusList: document.getElementById("drill-focus-list"),
  drillSetBadge: document.getElementById("drill-set-badge"),
  drillRoundBadge: document.getElementById("drill-round-badge"),
  drillProgressText: document.getElementById("drill-progress-text"),
  drillDeckProgressText: document.getElementById("drill-deck-progress-text"),
  drillProgressFill: document.getElementById("drill-progress-fill"),
  drillFlashcard: document.getElementById("drill-flashcard"),
  drillSwipeHintLeft: document.getElementById("drill-swipe-hint-left"),
  drillSwipeHintRight: document.getElementById("drill-swipe-hint-right"),
  drillCardSide: document.getElementById("drill-card-side"),
  drillCardRateTag: document.getElementById("drill-card-rate-tag"),
  drillCardQuickEditBtn: document.getElementById("drill-card-quick-edit-btn"),
  drillCardMain: document.getElementById("drill-card-main"),
  drillCardSub: document.getElementById("drill-card-sub"),
  drillFailBtn: document.getElementById("drill-fail-btn"),
  drillFlipBtn: document.getElementById("drill-flip-btn"),
  drillPassBtn: document.getElementById("drill-pass-btn"),
  drillUndoBtn: document.getElementById("drill-undo-btn"),
  drillEditBtn: document.getElementById("drill-edit-btn"),
  drillPauseBtn: document.getElementById("drill-pause-btn"),
  drillSetResultDesc: document.getElementById("drill-set-result-desc"),
  drillCarryOverAlert: document.getElementById("drill-carry-over-alert"),
  drillCarryOverMsg: document.getElementById("drill-carry-over-msg"),
  drillSetLearnedCount: document.getElementById("drill-set-learned-count"),
  drillSetOverallProgress: document.getElementById("drill-set-overall-progress"),
  drillSetRemainingCount: document.getElementById("drill-set-remaining-count"),
  drillNextSetBtn: document.getElementById("drill-next-set-btn"),
  drillSavePauseBtn: document.getElementById("drill-save-pause-btn"),
  drillCompleteTotal: document.getElementById("drill-complete-total"),
  drillCompleteFirstRate: document.getElementById("drill-complete-first-rate"),
  drillCompleteWeakBox: document.getElementById("drill-complete-weak-box"),
  drillCompleteWeakList: document.getElementById("drill-complete-weak-list"),
  drillRestartAllBtn: document.getElementById("drill-restart-all-btn"),
  drillBackDecksBtn: document.getElementById("drill-back-decks-btn"),
};

// Event Listeners
els.loginBtn?.addEventListener("click", () => {
  signInWithPopup(auth, provider).catch((err) => {
    if (err.code !== "auth/popup-closed-by-user") showToast("ログインに失敗しました", "error");
  });
});
els.logoutBtn?.addEventListener("click", () => signOut(auth));
els.backToDecksBtn?.addEventListener("click", showDeckList);
els.deckGlobalSearchInput?.addEventListener("input", () => {
  deckSearchQuery = els.deckGlobalSearchInput.value;
  renderDeckList();
});
els.deckForm?.addEventListener("submit", createDeck);
els.deckRenameForm?.addEventListener("submit", renameDeck);
els.studyDeckRenameBtn?.addEventListener("click", openStudyDeckRename);
els.studyDeckRenameCancelBtn?.addEventListener("click", closeStudyDeckRename);
els.deckRenameInput?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeStudyDeckRename();
  }
});
els.deleteDeckFooterBtn?.addEventListener("click", deleteCurrentDeck);

document.querySelectorAll(".mode-tab").forEach((tab) => {
  tab.addEventListener("click", () => setMode(tab.dataset.mode));
});

// Regular Flashcard Events
els.flashcard?.addEventListener("click", (event) => {
  if (!cards.length) return;
  const clozeTarget = event.target.closest(".card-highlight.is-cloze");
  if (clozeTarget) {
    event.stopPropagation();
    clozeTarget.classList.toggle("is-revealed");
    return;
  }
  if (event.target.closest("#card-quick-edit-btn") || event.target.closest("#selection-highlight-popover")) return;
  if (!isSmartphone() && window.getSelection() && window.getSelection().toString().trim().length > 0) return;
  if (els.flashcard.dataset.dragged === "true") {
    els.flashcard.dataset.dragged = "false";
    return;
  }
  flipCard();
});
els.flashcard?.addEventListener("keydown", (event) => {
  if (event.target.closest("#card-quick-edit-btn")) return;
  const clozeTarget = event.target.closest(".card-highlight.is-cloze");
  if (clozeTarget && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    event.stopPropagation();
    clozeTarget.classList.toggle("is-revealed");
    return;
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (cards.length) flipCard();
  }
});
els.flashcard?.addEventListener("pointerdown", startFlick);
els.flashcard?.addEventListener("pointermove", moveFlick);
els.flashcard?.addEventListener("pointerup", endFlick);
els.flashcard?.addEventListener("pointercancel", cancelFlick);

els.prevCard?.addEventListener("click", () => moveCard(-1, "right"));
els.nextCard?.addEventListener("click", () => moveCard(1, "left"));
els.directionSelect?.addEventListener("change", () => {
  studyDirection = els.directionSelect.value;
  showingBack = false;
  renderCard();
});
els.studyOrderSelect?.addEventListener("change", () => {
  studyOrderMode = els.studyOrderSelect.value;
  studyOrder = [];
  currentIndex = 0;
  showingBack = false;
  render();
});
els.studyUnlearnedCheckbox?.addEventListener("change", () => {
  studyUnlearnedOnly = els.studyUnlearnedCheckbox.checked;
  currentIndex = 0;
  showingBack = false;
  render();
});
els.clozeModeCheckbox?.addEventListener("change", () => {
  setClozeMode(els.clozeModeCheckbox.checked);
});
els.drillClozeCheckbox?.addEventListener("change", () => {
  setClozeMode(els.drillClozeCheckbox.checked);
});
els.shuffleBtn?.addEventListener("click", shuffleCards);
els.resetKnownBtn?.addEventListener("click", resetKnown);
els.cardUndoBtn?.addEventListener("click", undoCardSwipe);
els.cardEditBtn?.addEventListener("click", openCardEditModal);
els.cardQuickEditBtn?.addEventListener("pointerdown", (event) => event.stopPropagation());
els.cardQuickEditBtn?.addEventListener("pointerup", (event) => event.stopPropagation());
els.cardQuickEditBtn?.addEventListener("click", (event) => {
  event.stopPropagation();
  openCardEditModal();
});
els.cardEditCloseBtn?.addEventListener("click", closeCardEditModal);
els.cardEditCancelBtn?.addEventListener("click", closeCardEditModal);
els.cardEditForm?.addEventListener("submit", saveCardEdit);
document.getElementById("card-edit-delete-group")?.addEventListener("click", (event) => {
  const btn = event.target.closest("button");
  if (!btn) return;
  if (btn.id === "card-edit-delete-btn") {
    const group = document.getElementById("card-edit-delete-group");
    if (group) {
      group.innerHTML = `
        <button type="button" class="danger-btn" id="card-edit-confirm-delete-btn">${BTN_ICONS.trash}<span>本当に削除</span></button>
        <button type="button" class="secondary-btn" id="card-edit-cancel-delete-btn">${BTN_ICONS.cancel}<span>中止</span></button>
      `;
    }
    return;
  }
  if (btn.id === "card-edit-cancel-delete-btn") {
    resetModalDeleteButton();
    return;
  }
  if (btn.id === "card-edit-confirm-delete-btn") {
    btn.disabled = true;
    deleteCardFromModal();
    return;
  }
});
[els.editModalFront, els.editModalBack].forEach((textarea) => {
  textarea?.addEventListener("input", () => autoResizeTextarea(textarea));
  textarea?.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      els.cardEditForm.requestSubmit();
    }
  });
});
els.addForm?.addEventListener("submit", addCard);
[els.frontInput, els.backInput].forEach((textarea) => {
  textarea?.addEventListener("input", () => autoResizeTextarea(textarea));
  textarea?.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      els.addForm.requestSubmit();
    }
  });
});
els.bulkAddBtn?.addEventListener("click", addBulkCards);
els.bulkInput?.addEventListener("input", renderImportPreview);
els.termCustomInput?.addEventListener("input", renderImportPreview);
els.cardCustomInput?.addEventListener("input", renderImportPreview);
els.duplicateSkipCheckbox?.addEventListener("change", () => {
  renderImportPreview();
  renderFileImportPreview();
});
els.termCustomInput?.addEventListener("focus", () => selectCustomSeparator("term-separator"));
els.cardCustomInput?.addEventListener("focus", () => selectCustomSeparator("card-separator"));
document.querySelectorAll("input[name='term-separator'], input[name='card-separator']").forEach((input) => {
  input.addEventListener("change", renderImportPreview);
});
els.editAddBtn?.addEventListener("click", toggleEditAddPanel);
els.listSelectToggleBtn?.addEventListener("click", toggleListSelectMode);
els.bulkSelectAllBtn?.addEventListener("click", () => setAllListSelection(true));
els.bulkClearAllBtn?.addEventListener("click", () => setAllListSelection(false));
els.bulkMoveBtn?.addEventListener("click", bulkMoveSelectedCards);
els.bulkCopyBtn?.addEventListener("click", bulkCopySelectedCards);
els.bulkDeleteBtn?.addEventListener("click", bulkDeleteSelectedCards);
els.fileImportCancelBtn?.addEventListener("click", clearFileImportPreview);
els.fileImportConfirmBtn?.addEventListener("click", confirmFileImport);
els.listSearchInput?.addEventListener("input", () => {
  listSearchQuery = els.listSearchInput.value;
  renderList();
});
els.listFilterSelect?.addEventListener("change", () => {
  listFilterType = els.listFilterSelect.value;
  renderList();
});
els.listShowHistoryCheckbox?.addEventListener("change", () => {
  listShowHistory = els.listShowHistoryCheckbox.checked;
  renderList();
});
els.exportBtn?.addEventListener("click", () => openExportModal("current", true));
els.openDeckExportBtn?.addEventListener("click", () => openExportModal("all", false));
els.openCombineBtn?.addEventListener("click", () => openCombineModal());
els.combineStudyBtn?.addEventListener("click", () => openCombineModal(currentDeckId));
els.deckAiPromptCopyBtn?.addEventListener("click", () => copyAiPrompt(AI_FLASHCARD_PROMPT, false));
els.deckAiPromptDetailBtn?.addEventListener("click", openAiPromptModal);
els.bulkAiPromptCopyBtn?.addEventListener("click", () => copyAiPrompt(AI_FLASHCARD_PROMPT, false));
els.bulkAiPromptDetailBtn?.addEventListener("click", openAiPromptModal);
els.aiPromptCloseBtn?.addEventListener("click", closeAiPromptModal);
els.aiPromptCancelBtn?.addEventListener("click", closeAiPromptModal);
els.aiPromptResetBtn?.addEventListener("click", resetAiPromptTextarea);
els.aiPromptCopyBtn?.addEventListener("click", () => copyAiPrompt(els.aiPromptTextarea?.value ?? AI_FLASHCARD_PROMPT, true));
els.aiPromptModal?.addEventListener("click", (e) => {
  if (e.target === els.aiPromptModal) closeAiPromptModal();
});
els.aiPromptTextarea?.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    copyAiPrompt(els.aiPromptTextarea.value, true);
  }
});
els.combineCloseBtn?.addEventListener("click", closeCombineModal);
els.combineCancelBtn?.addEventListener("click", closeCombineModal);
els.combineForm?.addEventListener("submit", executeCombineDecks);
els.combineSelectAllBtn?.addEventListener("click", () => setCombineAllSelection(true));
els.combineClearAllBtn?.addEventListener("click", () => setCombineAllSelection(false));
els.combineModal?.addEventListener("click", (e) => {
  if (e.target === els.combineModal) closeCombineModal();
});
els.exportCloseBtn?.addEventListener("click", closeExportModal);
els.exportModal?.addEventListener("click", (e) => {
  if (e.target === els.exportModal) closeExportModal();
});
els.exportDeckScope?.addEventListener("change", handleExportScopeChange);
els.exportFormatSelect?.addEventListener("change", updateExportPreview);
els.exportMultiAllBtn?.addEventListener("click", () => setExportMultiAllSelection(true));
els.exportMultiClearBtn?.addEventListener("click", () => setExportMultiAllSelection(false));
els.exportIncludeHighlight?.addEventListener("change", updateExportPreview);
els.exportUnlearnedOnly?.addEventListener("change", updateExportPreview);
els.exportDedupe?.addEventListener("change", updateExportPreview);
els.exportCopyBtn?.addEventListener("click", copyExportToClipboard);
els.exportDownloadBtn?.addEventListener("click", downloadExportFile);
els.exportShareBtn?.addEventListener("click", shareExportCards);
els.importFile?.addEventListener("change", importCards);
document.addEventListener("keydown", handleKeyboard);
els.undoBtn?.addEventListener("click", runUndo);
els.globalUndoBtn?.addEventListener("click", runUndo);
window.addEventListener("offline", () => setSyncStatus("reconnect"));
els.popoverHighlightBtn?.addEventListener("click", applyHighlightToSelectedCardText);

let lastFocusedTextarea = null;

document.addEventListener("focusin", (event) => {
  if (event.target && event.target.tagName === "TEXTAREA") {
    lastFocusedTextarea = event.target;
  }
});

document.addEventListener("click", (event) => {
  const formatBtn = event.target.closest(".text-format-btn");
  if (formatBtn) {
    event.preventDefault();
    const container = formatBtn.closest(".inline-edit-form") || formatBtn.closest(".modal-card") || formatBtn.closest(".add-box") || formatBtn.closest("form") || document;
    const textareas = Array.from(container.querySelectorAll("textarea"));

    // 1. テキストが選択（selectionStart !== selectionEnd）されている textarea を最優先
    let targetTextarea = textareas.find((ta) => {
      try {
        return ta.selectionStart !== ta.selectionEnd;
      } catch {
        return false;
      }
    });

    // 2. 選択状態の textarea がない場合
    if (!targetTextarea) {
      const targetId = formatBtn.dataset.target;
      if (targetId) {
        targetTextarea = document.getElementById(targetId);
      } else {
        const field = formatBtn.closest(".field");
        targetTextarea = field?.querySelector("textarea") || null;
      }

      // 3. フォールバック: 直前のフォーカス textarea またはコンテナ内の最初の textarea
      if (!targetTextarea) {
        if (lastFocusedTextarea && textareas.includes(lastFocusedTextarea)) {
          targetTextarea = lastFocusedTextarea;
        } else {
          targetTextarea = textareas[0] || null;
        }
      }
    }

    if (targetTextarea) {
      toggleHighlightInTextarea(targetTextarea);
    }
  }
});

document.addEventListener("selectionchange", handleSelectionChange);
document.addEventListener("pointerup", handleSelectionChange);

document.addEventListener("pointerdown", (event) => {
  const formatBtn = event.target.closest(".text-format-btn");
  if (formatBtn) {
    event.preventDefault();
    return;
  }
  const target = event.target;
  if (!target.closest("#selection-highlight-popover")) {
    hideSelectionPopover();
  }
  if (target.closest(".inline-edit-form") || target.closest("button[data-action='edit']")) {
    return;
  }
  closeAllInlineEdits();
});

// Drill Mode Events
els.drillStartBtn?.addEventListener("click", () => startDrillSession(false));
els.drillResumeBtn?.addEventListener("click", () => startDrillSession(true));
els.drillRestartBtn?.addEventListener("click", () => startDrillSession(false));
els.drillPassBtn?.addEventListener("click", () => handleDrillAnswer(true));
els.drillFailBtn?.addEventListener("click", () => handleDrillAnswer(false));
els.drillUndoBtn?.addEventListener("click", undoDrillAction);
els.drillFlipBtn?.addEventListener("click", flipDrillCard);
els.drillPauseBtn?.addEventListener("click", pauseDrillSession);
els.drillNextSetBtn?.addEventListener("click", proceedToNextDrillSet);
els.drillSavePauseBtn?.addEventListener("click", pauseDrillSession);
els.drillRestartAllBtn?.addEventListener("click", () => startDrillSession(false));
els.drillBackDecksBtn?.addEventListener("click", showDeckList);

els.drillEditBtn?.addEventListener("click", openCardEditModal);
els.drillCardQuickEditBtn?.addEventListener("pointerdown", (event) => event.stopPropagation());
els.drillCardQuickEditBtn?.addEventListener("pointerup", (event) => event.stopPropagation());
els.drillCardQuickEditBtn?.addEventListener("click", (event) => {
  event.stopPropagation();
  openCardEditModal();
});

els.drillFlashcard?.addEventListener("click", (event) => {
  const clozeTarget = event.target.closest(".card-highlight.is-cloze");
  if (clozeTarget) {
    event.stopPropagation();
    clozeTarget.classList.toggle("is-revealed");
    return;
  }
  if (event.target.closest("#drill-card-quick-edit-btn") || event.target.closest("#selection-highlight-popover")) return;
  if (!isSmartphone() && window.getSelection() && window.getSelection().toString().trim().length > 0) return;
  if (els.drillFlashcard.dataset.dragged === "true") {
    els.drillFlashcard.dataset.dragged = "false";
    return;
  }
  flipDrillCard();
});
els.drillFlashcard?.addEventListener("keydown", (event) => {
  if (event.target.closest("#drill-card-quick-edit-btn")) return;
  const clozeTarget = event.target.closest(".card-highlight.is-cloze");
  if (clozeTarget && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    event.stopPropagation();
    clozeTarget.classList.toggle("is-revealed");
    return;
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    flipDrillCard();
  }
});
els.drillFlashcard?.addEventListener("pointerdown", startDrillFlick);
els.drillFlashcard?.addEventListener("pointermove", moveDrillFlick);
els.drillFlashcard?.addEventListener("pointerup", endDrillFlick);
els.drillFlashcard?.addEventListener("pointercancel", cancelDrillFlick);

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  stopListening();
  if (user) {
    showMain(user);
    await loadDeckSettings(user.uid);
    await migrateLocalCards(user.uid);
    startListening(user.uid);
  } else {
    cards = [];
    allCards = [];
    decks = [];
    currentDeckId = DEFAULT_DECK_ID;
    currentView = "decks";
    studyOrder = [];
    editingDeckId = null;
    confirmDeleteDeckId = null;
    clearUndo();
    showLogin();
    render();
  }
});

function showMain(user) {
  els.loginScreen.style.display = "none";
  els.mainContent.style.display = "block";
  els.authArea.style.display = "flex";
  els.userAvatar.src = user.photoURL || "";
  els.userName.textContent = user.displayName || user.email;
}

function showLogin() {
  els.loginScreen.style.display = "flex";
  els.mainContent.style.display = "none";
  els.authArea.style.display = "none";
}

function cardCollection(uid = currentUser.uid) {
  return collection(db, "users", uid, "flashcards");
}

function cardDoc(id) {
  return doc(db, "users", currentUser.uid, "flashcards", id);
}

function userDoc(uid = currentUser.uid) {
  return doc(db, "users", uid);
}

function startListening(uid) {
  const q = query(cardCollection(uid), orderBy("createdAt", "asc"));
  unsubscribeCards = onSnapshot(q, (snapshot) => {
    allCards = snapshot.docs.map((item) => {
      const data = item.data();
      return {
        id: item.id,
        front: data.front || "",
        back: data.back || "",
        known: Boolean(data.known),
        deckId: data.deckId || DEFAULT_DECK_ID,
        order: getCardOrder(data),
        viewCount: Number(data.viewCount || 0),
        flipCount: Number(data.flipCount || 0),
        knownCount: Number(data.knownCount || 0),
        drillAttempts: Number(data.drillAttempts || 0),
        drillSuccesses: Number(data.drillSuccesses || 0),
        lastStudiedAt: readMillis(data.lastStudiedAt),
        lastKnownAt: readMillis(data.lastKnownAt),
      };
    })
      .filter((card) => card.front && card.back)
      .sort((a, b) => a.order - b.order);
    render();
  }, (err) => {
    setSyncStatus("reconnect");
    if (err.code === "permission-denied") {
      showToast("Firestoreルールの確認", "error");
    }
  });
}

function stopListening() {
  if (unsubscribeCards) {
    unsubscribeCards();
    unsubscribeCards = null;
  }
}

async function loadDeckSettings(uid) {
  const snap = await getDoc(userDoc(uid));
  const data = snap.exists() ? snap.data() : {};
  decks = normalizeDecks(data.flashcardDecks);
  currentDeckId = data.currentFlashcardDeckId || decks[0].id;
  if (!decks.some((deck) => deck.id === currentDeckId)) currentDeckId = decks[0].id;
  await saveDeckSettings(uid);
}

function normalizeDecks(value) {
  const clean = Array.isArray(value)
    ? value
        .filter((deck) => deck?.id && deck?.name)
        .map((deck) => ({ id: String(deck.id), name: String(deck.name).trim() || "マイカード" }))
    : [];
  return clean.length ? clean : [{ id: DEFAULT_DECK_ID, name: "マイカード" }];
}

async function saveDeckSettings(uid = currentUser.uid) {
  await saveWithStatus(() => setDoc(userDoc(uid), {
    flashcardDecks: decks,
    currentFlashcardDeckId: currentDeckId,
  }, { merge: true }));
}

async function switchDeck(deckId, nextMode = null) {
  if (!decks.some((deck) => deck.id === deckId)) return;
  editingDeckId = null;
  confirmDeleteDeckId = null;
  isListSelectMode = false;
  selectedCardIds.clear();
  bulkDeleteConfirming = false;
  pendingFileImport = null;
  clearFileImportPreview();
  closeStudyDeckRename();
  currentDeckId = deckId;
  currentView = "study";
  currentIndex = 0;
  showingBack = false;
  studyOrder = [];
  listSearchQuery = "";
  listFilterType = "all";
  if (els.listSearchInput) els.listSearchInput.value = "";
  if (els.listFilterSelect) els.listFilterSelect.value = "all";
  drillState.view = "start";
  if (nextMode) {
    setMode(nextMode);
  }
  render();
  await saveDeckSettings();
}

function showDeckList() {
  closeEditAddPanel();
  closeStudyDeckRename();
  isListSelectMode = false;
  selectedCardIds.clear();
  bulkDeleteConfirming = false;
  editingDeckId = null;
  confirmDeleteDeckId = null;
  currentView = "decks";
  render();
}

async function moveDeck(deckId, delta, { withUndo = true } = {}) {
  const index = decks.findIndex((item) => item.id === deckId);
  const targetIndex = index + delta;
  if (index < 0 || targetIndex < 0 || targetIndex >= decks.length) return;
  const [moved] = decks.splice(index, 1);
  decks.splice(targetIndex, 0, moved);
  render();
  await saveDeckSettings();
  if (withUndo) {
    showUndo("カード集の並び替え", () => moveDeck(deckId, -delta, { withUndo: false }));
  }
}

function openStudyDeckRename() {
  const currentDeck = decks.find((deck) => deck.id === currentDeckId) || decks[0];
  if (!currentDeck || !els.deckTitleRow || !els.deckRenameForm || !els.deckRenameInput) return;
  els.deckTitleRow.hidden = true;
  els.deckRenameForm.hidden = false;
  els.deckRenameInput.value = currentDeck.name;
  els.deckRenameInput.focus();
  els.deckRenameInput.select();
}

function closeStudyDeckRename() {
  if (els.deckRenameForm) els.deckRenameForm.hidden = true;
  if (els.deckTitleRow) els.deckTitleRow.hidden = false;
}

async function createDeck(event) {
  event.preventDefault();
  const name = els.deckNameInput.value.trim();
  if (!name) return;
  const prevDeckId = currentDeckId;
  const prevView = currentView;
  const id = `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  decks.push({ id, name });
  currentDeckId = id;
  currentIndex = 0;
  showingBack = false;
  els.deckNameInput.value = "";
  await saveDeckSettings();
  render();
  showUndo(`カード集「${name}」を追加`, async () => {
    const extraCards = allCards.filter((c) => c.deckId === id);
    await commitBatchedOperations(extraCards.map((c) => (batch) => batch.delete(cardDoc(c.id))));
    decks = decks.filter((item) => item.id !== id);
    if (!decks.length) decks = [{ id: DEFAULT_DECK_ID, name: "マイカード" }];
    currentDeckId = decks.some((d) => d.id === prevDeckId) ? prevDeckId : decks[0].id;
    currentView = prevView;
    clearDrillSession(id);
    await saveDeckSettings();
  });
}

async function renameDeckById(deckId, nextName, { withUndo = true } = {}) {
  const name = String(nextName || "").trim();
  if (!name) return false;
  const deck = decks.find((item) => item.id === deckId);
  if (!deck) return false;
  if (deck.name === name) return true;
  const prevName = deck.name;
  deck.name = name;
  await saveDeckSettings();
  render();
  if (withUndo) {
    showUndo(`「${prevName}」→「${name}」に名前変更`, async () => {
      await renameDeckById(deckId, prevName, { withUndo: false });
    });
  }
  return true;
}

async function renameDeck(event) {
  event.preventDefault();
  const name = els.deckRenameInput.value.trim();
  if (!name) return;
  const ok = await renameDeckById(currentDeckId, name);
  if (ok) closeStudyDeckRename();
}

async function deleteDeckById(deckId) {
  const deckIndex = decks.findIndex((item) => item.id === deckId);
  if (deckIndex < 0) return;
  const deck = decks[deckIndex];
  if (decks.length <= 1) {
    showToast("最後のカード集は削除できません", "error");
    return;
  }

  const deletedDeck = { ...deck };
  const prevDeckId = currentDeckId;
  const prevView = currentView;
  const deletedCards = allCards.filter((card) => card.deckId === deckId);
  if (els.deleteDeckFooterBtn) els.deleteDeckFooterBtn.disabled = true;
  try {
    await commitBatchedOperations(deletedCards.map((card) => (batch) => batch.delete(cardDoc(card.id))));
    decks = decks.filter((item) => item.id !== deckId);
    if (currentDeckId === deckId) {
      currentDeckId = decks[0].id;
    }
    if (currentView === "study" && prevDeckId === deckId) {
      currentView = "decks";
    }
    editingDeckId = null;
    confirmDeleteDeckId = null;
    currentIndex = 0;
    studyOrder = [];
    clearDrillSession(deletedDeck.id);
    await saveDeckSettings();
    showUndo(`カード集「${deletedDeck.name}」を削除`, async () => {
      if (!decks.some((item) => item.id === deletedDeck.id)) {
        const insertIndex = Math.min(deckIndex, decks.length);
        decks.splice(insertIndex, 0, deletedDeck);
      }
      currentDeckId = prevDeckId;
      currentView = prevView;
      currentIndex = 0;
      studyOrder = [];
      await saveDeckSettings();
      await commitBatchedOperations(deletedCards.map((card) => (batch) => batch.set(cardDoc(card.id), cardToDoc(card))));
    });
    render();
  } catch {
    showToast("削除に失敗しました", "error");
  } finally {
    if (els.deleteDeckFooterBtn) els.deleteDeckFooterBtn.disabled = false;
  }
}

async function deleteCurrentDeck() {
  const deck = decks.find((item) => item.id === currentDeckId);
  if (!deck) return;
  if (decks.length <= 1) {
    showToast("最後のカード集は削除できません", "error");
    return;
  }
  if (!confirm(`「${deck.name}」を削除しますか？`)) return;
  await deleteDeckById(currentDeckId);
}

async function migrateLocalCards(uid) {
  const localCards = loadLocalCards();
  if (!localCards.length) return;

  const batch = writeBatch(db);
  const baseOrder = Date.now();
  localCards.forEach((card, index) => {
    const ref = doc(cardCollection(uid));
    batch.set(ref, {
      front: card.front,
      back: card.back,
      known: Boolean(card.known),
      deckId: currentDeckId,
      order: baseOrder + index,
      drillAttempts: 0,
      drillSuccesses: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  await saveWithStatus(() => batch.commit());
  localStorage.removeItem(STORAGE_KEY);
}

function loadLocalCards() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((card) => card?.front && card?.back)
      .map((card) => ({
        front: String(card.front).trim(),
        back: String(card.back).trim(),
        known: Boolean(card.known),
      }))
      .filter((card) => card.front && card.back);
  } catch {
    return [];
  }
}

function getCardOrder(data) {
  if (Number.isFinite(data.order)) return data.order;
  if (data.createdAt?.toMillis) return data.createdAt.toMillis();
  return Date.now();
}

function readMillis(value) {
  if (!value) return null;
  if (value.toMillis) return value.toMillis();
  if (Number.isFinite(value)) return value;
  return null;
}

function setSyncStatus(state) {
  const labels = {
    pending: "保存待ち",
    saving: "保存中",
    saved: "保存済",
    reconnect: "再接続待ち",
  };
  els.syncStatus.textContent = labels[state] || "";
  els.syncStatus.className = `sync-status sync-${state}`;
  els.syncStatus.hidden = !state;
  if (state === "saved") {
    window.setTimeout(() => {
      if (els.syncStatus.classList.contains("sync-saved")) els.syncStatus.hidden = true;
    }, 1400);
  }
}

async function saveWithStatus(task, { silent = false } = {}) {
  if (!silent) {
    if (!navigator.onLine) setSyncStatus("pending");
    else setSyncStatus("saving");
  }
  try {
    const result = await task();
    if (!silent) setSyncStatus("saved");
    return result;
  } catch (error) {
    setSyncStatus("reconnect");
    throw error;
  }
}

async function commitBatchedOperations(operations, { silent = false } = {}) {
  if (!operations.length) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((op) => op(batch));
    await saveWithStatus(() => batch.commit(), { silent });
  }
}

function updateGlobalUndoUi() {
  const latest = undoStack[undoStack.length - 1];
  if (els.globalUndoBtn) {
    els.globalUndoBtn.disabled = isRunningUndo || !latest;
    els.globalUndoBtn.title = latest ? `取り消し: ${latest.message}` : "取り消せる操作はありません";
  }
  if (els.globalUndoHint) {
    els.globalUndoHint.hidden = !latest;
    els.globalUndoHint.textContent = latest ? `直前: ${latest.message}` : "";
  }
}

function showUndo(message, undo) {
  if (typeof undo === "function") {
    undoStack.push({ message, undo });
    if (undoStack.length > MAX_UNDO_HISTORY) {
      undoStack.shift();
    }
  }
  updateGlobalUndoUi();
  window.clearTimeout(undoTimer);
  els.undoMessage.textContent = message;
  if (els.undoBtn) {
    els.undoBtn.hidden = typeof undo !== "function";
  }
  els.undoToast.hidden = false;
  undoTimer = window.setTimeout(hideUndoToast, 10000);
}

function hideUndoToast() {
  window.clearTimeout(undoTimer);
  if (els.undoToast) els.undoToast.hidden = true;
}

function clearUndo() {
  undoStack = [];
  hideUndoToast();
  updateGlobalUndoUi();
}

async function runUndo() {
  if (isRunningUndo || !undoStack.length) return;
  const entry = undoStack.pop();
  isRunningUndo = true;
  hideUndoToast();
  updateGlobalUndoUi();
  try {
    await saveWithStatus(entry.undo);
    render();
    showToast(`「${entry.message}」を取り消しました`, "info");
  } catch {
    undoStack.push(entry);
    showToast("取り消しに失敗しました", "error");
  } finally {
    isRunningUndo = false;
    updateGlobalUndoUi();
  }
}

async function copyAiPrompt(text = AI_FLASHCARD_PROMPT, showModalFeedback = false) {
  const content = String(text ?? "");
  if (!content.trim()) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(content);
    } else if (els.aiPromptTextarea && !els.aiPromptModal?.hidden) {
      els.aiPromptTextarea.select();
      document.execCommand("copy");
    } else {
      const temp = document.createElement("textarea");
      temp.value = content;
      temp.setAttribute("readonly", "");
      temp.style.position = "fixed";
      temp.style.opacity = "0";
      document.body.appendChild(temp);
      temp.select();
      document.execCommand("copy");
      temp.remove();
    }
    showToast("AIプロンプトをコピーしました", "success");
    if (showModalFeedback && els.aiPromptFeedbackMsg) {
      els.aiPromptFeedbackMsg.textContent = "クリップボードにコピーしました";
      window.setTimeout(() => {
        if (els.aiPromptFeedbackMsg.textContent === "クリップボードにコピーしました") {
          els.aiPromptFeedbackMsg.textContent = "";
        }
      }, 3000);
    }
  } catch {
    showToast("コピーに失敗しました", "error");
  }
}

function openAiPromptModal() {
  if (!els.aiPromptModal || !els.aiPromptTextarea) return;
  els.aiPromptTextarea.value = AI_FLASHCARD_PROMPT;
  if (els.aiPromptFeedbackMsg) els.aiPromptFeedbackMsg.textContent = "";
  els.aiPromptModal.hidden = false;
  els.aiPromptTextarea.focus();
  els.aiPromptTextarea.setSelectionRange(els.aiPromptTextarea.value.length, els.aiPromptTextarea.value.length);
}

function closeAiPromptModal() {
  if (els.aiPromptModal) {
    els.aiPromptModal.hidden = true;
  }
}

function resetAiPromptTextarea() {
  if (!els.aiPromptTextarea) return;
  els.aiPromptTextarea.value = AI_FLASHCARD_PROMPT;
  els.aiPromptTextarea.focus();
  if (els.aiPromptFeedbackMsg) {
    els.aiPromptFeedbackMsg.textContent = "初期状態に戻しました";
    window.setTimeout(() => {
      if (els.aiPromptFeedbackMsg.textContent === "初期状態に戻しました") {
        els.aiPromptFeedbackMsg.textContent = "";
      }
    }, 2500);
  }
}

function cardToDoc(card) {
  return {
    front: card.front,
    back: card.back,
    known: Boolean(card.known),
    deckId: card.deckId || currentDeckId,
    order: card.order || Date.now(),
    createdAt: serverTimestamp(),
    viewCount: card.viewCount || 0,
    flipCount: card.flipCount || 0,
    knownCount: card.knownCount || 0,
    drillAttempts: card.drillAttempts || 0,
    drillSuccesses: card.drillSuccesses || 0,
    lastStudiedAt: card.lastStudiedAt || null,
    lastKnownAt: card.lastKnownAt || null,
    updatedAt: serverTimestamp(),
  };
}

function setMode(nextMode) {
  closeAllInlineEdits();
  if (nextMode !== "list") {
    closeEditAddPanel();
  }
  mode = nextMode;
  document.querySelectorAll(".mode-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.mode === mode);
  });
  document.querySelectorAll(".mode-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `${mode}-panel`);
  });
  if (mode === "drill") {
    renderDrill();
  }
}

function setClozeMode(enabled) {
  clozeMode = Boolean(enabled);
  if (els.clozeModeCheckbox) els.clozeModeCheckbox.checked = clozeMode;
  if (els.drillClozeCheckbox) els.drillClozeCheckbox.checked = clozeMode;
  renderCard();
  if (mode === "drill" && drillState.view === "play") {
    renderDrillPlay();
  }
}

function render() {
  const deckCards = getOrderedDeckCards();
  cards = getStudyCards();
  currentIndex = clampIndex(currentIndex);
  renderView();
  updateGlobalUndoUi();
  renderDeckControls();
  renderDeckList();
  els.cardCount.textContent = deckCards.length;
  els.knownCount.textContent = deckCards.filter((card) => card.known).length;
  const knownRate = deckCards.length ? Math.round(deckCards.filter((card) => card.known).length / deckCards.length * 100) : 0;
  els.knownRate.textContent = knownRate;
  els.knownRateBar.style.width = `${knownRate}%`;
  renderCard();
  renderDuplicateWarning();
  renderList();
  if (mode === "drill") {
    renderDrill();
  }
}

function getStudyCards() {
  const deckCards = studyUnlearnedOnly
    ? allCards.filter((card) => card.deckId === currentDeckId && !card.known)
    : allCards.filter((card) => card.deckId === currentDeckId);
  if (studyOrderMode === "weak") {
    return [...deckCards].sort((a, b) => {
      if (a.known !== b.known) return a.known ? 1 : -1;
      return (b.viewCount || 0) - (a.viewCount || 0);
    });
  }
  if (studyOrderMode === "rate-asc") {
    return [...deckCards].sort((a, b) => {
      const rateA = a.drillAttempts ? (a.drillSuccesses / a.drillAttempts) : -1;
      const rateB = b.drillAttempts ? (b.drillSuccesses / b.drillAttempts) : -1;
      return rateA - rateB;
    });
  }
  const ids = new Set(deckCards.map((card) => card.id));
  studyOrder = studyOrder.filter((id) => ids.has(id));
  if (studyOrder.length !== deckCards.length) {
    const orderedIds = new Set(studyOrder);
    studyOrder.push(...deckCards.filter((card) => !orderedIds.has(card.id)).map((card) => card.id));
  }
  const byId = new Map(deckCards.map((card) => [card.id, card]));
  return studyOrder.map((id) => byId.get(id)).filter(Boolean);
}

function renderDeckControls() {
  const currentDeck = decks.find((deck) => deck.id === currentDeckId) || decks[0];
  els.deckTitle.textContent = currentDeck?.name || "単語カード";
  if (els.deckRenameForm?.hidden) {
    els.deckRenameInput.value = currentDeck?.name || "";
  }
}

function renderView() {
  const showStudy = currentView === "study";
  els.deckListPanel.style.display = showStudy ? "none" : "block";
  els.studyPanel.style.display = showStudy ? "block" : "none";
}

function renderGlobalSearchResults(queryText) {
  if (!els.globalSearchResults || !els.deckGlobalSearchCount) return;
  if (!queryText) {
    els.globalSearchResults.hidden = true;
    els.globalSearchResults.innerHTML = "";
    els.deckGlobalSearchCount.hidden = true;
    return;
  }

  const deckNameMap = new Map(decks.map((d) => [d.id, d.name]));
  const matchedCards = allCards.filter((card) => {
    const frontPlain = stripHighlightSyntax(card.front).toLowerCase();
    const backPlain = stripHighlightSyntax(card.back).toLowerCase();
    return frontPlain.includes(queryText) || backPlain.includes(queryText);
  });

  els.deckGlobalSearchCount.hidden = false;
  els.deckGlobalSearchCount.textContent = `${matchedCards.length}件のカード`;

  if (!matchedCards.length) {
    els.globalSearchResults.hidden = false;
    els.globalSearchResults.innerHTML = `<div class="empty-message">一致するカードはありません</div>`;
    return;
  }

  const MAX_RESULTS = 20;
  els.globalSearchResults.hidden = false;
  els.globalSearchResults.innerHTML = `
    <div class="global-search-section-label">横断検索結果（${matchedCards.length}件${matchedCards.length > MAX_RESULTS ? `中 上位${MAX_RESULTS}件` : ""}）</div>
    ${matchedCards.slice(0, MAX_RESULTS).map((card) => `
      <button type="button" class="global-search-card" data-jump-deck-id="${escapeAttr(card.deckId)}" data-jump-card-id="${escapeAttr(card.id)}">
        <span class="global-search-deck-badge">${escapeHtml(deckNameMap.get(card.deckId) || "カード集")}</span>
        <span class="list-word list-front">${formatCardText(card.front)}</span>
        <span class="list-word list-back">${formatCardText(card.back)}</span>
      </button>
    `).join("")}
  `;

  els.globalSearchResults.onclick = async (event) => {
    const btn = event.target.closest(".global-search-card");
    if (!btn) return;
    const deckId = btn.dataset.jumpDeckId;
    const cardId = btn.dataset.jumpCardId;
    if (!deckId) return;
    await switchDeck(deckId, "cards");
    const idx = cards.findIndex((c) => c.id === cardId);
    if (idx >= 0) {
      currentIndex = idx;
      showingBack = false;
      renderCard();
    }
  };
}

function renderDeckList() {
  const queryText = deckSearchQuery.trim().toLowerCase();
  renderGlobalSearchResults(queryText);

  if (!decks.length) {
    els.deckList.innerHTML = `<div class="empty-message">カード集がありません</div>`;
    return;
  }

  const visibleDecks = queryText
    ? decks.filter((deck) => deck.name.toLowerCase().includes(queryText))
    : decks;

  if (!visibleDecks.length) {
    els.deckList.innerHTML = `<div class="empty-message">一致するカード集はありません</div>`;
    return;
  }

  const canDeleteDeck = decks.length > 1;
  const canReorder = !queryText && decks.length > 1;

  els.deckList.innerHTML = visibleDecks.map((deck) => {
    const deckIndex = decks.findIndex((d) => d.id === deck.id);
    const deckCards = allCards.filter((card) => card.deckId === deck.id);
    const known = deckCards.filter((card) => card.known).length;
    const rate = deckCards.length ? Math.round(known / deckCards.length * 100) : 0;
    const duplicateCount = countDeckDuplicates(deck.id);
    const isEditing = editingDeckId === deck.id;
    const isConfirmDelete = confirmDeleteDeckId === deck.id;
    const isCurrent = deck.id === currentDeckId;

    return `
      <div class="deck-list-item${isCurrent ? " is-current-deck" : ""}${isEditing ? " editing-inline" : ""}" data-deck-id="${escapeAttr(deck.id)}">
        <button type="button" class="deck-list-open-btn" data-deck-action="open" data-deck-id="${escapeAttr(deck.id)}">
          <div class="deck-list-top-row">
            <span class="deck-list-name">${escapeHtml(deck.name)}</span>
            ${duplicateCount ? `<span class="deck-list-warning">重複 ${duplicateCount}</span>` : ""}
          </div>
          <div class="deck-list-meta-row">
            <span class="deck-list-meta">${deckCards.length}枚 / ${known}暗記 / ${rate}%</span>
          </div>
          <div class="deck-list-progress" aria-hidden="true">
            <div class="deck-list-progress-bar" style="width: ${rate}%;"></div>
          </div>
        </button>
        <div class="deck-list-actions">
          ${isConfirmDelete ? `
            <button type="button" class="mini-btn confirm-delete" data-deck-action="confirm-delete" data-deck-id="${escapeAttr(deck.id)}">${BTN_ICONS.trash}<span>本当に削除</span></button>
            <button type="button" class="mini-btn cancel-delete" data-deck-action="cancel-delete" data-deck-id="${escapeAttr(deck.id)}">${BTN_ICONS.cancel}<span>中止</span></button>
          ` : `
            ${canReorder ? `
              <button type="button" class="mini-btn deck-order-btn" data-deck-action="move-up" data-deck-id="${escapeAttr(deck.id)}"${deckIndex <= 0 ? " disabled" : ""} title="上へ移動" aria-label="上へ移動">↑</button>
              <button type="button" class="mini-btn deck-order-btn" data-deck-action="move-down" data-deck-id="${escapeAttr(deck.id)}"${deckIndex >= decks.length - 1 ? " disabled" : ""} title="下へ移動" aria-label="下へ移動">↓</button>
            ` : ""}
            <button type="button" class="mini-btn" data-deck-action="rename" data-deck-id="${escapeAttr(deck.id)}">${BTN_ICONS.edit}<span>名前変更</span></button>
            <button type="button" class="mini-btn delete" data-deck-action="delete" data-deck-id="${escapeAttr(deck.id)}"${canDeleteDeck ? "" : ' disabled title="最後のカード集は削除できません"'}>${BTN_ICONS.trash}<span>削除</span></button>
          `}
        </div>
        <form class="deck-inline-rename-form" data-deck-id="${escapeAttr(deck.id)}">
          <input type="text" name="deckName" maxlength="24" value="${escapeAttr(deck.name)}" placeholder="カード集名" aria-label="カード集名" required>
          <button type="submit" class="mini-btn primary-btn inline-save-btn">${BTN_ICONS.check}<span>保存</span></button>
          <button type="button" class="mini-btn cancel-delete" data-deck-action="cancel-rename" data-deck-id="${escapeAttr(deck.id)}">${BTN_ICONS.cancel}<span>中止</span></button>
        </form>
      </div>
    `;
  }).join("");

  els.deckList.onclick = async (event) => {
    const button = event.target.closest("button[data-deck-action]");
    if (!button || !els.deckList.contains(button)) return;
    const action = button.dataset.deckAction;
    const deckId = button.dataset.deckId;
    if (!action || !deckId) return;

    if (action === "open") {
      await switchDeck(deckId);
      return;
    }

    if (action === "move-up") {
      await moveDeck(deckId, -1);
      return;
    }

    if (action === "move-down") {
      await moveDeck(deckId, 1);
      return;
    }

    if (action === "rename") {
      confirmDeleteDeckId = null;
      editingDeckId = deckId;
      renderDeckList();
      const form = els.deckList.querySelector(`.deck-inline-rename-form[data-deck-id="${CSS.escape(deckId)}"]`);
      const input = form?.elements?.deckName;
      if (input) {
        input.focus();
        input.select();
      }
      return;
    }

    if (action === "cancel-rename") {
      editingDeckId = null;
      renderDeckList();
      return;
    }

    if (action === "delete") {
      if (decks.length <= 1) {
        showToast("最後のカード集は削除できません", "error");
        return;
      }
      editingDeckId = null;
      confirmDeleteDeckId = deckId;
      renderDeckList();
      return;
    }

    if (action === "cancel-delete") {
      confirmDeleteDeckId = null;
      renderDeckList();
      return;
    }

    if (action === "confirm-delete") {
      button.disabled = true;
      await deleteDeckById(deckId);
      return;
    }
  };

  els.deckList.querySelectorAll(".deck-inline-rename-form").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const deckId = form.dataset.deckId;
      const nextName = form.elements.deckName.value.trim();
      if (!deckId || !nextName) return;
      const saveBtn = form.querySelector(".inline-save-btn");
      if (saveBtn) saveBtn.disabled = true;
      try {
        editingDeckId = null;
        await renameDeckById(deckId, nextName);
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });

    form.elements.deckName?.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        editingDeckId = null;
        renderDeckList();
      }
    });
  });
}

function countDeckDuplicates(deckId) {
  const map = new Map();
  allCards.filter((card) => card.deckId === deckId).forEach((card) => {
    const key = normalizeFront(card.front);
    if (!key) return;
    map.set(key, (map.get(key) || 0) + 1);
  });
  return [...map.values()].filter((count) => count > 1).length;
}

function updateCardTextSize(element, text) {
  if (!element) return;
  const raw = stripHighlightSyntax(text || "");
  const len = raw.length;
  element.classList.remove("text-short", "text-mid", "text-long", "text-xlarge", "align-left");

  const hasNewline = raw.includes("\n");
  const isMultiLine = hasNewline || len > 22;

  if (isMultiLine) {
    element.classList.add("align-left");
  }

  if (len <= 25 && !hasNewline) {
    element.classList.add("text-short");
  } else if (len <= 65) {
    element.classList.add("text-mid");
  } else if (len <= 130) {
    element.classList.add("text-long");
  } else {
    element.classList.add("text-xlarge");
  }
}

function renderCard() {
  const deckCards = getOrderedDeckCards();
  const card = cards[currentIndex];
  const hasCards = Boolean(card);
  els.prevCard.disabled = cards.length <= 1;
  els.nextCard.disabled = cards.length <= 1;
  els.shuffleBtn.disabled = cards.length <= 1;
  els.resetKnownBtn.disabled = !deckCards.some((item) => item.known);
  if (els.cardUndoBtn) {
    els.cardUndoBtn.disabled = cardSwipeHistory.length === 0;
  }
  els.cardEditBtn.disabled = !hasCards;
  if (els.cardQuickEditBtn) {
    els.cardQuickEditBtn.style.display = hasCards ? "inline-flex" : "none";
  }
  els.progressText.textContent = hasCards ? `${currentIndex + 1} / ${cards.length}` : "0 / 0";
  resetSwipeHints();

  if (!hasCards) {
    const emptyTitle = studyUnlearnedOnly && deckCards.length ? "未暗記なし" : "カード未追加";
    const emptySub = studyUnlearnedOnly && deckCards.length
      ? "「未暗記のみ」を解除するか暗記リセットで確認"
      : "下の入力欄から追加";
    els.cardSide.textContent = "表";
    els.cardMain.textContent = emptyTitle;
    updateCardTextSize(els.cardMain, emptyTitle);
    els.cardSub.textContent = emptySub;
    if (els.cardKnownTag) els.cardKnownTag.hidden = true;
    return;
  }

  const promptSide = studyDirection === "front" ? "表" : "裏";
  const answerSide = studyDirection === "front" ? "裏" : "表";
  const promptText = studyDirection === "front" ? card.front : card.back;
  const answerText = studyDirection === "front" ? card.back : card.front;
  const mainText = showingBack ? answerText : promptText;
  els.cardSide.textContent = showingBack ? answerSide : promptSide;
  els.cardMain.innerHTML = formatCardText(mainText, { cloze: clozeMode });
  updateCardTextSize(els.cardMain, mainText);
  els.cardSub.textContent = showingBack ? `${promptSide}へ` : `${answerSide}へ`;
  if (els.cardKnownTag) {
    els.cardKnownTag.hidden = !card.known;
  }
  recordCardView(card);
}

let currentEditingCardId = null;

function getCurrentActiveCard() {
  if (mode === "drill") {
    if (drillState.view === "play") {
      const cardId = drillState.roundCards[drillState.roundIndex];
      return allCards.find((c) => c.id === cardId) || null;
    }
    return null;
  }
  return cards[currentIndex] || null;
}

function isCurrentActiveCardBack() {
  if (mode === "drill") {
    return Boolean(drillState.showingBack);
  }
  return Boolean(showingBack);
}

function autoResizeTextarea(textarea) {
  if (!textarea) return;
  textarea.style.height = "auto";
  const offset = textarea.offsetHeight - textarea.clientHeight;
  const newHeight = textarea.scrollHeight + offset;
  if (newHeight > 0) {
    textarea.style.height = `${newHeight}px`;
  }
}

function resetModalDeleteButton() {
  const group = document.getElementById("card-edit-delete-group");
  if (group) {
    group.innerHTML = `<button type="button" class="danger-btn" id="card-edit-delete-btn">${BTN_ICONS.trash}<span>削除</span></button>`;
  }
}

function closeAllInlineEdits(exceptRow = null) {
  document.querySelectorAll(".list-item.editing-inline").forEach((row) => {
    if (row !== exceptRow) {
      row.classList.remove("editing-inline");
    }
  });
}

function openCardEditModal() {
  const card = getCurrentActiveCard();
  if (!card) return;
  currentEditingCardId = card.id;
  els.editModalFront.value = card.front;
  els.editModalBack.value = card.back;
  resetModalDeleteButton();
  els.cardEditModal.hidden = false;
  autoResizeTextarea(els.editModalFront);
  autoResizeTextarea(els.editModalBack);
  if (isCurrentActiveCardBack()) {
    els.editModalBack.focus();
    els.editModalBack.setSelectionRange(card.back.length, card.back.length);
  } else {
    els.editModalFront.focus();
    els.editModalFront.setSelectionRange(card.front.length, card.front.length);
  }
}

function closeCardEditModal() {
  currentEditingCardId = null;
  resetModalDeleteButton();
  if (els.cardEditModal) {
    els.cardEditModal.hidden = true;
  }
}

async function saveCardEdit(event) {
  event.preventDefault();
  const card = (currentEditingCardId && allCards.find((c) => c.id === currentEditingCardId)) || getCurrentActiveCard();
  if (!card) return;

  const front = els.editModalFront.value.trim();
  const back = els.editModalBack.value.trim();
  if (!front || !back) return;

  const prevFront = card.front;
  const prevBack = card.back;
  const changed = prevFront !== front || prevBack !== back;

  els.cardEditSaveBtn.disabled = true;
  try {
    card.front = front;
    card.back = back;
    const targetCard = allCards.find((item) => item.id === card.id);
    if (targetCard) {
      targetCard.front = front;
      targetCard.back = back;
    }
    renderCard();
    if (mode === "drill" && drillState.view === "play") {
      renderDrillPlay();
    }
    renderList();
    closeCardEditModal();
    await saveWithStatus(() => updateDoc(cardDoc(card.id), {
      front,
      back,
      updatedAt: serverTimestamp(),
    }));
    if (changed) {
      showUndo("カード編集", async () => {
        const currentCard = allCards.find((item) => item.id === card.id);
        if (currentCard) {
          currentCard.front = prevFront;
          currentCard.back = prevBack;
        }
        await updateDoc(cardDoc(card.id), {
          front: prevFront,
          back: prevBack,
          updatedAt: serverTimestamp(),
        });
      });
    }
  } catch {
    showToast("保存に失敗しました", "error");
  } finally {
    els.cardEditSaveBtn.disabled = false;
  }
}

async function deleteCardFromModal() {
  const card = (currentEditingCardId && allCards.find((c) => c.id === currentEditingCardId)) || getCurrentActiveCard();
  if (!card) return;

  const deletedId = card.id;
  closeCardEditModal();
  try {
    if (mode === "drill") {
      drillState.roundCards = drillState.roundCards.filter((id) => id !== deletedId);
      drillState.currentSet = drillState.currentSet.filter((id) => id !== deletedId);
      drillState.pool = drillState.pool.filter((id) => id !== deletedId);
      drillState.roundUnlearned = drillState.roundUnlearned.filter((id) => id !== deletedId);
      drillState.carryOverCards = drillState.carryOverCards.filter((id) => id !== deletedId);
      drillState.completedCardIds = drillState.completedCardIds.filter((id) => id !== deletedId);
      if (drillState.roundIndex >= drillState.roundCards.length) {
        drillState.roundIndex = Math.max(0, drillState.roundCards.length - 1);
      }
      saveDrillSession();
      if (drillState.roundCards.length === 0) {
        processDrillRoundCompletion();
      } else {
        renderDrillPlay();
      }
    }
    await saveWithStatus(() => deleteDoc(cardDoc(deletedId)));
    showUndo("カードを削除", () => setDoc(cardDoc(deletedId), cardToDoc(card)));
  } catch {
    showToast("削除に失敗しました", "error");
  }
}

function flipCard() {
  const card = cards[currentIndex];
  if (card) {
    updateDoc(cardDoc(card.id), {
      flipCount: (card.flipCount || 0) + 1,
      lastStudiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
  window.clearTimeout(flipTimer);
  els.flashcard.classList.remove("is-flipping");
  void els.flashcard.offsetWidth;
  els.flashcard.classList.add("is-flipping");
  flipTimer = window.setTimeout(() => {
    showingBack = !showingBack;
    renderCard();
  }, 150);
  window.setTimeout(() => {
    els.flashcard.classList.remove("is-flipping");
  }, 320);
}

function recordCardView(card) {
  if (!card || lastViewedCardId === card.id || currentView !== "study" || mode !== "cards") return;
  lastViewedCardId = card.id;
  updateDoc(cardDoc(card.id), {
    viewCount: (card.viewCount || 0) + 1,
    lastStudiedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch(() => {});
}

function toggleListSelectMode() {
  isListSelectMode = !isListSelectMode;
  bulkDeleteConfirming = false;
  if (!isListSelectMode) {
    selectedCardIds.clear();
  }
  if (els.listSelectToggleBtn) {
    els.listSelectToggleBtn.classList.toggle("is-active", isListSelectMode);
    els.listSelectToggleBtn.textContent = isListSelectMode ? "選択終了" : "複数選択";
  }
  renderList();
}

function setAllListSelection(selected) {
  const listCards = getFilteredListCards();
  if (selected) {
    listCards.forEach((c) => selectedCardIds.add(c.id));
  } else {
    listCards.forEach((c) => selectedCardIds.delete(c.id));
  }
  bulkDeleteConfirming = false;
  renderList();
}

function getFilteredListCards() {
  const listCards = getOrderedDeckCards();
  const duplicateMap = getDuplicateMap();
  const queryText = listSearchQuery.trim().toLowerCase();
  const filterType = listFilterType || "all";
  return listCards.filter((card) => {
    if (filterType === "unlearned" && card.known) return false;
    if (filterType === "known" && !card.known) return false;
    if (filterType === "weak") {
      if (!card.drillAttempts || (card.drillSuccesses / card.drillAttempts) >= 0.8) return false;
    }
    if (filterType === "duplicate" && !duplicateMap.has(normalizeFront(card.front))) return false;
    if (queryText) {
      const frontPlain = stripHighlightSyntax(card.front).toLowerCase();
      const backPlain = stripHighlightSyntax(card.back).toLowerCase();
      if (!frontPlain.includes(queryText) && !backPlain.includes(queryText)) return false;
    }
    return true;
  });
}

function renderBulkSelectionBar() {
  if (!els.bulkSelectionBar) return;
  if (els.listSelectToggleBtn) {
    els.listSelectToggleBtn.classList.toggle("is-active", isListSelectMode);
    els.listSelectToggleBtn.textContent = isListSelectMode ? "選択終了" : "複数選択";
  }
  els.bulkSelectionBar.hidden = !isListSelectMode;
  if (!isListSelectMode) return;

  const deckIds = new Set(getOrderedDeckCards().map((c) => c.id));
  selectedCardIds = new Set([...selectedCardIds].filter((id) => deckIds.has(id)));
  const count = selectedCardIds.size;

  if (els.bulkSelectedCount) {
    els.bulkSelectedCount.textContent = `${count}枚選択中`;
  }

  if (els.bulkTargetDeckSelect) {
    const prevVal = els.bulkTargetDeckSelect.value;
    const otherDecks = decks.filter((d) => d.id !== currentDeckId);
    const targetOptions = otherDecks.length ? otherDecks : decks;
    els.bulkTargetDeckSelect.innerHTML = targetOptions.map((d) => (
      `<option value="${escapeAttr(d.id)}">${escapeHtml(d.name)}${d.id === currentDeckId ? "（現在）" : ""}</option>`
    )).join("");
    if (prevVal && targetOptions.some((d) => d.id === prevVal)) {
      els.bulkTargetDeckSelect.value = prevVal;
    }
  }

  const hasOtherDeck = decks.some((d) => d.id !== currentDeckId);
  if (els.bulkMoveBtn) els.bulkMoveBtn.disabled = count === 0 || !hasOtherDeck;
  if (els.bulkCopyBtn) els.bulkCopyBtn.disabled = count === 0;
  if (els.bulkDeleteBtn) {
    els.bulkDeleteBtn.disabled = count === 0;
    els.bulkDeleteBtn.className = bulkDeleteConfirming ? "mini-btn confirm-delete" : "mini-btn delete";
    els.bulkDeleteBtn.innerHTML = bulkDeleteConfirming
      ? `${BTN_ICONS.trash}<span>本当に削除 (${count})</span>`
      : `${BTN_ICONS.trash}<span>削除</span>`;
  }
}

async function bulkMoveSelectedCards() {
  const targetDeckId = els.bulkTargetDeckSelect?.value;
  if (!targetDeckId || targetDeckId === currentDeckId || !selectedCardIds.size) return;
  const targetCards = getOrderedDeckCards().filter((c) => selectedCardIds.has(c.id));
  if (!targetCards.length) return;

  const targetDeckName = decks.find((d) => d.id === targetDeckId)?.name || "別カード集";
  const prevDeckId = currentDeckId;
  const prevRecords = targetCards.map((c) => ({ id: c.id, order: c.order }));
  const baseOrder = Date.now();

  await commitBatchedOperations(targetCards.map((card, index) => (batch) => {
    batch.update(cardDoc(card.id), { deckId: targetDeckId, order: baseOrder + index, updatedAt: serverTimestamp() });
  }));
  selectedCardIds.clear();
  bulkDeleteConfirming = false;
  showUndo(`${targetCards.length}枚を「${targetDeckName}」へ移動`, () => commitBatchedOperations(
    prevRecords.map((rec) => (batch) => batch.update(cardDoc(rec.id), { deckId: prevDeckId, order: rec.order, updatedAt: serverTimestamp() }))
  ));
}

async function bulkCopySelectedCards() {
  const targetDeckId = els.bulkTargetDeckSelect?.value || currentDeckId;
  const targetCards = getOrderedDeckCards().filter((c) => selectedCardIds.has(c.id));
  if (!targetCards.length) return;

  const targetDeckName = decks.find((d) => d.id === targetDeckId)?.name || "カード集";
  const baseOrder = Date.now();
  const createdIds = [];
  const operations = targetCards.map((card, index) => {
    const ref = doc(cardCollection());
    createdIds.push(ref.id);
    return (batch) => {
      batch.set(ref, {
        front: card.front,
        back: card.back,
        known: false,
        deckId: targetDeckId,
        order: baseOrder + index,
        drillAttempts: 0,
        drillSuccesses: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    };
  });
  await commitBatchedOperations(operations);
  selectedCardIds.clear();
  bulkDeleteConfirming = false;
  showUndo(`${createdIds.length}枚を「${targetDeckName}」へコピー`, () => deleteCardsByIds(createdIds));
}

async function bulkDeleteSelectedCards() {
  const targetCards = getOrderedDeckCards().filter((c) => selectedCardIds.has(c.id));
  if (!targetCards.length) return;
  if (!bulkDeleteConfirming) {
    bulkDeleteConfirming = true;
    renderBulkSelectionBar();
    return;
  }

  bulkDeleteConfirming = false;
  selectedCardIds.clear();
  await commitBatchedOperations(targetCards.map((card) => (batch) => batch.delete(cardDoc(card.id))));
  showUndo(`${targetCards.length}枚を一括削除`, () => commitBatchedOperations(
    targetCards.map((card) => (batch) => batch.set(cardDoc(card.id), cardToDoc(card)))
  ));
}

function renderList() {
  const listCards = getOrderedDeckCards();
  const duplicateMap = getDuplicateMap();
  const queryText = listSearchQuery.trim().toLowerCase();
  const filterType = listFilterType || "all";
  const isFiltered = Boolean(queryText) || filterType !== "all";
  const filteredCards = getFilteredListCards();

  if (els.listFilterCount) {
    els.listFilterCount.textContent = isFiltered
      ? `${filteredCards.length} / ${listCards.length}件`
      : `${listCards.length}枚`;
  }

  renderBulkSelectionBar();

  if (!listCards.length) {
    els.cardList.innerHTML = `<div class="empty-message">カードがありません</div>`;
    return;
  }

  if (!filteredCards.length) {
    els.cardList.innerHTML = `<div class="empty-message">該当するカードがありません</div>`;
    return;
  }

  const canDrag = !isFiltered && !isListSelectMode;

  els.cardList.innerHTML = filteredCards.map((card, index) => {
    let rateBadge = "";
    if (card.drillAttempts && card.drillAttempts > 0) {
      const rate = Math.round((card.drillSuccesses / card.drillAttempts) * 100);
      if (rate >= 80) {
        rateBadge = `<span class="rate-badge rate-high">暗記率 ${rate}%</span>`;
      } else if (rate >= 50) {
        rateBadge = `<span class="rate-badge rate-mid">暗記率 ${rate}%</span>`;
      } else {
        rateBadge = `<span class="rate-badge rate-low">暗記率 ${rate}% (苦手)</span>`;
      }
    }

    const hasHistory = (card.viewCount || 0) > 0 || (card.flipCount || 0) > 0 || (card.drillAttempts || 0) > 0 || Boolean(card.lastStudiedAt);
    const rateText = card.drillAttempts
      ? `${Math.round((card.drillSuccesses / card.drillAttempts) * 100)}% (${card.drillSuccesses}/${card.drillAttempts}回)`
      : "未回答";
    const isSelected = selectedCardIds.has(card.id);

    return `
      <div class="list-item${canDrag ? " reorder-enabled" : ""}${isListSelectMode ? " select-enabled" : ""}${isSelected ? " is-selected" : ""}${duplicateMap.has(normalizeFront(card.front)) ? " duplicate-item" : ""}"
        data-id="${card.id}">
        ${isListSelectMode ? `<input type="checkbox" class="list-select-checkbox" data-card-id="${escapeAttr(card.id)}"${isSelected ? " checked" : ""} aria-label="カードを選択">` : (canDrag ? '<span class="drag-handle" draggable="true" title="ドラッグして並び替え" aria-label="並び替え">&#8801;</span>' : "")}
        <div class="list-view-content list-front"><span class="list-word">${formatCardText(card.front)}</span>${duplicateMap.has(normalizeFront(card.front)) ? '<span class="duplicate-badge">重複</span>' : ''}${rateBadge}</div>
        <div class="list-view-content list-word list-back">${formatCardText(card.back)}</div>
        <div class="list-view-content mini-actions">
          <button type="button" class="mini-btn" data-action="edit" data-index="${index}">${BTN_ICONS.edit}<span>編集</span></button>
          <button type="button" class="mini-btn delete" data-action="delete" data-index="${index}">${BTN_ICONS.trash}<span>削除</span></button>
        </div>
        <form class="inline-edit-form" data-id="${card.id}">
          <label class="field inline-field">
            <div class="field-header">
              <span>表</span>
              <button type="button" class="text-format-btn" title="選択範囲をハイライト (Ctrl+H)">ハイライト</button>
            </div>
            <textarea name="front" rows="2" placeholder="表">${escapeHtml(card.front)}</textarea>
          </label>
          <label class="field inline-field">
            <div class="field-header">
              <span>裏</span>
              <button type="button" class="text-format-btn" title="選択範囲をハイライト (Ctrl+H)">ハイライト</button>
            </div>
            <textarea name="back" rows="2" placeholder="裏">${escapeHtml(card.back)}</textarea>
          </label>
          <div class="inline-edit-actions">
            <button type="submit" class="mini-btn primary-btn inline-save-btn" data-action="save">${BTN_ICONS.check}<span>保存</span></button>
            <button type="button" class="mini-btn cancel-btn inline-cancel-btn" data-action="cancel" data-index="${index}">${BTN_ICONS.cancel}<span>中止</span></button>
          </div>
        </form>
        ${listShowHistory && hasHistory ? `
          <div class="history-line">
            <span>暗記率: ${rateText}</span>
            <span>学習 ${card.viewCount || 0}回</span>
            <span>反転 ${card.flipCount || 0}回</span>
            ${card.lastStudiedAt ? `<span>最終 ${formatShortDate(card.lastStudiedAt)}</span>` : ""}
          </div>
        ` : ""}
      </div>
    `;
  }).join("");

  els.cardList.onchange = (event) => {
    const checkbox = event.target.closest(".list-select-checkbox");
    if (!checkbox) return;
    const cardId = checkbox.dataset.cardId;
    if (!cardId) return;
    if (checkbox.checked) selectedCardIds.add(cardId);
    else selectedCardIds.delete(cardId);
    bulkDeleteConfirming = false;
    checkbox.closest(".list-item")?.classList.toggle("is-selected", checkbox.checked);
    renderBulkSelectionBar();
  };

  els.cardList.onclick = async (event) => {
    if (event.target.closest(".list-select-checkbox")) return;
    const button = event.target.closest("button");
    if (!button || !els.cardList.contains(button)) {
      if (isListSelectMode && !event.target.closest(".inline-edit-form")) {
        const row = event.target.closest(".list-item");
        const cb = row?.querySelector(".list-select-checkbox");
        if (cb) {
          cb.checked = !cb.checked;
          cb.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
      return;
    }
    const action = button.dataset.action;
    if (!action) return;
    const index = Number(button.dataset.index);
    const card = filteredCards[index];

    if (action === "edit") {
      const row = button.closest(".list-item");
      if (row) {
        closeAllInlineEdits(row);
        const isOpening = row.classList.toggle("editing-inline");
        if (isOpening) {
          row.querySelectorAll(".inline-edit-form textarea").forEach((ta) => {
            autoResizeTextarea(ta);
          });
          row.querySelector(".inline-edit-form textarea")?.focus();
        }
      }
      return;
    }

    if (action === "cancel") {
      const row = button.closest(".list-item");
      if (row) {
        row.classList.remove("editing-inline");
        const frontTa = row.querySelector("textarea[name='front']");
        const backTa = row.querySelector("textarea[name='back']");
        if (frontTa && card) frontTa.value = card.front;
        if (backTa && card) backTa.value = card.back;
      }
      return;
    }

    if (action === "delete") {
      const miniActions = button.closest(".mini-actions");
      if (miniActions) {
        miniActions.innerHTML = `
          <button type="button" class="mini-btn confirm-delete" data-action="confirm-delete" data-index="${index}">${BTN_ICONS.trash}<span>本当に削除</span></button>
          <button type="button" class="mini-btn cancel-delete" data-action="cancel-delete" data-index="${index}">${BTN_ICONS.cancel}<span>中止</span></button>
        `;
      }
      return;
    }

    if (action === "cancel-delete") {
      const miniActions = button.closest(".mini-actions");
      if (miniActions) {
        miniActions.innerHTML = `
          <button type="button" class="mini-btn" data-action="edit" data-index="${index}">${BTN_ICONS.edit}<span>編集</span></button>
          <button type="button" class="mini-btn delete" data-action="delete" data-index="${index}">${BTN_ICONS.trash}<span>削除</span></button>
        `;
      }
      return;
    }

    if (action === "confirm-delete") {
      if (!card) return;
      button.disabled = true;
      await saveWithStatus(() => deleteDoc(cardDoc(card.id)));
      showUndo("カードを削除", () => setDoc(cardDoc(card.id), cardToDoc(card)));
      return;
    }
  };
  els.cardList.querySelectorAll(".inline-edit-form").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const front = form.elements.front.value.trim();
      const back = form.elements.back.value.trim();
      if (!front || !back) return;
      const targetCard = allCards.find((item) => item.id === form.dataset.id);
      const prevFront = targetCard?.front;
      const prevBack = targetCard?.back;
      const changed = targetCard && (prevFront !== front || prevBack !== back);
      const btn = form.querySelector(".inline-save-btn") || form.querySelector("button[type='submit']");
      if (btn) btn.disabled = true;
      const row = form.closest(".list-item");
      try {
        await saveWithStatus(() => updateDoc(cardDoc(form.dataset.id), { front, back, updatedAt: serverTimestamp() }));
        row?.classList.remove("editing-inline");
        if (changed) {
          showUndo("カード編集", () => updateDoc(cardDoc(form.dataset.id), {
            front: prevFront,
            back: prevBack,
            updatedAt: serverTimestamp(),
          }));
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  });
  els.cardList.querySelectorAll(".inline-edit-form textarea").forEach((textarea) => {
    textarea.addEventListener("input", () => autoResizeTextarea(textarea));
    textarea.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        textarea.closest("form")?.requestSubmit();
      }
      if (event.key === "Escape") {
        event.preventDefault();
        const row = textarea.closest(".list-item");
        row?.classList.remove("editing-inline");
      }
    });
  });
  if (canDrag) {
    setupListDrag();
  }
}

function setupListDrag() {
  els.cardList.querySelectorAll(".drag-handle[draggable='true']").forEach((handle) => {
    handle.addEventListener("dragstart", (event) => {
      const item = handle.closest(".list-item");
      if (!item) return;
      dragCardId = item.dataset.id;
      item.classList.add("dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", dragCardId);
      if (event.dataTransfer.setDragImage) {
        event.dataTransfer.setDragImage(item, 20, 20);
      }
    });

    handle.addEventListener("dragend", () => {
      dragCardId = null;
      clearDragTargets();
    });
  });

  els.cardList.querySelectorAll(".list-item").forEach((item) => {
    item.addEventListener("dragover", (event) => {
      if (!dragCardId || item.dataset.id === dragCardId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      clearDragTargets(item);
      const rect = item.getBoundingClientRect();
      const before = event.clientY < rect.top + rect.height / 2;
      item.classList.remove(before ? "drag-over-after" : "drag-over-before");
      item.classList.add(before ? "drag-over-before" : "drag-over-after");
      item.dataset.dropPosition = before ? "before" : "after";
    });

    item.addEventListener("dragleave", (event) => {
      if (!item.contains(event.relatedTarget)) {
        item.classList.remove("drag-over-before", "drag-over-after");
        delete item.dataset.dropPosition;
      }
    });

    item.addEventListener("drop", async (event) => {
      if (!dragCardId || dragCardId === item.dataset.id) return;
      event.preventDefault();
      const targetId = item.dataset.id;
      const position = item.dataset.dropPosition || "before";
      clearDragTargets();
      await reorderCards(dragCardId, targetId, position);
      dragCardId = null;
    });
  });
}

function clearDragTargets(exceptItem = null) {
  els.cardList.querySelectorAll(".dragging, .drag-over-before, .drag-over-after").forEach((item) => {
    if (item !== exceptItem) {
      item.classList.remove("drag-over-before", "drag-over-after");
      delete item.dataset.dropPosition;
    }
    if (!dragCardId && item !== exceptItem) {
      item.classList.remove("dragging");
    }
  });
}

async function reorderCards(sourceId, targetId, position) {
  const nextCards = getOrderedDeckCards();
  const previous = nextCards.map((card) => ({ id: card.id, order: card.order }));
  const from = nextCards.findIndex((card) => card.id === sourceId);
  const to = nextCards.findIndex((card) => card.id === targetId);
  if (from < 0 || to < 0) return;
  const [moved] = nextCards.splice(from, 1);
  const targetIndex = nextCards.findIndex((card) => card.id === targetId);
  nextCards.splice(position === "after" ? targetIndex + 1 : targetIndex, 0, moved);

  const baseOrder = Date.now();
  const operations = nextCards.map((card, index) => (batch) => {
    batch.update(cardDoc(card.id), { order: baseOrder + index, updatedAt: serverTimestamp() });
  });
  cards = nextCards.map((card, index) => ({ ...card, order: baseOrder + index }));
  studyOrder = [];
  allCards = allCards.map((card) => cards.find((item) => item.id === card.id) || card);
  render();
  await commitBatchedOperations(operations);
  showUndo("並び替え", () => commitBatchedOperations(
    previous.map((item) => (batch) => batch.update(cardDoc(item.id), { order: item.order, updatedAt: serverTimestamp() }))
  ));
}

function renderDuplicateWarning() {
  const duplicates = [...getDuplicateMap().entries()];
  if (!duplicates.length) {
    els.duplicateWarning.hidden = true;
    els.duplicateWarning.innerHTML = "";
    return;
  }

  els.duplicateWarning.hidden = false;
  els.duplicateWarning.innerHTML = `
    <strong>表面の重複</strong>
    <span>${duplicates.map(([, items]) => escapeHtml(items[0].front)).join("、")}</span>
    <button type="button" class="mini-btn" id="dedupe-deck-btn">重複整理</button>
  `;
  document.getElementById("dedupe-deck-btn")?.addEventListener("click", dedupeCurrentDeck);
}

async function dedupeCurrentDeck() {
  const seen = new Set();
  const toDelete = [];
  getOrderedDeckCards().forEach((card) => {
    const key = normalizeFront(card.front);
    if (!key) return;
    if (seen.has(key)) {
      toDelete.push(card);
    } else {
      seen.add(key);
    }
  });
  if (!toDelete.length) return;
  await commitBatchedOperations(toDelete.map((card) => (batch) => batch.delete(cardDoc(card.id))));
  showUndo(`重複カードを整理（${toDelete.length}枚削除）`, () => commitBatchedOperations(
    toDelete.map((card) => (batch) => batch.set(cardDoc(card.id), cardToDoc(card)))
  ));
}

function getDuplicateMap() {
  const map = new Map();
  getOrderedDeckCards().forEach((card) => {
    const key = normalizeFront(card.front);
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(card);
  });
  return new Map([...map.entries()].filter(([, items]) => items.length > 1));
}

function getOrderedDeckCards() {
  return allCards.filter((card) => card.deckId === currentDeckId);
}

function normalizeFront(value) {
  const stripped = stripHighlightSyntax(value || "");
  return stripped.trim().toLowerCase().replace(/\s+/g, " ");
}

function moveCard(step, direction = step > 0 ? "left" : "right") {
  if (!cards.length) return;
  animateCard(direction);
  currentIndex = (currentIndex + step + cards.length) % cards.length;
  showingBack = false;
  renderCard();
}

function resetSwipeHints() {
  if (els.swipeHintLeft) els.swipeHintLeft.style.opacity = "0";
  if (els.swipeHintRight) els.swipeHintRight.style.opacity = "0";
}

function startFlick(event) {
  if (isCardBusy) return;
  if (event.target.closest(".card-quick-edit-btn") || event.target.closest(".card-highlight.is-cloze")) return;
  if (!cards.length) return;
  if (event.isPrimary === false) return;
  if (event.button !== undefined && event.button !== 0) return;

  pointerTracking = true;
  isDraggingCard = false;
  cardActivePointerId = event.pointerId;
  pointerStartX = event.clientX;
  pointerStartY = event.clientY;
  pointerStartTime = Date.now();
  els.flashcard.dataset.dragged = "false";
  try {
    els.flashcard.setPointerCapture?.(event.pointerId);
  } catch (_) {}
}

function moveFlick(event) {
  if (!pointerTracking || event.pointerId !== cardActivePointerId) return;
  const dx = event.clientX - pointerStartX;
  const dy = event.clientY - pointerStartY;
  const dist = Math.hypot(dx, dy);

  if (!isDraggingCard && dist < 6) return;

  if (!isDraggingCard) {
    isDraggingCard = true;
    els.flashcard.dataset.dragged = "true";
    els.flashcard.classList.add("is-dragging");
  }

  if (event.cancelable) {
    event.preventDefault();
  }

  const limited = Math.max(-140, Math.min(140, dx));
  els.flashcard.style.transform = `translateX(${limited}px) rotate(${limited / 14}deg)`;

  if (dx > 0) {
    const opacity = Math.min(1, Math.max(0, (dx - 8) / 50));
    if (els.swipeHintRight) els.swipeHintRight.style.opacity = String(opacity);
    if (els.swipeHintLeft) els.swipeHintLeft.style.opacity = "0";
  } else {
    const opacity = Math.min(1, Math.max(0, (-dx - 8) / 50));
    if (els.swipeHintLeft) els.swipeHintLeft.style.opacity = String(opacity);
    if (els.swipeHintRight) els.swipeHintRight.style.opacity = "0";
  }
}

function endFlick(event) {
  if (!pointerTracking || (event.pointerId !== undefined && event.pointerId !== cardActivePointerId)) return;
  pointerTracking = false;
  els.flashcard.classList.remove("is-dragging");
  resetSwipeHints();
  try {
    if (els.flashcard.hasPointerCapture?.(event.pointerId)) {
      els.flashcard.releasePointerCapture(event.pointerId);
    }
  } catch (_) {}
  cardActivePointerId = null;

  const dx = event.clientX - pointerStartX;
  const dy = event.clientY - pointerStartY;
  const dt = Math.max(1, Date.now() - pointerStartTime);
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const vx = absDx / dt;

  const isFastFlick = dt <= 350 && absDx >= 30 && (vx >= 0.25 || absDx >= absDy * 0.7);
  const isFarDrag = absDx >= 45 && absDx >= absDy * 0.7;

  if (isFastFlick || isFarDrag) {
    els.flashcard.style.transform = "";
    if (dx > 0) {
      swipeMarkCard(true);
    } else {
      swipeMarkCard(false);
    }
  } else {
    els.flashcard.style.transform = "";
  }
}

function cancelFlick(event) {
  if (event && event.pointerId !== undefined && cardActivePointerId !== null && event.pointerId !== cardActivePointerId) return;
  pointerTracking = false;
  isDraggingCard = false;
  els.flashcard.classList.remove("is-dragging");
  resetSwipeHints();
  els.flashcard.style.transform = "";
  try {
    if (event?.pointerId && els.flashcard.hasPointerCapture?.(event.pointerId)) {
      els.flashcard.releasePointerCapture(event.pointerId);
    }
  } catch (_) {}
  cardActivePointerId = null;
}

let cardSwipeHistory = [];

async function swipeMarkCard(isKnown) {
  if (isCardBusy) return;
  const card = cards[currentIndex];
  if (!card) return;
  isCardBusy = true;

  cardSwipeHistory.push({
    cardId: card.id,
    prevIndex: currentIndex,
    prevCardState: {
      known: card.known || false,
      knownCount: card.knownCount || 0,
      lastKnownAt: card.lastKnownAt || null,
      lastStudiedAt: card.lastStudiedAt || null,
    },
  });

  animateCardAction(isKnown ? "known" : "unknown");

  const data = {
    known: isKnown,
    knownCount: isKnown ? (card.knownCount || 0) + 1 : (card.knownCount || 0),
    lastStudiedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (isKnown) data.lastKnownAt = serverTimestamp();

  card.known = isKnown;
  if (isKnown) card.knownCount = (card.knownCount || 0) + 1;

  window.setTimeout(() => {
    els.flashcard.classList.remove("flick-known", "flick-unknown");
    els.flashcard.style.transform = "";
    if (cards.length > 1) {
      currentIndex = (currentIndex + 1) % cards.length;
    }
    showingBack = false;
    render();
    isCardBusy = false;
  }, 200);

  await saveWithStatus(() => updateDoc(cardDoc(card.id), data), { silent: true });
}

async function undoCardSwipe() {
  if (!cardSwipeHistory.length) return;
  const last = cardSwipeHistory.pop();
  const { cardId, prevIndex, prevCardState } = last;
  const card = cards.find((c) => c.id === cardId) || allCards.find((c) => c.id === cardId);
  if (card) {
    card.known = prevCardState.known;
    card.knownCount = prevCardState.knownCount;
    card.lastKnownAt = prevCardState.lastKnownAt;
    card.lastStudiedAt = prevCardState.lastStudiedAt;

    saveWithStatus(() => updateDoc(cardDoc(card.id), {
      known: card.known,
      knownCount: card.knownCount,
      lastStudiedAt: card.lastStudiedAt,
      updatedAt: serverTimestamp(),
    }), { silent: true }).catch(() => {});
  }
  currentIndex = prevIndex;
  showingBack = false;
  render();
}

function handleKeyboard(event) {
  if ((event.ctrlKey || event.metaKey) && (event.key === "h" || event.key === "H")) {
    const active = document.activeElement;
    if (active && active.tagName === "TEXTAREA") {
      event.preventDefault();
      toggleHighlightInTextarea(active);
      return;
    }
  }

  if (els.aiPromptModal && !els.aiPromptModal.hidden) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAiPromptModal();
    }
    return;
  }

  if (els.combineModal && !els.combineModal.hidden) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCombineModal();
    }
    return;
  }

  if (els.exportModal && !els.exportModal.hidden) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeExportModal();
    }
    return;
  }

  if (els.cardEditModal && !els.cardEditModal.hidden) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCardEditModal();
    }
    return;
  }

  const active = document.activeElement;
  const typing = active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName);
  if (typing) return;

  if ((event.ctrlKey || event.metaKey) && (event.key === "z" || event.key === "Z")) {
    if (currentView === "study" && mode === "cards" && cardSwipeHistory.length > 0) {
      event.preventDefault();
      undoCardSwipe();
      return;
    }
    if (currentView === "study" && mode === "drill" && drillState.view === "play" && drillHistory.length > 0) {
      event.preventDefault();
      undoDrillAction();
      return;
    }
    if (undoStack.length > 0) {
      event.preventDefault();
      runUndo();
      return;
    }
  }

  if (currentView !== "study") return;

  if (mode === "cards") {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      swipeMarkCard(false);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      swipeMarkCard(true);
    } else if (event.key === " ") {
      event.preventDefault();
      if (cards.length) flipCard();
    } else if (event.key === "z" || event.key === "Z") {
      event.preventDefault();
      undoCardSwipe();
    } else if (event.key === "e" || event.key === "E") {
      event.preventDefault();
      if (cards.length) openCardEditModal();
    }
  } else if (mode === "drill" && drillState.view === "play") {
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
      event.preventDefault();
      handleDrillAnswer(false);
    } else if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
      event.preventDefault();
      handleDrillAnswer(true);
    } else if (event.key === " ") {
      event.preventDefault();
      flipDrillCard();
    } else if (event.key === "z" || event.key === "Z" || event.key === "Backspace") {
      event.preventDefault();
      undoDrillAction();
    } else if (event.key === "e" || event.key === "E") {
      event.preventDefault();
      openCardEditModal();
    } else if (event.key === "Escape") {
      event.preventDefault();
      pauseDrillSession();
    }
  }
}

function animateCardAction(type) {
  els.flashcard.classList.remove("flick-known", "flick-unknown", "flick-left", "flick-right");
  void els.flashcard.offsetWidth;
  if (type === "known") {
    els.flashcard.classList.add("flick-known");
  } else if (type === "unknown") {
    els.flashcard.classList.add("flick-unknown");
  }
}

function animateCard(direction) {
  els.flashcard.classList.remove("flick-left", "flick-right");
  void els.flashcard.offsetWidth;
  els.flashcard.classList.add(direction === "left" ? "flick-left" : "flick-right");
  window.setTimeout(() => {
    els.flashcard.classList.remove("flick-left", "flick-right");
  }, 260);
}

function shuffleCards() {
  studyOrder = cards.map((card) => card.id);
  studyOrder = shuffleArray(studyOrder);
  currentIndex = 0;
  showingBack = false;
  render();
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function closeEditAddPanel() {
  if (els.editAddPanel && !els.editAddPanel.hidden) {
    els.editAddPanel.hidden = true;
    if (els.editAddBtn) {
      els.editAddBtn.textContent = "追加";
    }
    closeAllInlineEdits();
  }
}

function toggleEditAddPanel() {
  const nextOpen = els.editAddPanel.hidden;
  els.editAddPanel.hidden = !nextOpen;
  els.editAddBtn.textContent = nextOpen ? "閉じる" : "追加";
  if (nextOpen) {
    renderImportPreview();
    els.frontInput.focus();
  }
}

async function resetKnown() {
  const knownCards = getOrderedDeckCards().filter((card) => card.known);
  if (!knownCards.length) return;
  const resetIds = knownCards.map((card) => card.id);
  await commitBatchedOperations(resetIds.map((id) => (batch) => {
    batch.update(cardDoc(id), { known: false, updatedAt: serverTimestamp() });
  }));
  showUndo("暗記状態をリセット", () => commitBatchedOperations(resetIds.map((id) => (batch) => {
    batch.update(cardDoc(id), { known: true, updatedAt: serverTimestamp() });
  })));
}

async function addCard(event) {
  event.preventDefault();
  const front = els.frontInput.value.trim();
  const back = els.backInput.value.trim();
  if (!front || !back) return;

  const btn = els.addForm.querySelector("button[type='submit']");
  btn.disabled = true;
  try {
    const docRef = await saveWithStatus(() => addDoc(cardCollection(), {
      front,
      back,
      known: false,
      deckId: currentDeckId,
      order: Date.now(),
      drillAttempts: 0,
      drillSuccesses: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    showUndo("カードを追加", () => deleteDoc(cardDoc(docRef.id)));
    els.addForm.reset();
    els.frontInput.style.height = "";
    els.backInput.style.height = "";
    els.frontInput.focus();
  } catch {
    showToast("追加に失敗しました", "error");
  } finally {
    btn.disabled = false;
  }
}

async function addBulkCards() {
  const nextCards = getImportPreviewCards();

  if (!nextCards.length) return;
  els.bulkAddBtn.disabled = true;
  try {
    const baseOrder = Date.now();
    const createdIds = [];
    const operations = nextCards.map((card, index) => {
      const ref = doc(cardCollection());
      createdIds.push(ref.id);
      return (batch) => {
        batch.set(ref, {
          ...card,
          deckId: currentDeckId,
          order: baseOrder + index,
          drillAttempts: 0,
          drillSuccesses: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      };
    });
    await commitBatchedOperations(operations);
    showUndo(`一括追加（${createdIds.length}枚）`, () => deleteCardsByIds(createdIds));
    els.bulkInput.value = "";
    renderImportPreview();
  } catch {
    showToast("一括追加に失敗しました", "error");
  } finally {
    els.bulkAddBtn.disabled = false;
  }
}

function cleanBulkImportText(text) {
  let cleaned = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  const fenceMatch = cleaned.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```$/);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  return cleaned;
}

function parseCardText(text, filename = "") {
  const cleaned = cleanBulkImportText(text);
  const isTsv = filename.toLowerCase().endsWith(".tsv") || cleaned.includes("\t");
  const delim = isTsv ? "\t" : ",";
  return parseRows(cleaned, delim)
    .map((row) => rowToCard(row, delim))
    .filter(Boolean);
}

function getImportPreviewCards() {
  const termSeparator = getSeparator("term-separator", els.termCustomInput);
  const cardSeparator = getSeparator("card-separator", els.cardCustomInput);
  if (!termSeparator || !cardSeparator) return [];
  const cleaned = cleanBulkImportText(els.bulkInput.value);
  if (!cleaned) return [];

  let parsed = parseCardsWithSeparators(cleaned, termSeparator, cardSeparator);
  if (!parsed.length && (cleaned.startsWith("[") || cleaned.startsWith("{"))) {
    const jsonCards = parseRawImportedCards(cleaned, "bulk.json");
    if (jsonCards.length) parsed = jsonCards;
  }
  return applyDuplicatePolicy(parsed);
}

function renderImportPreview() {
  const previewCards = getImportPreviewCards();
  els.bulkPreviewCount.textContent = previewCards.length;
  els.bulkAddBtn.disabled = previewCards.length === 0;

  if (!previewCards.length) {
    const raw = cleanBulkImportText(els.bulkInput?.value || "");
    const termSeparator = getSeparator("term-separator", els.termCustomInput);
    if (raw && termSeparator === "\t" && !raw.includes("\t")) {
      els.bulkPreview.className = "bulk-preview-warn";
      els.bulkPreview.textContent = "タブ（Tab）が見つかりません。AI出力のタブがスペースに変換された場合は、「単語と意味の間」で「カスタム」を選び区切り文字を指定するか、JSON形式で貼り付けてください。";
      return;
    }
    els.bulkPreview.className = "bulk-preview-empty";
    els.bulkPreview.textContent = "プレビューなし";
    return;
  }

  els.bulkPreview.className = "bulk-preview-list";
  els.bulkPreview.innerHTML = previewCards.slice(0, 6).map((card) => `
    <div class="bulk-preview-row">
      <span>${formatCardText(card.front)}</span>
      <span>${formatCardText(card.back)}</span>
    </div>
  `).join("") + (previewCards.length > 6 ? `<div class="bulk-preview-more">ほか ${previewCards.length - 6}枚</div>` : "");
}

function getSeparator(name, customInput) {
  const value = document.querySelector(`input[name='${name}']:checked`)?.value;
  if (value === "tab") return "\t";
  if (value === "comma") return ",";
  if (value === "newline") return "\n";
  if (value === "semicolon") return ";";
  if (value === "custom") return customInput.value;
  return "";
}

function selectCustomSeparator(name) {
  const custom = document.querySelector(`input[name='${name}'][value='custom']`);
  if (custom) custom.checked = true;
  renderImportPreview();
}

function parseCardsWithSeparators(text, termSeparator, cardSeparator) {
  return splitRespectingQuotes(text, cardSeparator)
    .map((chunk) => splitRespectingQuotes(chunk, termSeparator))
    .map(rowToCard)
    .filter(Boolean);
}

function splitRespectingQuotes(text, delimiter) {
  if (!delimiter) return [text];
  const normalized = delimiter === "\n" ? text.replace(/\r\n/g, "\n").replace(/\r/g, "\n") : text;
  const parts = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    const next = normalized[i + 1];

    if (char === '"') {
      if (quoted && next === '"') {
        cell += '"';
        i++;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (!quoted && normalized.slice(i, i + delimiter.length) === delimiter) {
      parts.push(cell);
      cell = "";
      i += delimiter.length - 1;
      continue;
    }

    cell += char;
  }

  parts.push(cell);
  return parts.filter((part) => part.trim());
}

function parseRows(text, delimiter = null) {
  const delim = delimiter || (text.includes("\t") ? "\t" : ",");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"') {
      if (quoted && next === '"') {
        cell += '"';
        i++;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (!quoted && (char === delim || (delim === "," && char === "\t"))) {
      row.push(cell);
      cell = "";
      continue;
    }

    if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && next === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }

    cell += char;
  }

  row.push(cell);
  rows.push(row);
  return rows.filter((items) => items.some((item) => item.trim()));
}

function rowToCard(row, delim = ",") {
  const [front, ...rest] = row;
  const back = rest.join(delim === "\t" ? "\t" : ",").trim();
  if (!front?.trim() || !back) return null;
  if (front.trim().toLowerCase() === "front" && back.toLowerCase() === "back") return null;
  return { front: front.trim(), back, known: false, drillAttempts: 0, drillSuccesses: 0 };
}

/* ==========================================================================
   Combine Decks Implementation
   ========================================================================== */

function openCombineModal(initialDeckId = null) {
  if (decks.length < 2) {
    showToast("結合するにはカード集が2つ以上必要です。（カード集を追加してください）", "error");
    return;
  }

  els.combineDeckList.innerHTML = decks.map((deck) => {
    const deckCards = allCards.filter((c) => c.deckId === deck.id);
    const isChecked = initialDeckId ? deck.id === initialDeckId : false;
    return `
      <label class="combine-deck-item">
        <input type="checkbox" name="combine-deck-choice" value="${escapeHtml(deck.id)}" ${isChecked ? "checked" : ""}>
        <span class="combine-deck-name">${escapeHtml(deck.name)}</span>
        <span class="combine-deck-count">${deckCards.length}枚</span>
      </label>
    `;
  }).join("");

  els.combineDeckList.querySelectorAll("input[name='combine-deck-choice']").forEach((cb) => {
    cb.addEventListener("change", updateCombineSummary);
  });

  els.combineSkipDuplicates.checked = true;
  els.combineKeepOriginals.checked = true;
  els.combineInheritProgress.checked = true;
  els.combineNameInput.value = "";

  updateCombineSummary();
  els.combineModal.hidden = false;
  els.combineNameInput.focus();
}

function closeCombineModal() {
  if (els.combineModal) {
    els.combineModal.hidden = true;
  }
}

function setCombineAllSelection(selected) {
  els.combineDeckList.querySelectorAll("input[name='combine-deck-choice']").forEach((cb) => {
    cb.checked = selected;
  });
  updateCombineSummary();
}

function getSelectedCombineDeckIds() {
  const checkboxes = els.combineDeckList.querySelectorAll("input[name='combine-deck-choice']:checked");
  return Array.from(checkboxes).map((cb) => cb.value);
}

function updateCombineSummary() {
  const selectedIds = getSelectedCombineDeckIds();
  const selectedDecks = decks.filter((d) => selectedIds.includes(d.id));
  const totalCards = allCards.filter((c) => selectedIds.includes(c.deckId)).length;

  els.combineSelectionSummary.textContent = `選択中: ${selectedDecks.length}個のカード集 (計 ${totalCards}枚)`;

  if (selectedDecks.length >= 2) {
    const currentName = els.combineNameInput.value.trim();
    const isAutoName = !currentName || currentName.includes(" + ") || currentName === "結合カード集";
    if (isAutoName) {
      const suggested = selectedDecks.map((d) => d.name).join(" + ");
      els.combineNameInput.value = suggested.length > 28 ? `${suggested.slice(0, 27)}…` : suggested;
    }
  }
}

async function executeCombineDecks(event) {
  event.preventDefault();
  const selectedIds = getSelectedCombineDeckIds();
  if (selectedIds.length < 2) {
    showToast("結合するカード集を2つ以上選択してください。", "error");
    return;
  }

  const name = els.combineNameInput.value.trim();
  if (!name) return;

  const keepOriginals = els.combineKeepOriginals.checked;
  if (!keepOriginals) {
    if (!confirm(`元のカード集（${selectedIds.length}個）は削除されます。結合を続行しますか？`)) {
      return;
    }
  }

  const skipDuplicates = els.combineSkipDuplicates.checked;
  const inheritProgress = els.combineInheritProgress.checked;

  els.combineSubmitBtn.disabled = true;

  try {
    let candidateCards = [];
    selectedIds.forEach((deckId) => {
      const deckCards = allCards
        .filter((c) => c.deckId === deckId)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      candidateCards.push(...deckCards);
    });

    if (skipDuplicates) {
      const seen = new Set();
      candidateCards = candidateCards.filter((card) => {
        const key = normalizeFront(card.front);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    const newDeckId = `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const newDeck = { id: newDeckId, name };

    const baseOrder = Date.now();
    const createdCards = candidateCards.map((card, index) => ({
      front: card.front,
      back: card.back,
      known: inheritProgress ? Boolean(card.known) : false,
      deckId: newDeckId,
      order: baseOrder + index,
      viewCount: inheritProgress ? Number(card.viewCount || 0) : 0,
      flipCount: inheritProgress ? Number(card.flipCount || 0) : 0,
      knownCount: inheritProgress ? Number(card.knownCount || 0) : 0,
      drillAttempts: inheritProgress ? Number(card.drillAttempts || 0) : 0,
      drillSuccesses: inheritProgress ? Number(card.drillSuccesses || 0) : 0,
    }));

    const prevDecks = decks.map((d) => ({ ...d }));
    const prevDeckId = currentDeckId;
    const prevView = currentView;
    const cardsToDelete = !keepOriginals ? allCards.filter((c) => selectedIds.includes(c.deckId)) : [];
    const createdCardIds = [];

    const operations = [];

    createdCards.forEach((card) => {
      const ref = doc(cardCollection());
      createdCardIds.push(ref.id);
      operations.push((batch) => {
        batch.set(ref, {
          ...card,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    });

    cardsToDelete.forEach((card) => {
      operations.push((batch) => {
        batch.delete(cardDoc(card.id));
      });
    });

    await commitBatchedOperations(operations);

    if (!keepOriginals) {
      decks = decks.filter((d) => !selectedIds.includes(d.id));
    }
    decks.push(newDeck);
    currentDeckId = newDeckId;
    currentView = "study";
    currentIndex = 0;
    showingBack = false;
    studyOrder = [];
    drillState.view = "start";

    await saveDeckSettings();
    closeCombineModal();
    render();

    showUndo(`カード集「${name}」を作成（${createdCards.length}枚）`, async () => {
      const undoOps = [
        ...createdCardIds.map((id) => (batch) => batch.delete(cardDoc(id))),
        ...cardsToDelete.map((card) => (batch) => batch.set(cardDoc(card.id), cardToDoc(card))),
      ];
      await commitBatchedOperations(undoOps);
      decks = prevDecks.map((d) => ({ ...d }));
      currentDeckId = prevDeckId;
      currentView = prevView;
      currentIndex = 0;
      studyOrder = [];
      await saveDeckSettings();
    });
  } catch (err) {
    console.error(err);
    showToast("結合処理に失敗しました。", "error");
  } finally {
    els.combineSubmitBtn.disabled = false;
  }
}

/* ==========================================================================
   Export / Share Implementation
   ========================================================================== */

function openExportModal(initialScope = "current", isCurrentDeckOnly = false) {
  const currentDeck = decks.find((d) => d.id === currentDeckId) || decks[0] || { id: DEFAULT_DECK_ID, name: "マイカード" };
  const currentDeckCards = allCards.filter((c) => c.deckId === (currentDeck?.id || ""));

  if (isCurrentDeckOnly && currentDeck) {
    els.exportDeckScope.innerHTML = `<option value="current">このカード集（${escapeHtml(currentDeck.name)}: ${currentDeckCards.length}枚）</option>`;
    els.exportDeckScope.value = "current";
    els.exportDeckScope.hidden = true;
    if (els.exportDeckScopeFixed) {
      els.exportDeckScopeFixed.hidden = false;
      els.exportDeckScopeFixed.textContent = `${currentDeck.name}（${currentDeckCards.length}枚）`;
    }
    if (els.exportModalDesc) {
      els.exportModalDesc.textContent = `「${currentDeck.name}」（${currentDeckCards.length}枚）を書き出し・共有します。`;
    }
    els.exportMultiDeckBox.hidden = true;
    els.exportDedupeLabel.hidden = true;
  } else {
    if (els.exportDeckScopeFixed) {
      els.exportDeckScopeFixed.hidden = true;
    }
    els.exportDeckScope.hidden = false;
    if (els.exportModalDesc) {
      els.exportModalDesc.textContent = "友だちへの共有や他アプリ連携用に、カード集を書き出せます。";
    }

    let optionsHtml = "";
    optionsHtml += `<option value="all">全カード集（全 ${allCards.length}枚）</option>`;
    optionsHtml += `<option value="multiple">複数選択（結合して書き出し）</option>`;

    decks.forEach((deck) => {
      const count = allCards.filter((c) => c.deckId === deck.id).length;
      optionsHtml += `<option value="deck:${escapeHtml(deck.id)}">${escapeHtml(deck.name)}（${count}枚）</option>`;
    });

    els.exportDeckScope.innerHTML = optionsHtml;

    if (initialScope === "all" || !initialScope) {
      els.exportDeckScope.value = "all";
    } else if (initialScope === "multiple") {
      els.exportDeckScope.value = "multiple";
    } else if (initialScope.startsWith("deck:")) {
      els.exportDeckScope.value = initialScope;
    } else if (initialScope === "current" && currentDeck) {
      els.exportDeckScope.value = `deck:${currentDeck.id}`;
    } else {
      els.exportDeckScope.value = "all";
    }

    els.exportMultiDeckList.innerHTML = decks.map((deck) => {
      const count = allCards.filter((c) => c.deckId === deck.id).length;
      return `
        <label class="combine-deck-item">
          <input type="checkbox" name="export-multi-deck" value="${escapeHtml(deck.id)}" checked>
          <span class="combine-deck-name">${escapeHtml(deck.name)}</span>
          <span class="combine-deck-count">${count}枚</span>
        </label>
      `;
    }).join("");

    els.exportMultiDeckList.querySelectorAll("input[name='export-multi-deck']").forEach((cb) => {
      cb.addEventListener("change", updateExportPreview);
    });
  }

  handleExportScopeChange();
  els.exportFeedbackMsg.textContent = "";
  els.exportModal.hidden = false;
}

function closeExportModal() {
  if (els.exportModal) {
    els.exportModal.hidden = true;
  }
}

function handleExportScopeChange() {
  const isMulti = !els.exportDeckScope.hidden && els.exportDeckScope.value === "multiple";
  els.exportMultiDeckBox.hidden = !isMulti;
  els.exportDedupeLabel.hidden = els.exportDeckScope.hidden || (!isMulti && els.exportDeckScope.value !== "all");
  updateExportPreview();
}

function setExportMultiAllSelection(selected) {
  els.exportMultiDeckList.querySelectorAll("input[name='export-multi-deck']").forEach((cb) => {
    cb.checked = selected;
  });
  updateExportPreview();
}

function computeExportData() {
  const scope = els.exportDeckScope.value;
  let targetDeckName = "カード集";
  let targetCards = [];

  if (scope === "current") {
    const deck = decks.find((d) => d.id === currentDeckId) || decks[0];
    targetDeckName = deck?.name || "単語カード";
    targetCards = allCards.filter((c) => c.deckId === deck?.id);
  } else if (scope.startsWith("deck:")) {
    const deckId = scope.slice(5);
    const deck = decks.find((d) => d.id === deckId);
    targetDeckName = deck?.name || "単語カード";
    targetCards = allCards.filter((c) => c.deckId === deckId);
  } else if (scope === "all") {
    targetDeckName = "全カード集";
    targetCards = [...allCards];
  } else if (scope === "multiple") {
    const checkedCheckboxes = Array.from(els.exportMultiDeckList.querySelectorAll("input[name='export-multi-deck']:checked"));
    const selectedIds = checkedCheckboxes.map((cb) => cb.value);
    const selectedDecks = decks.filter((d) => selectedIds.includes(d.id));
    targetDeckName = selectedDecks.map((d) => d.name).join(" + ") || "結合カード集";
    selectedIds.forEach((deckId) => {
      targetCards.push(...allCards.filter((c) => c.deckId === deckId));
    });
  }

  if (els.exportUnlearnedOnly.checked) {
    targetCards = targetCards.filter((c) => !c.known);
  }

  const shouldDedupe = (scope === "multiple" || scope === "all") && els.exportDedupe.checked;
  if (shouldDedupe) {
    const seen = new Set();
    targetCards = targetCards.filter((c) => {
      const key = normalizeFront(c.front);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  const includeHighlight = els.exportIncludeHighlight.checked;
  const format = els.exportFormatSelect.value;

  const processText = (text) => {
    if (!text) return "";
    return includeHighlight ? String(text) : stripHighlightSyntax(text);
  };

  let outputText = "";
  let fileExt = "txt";
  let mimeType = "text/plain;charset=utf-8";
  let tipText = "タブ区切りテキスト";

  if (format === "tsv") {
    fileExt = "tsv";
    mimeType = "text/tab-separated-values;charset=utf-8";
    tipText = "タブ区切りテキスト（Quizlet・スプレッドシート用）";
    outputText = targetCards.map((c) => {
      const front = escapeTsvCell(processText(c.front));
      const back = escapeTsvCell(processText(c.back));
      return `${front}\t${back}`;
    }).join("\n");
  } else if (format === "share") {
    fileExt = "txt";
    mimeType = "text/plain;charset=utf-8";
    tipText = "LINE・チャット共有用テキスト";
    const header = `【単語カード】${targetDeckName}（${targetCards.length}枚）\n────────────────`;
    const lines = targetCards.map((c, index) => {
      const front = processText(c.front);
      const back = processText(c.back);
      return `${index + 1}. ${front}\n${back}`;
    });
    outputText = [header, ...lines].join("\n\n");
  } else if (format === "csv") {
    fileExt = "csv";
    mimeType = "text/csv;charset=utf-8";
    tipText = "カンマ区切り CSV";
    outputText = targetCards.map((c) => {
      const front = escapeCsvCell(processText(c.front));
      const back = escapeCsvCell(processText(c.back));
      return `${front},${back}`;
    }).join("\n");
  } else if (format === "json") {
    fileExt = "json";
    mimeType = "application/json;charset=utf-8";
    tipText = "単語カード JSON 形式";
    const jsonData = {
      deckName: targetDeckName,
      exportedAt: new Date().toISOString(),
      cardCount: targetCards.length,
      cards: targetCards.map((c) => ({
        front: processText(c.front),
        back: processText(c.back),
        known: Boolean(c.known),
      })),
    };
    outputText = JSON.stringify(jsonData, null, 2);
  }

  const safeFilename = `${(targetDeckName || "flashcards").replace(/[\\/:*?"<>|]/g, "_")}.${fileExt}`;

  return {
    text: outputText,
    count: targetCards.length,
    filename: safeFilename,
    title: targetDeckName,
    mimeType,
    tipText,
  };
}

function escapeTsvCell(val) {
  const str = String(val || "");
  if (str.includes("\t") || str.includes("\n") || str.includes("\r") || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeCsvCell(val) {
  const str = String(val || "");
  return `"${str.replace(/"/g, '""')}"`;
}

function updateExportPreview() {
  const data = computeExportData();
  els.exportPreviewTextarea.value = data.text;
  els.exportPreviewCount.textContent = data.count;
  els.exportPreviewFormatTip.textContent = data.tipText;
  els.exportFeedbackMsg.textContent = "";

  const disabled = data.count === 0;
  els.exportCopyBtn.disabled = disabled;
  els.exportDownloadBtn.disabled = disabled;
  els.exportShareBtn.disabled = disabled;
}

async function copyExportToClipboard() {
  const data = computeExportData();
  if (!data.text) return;

  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(data.text);
    } else {
      els.exportPreviewTextarea.select();
      document.execCommand("copy");
    }
    showExportFeedback("クリップボードにコピーしました！");
  } catch (err) {
    showExportFeedback("コピーに失敗しました");
  }
}

function downloadExportFile() {
  const data = computeExportData();
  if (!data.text) return;

  const blob = new Blob([data.text], { type: data.mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = data.filename;
  link.click();
  URL.revokeObjectURL(url);
  showExportFeedback("ファイルを保存しました！");
}

async function shareExportCards() {
  const data = computeExportData();
  if (!data.text) return;

  if (navigator.share) {
    try {
      await navigator.share({
        title: data.title,
        text: data.text,
      });
      showExportFeedback("共有しました！");
      return;
    } catch (err) {
      if (err.name === "AbortError") return;
    }
  }
  await copyExportToClipboard();
}

function showExportFeedback(message) {
  if (els.exportFeedbackMsg) {
    els.exportFeedbackMsg.textContent = message;
    setTimeout(() => {
      if (els.exportFeedbackMsg.textContent === message) {
        els.exportFeedbackMsg.textContent = "";
      }
    }, 3000);
  }
}

function exportCards() {
  openExportModal("current", currentView === "study");
}

function importCards(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.addEventListener("load", () => {
    try {
      const rawCards = parseRawImportedCards(String(reader.result), file.name || "");
      if (!rawCards.length) {
        showToast("読み込めるカードが見つかりませんでした", "error");
        clearFileImportPreview();
        return;
      }
      pendingFileImport = {
        filename: file.name || "import",
        rawCards,
      };
      renderFileImportPreview();
    } finally {
      event.target.value = "";
    }
  });
  reader.readAsText(file);
}

function renderFileImportPreview() {
  if (!els.fileImportPreviewBox) return;
  if (!pendingFileImport || !pendingFileImport.rawCards.length) {
    els.fileImportPreviewBox.hidden = true;
    return;
  }

  const nextCards = applyDuplicatePolicy(pendingFileImport.rawCards);
  const skipped = pendingFileImport.rawCards.length - nextCards.length;

  els.fileImportPreviewBox.hidden = false;
  if (els.fileImportFilename) {
    els.fileImportFilename.textContent = pendingFileImport.filename;
  }
  if (els.fileImportSummary) {
    els.fileImportSummary.textContent = skipped > 0
      ? `${nextCards.length}枚追加（重複 ${skipped}枚スキップ）`
      : `${nextCards.length}枚追加`;
  }
  if (els.fileImportPreviewList) {
    if (!nextCards.length) {
      els.fileImportPreviewList.innerHTML = `<div class="bulk-preview-more">すべて重複のため追加対象がありません</div>`;
    } else {
      els.fileImportPreviewList.innerHTML = nextCards.slice(0, 5).map((card) => `
        <div class="bulk-preview-row">
          <span>${formatCardText(card.front)}</span>
          <span>${formatCardText(card.back)}</span>
        </div>
      `).join("") + (nextCards.length > 5 ? `<div class="bulk-preview-more">ほか ${nextCards.length - 5}枚</div>` : "");
    }
  }
  if (els.fileImportConfirmBtn) {
    els.fileImportConfirmBtn.disabled = nextCards.length === 0;
  }
}

function clearFileImportPreview() {
  pendingFileImport = null;
  if (els.fileImportPreviewBox) {
    els.fileImportPreviewBox.hidden = true;
  }
}

async function confirmFileImport() {
  if (!pendingFileImport || !pendingFileImport.rawCards.length) return;
  const nextCards = applyDuplicatePolicy(pendingFileImport.rawCards);
  if (!nextCards.length) return;

  if (els.fileImportConfirmBtn) els.fileImportConfirmBtn.disabled = true;
  try {
    const baseOrder = Date.now();
    const createdIds = [];
    const operations = nextCards.map((card, index) => {
      const ref = doc(cardCollection());
      createdIds.push(ref.id);
      return (batch) => {
        batch.set(ref, {
          ...card,
          deckId: currentDeckId,
          order: baseOrder + index,
          drillAttempts: card.drillAttempts || 0,
          drillSuccesses: card.drillSuccesses || 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      };
    });
    await commitBatchedOperations(operations);
    showUndo(`ファイル読み込み（${createdIds.length}枚）`, () => deleteCardsByIds(createdIds));
    clearFileImportPreview();
  } catch {
    showToast("読み込みに失敗しました", "error");
  } finally {
    if (els.fileImportConfirmBtn) els.fileImportConfirmBtn.disabled = false;
  }
}

function deleteCardsByIds(ids) {
  return commitBatchedOperations(ids.map((id) => (batch) => batch.delete(cardDoc(id))));
}

function parseRawImportedCards(text, filename = "") {
  const cleaned = cleanBulkImportText(text);
  try {
    const imported = JSON.parse(cleaned);
    if (Array.isArray(imported)) {
      return imported
        .filter((card) => card?.front && card?.back)
        .map((card) => ({
          front: String(card.front).trim(),
          back: String(card.back).trim(),
          known: Boolean(card.known),
          drillAttempts: Number(card.drillAttempts || 0),
          drillSuccesses: Number(card.drillSuccesses || 0),
        }))
        .filter((card) => card.front && card.back);
    }
    if (imported && Array.isArray(imported.cards)) {
      return imported.cards
        .filter((card) => card?.front && card?.back)
        .map((card) => ({
          front: String(card.front).trim(),
          back: String(card.back).trim(),
          known: Boolean(card.known),
          drillAttempts: Number(card.drillAttempts || 0),
          drillSuccesses: Number(card.drillSuccesses || 0),
        }))
        .filter((card) => card.front && card.back);
    }
  } catch {
    // JSON以外はCSV/TSVとして扱う
  }
  return parseCardText(cleaned, filename);
}

function parseImportedCards(text, filename = "") {
  return applyDuplicatePolicy(parseRawImportedCards(text, filename));
}

function applyDuplicatePolicy(nextCards) {
  if (!els.duplicateSkipCheckbox.checked) return nextCards;
  const seen = new Set(getOrderedDeckCards().map((card) => normalizeFront(card.front)));
  return nextCards.filter((card) => {
    const key = normalizeFront(card.front);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function clampIndex(index) {
  if (!cards.length) return 0;
  return Math.max(0, Math.min(index, cards.length - 1));
}

function stripHighlightSyntax(value) {
  if (!value) return "";
  return String(value)
    .replace(/(?:==|＝＝)([\s\S]*?)(?:==|＝＝)/g, "$1")
    .replace(/<\/?mark[^>]*>/gi, "");
}

function formatCardText(value, { cloze = false } = {}) {
  if (!value) return "";
  let escaped = escapeHtml(String(value));
  const markTag = cloze
    ? '<mark class="card-highlight is-cloze" tabindex="0" role="button" aria-label="ハイライト表示切替">$1</mark>'
    : '<mark class="card-highlight">$1</mark>';
  escaped = escaped.replace(/(?:==|＝＝)([\s\S]+?)(?:==|＝＝)/g, markTag);
  escaped = escaped.replace(/&lt;mark&gt;([\s\S]+?)&lt;\/mark&gt;/gi, markTag);
  return escaped;
}

function toggleHighlightInTextarea(textarea) {
  if (!textarea) return;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const val = textarea.value;

  if (start === end) {
    const placeholder = "ハイライト";
    const insertText = `==${placeholder}==`;
    textarea.value = val.slice(0, start) + insertText + val.slice(end);
    textarea.selectionStart = start + 2;
    textarea.selectionEnd = start + 2 + placeholder.length;
    textarea.focus();
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    autoResizeTextarea(textarea);
    return;
  }

  const selectedText = val.slice(start, end);
  const before2 = val.slice(Math.max(0, start - 2), start);
  const after2 = val.slice(end, end + 2);

  if ((before2 === "==" || before2 === "＝＝") && (after2 === "==" || after2 === "＝＝")) {
    textarea.value = val.slice(0, start - 2) + selectedText + val.slice(end + 2);
    textarea.selectionStart = start - 2;
    textarea.selectionEnd = end - 2;
  } else if (
    (selectedText.startsWith("==") || selectedText.startsWith("＝＝")) &&
    (selectedText.endsWith("==") || selectedText.endsWith("＝＝")) &&
    selectedText.length >= 4
  ) {
    const inner = selectedText.slice(2, -2);
    textarea.value = val.slice(0, start) + inner + val.slice(end);
    textarea.selectionStart = start;
    textarea.selectionEnd = start + inner.length;
  } else {
    const wrapped = `==${selectedText}==`;
    textarea.value = val.slice(0, start) + wrapped + val.slice(end);
    textarea.selectionStart = start;
    textarea.selectionEnd = start + wrapped.length;
  }

  textarea.focus();
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  autoResizeTextarea(textarea);
}

let selectedTargetInfo = null;

function isSmartphone() {
  if (typeof window === "undefined") return false;
  const isMobileUA = /iPhone|iPad|iPod|Android|webOS|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const isCoarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  const isSmallScreen = window.matchMedia && window.matchMedia("(max-width: 860px)").matches;
  const hasTouch = "ontouchstart" in window || (navigator.maxTouchPoints && navigator.maxTouchPoints > 0);
  return isMobileUA || isCoarse || (hasTouch && isSmallScreen) || isSmallScreen;
}

function handleSelectionChange() {
  if (isSmartphone()) {
    hideSelectionPopover();
    return;
  }

  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.toString().trim()) {
    hideSelectionPopover();
    return;
  }

  const selectedText = selection.toString().trim();
  if (!selectedText) {
    hideSelectionPopover();
    return;
  }

  let anchor = selection.anchorNode;
  let focus = selection.focusNode;
  if (anchor && anchor.nodeType === 3) anchor = anchor.parentNode;
  if (focus && focus.nodeType === 3) focus = focus.parentNode;

  const isMain = els.cardMain && (els.cardMain.contains(anchor) || els.cardMain.contains(focus));
  const isDrill = els.drillCardMain && (els.drillCardMain.contains(anchor) || els.drillCardMain.contains(focus));

  if (!isMain && !isDrill) {
    hideSelectionPopover();
    return;
  }

  const activeCard = getCurrentActiveCard();
  if (!activeCard) {
    hideSelectionPopover();
    return;
  }

  const isBack = isCurrentActiveCardBack();
  let currentSideKey = "front";
  if (mode === "drill") {
    currentSideKey = drillState.direction === "front" ? (isBack ? "back" : "front") : (isBack ? "front" : "back");
  } else {
    currentSideKey = studyDirection === "front" ? (isBack ? "back" : "front") : (isBack ? "front" : "back");
  }

  selectedTargetInfo = {
    cardId: activeCard.id,
    side: currentSideKey,
    selectedText,
  };

  try {
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      showSelectionPopover(rect.left + rect.width / 2, rect.top + window.scrollY);
    } else {
      hideSelectionPopover();
    }
  } catch {
    hideSelectionPopover();
  }
}

function showSelectionPopover(x, y) {
  if (isSmartphone() || !els.selectionHighlightPopover) return;
  els.selectionHighlightPopover.hidden = false;
  els.selectionHighlightPopover.style.left = `${Math.round(x)}px`;
  els.selectionHighlightPopover.style.top = `${Math.round(y)}px`;
}

function hideSelectionPopover() {
  if (els.selectionHighlightPopover) {
    els.selectionHighlightPopover.hidden = true;
  }
  selectedTargetInfo = null;
}

async function applyHighlightToSelectedCardText() {
  if (isSmartphone() || !selectedTargetInfo) return;
  const { cardId, side, selectedText } = selectedTargetInfo;
  const card = allCards.find((c) => c.id === cardId);
  if (!card) return;

  let content = card[side] || "";
  if (!content) return;

  if (content.includes(`==${selectedText}==`)) {
    content = content.replace(`==${selectedText}==`, selectedText);
  } else if (content.includes(`＝＝${selectedText}＝＝`)) {
    content = content.replace(`＝＝${selectedText}＝＝`, selectedText);
  } else if (content.includes(selectedText)) {
    content = content.replace(selectedText, `==${selectedText}==`);
  } else {
    const cleanSel = selectedText.replace(/==|＝＝/g, "");
    if (content.includes(`==${cleanSel}==`)) {
      content = content.replace(`==${cleanSel}==`, cleanSel);
    } else if (content.includes(`＝＝${cleanSel}＝＝`)) {
      content = content.replace(`＝＝${cleanSel}＝＝`, cleanSel);
    } else if (content.includes(cleanSel)) {
      content = content.replace(cleanSel, `==${cleanSel}==`);
    }
  }

  card[side] = content;
  hideSelectionPopover();
  window.getSelection()?.removeAllRanges();

  if (mode === "drill" && drillState.view === "play") {
    renderDrillPlay();
  } else {
    renderCard();
  }
  renderList();

  await saveWithStatus(() => updateDoc(cardDoc(card.id), {
    [side]: content,
    updatedAt: serverTimestamp(),
  }), { silent: true });
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]);
}

function escapeAttr(value) {
  return escapeHtml(String(value || ""));
}

function formatShortDate(ms) {
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

// ==========================================
// DRILL MODE (暗記モード) IMPLEMENTATION
// ==========================================

function getSavedDrillSession(deckId = currentDeckId) {
  try {
    const raw = localStorage.getItem(`${DRILL_STORAGE_KEY}_${deckId}`);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || !Array.isArray(session.currentSet)) return null;

    // Validate if saved cards still exist in deck
    const deckCardIds = new Set(getOrderedDeckCards().map((c) => c.id));
    session.pool = (session.pool || []).filter((id) => deckCardIds.has(id));
    session.currentSet = (session.currentSet || []).filter((id) => deckCardIds.has(id));
    session.roundCards = (session.roundCards || []).filter((id) => deckCardIds.has(id));
    session.carryOverCards = (session.carryOverCards || []).filter((id) => deckCardIds.has(id));
    session.completedCardIds = (session.completedCardIds || []).filter((id) => deckCardIds.has(id));

    if (session.currentSet.length === 0 && session.pool.length === 0 && session.carryOverCards.length === 0) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

function saveDrillSession() {
  try {
    localStorage.setItem(`${DRILL_STORAGE_KEY}_${drillState.deckId}`, JSON.stringify(drillState));
  } catch {
    // ignore quota errors
  }
}

function clearDrillSession(deckId = drillState.deckId) {
  drillHistory = [];
  try {
    localStorage.removeItem(`${DRILL_STORAGE_KEY}_${deckId}`);
  } catch {
    // ignore
  }
}

function renderDrill() {
  const deckCards = getOrderedDeckCards();

  // Hide all drill subviews first
  els.drillStartView.hidden = true;
  els.drillPlayView.hidden = true;
  els.drillSetResultView.hidden = true;
  els.drillCompleteView.hidden = true;

  if (drillState.view === "play") {
    renderDrillPlay();
    els.drillPlayView.hidden = false;
  } else if (drillState.view === "set-result") {
    renderDrillSetResult();
    els.drillSetResultView.hidden = false;
  } else if (drillState.view === "complete") {
    renderDrillComplete();
    els.drillCompleteView.hidden = false;
  } else {
    // Start view
    renderDrillStart(deckCards);
    els.drillStartView.hidden = false;
  }
}

function renderDrillStart(deckCards) {
  const total = deckCards.length;
  let masteredCount = 0;
  let learningCount = 0;
  let weakCount = 0;
  let unseenCount = 0;
  let totalAttempts = 0;
  let totalSuccesses = 0;

  deckCards.forEach((card) => {
    if (!card.drillAttempts || card.drillAttempts === 0) {
      unseenCount++;
    } else {
      totalAttempts += card.drillAttempts;
      totalSuccesses += (card.drillSuccesses || 0);
      const rate = (card.drillSuccesses || 0) / card.drillAttempts;
      if (rate >= 0.8) masteredCount++;
      else if (rate >= 0.5) learningCount++;
      else weakCount++;
    }
  });

  const overallRate = totalAttempts > 0 ? Math.round((totalSuccesses / totalAttempts) * 100) : 0;
  els.drillDeckRate.textContent = `${overallRate}%`;
  els.drillDeckCount.textContent = `${total}枚`;
  els.drillCatMastered.textContent = masteredCount;
  els.drillCatLearning.textContent = learningCount;
  els.drillCatWeak.textContent = weakCount;
  els.drillCatUnseen.textContent = unseenCount;

  // Check saved session
  const saved = getSavedDrillSession(currentDeckId);
  if (saved && saved.view !== "complete") {
    els.drillResumeBox.hidden = false;
    const completed = saved.completedCardIds?.length || 0;
    const savedTotal = saved.initialTotal || total;
    els.drillResumeText.textContent = `習得済: ${completed} / ${savedTotal}枚 (残り ${Math.max(0, savedTotal - completed)}枚)`;
  } else {
    els.drillResumeBox.hidden = true;
  }

  // Render weak cards focus ranking
  const sorted = [...deckCards].sort((a, b) => {
    const rateA = a.drillAttempts ? (a.drillSuccesses / a.drillAttempts) : -1;
    const rateB = b.drillAttempts ? (b.drillSuccesses / b.drillAttempts) : -1;
    if (rateA !== rateB) return rateA - rateB;
    return (b.drillAttempts || 0) - (a.drillAttempts || 0);
  });

  if (!sorted.length) {
    els.drillFocusList.innerHTML = `<div class="empty-message">カードがありません</div>`;
    return;
  }

  els.drillFocusList.innerHTML = sorted.slice(0, 8).map((card) => {
    let statText = "未学習";
    let badgeClass = "rate-none";
    if (card.drillAttempts && card.drillAttempts > 0) {
      const rate = Math.round((card.drillSuccesses / card.drillAttempts) * 100);
      statText = `暗記率 ${rate}% (${card.drillSuccesses}/${card.drillAttempts})`;
      if (rate >= 80) badgeClass = "rate-high";
      else if (rate >= 50) badgeClass = "rate-mid";
      else badgeClass = "rate-low";
    }
    return `
      <div class="drill-focus-item">
        <span class="drill-focus-front">${formatCardText(card.front)}</span>
        <span class="drill-focus-back">${formatCardText(card.back)}</span>
        <span class="drill-focus-stat ${badgeClass}">${statText}</span>
      </div>
    `;
  }).join("");
}

function startDrillSession(resume = false) {
  drillIsBusy = false;
  drillHistory = [];
  const deckCards = getOrderedDeckCards();
  if (!deckCards.length) {
    showToast("カード集にカードがありません", "error");
    return;
  }

  if (resume) {
    const saved = getSavedDrillSession(currentDeckId);
    if (saved) {
      drillState = {
        ...saved,
        deckId: currentDeckId,
        view: "play",
        showingBack: false,
      };
      if (drillState.roundIndex >= drillState.roundCards.length) {
        drillState.roundIndex = 0;
      }
      saveDrillSession();
      renderDrill();
      return;
    }
  }

  // Start fresh drill session
  const setSize = parseInt(els.drillSetSizeSelect.value, 10) || 10;
  const direction = els.drillDirectionSelect.value || "front";
  const scope = els.drillScopeSelect?.value || "all";

  let targetCards = deckCards;
  if (scope === "unlearned") {
    targetCards = deckCards.filter((c) => !c.known);
  } else if (scope === "weak_unseen") {
    targetCards = deckCards.filter((c) => !c.drillAttempts || (c.drillSuccesses / c.drillAttempts) < 0.8);
  }

  if (!targetCards.length) {
    showToast("出題対象に該当するカードがありません", "info");
    return;
  }

  const allShuffledIds = shuffleArray(targetCards.map((c) => c.id));

  drillState = {
    view: "play",
    deckId: currentDeckId,
    direction,
    scope,
    initialTotal: targetCards.length,
    setSize,
    pool: allShuffledIds,
    currentSet: [],
    roundCards: [],
    roundIndex: 0,
    roundNumber: 1,
    roundUnlearned: [],
    carryOverCards: [],
    completedCardIds: [],
    lastCarriedOverName: null,
    isReviewInterleaved: false,
    sessionStats: {
      totalAnswered: 0,
      firstTrySuccesses: 0,
      totalSuccesses: 0,
      totalFails: 0,
    },
    showingBack: false,
  };

  initNextDrillSet();
}

function initNextDrillSet() {
  drillHistory = [];
  const setSize = drillState.setSize || 10;
  const newBatch = drillState.pool.splice(0, setSize);
  drillState.currentSet = shuffleArray([...drillState.carryOverCards, ...newBatch]);
  drillState.carryOverCards = [];
  drillState.roundCards = [...drillState.currentSet];
  drillState.roundIndex = 0;
  drillState.roundNumber = 1;
  drillState.roundUnlearned = [];
  drillState.showingBack = false;
  drillState.isReviewInterleaved = false;
  drillState.view = "play";

  saveDrillSession();
  renderDrill();
}

let drillHistory = [];

function renderDrillPlay() {
  drillIsBusy = false;
  const cardId = drillState.roundCards[drillState.roundIndex];
  const card = allCards.find((c) => c.id === cardId);
  const totalDeckCards = drillState.initialTotal || getOrderedDeckCards().length;
  const completedCount = drillState.completedCardIds.length;

  resetDrillSwipeHints();

  if (!card) {
    processDrillRoundCompletion();
    return;
  }

  // Meta Badges
  const roundText = `${drillState.roundNumber}周目`;
  els.drillRoundBadge.textContent = roundText;
  els.drillRoundBadge.classList.toggle("retry-round", drillState.roundNumber > 1);

  const setTotal = Math.max(1, Math.ceil(totalDeckCards / (drillState.setSize || 10)));
  const currentSetNum = Math.min(setTotal, Math.floor(completedCount / (drillState.setSize || 10)) + 1);
  els.drillSetBadge.textContent = `セット ${currentSetNum} / ${setTotal}`;

  // Progress Text
  els.drillProgressText.textContent = `${drillState.roundIndex + 1} / ${drillState.roundCards.length}枚`;
  els.drillDeckProgressText.textContent = `全体 ${completedCount} / ${totalDeckCards}枚 習得`;

  // Progress Track Fill
  const percent = totalDeckCards > 0 ? Math.round((completedCount / totalDeckCards) * 100) : 0;
  els.drillProgressFill.style.width = `${percent}%`;

  // Card Content
  const promptSide = drillState.direction === "front" ? "表" : "裏";
  const answerSide = drillState.direction === "front" ? "裏" : "表";
  const promptText = drillState.direction === "front" ? card.front : card.back;
  const answerText = drillState.direction === "front" ? card.back : card.front;
  const mainText = drillState.showingBack ? answerText : promptText;

  if (els.drillEditBtn) els.drillEditBtn.disabled = !card;
  if (els.drillUndoBtn) els.drillUndoBtn.disabled = drillHistory.length === 0;
  if (els.drillCardQuickEditBtn) {
    els.drillCardQuickEditBtn.style.display = card ? "inline-flex" : "none";
  }

  els.drillCardSide.textContent = drillState.showingBack ? answerSide : promptSide;
  els.drillCardMain.innerHTML = formatCardText(mainText, { cloze: clozeMode });
  updateCardTextSize(els.drillCardMain, mainText);
  els.drillCardSub.textContent = drillState.showingBack ? `${promptSide}へ` : `タップまたはSpaceで${answerSide}へ`;

  // Rate Tag on Card
  if (card.drillAttempts && card.drillAttempts > 0) {
    const rate = Math.round((card.drillSuccesses / card.drillAttempts) * 100);
    els.drillCardRateTag.textContent = `暗記率: ${rate}% (${card.drillSuccesses}/${card.drillAttempts})`;
    els.drillCardRateTag.className = "card-rate-tag";
    if (rate >= 80) els.drillCardRateTag.classList.add("rate-high");
    else if (rate >= 50) els.drillCardRateTag.classList.add("rate-mid");
    else els.drillCardRateTag.classList.add("rate-low");
  } else {
    els.drillCardRateTag.textContent = "未出題";
    els.drillCardRateTag.className = "card-rate-tag";
  }
}

function flipDrillCard() {
  const cardId = drillState.roundCards[drillState.roundIndex];
  const card = allCards.find((c) => c.id === cardId);
  if (card) {
    updateDoc(cardDoc(card.id), {
      flipCount: (card.flipCount || 0) + 1,
      lastStudiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
  window.clearTimeout(drillFlipTimer);
  els.drillFlashcard.classList.remove("is-flipping");
  void els.drillFlashcard.offsetWidth;
  els.drillFlashcard.classList.add("is-flipping");
  drillFlipTimer = window.setTimeout(() => {
    drillState.showingBack = !drillState.showingBack;
    renderDrillPlay();
  }, 150);
  window.setTimeout(() => {
    els.drillFlashcard.classList.remove("is-flipping");
  }, 320);
}

async function handleDrillAnswer(isKnown) {
  if (drillIsBusy) return;
  drillIsBusy = true;
  const cardId = drillState.roundCards[drillState.roundIndex];
  const card = allCards.find((c) => c.id === cardId);

  if (card) {
    drillHistory.push({
      cardId: card.id,
      isKnown: isKnown,
      prevCardState: {
        drillAttempts: card.drillAttempts || 0,
        drillSuccesses: card.drillSuccesses || 0,
        known: card.known || false,
        knownCount: card.knownCount || 0,
        lastKnownAt: card.lastKnownAt || null,
        lastStudiedAt: card.lastStudiedAt || null,
      },
      prevDrillState: {
        roundIndex: drillState.roundIndex,
        roundNumber: drillState.roundNumber,
        showingBack: drillState.showingBack,
        roundUnlearned: [...drillState.roundUnlearned],
        sessionStats: { ...drillState.sessionStats },
      },
    });
  }

  animateDrillCardAction(isKnown ? "known" : "unknown");

  if (card) {
    const attempts = (card.drillAttempts || 0) + 1;
    const successes = isKnown ? (card.drillSuccesses || 0) + 1 : (card.drillSuccesses || 0);
    card.drillAttempts = attempts;
    card.drillSuccesses = successes;

    const data = {
      drillAttempts: attempts,
      drillSuccesses: successes,
      lastStudiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (isKnown) {
      card.known = true;
      card.knownCount = (card.knownCount || 0) + 1;
      card.lastKnownAt = Date.now();
      data.known = true;
      data.knownCount = card.knownCount;
      data.lastKnownAt = serverTimestamp();
    }
    saveWithStatus(() => updateDoc(cardDoc(card.id), data), { silent: true }).catch(() => {});
  }

  // Update session stats
  drillState.sessionStats.totalAnswered++;
  if (isKnown) {
    drillState.sessionStats.totalSuccesses++;
    if (drillState.roundNumber === 1) {
      drillState.sessionStats.firstTrySuccesses++;
    }
  } else {
    drillState.sessionStats.totalFails++;
    drillState.roundUnlearned.push(cardId);
  }

  window.setTimeout(() => {
    els.drillFlashcard.classList.remove("flick-known", "flick-unknown");
    els.drillFlashcard.style.transform = "";

    drillState.roundIndex++;
    drillState.showingBack = false;

    if (drillState.roundIndex < drillState.roundCards.length) {
      renderDrillPlay();
      saveDrillSession();
    } else {
      processDrillRoundCompletion();
    }
    drillIsBusy = false;
  }, 200);
}

async function undoDrillAction() {
  if (!drillHistory.length) return;
  const lastAction = drillHistory.pop();
  const { cardId, prevCardState, prevDrillState } = lastAction;

  const card = allCards.find((c) => c.id === cardId);
  if (card) {
    card.drillAttempts = prevCardState.drillAttempts;
    card.drillSuccesses = prevCardState.drillSuccesses;
    card.known = prevCardState.known;
    card.knownCount = prevCardState.knownCount;
    card.lastKnownAt = prevCardState.lastKnownAt;
    card.lastStudiedAt = prevCardState.lastStudiedAt;

    saveWithStatus(() => updateDoc(cardDoc(card.id), {
      drillAttempts: card.drillAttempts,
      drillSuccesses: card.drillSuccesses,
      known: card.known,
      knownCount: card.knownCount,
      lastStudiedAt: card.lastStudiedAt,
      updatedAt: serverTimestamp(),
    }), { silent: true }).catch(() => {});
  }

  drillState.roundIndex = prevDrillState.roundIndex;
  drillState.roundNumber = prevDrillState.roundNumber;
  drillState.showingBack = false;
  drillState.roundUnlearned = prevDrillState.roundUnlearned;
  drillState.sessionStats = prevDrillState.sessionStats;

  renderDrillPlay();
  saveDrillSession();
}

function processDrillRoundCompletion() {
  // Case 1: All cards in the round were marked known
  if (drillState.roundUnlearned.length === 0) {
    // Add all cards from currentSet to completedCardIds
    drillState.currentSet.forEach((id) => {
      if (!drillState.completedCardIds.includes(id)) {
        drillState.completedCardIds.push(id);
      }
    });

    // Check if entire deck is complete
    if (drillState.pool.length === 0 && drillState.carryOverCards.length === 0) {
      clearDrillSession();
      drillState.view = "complete";
      renderDrill();
      return;
    }

    drillState.lastCarriedOverName = null;
    drillState.view = "set-result";
    saveDrillSession();
    renderDrill();
    return;
  }

  // Case 2: Exactly 1 card left unlearned
  if (drillState.roundUnlearned.length === 1) {
    const unlearnedId = drillState.roundUnlearned[0];
    const unlearnedCard = allCards.find((c) => c.id === unlearnedId);

    // If already tested alone in this round and still unknown, carry over to next set
    if (drillState.roundCards.length === 1 && drillState.pool.length > 0) {
      drillState.carryOverCards = [unlearnedId];
      drillState.lastCarriedOverName = unlearnedCard ? unlearnedCard.front : "単語";

      // Mark other mastered cards in this set as completed
      drillState.currentSet.forEach((id) => {
        if (id !== unlearnedId && !drillState.completedCardIds.includes(id)) {
          drillState.completedCardIds.push(id);
        }
      });

      drillState.view = "set-result";
      saveDrillSession();
      renderDrill();
      return;
    }

    // Pool is empty and tested alone: interleave review cards if possible
    if (drillState.roundCards.length === 1 && drillState.pool.length === 0 && drillState.completedCardIds.length >= 2) {
      const reviewSample = shuffleArray([...drillState.completedCardIds]).slice(0, 2);
      drillState.roundCards = shuffleArray([unlearnedId, ...reviewSample]);
      drillState.roundIndex = 0;
      drillState.roundNumber++;
      drillState.roundUnlearned = [];
      drillState.isReviewInterleaved = true;
      saveDrillSession();
      renderDrill();
      return;
    }

    // First time down to 1 card (or retry): retry the single card in the next round
    drillState.roundCards = [unlearnedId];
    drillState.roundIndex = 0;
    drillState.roundNumber++;
    drillState.roundUnlearned = [];
    drillState.isReviewInterleaved = false;
    saveDrillSession();
    renderDrill();
    return;
  }

  // Case 3: More than 1 card unlearned
  drillState.roundCards = shuffleArray([...drillState.roundUnlearned]);
  drillState.roundIndex = 0;
  drillState.roundNumber++;
  drillState.roundUnlearned = [];
  drillState.isReviewInterleaved = false;
  saveDrillSession();
  renderDrill();
}

function renderDrillSetResult() {
  const totalDeckCards = drillState.initialTotal || getOrderedDeckCards().length;
  const completedCount = drillState.completedCardIds.length;
  const remaining = Math.max(0, totalDeckCards - completedCount);
  const percent = totalDeckCards > 0 ? Math.round((completedCount / totalDeckCards) * 100) : 0;

  // Carried over notice
  if (drillState.lastCarriedOverName) {
    els.drillCarryOverAlert.hidden = false;
    els.drillCarryOverMsg.textContent = `「${drillState.lastCarriedOverName}」は次のセットに追加（11枚セット）して出題します。`;
    els.drillSetResultDesc.textContent = "セット内の他のカードをすべて暗記しました！";
  } else {
    els.drillCarryOverAlert.hidden = true;
    els.drillSetResultDesc.textContent = "このセットのすべてのカードを暗記しました！";
  }

  const setSize = drillState.currentSet.length || drillState.setSize || 10;
  const learnedInSet = drillState.lastCarriedOverName ? setSize - 1 : setSize;
  els.drillSetLearnedCount.textContent = `${Math.max(1, learnedInSet)}枚`;
  els.drillSetOverallProgress.textContent = `${completedCount} / ${totalDeckCards}枚 (${percent}%)`;
  els.drillSetRemainingCount.textContent = `${remaining}枚`;
}

function proceedToNextDrillSet() {
  initNextDrillSet();
}

function pauseDrillSession() {
  saveDrillSession();
  drillState.view = "start";
  renderDrill();
}

function renderDrillComplete() {
  const totalDeckCards = drillState.initialTotal || getOrderedDeckCards().length;
  const totalAnswered = drillState.sessionStats.totalAnswered || 1;
  const firstRate = Math.round(((drillState.sessionStats.firstTrySuccesses || 0) / Math.max(1, totalDeckCards)) * 100);

  els.drillCompleteTotal.textContent = `${totalDeckCards}枚`;
  els.drillCompleteFirstRate.textContent = `${firstRate}%`;

  // Find lowest rate cards in this deck
  const weakCards = getOrderedDeckCards()
    .filter((c) => c.drillAttempts && (c.drillSuccesses / c.drillAttempts) < 0.75)
    .sort((a, b) => (a.drillSuccesses / a.drillAttempts) - (b.drillSuccesses / b.drillAttempts))
    .slice(0, 5);

  if (weakCards.length) {
    els.drillCompleteWeakBox.hidden = false;
    els.drillCompleteWeakList.innerHTML = weakCards.map((c) => {
      const rate = Math.round((c.drillSuccesses / c.drillAttempts) * 100);
      return `
        <div class="drill-weak-item">
          <span>${formatCardText(c.front)}: ${formatCardText(c.back)}</span>
          <span class="rate-badge rate-low">暗記率 ${rate}%</span>
        </div>
      `;
    }).join("");
  } else {
    els.drillCompleteWeakBox.hidden = true;
  }
}

function animateDrillCardAction(type) {
  els.drillFlashcard.classList.remove("flick-known", "flick-unknown", "flick-left", "flick-right");
  void els.drillFlashcard.offsetWidth;
  if (type === "known") {
    els.drillFlashcard.classList.add("flick-known");
  } else if (type === "unknown") {
    els.drillFlashcard.classList.add("flick-unknown");
  }
}

function resetDrillSwipeHints() {
  if (els.drillSwipeHintLeft) els.drillSwipeHintLeft.style.opacity = "0";
  if (els.drillSwipeHintRight) els.drillSwipeHintRight.style.opacity = "0";
}

function startDrillFlick(event) {
  if (drillIsBusy) return;
  if (event.target.closest(".card-quick-edit-btn") || event.target.closest(".card-highlight.is-cloze")) return;
  if (event.isPrimary === false) return;
  if (event.button !== undefined && event.button !== 0) return;

  drillPointerTracking = true;
  drillIsDragging = false;
  drillActivePointerId = event.pointerId;
  drillPointerStartX = event.clientX;
  drillPointerStartY = event.clientY;
  drillPointerStartTime = Date.now();
  els.drillFlashcard.dataset.dragged = "false";
  try {
    els.drillFlashcard.setPointerCapture?.(event.pointerId);
  } catch (_) {}
}

function moveDrillFlick(event) {
  if (!drillPointerTracking || event.pointerId !== drillActivePointerId) return;
  const dx = event.clientX - drillPointerStartX;
  const dy = event.clientY - drillPointerStartY;
  const dist = Math.hypot(dx, dy);

  if (!drillIsDragging && dist < 6) return;

  if (!drillIsDragging) {
    drillIsDragging = true;
    els.drillFlashcard.dataset.dragged = "true";
    els.drillFlashcard.classList.add("is-dragging");
  }

  if (event.cancelable) {
    event.preventDefault();
  }

  const limited = Math.max(-140, Math.min(140, dx));
  els.drillFlashcard.style.transform = `translateX(${limited}px) rotate(${limited / 14}deg)`;

  if (dx > 0) {
    const opacity = Math.min(1, Math.max(0, (dx - 8) / 50));
    if (els.drillSwipeHintRight) els.drillSwipeHintRight.style.opacity = String(opacity);
    if (els.drillSwipeHintLeft) els.drillSwipeHintLeft.style.opacity = "0";
  } else {
    const opacity = Math.min(1, Math.max(0, (-dx - 8) / 50));
    if (els.drillSwipeHintLeft) els.drillSwipeHintLeft.style.opacity = String(opacity);
    if (els.drillSwipeHintRight) els.drillSwipeHintRight.style.opacity = "0";
  }
}

function endDrillFlick(event) {
  if (!drillPointerTracking || (event.pointerId !== undefined && event.pointerId !== drillActivePointerId)) return;
  drillPointerTracking = false;
  els.drillFlashcard.classList.remove("is-dragging");
  resetDrillSwipeHints();
  try {
    if (els.drillFlashcard.hasPointerCapture?.(event.pointerId)) {
      els.drillFlashcard.releasePointerCapture(event.pointerId);
    }
  } catch (_) {}
  drillActivePointerId = null;

  const dx = event.clientX - drillPointerStartX;
  const dy = event.clientY - drillPointerStartY;
  const dt = Math.max(1, Date.now() - drillPointerStartTime);
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const vx = absDx / dt;

  const isFastFlick = dt <= 350 && absDx >= 30 && (vx >= 0.25 || absDx >= absDy * 0.7);
  const isFarDrag = absDx >= 45 && absDx >= absDy * 0.7;

  if (isFastFlick || isFarDrag) {
    els.drillFlashcard.style.transform = "";
    if (dx > 0) {
      handleDrillAnswer(true);
    } else {
      handleDrillAnswer(false);
    }
  } else {
    els.drillFlashcard.style.transform = "";
  }
}

function cancelDrillFlick(event) {
  if (event && event.pointerId !== undefined && drillActivePointerId !== null && event.pointerId !== drillActivePointerId) return;
  drillPointerTracking = false;
  drillIsDragging = false;
  els.drillFlashcard.classList.remove("is-dragging");
  resetDrillSwipeHints();
  els.drillFlashcard.style.transform = "";
  try {
    if (event?.pointerId && els.drillFlashcard.hasPointerCapture?.(event.pointerId)) {
      els.drillFlashcard.releasePointerCapture(event.pointerId);
    }
  } catch (_) {}
  drillActivePointerId = null;
}
