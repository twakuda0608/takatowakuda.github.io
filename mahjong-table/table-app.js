/**
 * 麻雀テーブル メインアプリケーション
 */
import { calculateUmaOka } from "../mahjong-shared/calc-uma.js";
import {
  HAN_DEFS,
  roundUp100,
  calcBasePoints,
  formatAgariBaseLabel,
  calculateAgariDeltas
} from "../mahjong-shared/calc-agari.js";
import {
  calcDealerPay,
  getRankInScores,
  goalCutoffOpponent,
  findGoalHand
} from "../mahjong-shared/calc-reversal.js";
import { cleanName, escHtml, fmtPt } from "../mahjong-shared/stats.js";
import {
  writeRoomPayload,
  subscribeRoom,
  sendRoomRequest,
  subscribeRoomRequests,
  updateRoomRequestStatus
} from "../mahjong-shared/firebase-repo.js";
import { createPersonalController } from "./personal-view.js";
import { createRecordsUI, loadCalcSettings, saveCalcSettings } from "./records-ui.js";

const pageParams = new URLSearchParams(location.search);
const isPersonalView = pageParams.get('view') === 'personal' && !!pageParams.get('room');
if (isPersonalView) {
  document.body.classList.add('personal-view-active');
}

const WINDS = ['東', '南', '西', '北'];
const ROUND_WINDS = ['東', '南', '西', '北'];
const PERSONAL_COLORS = ['#fbbf24', '#4ade80', '#60a5fa', '#f87171'];
const RULE_PRESET_KEY = 'mahjong_table_rule_presets_v1';
const ROOM_ID_KEY = 'mahjong_table_room_id_v1';
const AUTO_SAVE_KEY = 'mahjong_table_autosave_v1';
const LAST_PLAYERS_KEY = 'mahjong_table_last_players';
const GT_MAX_WIND = [0, 1, 3];
const GT_NAMES = ['東風戦', '半荘戦', '全荘戦'];

function cleanRoomId(roomId) {
  return String(roomId || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function makeRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join('');
}

function toast(msg, type = 'info') {
  if (typeof window.showToast === 'function') window.showToast(msg, type);
}

let tableRoomId = cleanRoomId(pageParams.get('room')) || sessionStorage.getItem(ROOM_ID_KEY) || '';
let tableRoomPublishTimer = null;
let tableRequestUnsub = null;
const processedTableRequests = new Set();

function freshState() {
  return {
    players: [
      { score: 25000, wind: '東', riichi: false, name: 'P1' },
      { score: 25000, wind: '南', riichi: false, name: 'P2' },
      { score: 25000, wind: '西', riichi: false, name: 'P3' },
      { score: 25000, wind: '北', riichi: false, name: 'P4' },
    ],
    honba: 0,
    kyotaku: 0,
    roundWind: 0,
    roundNum: 1,
    inEnchosen: false,
  };
}

let state = freshState();
let diffPlayer = -1;
let gameHistory = [];
let settingGameType = 1;
let settingEnchosen = false;
let settingKijunten = 30000;
let settingHakoshita = false;
let settingHakoshitaRiichi = false;
let settingKyotakuEnd = 'top';
let endKyotakuAwarded = 0;
let endKyotakuRecipient = -1;
let endKyotakuExcluded = 0;
let tableRoundLog = [];
let riichiCounts = [0, 0, 0, 0];
let gameRecorded = false;
let tableGameEnded = false;
let kiichaSlot = 0;
let playerWinds = ['東', '南', '西', '北'];
let randomSpinInterval = null;
let randomTimeouts = [];
let autoSaveDisabled = false;
let editingRoundIndex = null;
let preEditLiveState = null;
let origRoundScores = null;
let lastEndSettlement = null;

// ── Integrated Records UI ──────────────────────
const recordsUI = createRecordsUI({
  onAuthChanged: () => {
    if (document.getElementById('gameEndModal')?.style.display !== 'none') {
      updateGameEndAuthUI();
    }
  },
  onProfileChanged: ({ myName, renamed }) => {
    if (renamed) {
      for (let i = 0; i < 4; i++) {
        const inp = document.getElementById(`sn${i}`);
        if (inp && inp.value.trim() === renamed.oldName) inp.value = renamed.newName;
      }
      saveLastPlayers();
    }
    const p1Inp = document.getElementById('sn0');
    if (p1Inp && !p1Inp.value && myName) {
      p1Inp.value = myName;
    }
  },
  onSettingsSynced: settings => {
    if (document.getElementById('gameEndModal')?.style.display !== 'none') {
      syncGameEndSettingsDOM(settings);
      renderGameEndSettlement();
    }
  }
});

// ── Personal View Controller ───────────────────
const personalCtrl = createPersonalController({
  isPersonalView,
  getTableRoomId: () => tableRoomId,
  getState: () => state,
  setState: s => { state = s; },
  getTableRoundLog: () => tableRoundLog,
  setTableRoundLog: log => { tableRoundLog = log; },
  getRiichiCounts: () => riichiCounts,
  setRiichiCounts: rc => { riichiCounts = rc; },
  getKiichaSlot: () => kiichaSlot,
  setKiichaSlot: k => { kiichaSlot = k; },
  setPlayerWinds: pw => { playerWinds = pw; },
  getSettingGameType: () => settingGameType,
  getSettingHakoshita: () => settingHakoshita,
  getSettingHakoshitaRiichi: () => settingHakoshitaRiichi,
  getTableGameEnded: () => tableGameEnded,
  setTableGameEnded: v => { tableGameEnded = v; },
  applyRoomSettings: settings => {
    settingGameType = Number(settings.gameType ?? settingGameType);
    settingEnchosen = !!settings.enchosen;
    settingKijunten = Number(settings.kijunten || settingKijunten);
    settingHakoshita = !!settings.hakoshita;
    settingHakoshitaRiichi = !!settings.hakoshitaRiichi;
    settingKyotakuEnd = settings.kyotakuEnd === 'exclude' ? 'exclude' : 'top';
  },
  freshState,
  syncSettingsUI,
  renderStartWindBtns,
  setBackFabVisible,
  render,
  openGoalModal,
  WINDS,
  ROUND_WINDS,
  GT_NAMES,
  PERSONAL_COLORS,
  sendRoomRequest,
  subscribeRoom
});

const escPersonal = personalCtrl.escPersonal;

// ── Snapshot / Autosave ────────────────────────
function captureSnapshot() {
  return {
    players: state.players.map(p => ({ ...p })),
    honba: state.honba,
    kyotaku: state.kyotaku,
    roundWind: state.roundWind,
    roundNum: state.roundNum,
    inEnchosen: state.inEnchosen,
  };
}

function pushHistory(label) {
  const roundLabel = `${ROUND_WINDS[state.roundWind]}${state.roundNum}局 ${state.honba}本場`;
  const scores = state.players.map(p => `${p.wind}: ${p.score.toLocaleString()}`).join('　');
  gameHistory.push({ label, roundLabel, scores, snapshot: captureSnapshot() });
  const badge = document.getElementById('histBadge');
  badge.textContent = gameHistory.length;
  badge.style.display = 'flex';
}

function updateHistBadge() {
  const badge = document.getElementById('histBadge');
  if (gameHistory.length > 0) {
    badge.textContent = gameHistory.length;
    badge.style.display = 'flex';
  } else {
    badge.style.display = 'none';
  }
}

function escResumeText(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function savedGameLabel(data) {
  const s = data?.state;
  if (!s || !Array.isArray(s.players)) return '';
  const players = s.players.map(p => `${escResumeText(p.wind || '')}${escResumeText(p.name || '')}`).join(' / ');
  const status = data.gameEnded ? '対局終了' : '途中の対局';
  const round = `${status}　${GT_NAMES[data.settings?.gameType ?? settingGameType] || '対局'} ${ROUND_WINDS[s.roundWind] || '東'}${s.roundNum || 1}局 ${s.honba || 0}本場`;
  const savedAt = data.savedAt ? new Date(data.savedAt) : null;
  const time = savedAt && !Number.isNaN(savedAt.getTime())
    ? `${savedAt.getMonth() + 1}/${savedAt.getDate()} ${String(savedAt.getHours()).padStart(2, '0')}:${String(savedAt.getMinutes()).padStart(2, '0')}`
    : '';
  const historyCount = Array.isArray(data.tableRoundLog) ? data.tableRoundLog.length : 0;
  return `${escResumeText(round)}<br>${players}<br>履歴 ${historyCount}局${time ? `<br>保存 ${escResumeText(time)}` : ''}`;
}

function readSavedGame() {
  try {
    const raw = localStorage.getItem(AUTO_SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.version !== 1 || !data.state || !Array.isArray(data.state.players)) return null;
    return data;
  } catch {
    return null;
  }
}

function clearSavedGame() {
  try { localStorage.removeItem(AUTO_SAVE_KEY); } catch {}
  const card = document.getElementById('resumeCard');
  if (card) card.classList.remove('vis');
}

function isGameInProgress() {
  const startScreen = document.getElementById('startScreen');
  return startScreen && getComputedStyle(startScreen).display === 'none';
}

function buildSaveData() {
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    state: captureSnapshot(),
    gameHistory: gameHistory.map(h => ({
      ...h,
      snapshot: {
        ...h.snapshot,
        players: Array.isArray(h.snapshot?.players) ? h.snapshot.players.map(p => ({ ...p })) : [],
      },
    })),
    tableRoundLog: tableRoundLog.map(ev => ({ ...ev })),
    riichiCounts: riichiCounts.slice(),
    gameRecorded,
    gameEnded: tableGameEnded,
    kiichaSlot,
    playerWinds: playerWinds.slice(),
    setupNames: [0, 1, 2, 3].map(i => document.getElementById(`sn${i}`)?.value || ''),
    endKyotakuAwarded,
    endKyotakuRecipient,
    endKyotakuExcluded,
    settings: {
      gameType: settingGameType,
      enchosen: settingEnchosen,
      kijunten: settingKijunten,
      hakoshita: settingHakoshita,
      hakoshitaRiichi: settingHakoshitaRiichi,
      kyotakuEnd: settingKyotakuEnd,
    },
  };
}

function saveGameProgress() {
  if (autoSaveDisabled) return;
  if (editingRoundIndex !== null) return;
  if (!isGameInProgress()) return;
  try { localStorage.setItem(AUTO_SAVE_KEY, JSON.stringify(buildSaveData())); } catch {}
}

// ── Room Sync (Parent -> Child) ────────────────
function buildRoomPayload() {
  return {
    version: 1,
    updatedAt: Date.now(),
    state: captureSnapshot(),
    tableRoundLog: tableRoundLog.map(ev => ({ ...ev })),
    riichiCounts: riichiCounts.slice(),
    gameEnded: tableGameEnded,
    kiichaSlot,
    playerWinds: playerWinds.slice(),
    settings: {
      gameType: settingGameType,
      enchosen: settingEnchosen,
      kijunten: settingKijunten,
      hakoshita: settingHakoshita,
      hakoshitaRiichi: settingHakoshitaRiichi,
      kyotakuEnd: settingKyotakuEnd,
    },
    endKyotakuAwarded,
    endKyotakuRecipient,
    endKyotakuExcluded,
  };
}

async function doWriteRoomPayload() {
  if (isPersonalView || !tableRoomId) return;
  await writeRoomPayload(tableRoomId, {
    gameEnded: tableGameEnded,
    payload: buildRoomPayload()
  });
  startTableRequestListener();
}

function publishRoomState() {
  if (editingRoundIndex !== null) return;
  if (isPersonalView || !tableRoomId || !isGameInProgress()) return;
  clearTimeout(tableRoomPublishTimer);
  tableRoomPublishTimer = setTimeout(() => {
    doWriteRoomPayload().catch(() => updateShareStatus('同期できませんでした'));
  }, 180);
}

function publishRoomStateNow() {
  if (editingRoundIndex !== null) return;
  if (isPersonalView || !tableRoomId || !isGameInProgress()) return;
  clearTimeout(tableRoomPublishTimer);
  doWriteRoomPayload().catch(() => updateShareStatus('同期できませんでした'));
}

async function ensureRoom() {
  if (!tableRoomId) {
    tableRoomId = makeRoomId();
    sessionStorage.setItem(ROOM_ID_KEY, tableRoomId);
  }
  await doWriteRoomPayload();
  startTableRequestListener();
  return tableRoomId;
}

function startTableRequestListener() {
  if (isPersonalView || !tableRoomId || tableRequestUnsub) return;
  try {
    tableRequestUnsub = subscribeRoomRequests(tableRoomId, change => {
      const requestId = change.doc.id;
      if (processedTableRequests.has(requestId)) return;
      const req = change.doc.data();
      if (req.status && req.status !== 'pending') return;
      processedTableRequests.add(requestId);
      handleTableRequest(req)
        .then(() => updateRoomRequestStatus(tableRoomId, requestId, { status: 'done' }))
        .catch(err => updateRoomRequestStatus(tableRoomId, requestId, { status: 'error', error: String(err?.message || err) }).catch(() => {}));
    }, () => updateShareStatus('子機操作を受信できません'));
  } catch {
    updateShareStatus('子機操作を受信できません');
  }
}

async function handleTableRequest(req) {
  const seatIndex = Number(req?.seatIndex);
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex > 3) return;
  if (req.type === 'riichi') {
    if (!state.players[seatIndex]?.riichi) applyRiichi(seatIndex);
  } else if (req.type === 'agari') {
    applyPersonalAgariRequest(req, seatIndex);
  } else if (req.type === 'cancel') {
    handleCancelTableRequest(req, seatIndex);
  }
}

function getPersonalUrl() {
  const url = new URL('/mahjong-table/', location.origin);
  url.searchParams.set('room', tableRoomId);
  url.searchParams.set('view', 'personal');
  return url.toString();
}

function updateShareStatus(text) {
  const status = document.getElementById('deviceShareStatus');
  if (status) status.textContent = text || '';
}

async function refreshShareModal() {
  updateShareStatus('同期準備中');
  try {
    await ensureRoom();
    const url = getPersonalUrl();
    document.getElementById('deviceShareUrl').textContent = url;
    document.getElementById('deviceShareQr').src =
      `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(url)}`;
    updateShareStatus('QRを読み取ると個人表示に入れます');
  } catch {
    updateShareStatus('QRを作成できませんでした');
  }
}

function openShareModal() {
  document.getElementById('deviceShareModal').style.display = 'flex';
  setBackFabVisible(false);
  refreshShareModal();
}

// ── Settings & Presets ─────────────────────────
function syncSettingsUI() {
  document.querySelectorAll('[data-gt]').forEach(b => b.classList.toggle('sel', +b.dataset.gt === settingGameType));
  document.querySelectorAll('[data-ts-gt]').forEach(b => b.classList.toggle('sel', +b.dataset.tsGt === settingGameType));

  [document.getElementById('kijuntenSelect'), document.getElementById('tsKijuntenSelect')].forEach(sel => {
    if (sel) sel.value = String(settingKijunten);
  });
  [document.getElementById('enchosenToggle'), document.getElementById('tsEnchosenToggle')].forEach(btn => {
    if (!btn) return;
    btn.textContent = settingEnchosen ? 'ON' : 'OFF';
    btn.classList.toggle('sel', settingEnchosen);
  });
  [document.getElementById('kijuntenWrap'), document.getElementById('tsKijuntenWrap')].forEach(wrap => {
    if (wrap) wrap.style.display = settingEnchosen ? 'block' : 'none';
  });
  [document.getElementById('hakoshitaToggle'), document.getElementById('tsHakoshitaToggle')].forEach(btn => {
    if (!btn) return;
    btn.textContent = settingHakoshita ? 'ON' : 'OFF';
    btn.classList.toggle('sel', settingHakoshita);
  });
  [document.getElementById('hakoshitaRiichiWrap'), document.getElementById('tsHakoshitaRiichiWrap')].forEach(wrap => {
    if (wrap) wrap.style.display = settingHakoshita ? 'block' : 'none';
  });
  [document.getElementById('hakoshitaRiichiToggle'), document.getElementById('tsHakoshitaRiichiToggle')].forEach(btn => {
    if (!btn) return;
    btn.textContent = settingHakoshitaRiichi ? 'ON' : 'OFF';
    btn.classList.toggle('sel', settingHakoshitaRiichi);
  });

  const isTop = settingKyotakuEnd === 'top';
  const keDescText = isTop
    ? 'トップ取り: 最終局流局時に残った供託（リーチ棒）を1位に加算'
    : '供託抜き: 最終局流局時に残った供託を1位に加算せず精算';
  [document.getElementById('kyotakuEndTop'), document.getElementById('tsKyotakuEndTop')].forEach(btn => {
    if (btn) btn.classList.toggle('sel', isTop);
  });
  [document.getElementById('kyotakuEndNone'), document.getElementById('tsKyotakuEndNone')].forEach(btn => {
    if (btn) btn.classList.toggle('sel', !isTop);
  });
  [document.getElementById('kyotakuEndDesc'), document.getElementById('tsKyotakuEndDesc')].forEach(desc => {
    if (desc) desc.textContent = keDescText;
  });
}

function currentRuleSettings() {
  return {
    gameType: settingGameType,
    enchosen: settingEnchosen,
    kijunten: settingKijunten,
    hakoshita: settingHakoshita,
    hakoshitaRiichi: settingHakoshitaRiichi,
    kyotakuEnd: settingKyotakuEnd,
  };
}

function applyRuleSettings(settings = {}) {
  settingGameType = Number(settings.gameType ?? settingGameType);
  settingEnchosen = !!settings.enchosen;
  settingKijunten = Number(settings.kijunten || settingKijunten);
  settingHakoshita = !!settings.hakoshita;
  settingHakoshitaRiichi = !!settings.hakoshitaRiichi;
  settingKyotakuEnd = settings.kyotakuEnd === 'exclude' ? 'exclude' : 'top';
  syncSettingsUI();
  saveGameProgress();
}

function readRulePresets() {
  try {
    const data = JSON.parse(localStorage.getItem(RULE_PRESET_KEY) || '[]');
    return Array.isArray(data) ? data.filter(p => p?.name && p.settings) : [];
  } catch {
    return [];
  }
}

function writeRulePresets(presets) {
  try { localStorage.setItem(RULE_PRESET_KEY, JSON.stringify(presets)); } catch {}
}

function renderRulePresetSelect() {
  const select = document.getElementById('rulePresetSelect');
  if (!select) return;
  const presets = readRulePresets();
  select.innerHTML = presets.length
    ? presets.map((p, i) => `<option value="${i}">${escResumeText(p.name)}</option>`).join('')
    : '<option value="">プリセットなし</option>';
}

function applySavedGame(data) {
  if (!data?.state) return;
  const s = data.state;
  state = freshState();
  state.players = (Array.isArray(s.players) ? s.players : state.players).slice(0, 4).map((p, i) => ({
    score: Number(p.score ?? 25000),
    wind: WINDS.includes(p.wind) ? p.wind : WINDS[i],
    riichi: !!p.riichi,
    name: p.name || `P${i + 1}`,
  }));
  state.honba = Number(s.honba || 0);
  state.kyotaku = Number(s.kyotaku || 0);
  state.roundWind = Number(s.roundWind || 0);
  state.roundNum = Number(s.roundNum || 1);
  state.inEnchosen = !!s.inEnchosen;
  gameHistory = Array.isArray(data.gameHistory) ? data.gameHistory.map(h => ({
    ...h,
    snapshot: h?.snapshot ? {
      ...h.snapshot,
      players: Array.isArray(h.snapshot.players) ? h.snapshot.players.map(p => ({ ...p })) : [],
    } : h?.snapshot,
  })) : [];
  tableRoundLog = Array.isArray(data.tableRoundLog) ? data.tableRoundLog.map(ev => ({ ...ev })) : [];
  riichiCounts = Array.isArray(data.riichiCounts) ? data.riichiCounts.slice(0, 4) : [0, 0, 0, 0];
  while (riichiCounts.length < 4) riichiCounts.push(0);
  gameRecorded = !!data.gameRecorded;
  tableGameEnded = !!data.gameEnded;
  kiichaSlot = Number.isInteger(data.kiichaSlot) ? data.kiichaSlot : state.players.findIndex(p => p.wind === '東');
  if (kiichaSlot < 0) kiichaSlot = 0;
  playerWinds = Array.isArray(data.playerWinds) ? data.playerWinds.slice(0, 4) : ['東', '南', '西', '北'];
  while (playerWinds.length < 4) playerWinds.push(WINDS[playerWinds.length]);
  (data.setupNames || []).forEach((name, i) => {
    const input = document.getElementById(`sn${i}`);
    if (input) input.value = name;
  });
  endKyotakuAwarded = Number(data.endKyotakuAwarded || 0);
  endKyotakuRecipient = Number.isInteger(data.endKyotakuRecipient) ? data.endKyotakuRecipient : -1;
  endKyotakuExcluded = Number(data.endKyotakuExcluded || 0);
  applyRuleSettings(data.settings || {});
  renderStartWindBtns();
  updateHistBadge();
  document.getElementById('startScreen').style.display = 'none';
  document.querySelectorAll('.ag-overlay').forEach(el => { el.style.display = 'none'; });
  setBackFabVisible(true);
  render();
  if (tableGameEnded) showGameEnd();
}

function showResumeCard() {
  const data = readSavedGame();
  const card = document.getElementById('resumeCard');
  if (!data || !card) return;
  if (data.gameEnded) {
    clearSavedGame();
    return;
  }
  const title = card.querySelector('.resume-title');
  if (title) title.textContent = '途中の対局';
  document.getElementById('resumeMeta').innerHTML = savedGameLabel(data);
  card.classList.add('vis');
}

// ── Main Render ────────────────────────────────
function render() {
  for (let i = 0; i < 4; i++) {
    const p = state.players[i];
    const svEl = document.getElementById(`sv${i}`);
    if (diffPlayer >= 0 && i !== diffPlayer) {
      const diff = state.players[diffPlayer].score - p.score;
      svEl.textContent = (diff >= 0 ? '+' : '') + diff.toLocaleString();
      svEl.style.color = diff >= 0 ? '#60a5fa' : '#f87171';
    } else {
      svEl.textContent = p.score.toLocaleString();
      svEl.style.color = '';
    }
    const wEl = document.getElementById(`w${i}`);
    wEl.textContent = p.wind;
    wEl.classList.toggle('east', p.wind === '東');
    const rbtn = document.getElementById(`r${i}`);
    rbtn.classList.toggle('on', p.riichi);
    rbtn.classList.toggle('blocked', !p.riichi && settingHakoshita && !settingHakoshitaRiichi && p.score < 1000);
    document.getElementById(`fs${i}`).classList.toggle('on', p.riichi);
    document.getElementById(`pn${i}`).textContent = p.name;
    const km = document.getElementById(`km${i}`);
    if (i === kiichaSlot) {
      km.textContent = ROUND_WINDS[state.roundWind];
      km.classList.add('visible');
    } else {
      km.classList.remove('visible');
    }
  }
  document.getElementById('topInfo').textContent =
    `${GT_NAMES[settingGameType]}　${ROUND_WINDS[state.roundWind]}${state.roundNum}局　${state.honba}本場　供託${state.kyotaku}本`;
  renderHonba();
  saveGameProgress();
  publishRoomState();
  personalCtrl.renderPersonalView();
}

function renderHonba() {
  const h = Math.min(state.honba, 9);
  const yellowOn = h >= 5;
  const redOn = yellowOn ? h - 5 : h;
  for (let i = 0; i < 4; i++) {
    document.getElementById(`ht${i}`).classList.toggle('on', i < redOn);
  }
  document.getElementById('ht4').classList.toggle('on', yellowOn);
}

for (let i = 0; i < 4; i++) {
  const btn = document.getElementById(`db${i}`);
  btn.addEventListener('pointerdown', e => {
    e.preventDefault();
    diffPlayer = i;
    btn.classList.add('active');
    render();
  });
}
document.addEventListener('pointerup', () => {
  if (diffPlayer < 0) return;
  document.getElementById(`db${diffPlayer}`).classList.remove('active');
  diffPlayer = -1;
  render();
});

function applyRiichi(playerIdx) {
  const p = state.players[playerIdx];
  if (!p) return;
  if (!p.riichi && settingHakoshita && !settingHakoshitaRiichi && p.score < 1000) return;
  p.riichi = !p.riichi;
  if (p.riichi) {
    riichiCounts[playerIdx]++;
  } else {
    riichiCounts[playerIdx] = Math.max(0, Number(riichiCounts[playerIdx] || 0) - 1);
  }
  p.score += p.riichi ? -1000 : 1000;
  state.kyotaku += p.riichi ? 1 : -1;
  render();
  publishRoomStateNow();
}

function undoRiichi(playerIdx) {
  const p = state.players[playerIdx];
  if (!p || !p.riichi) return;
  p.riichi = false;
  p.score += 1000;
  state.kyotaku = Math.max(0, state.kyotaku - 1);
  riichiCounts[playerIdx] = Math.max(0, Number(riichiCounts[playerIdx] || 0) - 1);
  render();
  publishRoomStateNow();
}

function handleCancelTableRequest(req, seatIndex) {
  if (req.targetType === 'riichi') {
    undoRiichi(seatIndex);
  } else if (req.targetType === 'agari') {
    const modal = document.getElementById('agariModal');
    if (modal?.style.display !== 'none' && agWinner === seatIndex) closeAgariModal();
  }
}

for (let i = 0; i < 4; i++) {
  document.getElementById(`r${i}`).addEventListener('click', () => applyRiichi(i));
  document.getElementById(`sv${i}`).addEventListener('click', () => openAgariModal(i));
  document.getElementById(`gb${i}`).addEventListener('click', e => {
    e.stopPropagation();
    openGoalModal(i);
  });
}

document.getElementById('goalClose').addEventListener('click', () => {
  document.getElementById('goalModal').style.display = 'none';
  setBackFabVisible(true);
});

render();

// ── Start Screen & Tabs ────────────────────────
function renderStartWindBtns() {
  for (let i = 0; i < 4; i++) {
    document.getElementById(`wb${i}`).querySelectorAll('.wind-sel-btn').forEach(btn => {
      btn.classList.toggle('selected', playerWinds[i] === btn.dataset.wind);
    });
  }
}

document.querySelectorAll('.wind-sel-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const pi = +btn.dataset.player;
    const w = btn.dataset.wind;
    if (playerWinds[pi] === w) return;
    const pj = playerWinds.indexOf(w);
    playerWinds[pj] = playerWinds[pi];
    playerWinds[pi] = w;
    renderStartWindBtns();
  });
});

function rotateAllWinds(dir) {
  cancelRandomAnimation();
  playerWinds = dir > 0
    ? [playerWinds[3], playerWinds[0], playerWinds[1], playerWinds[2]]
    : [playerWinds[1], playerWinds[2], playerWinds[3], playerWinds[0]];
  renderStartWindBtns();
}

document.getElementById('windShiftLeft').addEventListener('click', () => rotateAllWinds(-1));
document.getElementById('windShiftRight').addEventListener('click', () => rotateAllWinds(1));

function cancelRandomAnimation() {
  if (randomSpinInterval !== null) { clearInterval(randomSpinInterval); randomSpinInterval = null; }
  randomTimeouts.forEach(id => clearTimeout(id));
  randomTimeouts = [];
  document.querySelectorAll('.wind-sel-btn').forEach(b => {
    b.classList.remove('wind-lock', 'wind-settle');
  });
  document.getElementById('randomWindBtn').disabled = false;
  document.getElementById('startGameBtn').disabled = false;
}

document.getElementById('randomWindBtn').addEventListener('click', () => {
  const btn = document.getElementById('randomWindBtn');
  if (btn.disabled) return;
  btn.disabled = true;
  document.getElementById('startGameBtn').disabled = true;

  const finalWinds = ['東', '南', '西', '北'];
  for (let i = 3; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [finalWinds[i], finalWinds[j]] = [finalWinds[j], finalWinds[i]];
  }

  const locked = [false, false, false, false];
  let tick = 0;
  let locksCompleted = 0;

  for (let i = 0; i < 4; i++) playerWinds[i] = '東';
  renderStartWindBtns();

  randomSpinInterval = setInterval(() => {
    tick++;
    for (let i = 0; i < 4; i++) {
      if (!locked[i]) playerWinds[i] = WINDS[tick % 4];
    }
    renderStartWindBtns();
  }, 100);

  function lockPlayer(pi) {
    locked[pi] = true;
    playerWinds[pi] = finalWinds[pi];
    if (locked.every(Boolean)) { clearInterval(randomSpinInterval); randomSpinInterval = null; }
    renderStartWindBtns();

    const selBtn = document.querySelector(`#wb${pi} .wind-sel-btn.selected`);
    if (selBtn) {
      selBtn.classList.add('wind-lock');
      selBtn.addEventListener('animationend', () => {
        selBtn.classList.remove('wind-lock');
        if (++locksCompleted === 4) startSettle();
      }, { once: true });
    } else if (++locksCompleted === 4) {
      startSettle();
    }
  }

  function startSettle() {
    const settleBtns = [...document.querySelectorAll('.wind-sel-btn.selected')];
    let settled = 0;
    settleBtns.forEach(b => {
      b.classList.add('wind-settle');
      b.addEventListener('animationend', () => {
        b.classList.remove('wind-settle');
        if (++settled === settleBtns.length) {
          btn.disabled = false;
          document.getElementById('startGameBtn').disabled = false;
        }
      }, { once: true });
    });
  }

  randomTimeouts = [500, 800, 1100, 1400].map((delay, pi) => setTimeout(() => lockPlayer(pi), delay));
});

// ── 席ぎめ ────────────────────────────────────
(function initSekigime() {
  const WIND_CLASS = { '東': 'east', '南': 'south', '西': 'west', '北': 'north' };
  let sgmTileData = [];
  const sgmPickSeq = [1, 2, 3, 0];
  let sgmPickStep = 0;
  let sgmAssigned = {};
  let sgmHakuPlayer = -1;
  let sgmShuffleTimer = null;

  function playerName(idx) {
    const v = document.getElementById(`sn${idx}`).value.trim();
    return v || `P${idx + 1}`;
  }

  document.getElementById('sgmTiles').addEventListener('click', e => {
    const tileEl = e.target.closest('.sgm-tile');
    if (!tileEl || !tileEl.classList.contains('pickable')) return;
    const t = sgmTileData.find(td => td.el === tileEl);
    if (!t) return;
    onPick(t, sgmPickSeq[sgmPickStep]);
  });

  document.getElementById('sekigimeBtn').addEventListener('click', openSekigime);
  document.getElementById('sgmCancelBtn').addEventListener('click', closeSekigime);
  document.getElementById('sgmOkBtn').addEventListener('click', closeSekigime);

  function closeSekigime() {
    if (sgmShuffleTimer) { clearInterval(sgmShuffleTimer); sgmShuffleTimer = null; }
    document.getElementById('sekigimeOverlay').style.display = 'none';
  }

  function openSekigime() {
    sgmAssigned = {};
    sgmHakuPlayer = -1;
    sgmPickStep = 0;
    sgmTileData = ['東', '南', '西', '北', '白'].map(w => ({ wind: w, el: null, picked: false, aside: false }));
    document.getElementById('sekigimeOverlay').style.display = 'flex';
    document.getElementById('sgmOkBtn').classList.remove('vis');
    document.getElementById('sgmCancelBtn').style.display = '';
    const resultList = document.getElementById('sgmResultList');
    resultList.className = 'sgm-result-list';
    resultList.innerHTML = '';
    buildTiles();
    document.getElementById('sgmInstr').textContent = '';
    setTimeout(() => {
      document.getElementById('sgmInstr').textContent = '';
      sgmTileData.forEach(t => t.el.classList.remove('flipped'));
      setTimeout(() => runShuffle(() => promptPicker()), 550);
    }, 700);
  }

  function buildTiles() {
    const container = document.getElementById('sgmTiles');
    container.innerHTML = '';
    sgmTileData.forEach(t => {
      const tile = document.createElement('div');
      tile.className = 'sgm-tile flipped';
      tile.innerHTML = `<div class="sgm-tile-inner"><div class="sgm-tile-back"></div><div class="sgm-tile-front${t.wind === '白' ? ' haku' : ''}"><span>${t.wind}</span><div class="tile-owner"></div></div></div>`;
      t.el = tile;
      container.appendChild(tile);
    });
  }

  function runShuffle(onDone) {
    const container = document.getElementById('sgmTiles');
    const STEPS = 5;
    const ANI = 260;
    const INTERVAL = 370;
    let count = 0;

    function doStep() {
      const oldRects = new Map(sgmTileData.map(t => [t.el, t.el.getBoundingClientRect()]));
      for (let i = 4; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [sgmTileData[i], sgmTileData[j]] = [sgmTileData[j], sgmTileData[i]];
      }
      sgmTileData.forEach(t => container.appendChild(t.el));
      const newRects = new Map(sgmTileData.map(t => [t.el, t.el.getBoundingClientRect()]));

      sgmTileData.forEach(t => {
        t.el.style.transition = 'none';
        t.el.style.transform = `translateX(${oldRects.get(t.el).left - newRects.get(t.el).left}px)`;
      });
      void sgmTileData[0].el.offsetWidth;
      sgmTileData.forEach(t => {
        t.el.style.transition = `transform ${ANI}ms ease-in-out`;
        t.el.style.transform = '';
      });

      if (++count >= STEPS) {
        clearInterval(sgmShuffleTimer);
        sgmShuffleTimer = null;
        setTimeout(() => {
          sgmTileData.forEach(t => { t.el.style.transition = ''; t.el.style.transform = ''; });
          onDone();
        }, ANI + 80);
      }
    }

    doStep();
    sgmShuffleTimer = setInterval(doStep, INTERVAL);
  }

  function promptPicker() {
    if (sgmPickStep >= sgmPickSeq.length) { showFinal(); return; }
    const pIdx = sgmPickSeq[sgmPickStep];
    const isLast = sgmPickStep === sgmPickSeq.length - 1;

    if (isLast) {
      const remaining = sgmTileData.filter(t => !t.picked);
      const winner = remaining.find(t => t.wind !== '白') || remaining[0];
      if (winner) {
        remaining.forEach(t => { t.picked = true; t.el.classList.add('flipped'); if (t.wind !== '白') markTileOwner(t, pIdx); });
        if (winner.wind !== '白') sgmAssigned[pIdx] = winner.wind;
        setTimeout(() => { addResultRow(pIdx, winner.wind); sgmPickStep++; setTimeout(showFinal, 400); }, 300);
      } else {
        showFinal();
      }
      return;
    }

    document.getElementById('sgmInstr').textContent = `${playerName(pIdx)}さん、牌を選んでください`;
    sgmTileData.forEach(t => {
      if (!t.picked && !t.aside) t.el.classList.add('pickable');
    });
  }

  function markTileOwner(t, pIdx) {
    const ownerEl = t.el.querySelector('.tile-owner');
    if (ownerEl) ownerEl.textContent = playerName(pIdx).slice(0, 2);
  }

  function onPick(t, pIdx) {
    sgmTileData.forEach(t2 => t2.el.classList.remove('pickable'));
    markTileOwner(t, pIdx);
    t.picked = true;
    t.el.classList.add('flipped');

    setTimeout(() => {
      if (t.wind === '白') {
        t.aside = true;
        t.el.classList.add('aside');
        sgmHakuPlayer = pIdx;
        document.getElementById('sgmInstr').textContent = `${playerName(pIdx)}さんは白です。もう一度選んでください`;
        setTimeout(() => {
          document.getElementById('sgmInstr').textContent = `${playerName(pIdx)}さん、もう一度選んでください`;
          sgmTileData.forEach(t2 => {
            if (!t2.picked && !t2.aside) t2.el.classList.add('pickable');
          });
        }, 1400);
      } else {
        sgmAssigned[pIdx] = t.wind;
        addResultRow(pIdx, t.wind);
        sgmPickStep++;
        setTimeout(promptPicker, 350);
      }
    }, 480);
  }

  function addResultRow(pIdx, wind) {
    const list = document.getElementById('sgmResultList');
    const row = document.createElement('div');
    row.className = 'sgm-result-row';
    const isHaku = wind === '白';
    const cls = isHaku ? 'haku-w' : (WIND_CLASS[wind] || '');
    const label = isHaku ? '白（席固定）' : wind;
    row.innerHTML = `<span class="sgm-result-name">${escPersonal(playerName(pIdx))}</span><span class="sgm-result-wind ${cls}">${label}</span>`;
    list.appendChild(row);
  }

  function makeSeat({ wind, pIdx }, pos) {
    const div = document.createElement('div');
    div.className = `sgm-seat ${pos}${pIdx === sgmHakuPlayer ? ' haku' : ''}`;
    const posLabel = { top: '上家', right: '下家', bottom: '自分', left: '対面' };
    div.innerHTML = `<div class="sgm-seat-label">${posLabel[pos]}</div><div class="sgm-seat-name">${escPersonal(playerName(pIdx))}</div><div class="sgm-result-wind ${WIND_CLASS[wind] || ''}">${wind}</div>`;
    return div;
  }

  function showFinal() {
    for (const [idx, wind] of Object.entries(sgmAssigned)) playerWinds[+idx] = wind;
    renderStartWindBtns();
    document.getElementById('sgmInstr').textContent = '席が決まりました！';

    const W = ['東', '南', '西', '北'];
    const base = W.indexOf(sgmAssigned[0]);
    const seats = [0, 1, 2, 3].map(offset => ({
      wind: W[(base + offset) % 4],
      pIdx: +Object.keys(sgmAssigned).find(k => sgmAssigned[k] === W[(base + offset) % 4])
    }));

    const container = document.getElementById('sgmResultList');
    container.innerHTML = '';
    container.className = 'sgm-seat-layout';
    container.append(
      makeSeat(seats[2], 'top'),
      makeSeat(seats[3], 'left'),
      makeSeat(seats[1], 'right'),
      makeSeat(seats[0], 'bottom')
    );
    document.getElementById('sgmOkBtn').classList.add('vis');
    document.getElementById('sgmCancelBtn').style.display = 'none';
  }
})();

function activateStartTab(tab) {
  document.querySelectorAll('.start-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('tabKyoku').style.display = tab === 'kyoku' ? '' : 'none';
  document.getElementById('tabSettings').style.display = tab === 'settings' ? '' : 'none';
  document.getElementById('tabRecords').style.display = tab === 'records' ? '' : 'none';
  document.getElementById('startContent')?.classList.toggle('start-content-wide', tab === 'records');
}

document.querySelectorAll('.start-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => activateStartTab(btn.dataset.tab));
});

if (location.hash === '#records') {
  activateStartTab('records');
}

document.getElementById('startGameBtn').addEventListener('click', () => {
  cancelRandomAnimation();
  clearSavedGame();
  autoSaveDisabled = false;
  saveLastPlayers();
  const setup = [];
  for (let i = 0; i < 4; i++) {
    const v = document.getElementById(`sn${i}`).value.trim();
    setup.push({ name: v || `P${i + 1}`, wind: playerWinds[i] });
  }
  const p1WindIdx = WINDS.indexOf(setup[0].wind);
  for (let pos = 0; pos < 4; pos++) {
    const neededWind = WINDS[(p1WindIdx + pos) % 4];
    const player = pos === 0 ? setup[0] : setup.find(p => p.wind === neededWind);
    state.players[pos].name = player.name;
    state.players[pos].wind = player.wind;
  }
  kiichaSlot = state.players.findIndex(p => p.wind === '東');
  tableRoundLog = [];
  riichiCounts = [0, 0, 0, 0];
  gameRecorded = false;
  tableGameEnded = false;
  endKyotakuAwarded = 0;
  endKyotakuRecipient = -1;
  endKyotakuExcluded = 0;
  document.getElementById('startScreen').style.display = 'none';
  setBackFabVisible(false);
  render();
});

renderStartWindBtns();

document.querySelectorAll('[data-gt]').forEach(btn => {
  btn.addEventListener('click', () => {
    settingGameType = +btn.dataset.gt;
    syncSettingsUI();
    saveGameProgress();
  });
});

{
  const kijuntenSelects = [document.getElementById('kijuntenSelect'), document.getElementById('tsKijuntenSelect')].filter(Boolean);
  for (let v = 25000; v <= 50000; v += 100) {
    kijuntenSelects.forEach(sel => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v.toLocaleString();
      if (v === 30000) opt.selected = true;
      sel.appendChild(opt);
    });
  }
  const kjSel = document.getElementById('kijuntenSelect');
  kjSel?.addEventListener('change', () => { settingKijunten = +kjSel.value; syncSettingsUI(); saveGameProgress(); });
  document.getElementById('enchosenToggle').addEventListener('click', () => {
    settingEnchosen = !settingEnchosen;
    if (!settingEnchosen) state.inEnchosen = false;
    syncSettingsUI();
    saveGameProgress();
  });
}

document.getElementById('hakoshitaToggle').addEventListener('click', () => {
  settingHakoshita = !settingHakoshita;
  syncSettingsUI();
  render();
});

document.getElementById('hakoshitaRiichiToggle').addEventListener('click', () => {
  settingHakoshitaRiichi = !settingHakoshitaRiichi;
  syncSettingsUI();
  render();
});

document.getElementById('kyotakuEndTop')?.addEventListener('click', () => {
  settingKyotakuEnd = 'top';
  syncSettingsUI();
  saveGameProgress();
});

document.getElementById('kyotakuEndNone')?.addEventListener('click', () => {
  settingKyotakuEnd = 'exclude';
  syncSettingsUI();
  saveGameProgress();
});

function applyInGameRuleChange() {
  if (!settingEnchosen) state.inEnchosen = false;
  syncSettingsUI();
  render();
  saveGameProgress();
  publishRoomStateNow();
}

document.getElementById('tableSettingsBtn')?.addEventListener('click', () => {
  syncSettingsUI();
  document.getElementById('tableSettingsModal').style.display = 'flex';
  setBackFabVisible(false);
});

document.getElementById('tableSettingsClose')?.addEventListener('click', () => {
  document.getElementById('tableSettingsModal').style.display = 'none';
  setBackFabVisible(true);
});

document.querySelectorAll('[data-ts-gt]').forEach(btn => {
  btn.addEventListener('click', () => {
    settingGameType = +btn.dataset.tsGt;
    applyInGameRuleChange();
  });
});

document.getElementById('tsKijuntenSelect')?.addEventListener('change', e => {
  settingKijunten = +e.target.value;
  applyInGameRuleChange();
});

document.getElementById('tsEnchosenToggle')?.addEventListener('click', () => {
  settingEnchosen = !settingEnchosen;
  applyInGameRuleChange();
});

document.getElementById('tsHakoshitaToggle')?.addEventListener('click', () => {
  settingHakoshita = !settingHakoshita;
  applyInGameRuleChange();
});

document.getElementById('tsHakoshitaRiichiToggle')?.addEventListener('click', () => {
  settingHakoshitaRiichi = !settingHakoshitaRiichi;
  applyInGameRuleChange();
});

document.getElementById('tsKyotakuEndTop')?.addEventListener('click', () => {
  settingKyotakuEnd = 'top';
  applyInGameRuleChange();
});

document.getElementById('tsKyotakuEndNone')?.addEventListener('click', () => {
  settingKyotakuEnd = 'exclude';
  applyInGameRuleChange();
});

document.getElementById('rulePresetSave').addEventListener('click', () => {
  const input = document.getElementById('rulePresetName');
  const name = input.value.trim();
  if (!name) { toast('プリセット名を入力してください', 'error'); return; }
  const presets = readRulePresets();
  const next = { name, settings: currentRuleSettings(), savedAt: Date.now() };
  const idx = presets.findIndex(p => p.name === name);
  if (idx >= 0) presets[idx] = next;
  else presets.push(next);
  writeRulePresets(presets);
  input.value = '';
  renderRulePresetSelect();
});

document.getElementById('rulePresetApply').addEventListener('click', () => {
  const presets = readRulePresets();
  const idx = +document.getElementById('rulePresetSelect').value;
  if (!presets[idx]) return;
  applyRuleSettings(presets[idx].settings);
  render();
});

document.getElementById('rulePresetDelete').addEventListener('click', () => {
  const presets = readRulePresets();
  const idx = +document.getElementById('rulePresetSelect').value;
  if (!presets[idx]) return;
  presets.splice(idx, 1);
  writeRulePresets(presets);
  renderRulePresetSelect();
});

document.getElementById('resumeGameBtn').addEventListener('click', () => {
  const data = readSavedGame();
  if (data) applySavedGame(data);
});

document.getElementById('discardResumeBtn').addEventListener('click', () => {
  clearSavedGame();
});

showResumeCard();
renderRulePresetSelect();
window.addEventListener('beforeunload', saveGameProgress);

// ── 目標順位モーダル (mahjong-shared/calc-reversal.js 共用) ──
function goalDescribeHand(res, honba, myIdx) {
  const hand = res.hand;
  if (!hand || hand.pay === null) return '<span class="goal-ng">達成不可</span>';
  if (hand.label === '任意') return '<span class="goal-ok">任意の和了</span>';

  let payText = '';
  if (res.mode === 'tsumoOya') {
    const act = hand.pay + honba * 100;
    payText = `${act.toLocaleString()}点オール`;
  } else if (res.mode === 'tsumoKo') {
    const dealer = calcDealerPay(hand);
    const koPay = hand.pay + honba * 100;
    const dealerPay = dealer + honba * 100;
    payText = `${koPay.toLocaleString()}-${dealerPay.toLocaleString()}点`;
  } else {
    const act = hand.pay + honba * 300;
    payText = `${act.toLocaleString()}点`;
  }

  const myFinal = res.afterScores[myIdx];
  const oppFinal = res.cutoffScore;
  const cutoffText = oppFinal != null ? ` / 境目 ${oppFinal.toLocaleString()}点` : '';
  const alt = hand.alt ? `<span class="goal-alt">または ${hand.alt.label}</span>` : '';
  return `<strong>${hand.label}</strong> ${payText}<span class="goal-final">→ <span class="goal-ok">${myFinal.toLocaleString()}点</span>${cutoffText}</span>${alt}`;
}

function goalMethodCell(playerIdx, targetRank, oppIdx, method) {
  const res = findGoalHand(
    state.players,
    playerIdx,
    targetRank,
    method,
    oppIdx,
    state.honba,
    state.kyotaku * 1000,
    kiichaSlot
  );
  return goalDescribeHand(res, state.honba, playerIdx);
}

function renderGoalRank(playerIdx, targetRank) {
  const currentRank = getRankInScores(playerIdx, state.players.map(p => p.score), kiichaSlot);
  if (currentRank <= targetRank) {
    return `<div class="goal-rank-card">
      <div class="goal-rank-head">
        <div class="goal-rank-title">${targetRank}位以内</div>
        <div class="goal-rank-note">現在達成</div>
      </div>
      <div class="goal-method-row"><div class="goal-method">条件</div><div class="goal-hand"><span class="goal-ok">このままでOK</span></div></div>
    </div>`;
  }
  const oppIdx = goalCutoffOpponent(state.players, playerIdx, targetRank, kiichaSlot);
  const opp = state.players[oppIdx];
  return `<div class="goal-rank-card">
    <div class="goal-rank-head">
      <div class="goal-rank-title">${targetRank}位以内</div>
      <div class="goal-rank-note">${escHtml(opp.name)}（${opp.score.toLocaleString()}点）超え</div>
    </div>
    <div class="goal-method-row"><div class="goal-method">ツモ</div><div class="goal-hand">${goalMethodCell(playerIdx, targetRank, oppIdx, 'tsumo')}</div></div>
    <div class="goal-method-row"><div class="goal-method">他家ロン</div><div class="goal-hand">${goalMethodCell(playerIdx, targetRank, oppIdx, 'otherRon')}</div></div>
    <div class="goal-method-row"><div class="goal-method">直撃</div><div class="goal-hand">${goalMethodCell(playerIdx, targetRank, oppIdx, 'direct')}</div></div>
  </div>`;
}

function openGoalModal(playerIdx) {
  const p = state.players[playerIdx];
  document.getElementById('goalHead').textContent = '目　標';
  document.getElementById('goalBody').innerHTML = `
    <div class="goal-summary">
      <div class="goal-summary-wind">${escHtml(p.wind)}</div>
      <div class="goal-summary-name">${escHtml(p.name)}</div>
      <div class="goal-summary-score">${p.score.toLocaleString()}点</div>
    </div>
    ${[1, 2, 3].map(rank => renderGoalRank(playerIdx, rank)).join('')}
  `;
  document.getElementById('goalModal').style.display = 'flex';
  setBackFabVisible(false);
}

function rotateWinds() {
  for (let i = 0; i < 4; i++) {
    const p = state.players[i];
    p.wind = WINDS[(WINDS.indexOf(p.wind) + 3) % 4];
  }
}

// ── 和了モーダル ──────────────────────────────
let agWinner = -1, agDealer = -1, agWinType = 'ron';
let agHanIdx = -1, agFu = -1, agDeltas = null;

function repopulateDealerRow() {
  for (let i = 0; i < 4; i++) {
    const b = document.getElementById(`ad-${i}`);
    b.innerHTML = `<span style="font-size:11px;opacity:0.5;font-weight:600;flex-shrink:0;min-width:14px;text-align:center">${escPersonal(state.players[i].wind)}</span><span style="font-size:14px;font-weight:800">${escPersonal(state.players[i].name)}</span>`;
    b.classList.remove('sel');
    b.style.display = i === agWinner ? 'none' : '';
  }
  clearDealerPrompt();
}

function clearDealerPrompt() {
  const dealerSec = document.getElementById('dealerSec');
  if (dealerSec) dealerSec.classList.remove('needs-input');
}

function promptDealerSelection() {
  const dealerSec = document.getElementById('dealerSec');
  if (!dealerSec) return;
  dealerSec.classList.add('needs-input');
  dealerSec.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function applyPersonalAgariRequest(req, seatIndex) {
  const winType = req.winType === 'tsumo' ? 'tsumo' : req.winType === 'ron' ? 'ron' : '';
  const hanIdx = Number(req.hanIdx);
  const fu = Number(req.fu);
  const dealerIdx = Number(req.dealerIdx);
  const def = HAN_DEFS[hanIdx];
  if (!winType || !def || (def.needsFu && !Number.isInteger(fu)) || (winType === 'ron' && (!Number.isInteger(dealerIdx) || dealerIdx < 0 || dealerIdx > 3 || dealerIdx === seatIndex))) {
    openAgariModal(seatIndex);
    return;
  }
  openAgariModal(seatIndex);
  showAgariScoreScreen(winType);
  agDealer = winType === 'ron' ? dealerIdx : -1;
  agHanIdx = hanIdx;
  agFu = def.needsFu ? fu : -1;
  if (winType === 'ron') {
    for (let j = 0; j < 4; j++) document.getElementById(`ad-${j}`)?.classList.toggle('sel', j === dealerIdx);
  }
  const row = document.querySelector(`#hanTree .han-row[data-idx="${hanIdx}"]`);
  if (row) {
    document.querySelectorAll('#hanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
    document.querySelectorAll('#hanTree .fu-children').forEach(fc => fc.classList.remove('open'));
    row.classList.add('sel');
    const children = row.nextElementSibling;
    if (children?.classList.contains('fu-children')) {
      row.classList.add('open');
      children.classList.add('open');
      children.querySelector(`.fu-row[data-fu="${fu}"]`)?.classList.add('sel');
    } else {
      const parent = row.closest('.fu-children');
      if (parent) {
        parent.classList.add('open');
        parent.previousElementSibling?.classList.add('open');
      }
    }
  }
  tryCalcAgari();
  if (agDeltas) document.getElementById('agariApply').click();
}

for (let i = 0; i < 4; i++) {
  document.getElementById(`ad-${i}`).addEventListener('pointerup', () => {
    agDealer = i;
    for (let j = 0; j < 4; j++) {
      document.getElementById(`ad-${j}`).classList.toggle('sel', j === i);
    }
    clearDealerPrompt();
    tryCalcAgari();
  });
}

function setBackFabVisible(visible) {
  const fab = document.querySelector('.back-fab');
  if (!fab) return;
  const startScreen = document.getElementById('startScreen');
  const inGame = startScreen && startScreen.style.display === 'none';
  fab.style.display = (visible && !inGame) ? '' : 'none';
}

function openAgariModal(playerIdx) {
  agWinner = playerIdx;
  agDealer = -1;
  agWinType = 'ron';
  agHanIdx = -1;
  agFu = -1;
  agDeltas = null;

  document.getElementById('agHead').textContent = state.players[playerIdx].wind + 'の和了';
  document.getElementById('wtRon').classList.add('sel');
  document.getElementById('wtTsumo').classList.remove('sel');
  document.getElementById('dealerSec').style.display = 'none';
  repopulateDealerRow();
  applyFuRestrictions();

  document.querySelectorAll('#hanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
  document.querySelectorAll('#hanTree .fu-children').forEach(fc => fc.classList.remove('open'));
  document.querySelectorAll('#hanTree .fu-row').forEach(fr => fr.classList.remove('sel'));

  const ronBtn = document.getElementById('agTypeRon');
  const tsumoBtn = document.getElementById('agTypeTsumo');
  const confirmBtn = document.getElementById('agariSelConfirm');
  if (confirmBtn) confirmBtn.style.display = 'none';

  if (editingRoundIndex !== null && isRoundWinner(editingRoundIndex, playerIdx)) {
    const idx = editingRoundIndex;
    const pLog = tableRoundLog[idx];
    const h = gameHistory[idx];
    const origWinType = (pLog?.winType) ? pLog.winType : (h?.label?.includes('ツモ') ? 'tsumo' : 'ron');

    if (origWinType === 'tsumo') {
      if (tsumoBtn) {
        tsumoBtn.classList.add('orig-sel');
        tsumoBtn.innerHTML = 'ツモ<span class="orig-win-badge">元の選択</span>';
      }
      if (ronBtn) {
        ronBtn.classList.remove('orig-sel');
        ronBtn.textContent = 'ロン';
      }
    } else {
      if (ronBtn) {
        ronBtn.classList.add('orig-sel');
        ronBtn.innerHTML = 'ロン<span class="orig-win-badge">元の選択</span>';
      }
      if (tsumoBtn) {
        tsumoBtn.classList.remove('orig-sel');
        tsumoBtn.textContent = 'ツモ';
      }
    }
  } else {
    if (ronBtn) { ronBtn.classList.remove('orig-sel'); ronBtn.textContent = 'ロン'; }
    if (tsumoBtn) { tsumoBtn.classList.remove('orig-sel'); tsumoBtn.textContent = 'ツモ'; }
  }

  document.getElementById('typeScreen').style.display = 'block';
  document.getElementById('selScreen').style.display = 'none';
  document.getElementById('confScreen').style.display = 'none';
  document.getElementById('agariModal').classList.add('centered');
  document.getElementById('agariModal').style.display = 'flex';
  setBackFabVisible(false);
}

function closeAgariModal() {
  document.getElementById('agariModal').style.display = 'none';
  document.getElementById('agariModal').classList.remove('centered');
  setBackFabVisible(true);
}

function showAgariScoreScreen(winType) {
  agWinType = winType;
  agDealer = -1;
  agHanIdx = -1;
  agFu = -1;
  agDeltas = null;
  document.getElementById('wtRon').classList.toggle('sel', winType === 'ron');
  document.getElementById('wtTsumo').classList.toggle('sel', winType === 'tsumo');
  document.getElementById('dealerSec').style.display = winType === 'ron' ? 'block' : 'none';
  clearDealerPrompt();
  document.querySelectorAll('#hanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
  document.querySelectorAll('#hanTree .fu-children').forEach(fc => fc.classList.remove('open'));
  document.querySelectorAll('#hanTree .fu-row').forEach(fr => fr.classList.remove('sel'));
  document.getElementById('typeScreen').style.display = 'none';
  document.getElementById('selScreen').style.display = 'block';
  document.getElementById('confScreen').style.display = 'none';
  document.getElementById('agariModal').classList.remove('centered');
  repopulateDealerRow();
  applyFuRestrictions();

  const confirmBtn = document.getElementById('agariSelConfirm');
  if (editingRoundIndex !== null && isRoundWinner(editingRoundIndex, agWinner)) {
    const idx = editingRoundIndex;
    const pLog = tableRoundLog[idx];
    let defLoser = (pLog?.loserIdx >= 0) ? pLog.loserIdx : (agWinner === 0 ? 1 : 0);
    if (defLoser === agWinner) defLoser = (agWinner + 1) % 4;
    const { hanIdx: defHanIdx, fu: defFu } = parseHanFuFromRound(idx, agWinner);

    if (winType === 'ron') {
      agDealer = defLoser;
      for (let j = 0; j < 4; j++) {
        document.getElementById(`ad-${j}`)?.classList.toggle('sel', j === defLoser);
      }
    }
    preSelectHanAndFu(defHanIdx, defFu);
    if (confirmBtn) confirmBtn.style.display = 'block';
  } else if (confirmBtn) {
    confirmBtn.style.display = 'none';
  }
}

document.getElementById('agTypeRon').addEventListener('click', () => showAgariScoreScreen('ron'));
document.getElementById('agTypeTsumo').addEventListener('click', () => showAgariScoreScreen('tsumo'));
document.getElementById('agTypeCancel').addEventListener('click', closeAgariModal);
document.getElementById('agariCancel').addEventListener('click', () => {
  document.getElementById('selScreen').style.display = 'none';
  document.getElementById('typeScreen').style.display = 'block';
  document.getElementById('agariModal').classList.add('centered');
});

function applyFuRestrictions() {
  const groups = document.querySelectorAll('#hanTree .han-group');
  const isTsumo = agWinType === 'tsumo';
  const rules = [
    [1, 25, 'tsumo'],
    [1, 20, 'ron'],
    [2, 20, 'ron'],
    [3, 20, 'ron'],
  ];
  rules.forEach(([hi, fu, hideWhen]) => {
    const g = groups[hi];
    if (!g) return;
    const row = g.querySelector(`.fu-row[data-fu="${fu}"]`);
    if (!row) return;
    const hide = (hideWhen === 'tsumo') ? isTsumo : !isTsumo;
    row.style.display = hide ? 'none' : '';
    if (hide && agHanIdx === hi && agFu === fu) {
      row.classList.remove('sel');
      agFu = -1;
    }
  });
  renderFuScores();
  renderLimitScores();
}

document.getElementById('wtRon').addEventListener('click', () => showAgariScoreScreen('ron'));
document.getElementById('wtTsumo').addEventListener('click', () => showAgariScoreScreen('tsumo'));

function closeFuChildren(fc) {
  if (fc.classList.contains('open')) fc.classList.remove('open');
}

document.querySelectorAll('#hanTree > .han-group > .han-row[data-idx]').forEach(row => {
  row.addEventListener('click', () => {
    const fuChildren = row.nextElementSibling;
    const isOpen = row.classList.contains('open');
    document.querySelectorAll('#hanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
    document.querySelectorAll('#hanTree .fu-children').forEach(fc => closeFuChildren(fc));
    document.querySelectorAll('#hanTree .fu-row').forEach(fr => fr.classList.remove('sel'));
    if (!isOpen) {
      row.classList.add('sel', 'open');
      fuChildren.classList.add('open');
      agHanIdx = +row.dataset.idx;
      agFu = -1;
      renderFuScores();
    } else {
      agHanIdx = -1;
      agFu = -1;
    }
  });
});

document.querySelector('#hanTree .yakuman-folder')?.addEventListener('click', ev => {
  const row = ev.currentTarget;
  const children = row.nextElementSibling;
  const isOpen = row.classList.contains('open');
  document.querySelectorAll('#hanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
  document.querySelectorAll('#hanTree .fu-children').forEach(fc => closeFuChildren(fc));
  document.querySelectorAll('#hanTree .fu-row').forEach(fr => fr.classList.remove('sel'));
  if (!isOpen) {
    row.classList.add('sel', 'open');
    children?.classList.add('open');
  }
  agHanIdx = -1;
  agFu = -1;
});

document.querySelectorAll('#hanTree .limit-row').forEach(row => {
  row.addEventListener('click', () => {
    const yakumanChildren = row.closest('.fu-children');
    document.querySelectorAll('#hanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
    document.querySelectorAll('#hanTree .fu-children').forEach(fc => {
      if (fc !== yakumanChildren) closeFuChildren(fc);
    });
    document.querySelectorAll('#hanTree .fu-row').forEach(fr => fr.classList.remove('sel'));
    row.classList.add('sel');
    if (yakumanChildren) {
      yakumanChildren.classList.add('open');
      yakumanChildren.previousElementSibling?.classList.add('open');
    }
    agHanIdx = +row.dataset.idx;
    agFu = -1;
    tryCalcAgari();
  });
  const s = document.createElement('span');
  s.className = 'han-score';
  row.appendChild(s);
});

function renderLimitScores() {
  if (agWinner < 0) return;
  const isParent = state.players[agWinner].wind === '東';
  document.querySelectorAll('#hanTree .limit-row').forEach(row => {
    const el = row.querySelector('.han-score');
    if (!el) return;
    const def = HAN_DEFS[+row.dataset.idx];
    if (!def || !def.base) return;
    el.textContent = formatAgariBaseLabel(def.base, isParent, agWinType);
  });
}

document.querySelectorAll('#hanTree .fu-row').forEach(fuRow => {
  fuRow.addEventListener('click', () => {
    document.querySelectorAll('#hanTree .fu-row').forEach(fr => fr.classList.remove('sel'));
    fuRow.classList.add('sel');
    agFu = +fuRow.dataset.fu;
    tryCalcAgari();
  });
  const s = document.createElement('span');
  s.className = 'fu-score';
  fuRow.appendChild(s);
});

function calcFuScore(han, fu) {
  const info = calcBasePoints(han - 1, fu);
  if (!info) return '';
  const isParent = state.players[agWinner].wind === '東';
  return formatAgariBaseLabel(info.base, isParent, agWinType);
}

function renderFuScores() {
  const openRow = document.querySelector('#hanTree .han-group .han-row.open');
  if (!openRow || agWinner < 0) return;
  const han = +openRow.dataset.idx + 1;
  openRow.nextElementSibling.querySelectorAll('.fu-row').forEach(fuRow => {
    if (fuRow.style.display === 'none') return;
    const el = fuRow.querySelector('.fu-score');
    if (el) el.textContent = calcFuScore(han, +fuRow.dataset.fu);
  });
}

function tryCalcAgari() {
  const def = HAN_DEFS[agHanIdx];
  if (!def) return;
  if (def.needsFu && agFu < 0) return;
  if (agWinType === 'ron' && agDealer < 0) {
    promptDealerSelection();
    return;
  }

  const calc = calculateAgariDeltas({
    hanIdx: agHanIdx,
    fu: agFu,
    winType: agWinType,
    winnerIdx: agWinner,
    dealerIdx: agDealer,
    players: state.players,
    honba: state.honba,
    kyotaku: state.kyotaku
  });
  if (!calc) return;

  const { deltas, scoreText, limitName, riichiPot } = calc;
  agDeltas = deltas;
  let html = `<div class="ag-result-hl">${limitName ? limitName + ' ' : ''}${scoreText}</div>`;
  for (let i = 0; i < 4; i++) {
    const d = deltas[i];
    if (d === 0) continue;
    const after = state.players[i].score + d;
    const sign = d > 0 ? '+' : '';
    const col = d > 0 ? '#4ade80' : '#f87171';
    html += `<div>${escPersonal(state.players[i].wind)}: ${state.players[i].score.toLocaleString()} → <b>${after.toLocaleString()}</b> <span style="color:${col}">(${sign}${d.toLocaleString()})</span></div>`;
  }
  if (riichiPot > 0) html += `<div style="color:rgba(255,255,255,0.4);font-size:11px;margin-top:4px">リーチ棒 +${riichiPot.toLocaleString()}</div>`;
  document.getElementById('agariResult').innerHTML = html;
  document.getElementById('selScreen').style.display = 'none';
  document.getElementById('confScreen').style.display = 'block';
}

function advanceRoundStateAfterWindChange() {
  let gameEnded = false;
  rotateWinds();
  state.roundNum++;
  if (state.inEnchosen) {
    if (state.players.some(p => p.score >= settingKijunten)) {
      gameEnded = true;
    } else if (state.roundNum > 4) {
      state.roundNum = 1;
      state.roundWind = (state.roundWind + 1) % 4;
    }
  } else if (state.roundNum > 4) {
    const isNormalEnd = state.roundWind >= GT_MAX_WIND[settingGameType];
    if (isNormalEnd && settingEnchosen) {
      state.inEnchosen = true;
      state.roundNum = 1;
      state.roundWind = (state.roundWind + 1) % 4;
    } else if (isNormalEnd) {
      state.roundNum = 4;
      gameEnded = true;
    } else {
      state.roundNum = 1;
      state.roundWind = (state.roundWind + 1) % 4;
    }
  }
  return gameEnded;
}

document.getElementById('agariApply').addEventListener('click', () => {
  if (!agDeltas) return;
  const def = HAN_DEFS[agHanIdx];
  const hanName = def ? (def.needsFu ? `${def.han}翻${agFu}符` : def.name) : '';
  const wLabel = agWinType === 'ron' ? 'ロン' : 'ツモ';
  const label = `和了: ${state.players[agWinner].name}(${state.players[agWinner].wind}) ${wLabel} ${hanName}`;

  if (editingRoundIndex !== null) {
    closeAgariModal();
    const endScores = state.players.map((p, i) => p.score + agDeltas[i]);
    finishRoundEdit(endScores, label, 'agari', {
      winnerIdx: agWinner,
      loserIdx: agWinType === 'ron' ? agDealer : -1,
      winType: agWinType,
    });
    return;
  }

  tableRoundLog.push({
    type: 'agari',
    roundLabel: `${ROUND_WINDS[state.roundWind]}${state.roundNum}局 ${state.honba}本場`,
    winnerIdx: agWinner,
    loserIdx: agWinType === 'ron' ? agDealer : -1,
    winType: agWinType,
    scoresBefore: state.players.map(p => p.score),
    deltas: agDeltas.slice(),
    riichiAtStart: state.players.map(p => p.riichi),
  });
  pushHistory(label);
  for (let i = 0; i < 4; i++) {
    state.players[i].score += agDeltas[i];
    state.players[i].riichi = false;
  }
  state.kyotaku = 0;
  let gameEnded = false;
  if (settingHakoshita && state.players.some(p => p.score < 0)) {
    gameEnded = true;
  } else if (state.players[agWinner].wind === '東') {
    state.honba++;
    if (state.inEnchosen && state.players.some(p => p.score >= settingKijunten)) gameEnded = true;
  } else {
    gameEnded = advanceRoundStateAfterWindChange();
    state.honba = 0;
  }
  document.getElementById('agariModal').style.display = 'none';
  setBackFabVisible(true);
  render();
  if (gameEnded) showGameEnd();
});

document.getElementById('backBtn').addEventListener('click', () => {
  document.getElementById('confScreen').style.display = 'none';
  document.getElementById('selScreen').style.display = 'block';
});

// ── 流局 ──────────────────────────────────────
let ryuuTenpai = [false, false, false, false];
let ryuuDeltas = [0, 0, 0, 0];

function calcRyuuDeltas() {
  const count = ryuuTenpai.filter(Boolean).length;
  const d = [0, 0, 0, 0];
  if (count === 1) {
    for (let i = 0; i < 4; i++) d[i] = ryuuTenpai[i] ? 3000 : -1000;
  } else if (count === 2) {
    for (let i = 0; i < 4; i++) d[i] = ryuuTenpai[i] ? 1500 : -1500;
  } else if (count === 3) {
    for (let i = 0; i < 4; i++) d[i] = ryuuTenpai[i] ? 1000 : -3000;
  }
  return d;
}

function updateRyuuPreview() {
  ryuuDeltas = calcRyuuDeltas();
  const count = ryuuTenpai.filter(Boolean).length;
  const preview = document.getElementById('ryuuPreview');
  let html = '';
  if (count === 0) {
    html = '<div>全員ノーテン — 点数移動なし</div>';
  } else if (count === 4) {
    html = '<div>全員聴牌 — 点数移動なし</div>';
  } else {
    for (let i = 0; i < 4; i++) {
      const d = ryuuDeltas[i];
      const after = state.players[i].score + d;
      const sign = d > 0 ? '+' : '';
      const col = d > 0 ? '#4ade80' : '#f87171';
      html += `<div>${escPersonal(state.players[i].wind)}: ${state.players[i].score.toLocaleString()} → <b>${after.toLocaleString()}</b> <span style="color:${col}">(${sign}${d.toLocaleString()})</span></div>`;
    }
  }
  preview.innerHTML = html;
}

for (let i = 0; i < 4; i++) {
  document.getElementById(`rmc-${i}`).addEventListener('click', () => {
    ryuuTenpai[i] = !ryuuTenpai[i];
    document.getElementById(`rmc-${i}`).classList.toggle('sel', ryuuTenpai[i]);
    updateRyuuPreview();
  });
}

function openRyuuModal() {
  ryuuTenpai = [false, false, false, false];
  ryuuDeltas = [0, 0, 0, 0];
  if (editingRoundIndex !== null) {
    const pLog = tableRoundLog[editingRoundIndex];
    const h = gameHistory[editingRoundIndex];
    if (pLog && Array.isArray(pLog.tenpai)) {
      ryuuTenpai = pLog.tenpai.slice();
    } else if (h?.label?.includes('流局')) {
      ryuuTenpai = state.players.map(p => h.label.includes(p.wind + '聴牌') || h.label.includes('全聴牌'));
    }
  }
  for (let i = 0; i < 4; i++) {
    document.getElementById(`rm-wind-${i}`).textContent = state.players[i].wind;
    document.getElementById(`rm-name-${i}`).textContent = state.players[i].name;
    document.getElementById(`rm-score-${i}`).textContent = state.players[i].score.toLocaleString();
    const isTenpai = (editingRoundIndex !== null) ? !!ryuuTenpai[i] : !!state.players[i].riichi;
    ryuuTenpai[i] = isTenpai;
    document.getElementById(`rmc-${i}`).classList.toggle('sel', isTenpai);
  }
  updateRyuuPreview();
  document.getElementById('ryuuModal').style.display = 'flex';
}

document.getElementById('ryuuBtn').addEventListener('click', openKyokuChoice);
document.getElementById('ryuuCancel').addEventListener('click', () => {
  document.getElementById('ryuuModal').style.display = 'none';
  setBackFabVisible(true);
});

document.getElementById('ryuuApply').addEventListener('click', () => {
  const tenpaiWinds = ryuuTenpai.map((t, i) => t ? state.players[i].wind : null).filter(Boolean);
  const ryuuLabel = tenpaiWinds.length === 0 ? '流局 (全ノーテン)'
    : tenpaiWinds.length === 4 ? '流局 (全聴牌)'
    : `流局: ${tenpaiWinds.join('・')}聴牌`;

  if (editingRoundIndex !== null) {
    document.getElementById('ryuuModal').style.display = 'none';
    const endScores = state.players.map((p, i) => p.score + ryuuDeltas[i]);
    finishRoundEdit(endScores, ryuuLabel, 'ryukyoku', { tenpai: ryuuTenpai.slice() });
    return;
  }

  tableRoundLog.push({
    type: 'ryukyoku',
    roundLabel: `${ROUND_WINDS[state.roundWind]}${state.roundNum}局 ${state.honba}本場`,
    tenpai: ryuuTenpai.slice(),
    scoresBefore: state.players.map(p => p.score),
    deltas: ryuuDeltas.slice(),
    riichiAtStart: state.players.map(p => p.riichi),
  });
  pushHistory(ryuuLabel);
  for (let i = 0; i < 4; i++) {
    state.players[i].score += ryuuDeltas[i];
    state.players[i].riichi = false;
  }
  const eastIdx = state.players.findIndex(p => p.wind === '東');
  const eastTenpai = eastIdx >= 0 && ryuuTenpai[eastIdx];
  state.honba++;
  let gameEnded = false;
  if (settingHakoshita && state.players.some(p => p.score < 0)) {
    gameEnded = true;
  } else if (!eastTenpai) {
    gameEnded = advanceRoundStateAfterWindChange();
  } else if (state.inEnchosen && state.players.some(p => p.score >= settingKijunten)) {
    gameEnded = true;
  }
  document.getElementById('ryuuModal').style.display = 'none';
  setBackFabVisible(true);
  render();
  if (gameEnded) showGameEnd();
});

// ── 履歴 ────────────────────────────────────
function getRoundDeltas(idx) {
  if (tableRoundLog[idx] && Array.isArray(tableRoundLog[idx].deltas) && tableRoundLog[idx].deltas.length === 4) {
    return tableRoundLog[idx].deltas.slice();
  }
  const before = gameHistory[idx]?.snapshot?.players?.map(p => p.score) || [25000, 25000, 25000, 25000];
  const after = (idx < gameHistory.length - 1 && gameHistory[idx + 1]?.snapshot?.players)
    ? gameHistory[idx + 1].snapshot.players.map(p => p.score)
    : state.players.map(p => p.score + (p.riichi ? 1000 : 0));
  return after.map((s, i) => s - before[i]);
}

let activeHistIdx = -1;

function openHistDetailModal(idx) {
  activeHistIdx = idx;
  const h = gameHistory[idx];
  if (!h) return;
  const pLog = tableRoundLog[idx];
  const deltas = getRoundDeltas(idx);
  const beforeScores = (pLog && Array.isArray(pLog.scoresBefore) && pLog.scoresBefore.length === 4)
    ? pLog.scoresBefore.slice()
    : h.snapshot.players.map(p => p.score + (p.riichi ? 1000 : 0));
  const afterScores = beforeScores.map((s, i) => s + deltas[i]);

  document.getElementById('hdmRoundLabel').textContent = h.roundLabel;
  document.getElementById('hdmDesc').textContent = h.label;

  let scoresHtml = '';
  for (let i = 0; i < 4; i++) {
    const p = h.snapshot.players[i];
    const d = deltas[i];
    const dText = d > 0 ? `+${d.toLocaleString()}` : d < 0 ? d.toLocaleString() : '±0';
    const dColor = d > 0 ? '#4ade80' : d < 0 ? '#f87171' : 'rgba(255,255,255,0.4)';
    scoresHtml += `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06)">
        <span style="font-weight:700"><span style="color:#fbbf24;margin-right:5px">${escPersonal(p.wind)}</span>${escPersonal(p.name)}</span>
        <span>
          <span style="color:rgba(255,255,255,0.5)">${beforeScores[i].toLocaleString()}</span>
          <span style="color:rgba(255,255,255,0.3);margin:0 4px">→</span>
          <span style="font-weight:700">${afterScores[i].toLocaleString()}</span>
          <span style="color:${dColor};font-weight:800;margin-left:6px;font-size:11px">(${dText})</span>
        </span>
      </div>`;
  }
  document.getElementById('hdmScores').innerHTML = scoresHtml;
  document.getElementById('histDetailModal').style.display = 'flex';
  setBackFabVisible(false);
}

function isRoundWinner(idx, playerIdx) {
  if (idx < 0 || idx >= gameHistory.length) return false;
  const pLog = tableRoundLog[idx];
  const h = gameHistory[idx];
  if (pLog) {
    if (Array.isArray(pLog.winnerIdxs) && pLog.winnerIdxs.includes(playerIdx)) return true;
    if (pLog.winnerIdx === playerIdx) return true;
    if (pLog.winnerIdx !== undefined && pLog.winnerIdx !== -1 && pLog.winnerIdx !== playerIdx) return false;
  }
  if (h?.label) {
    const p = state.players[playerIdx];
    if (!p) return false;
    const label = h.label;
    if (!label.startsWith('和了:')) return false;
    const winnersPart = label.split('←')[0];
    return winnersPart.includes(`${p.name}(${p.wind})`) || winnersPart.includes(p.name) || winnersPart.includes(`${p.wind}(`) || winnersPart.includes(`(${p.wind})`);
  }
  return false;
}

function parseHanFuFromRound(idx, playerIdx) {
  const h = gameHistory[idx];
  let hanIdx = 2;
  let fu = 30;
  if (!h) return { hanIdx, fu };

  let text = h.label || '';
  if (playerIdx !== undefined && state.players[playerIdx]) {
    const wind = state.players[playerIdx].wind;
    const name = state.players[playerIdx].name;
    const windMatch = text.match(new RegExp(`(?:${wind}|${name})\\(([^)]*(?:翻|符|満|役)[^)]*)\\)`));
    if (windMatch) text = windMatch[1];
  }

  if (text.includes('六倍役満')) hanIdx = 13;
  else if (text.includes('五倍役満')) hanIdx = 12;
  else if (text.includes('四倍役満')) hanIdx = 11;
  else if (text.includes('三倍役満')) hanIdx = 10;
  else if (text.includes('二倍役満')) hanIdx = 9;
  else if (text.includes('役満')) hanIdx = 8;
  else if (text.includes('三倍満')) hanIdx = 7;
  else if (text.includes('倍満')) hanIdx = 6;
  else if (text.includes('跳満')) hanIdx = 5;
  else if (text.includes('満貫')) hanIdx = 4;
  else {
    const m = text.match(/(\d+)翻(?:(\d+)符)?/);
    if (m) {
      const hVal = parseInt(m[1], 10);
      hanIdx = (hVal >= 1 && hVal <= 4) ? hVal - 1 : 2;
      fu = m[2] ? parseInt(m[2], 10) : 30;
    }
  }
  return { hanIdx, fu };
}

function preSelectHanAndFu(hanIdx, fu) {
  agHanIdx = hanIdx;
  const def = HAN_DEFS[hanIdx];
  agFu = (def && def.needsFu) ? fu : -1;

  document.querySelectorAll('#hanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
  document.querySelectorAll('#hanTree .fu-children').forEach(fc => fc.classList.remove('open'));
  document.querySelectorAll('#hanTree .fu-row').forEach(fr => fr.classList.remove('sel'));

  const row = document.querySelector(`#hanTree .han-row[data-idx="${hanIdx}"]`);
  if (row) {
    row.classList.add('sel');
    const fc = row.nextElementSibling;
    if (fc && fc.classList.contains('fu-children')) {
      row.classList.add('open');
      fc.classList.add('open');
      renderFuScores();
      const fRow = fc.querySelector(`.fu-row[data-fu="${fu}"]`);
      if (fRow) fRow.classList.add('sel');
    } else {
      const yakumanParent = row.closest('.fu-children');
      if (yakumanParent) {
        yakumanParent.classList.add('open');
        yakumanParent.previousElementSibling?.classList.add('open');
      }
    }
  }
  renderLimitScores();
}

function startRoundEdit(targetIdx) {
  if (targetIdx < 0 || targetIdx >= gameHistory.length) return;
  const h = gameHistory[targetIdx];
  if (!h) return;
  if (endKyotakuAwarded > 0) rollbackEndKyotaku();
  const pLog = tableRoundLog[targetIdx];
  const oldDeltas = getRoundDeltas(targetIdx);

  preEditLiveState = {
    state: JSON.parse(JSON.stringify(state)),
    tableGameEnded,
    riichiCounts: riichiCounts.slice(),
    diffPlayer,
    endKyotakuAwarded,
    endKyotakuRecipient,
    endKyotakuExcluded,
  };
  editingRoundIndex = targetIdx;

  let startScores = [0, 0, 0, 0];
  if (targetIdx === 0) {
    if (pLog && pLog.scoresBefore) {
      startScores = pLog.scoresBefore.map((s, i) => s + (pLog.riichiAtStart?.[i] ? 1000 : 0));
    } else {
      startScores = h.snapshot.players.map(p => p.score + (p.riichi ? 1000 : 0));
    }
  } else {
    const prevLog = tableRoundLog[targetIdx - 1];
    if (prevLog && prevLog.scoresBefore && prevLog.deltas) {
      startScores = prevLog.scoresBefore.map((s, i) => s + prevLog.deltas[i]);
    } else {
      startScores = h.snapshot.players.map(p => p.score + (p.riichi ? 1000 : 0));
    }
  }

  const oldEndScores = (pLog && pLog.scoresBefore && pLog.deltas)
    ? pLog.scoresBefore.map((s, i) => s + pLog.deltas[i])
    : h.snapshot.players.map((p, i) => p.score + oldDeltas[i]);

  const riichiAtStart = (pLog && Array.isArray(pLog.riichiAtStart))
    ? pLog.riichiAtStart.slice()
    : h.snapshot.players.map(p => !!p.riichi);

  origRoundScores = {
    startScores: startScores.slice(),
    oldEndScores: oldEndScores.slice(),
    riichiAtStart: riichiAtStart.slice(),
  };

  state.roundWind = h.snapshot.roundWind;
  state.roundNum = h.snapshot.roundNum;
  state.honba = h.snapshot.honba;
  state.kyotaku = h.snapshot.kyotaku || 0;
  state.inEnchosen = h.snapshot.inEnchosen ?? false;
  state.players = h.snapshot.players.map((p, i) => ({
    name: p.name,
    wind: p.wind,
    score: startScores[i] - (riichiAtStart[i] ? 1000 : 0),
    riichi: !!riichiAtStart[i],
  }));

  document.getElementById('histDetailModal').style.display = 'none';
  document.getElementById('historyModal').style.display = 'none';
  setBackFabVisible(true);

  const reb = document.getElementById('roundEditBanner');
  if (reb) {
    reb.classList.add('active');
    const curRoundWind = ROUND_WINDS[preEditLiveState.state.roundWind] || '';
    const curRoundNum = preEditLiveState.state.roundNum || 1;
    document.getElementById('rebInfo').textContent =
      `${h.roundLabel} の修正（現在の${curRoundWind}${curRoundNum}局に反映）`;
  }
  render();
}

function cancelRoundEdit() {
  if (editingRoundIndex === null || !preEditLiveState) return;
  const wasEnded = !!preEditLiveState.tableGameEnded;
  state = preEditLiveState.state;
  tableGameEnded = preEditLiveState.tableGameEnded;
  riichiCounts = preEditLiveState.riichiCounts;
  diffPlayer = preEditLiveState.diffPlayer;
  endKyotakuAwarded = preEditLiveState.endKyotakuAwarded || 0;
  endKyotakuRecipient = preEditLiveState.endKyotakuRecipient ?? -1;
  endKyotakuExcluded = preEditLiveState.endKyotakuExcluded || 0;
  editingRoundIndex = null;
  preEditLiveState = null;
  origRoundScores = null;

  document.getElementById('roundEditBanner')?.classList.remove('active');
  closeAgariModal();
  document.querySelectorAll('.ag-overlay').forEach(el => {
    el.style.display = 'none';
    el.classList.remove('centered');
  });
  setBackFabVisible(true);
  render();
  if (wasEnded) showGameEnd();
}

function finishRoundEdit(newEndScores, newLabel, roundType, extra) {
  if (editingRoundIndex === null || !origRoundScores || !preEditLiveState) return;
  const targetIdx = editingRoundIndex;
  const oldEndScores = origRoundScores.oldEndScores;
  const startScores = origRoundScores.startScores;
  const diffs = [0, 1, 2, 3].map(i => newEndScores[i] - oldEndScores[i]);
  const newRoundDeltas = [0, 1, 2, 3].map(i => newEndScores[i] - startScores[i]);
  const newRiichi = state.players.map(p => p.riichi);

  if (!tableRoundLog[targetIdx]) tableRoundLog[targetIdx] = { scoresBefore: startScores.slice() };
  const entry = tableRoundLog[targetIdx];
  entry.scoresBefore = startScores.map((s, i) => s - (newRiichi[i] ? 1000 : 0));
  entry.deltas = newRoundDeltas.slice();
  entry.riichiAtStart = newRiichi.slice();
  entry.type = roundType;
  delete entry.winnerIdx;
  delete entry.winnerIdxs;
  delete entry.loserIdx;
  delete entry.winType;
  delete entry.tenpai;
  delete entry.playerIdx;
  if (roundType === 'agari') {
    if (extra?.winnerIdxs) entry.winnerIdxs = extra.winnerIdxs.slice();
    else if (extra?.winnerIdx !== undefined) entry.winnerIdx = extra.winnerIdx;
    entry.loserIdx = extra?.loserIdx ?? -1;
    entry.winType = extra?.winType || 'ron';
  } else if (roundType === 'ryukyoku') {
    entry.tenpai = (extra?.tenpai || []).slice();
  } else if (roundType === 'chonbo') {
    entry.playerIdx = extra?.playerIdx ?? -1;
  }

  if (gameHistory[targetIdx]) {
    gameHistory[targetIdx].label = newLabel;
    if (gameHistory[targetIdx].snapshot?.players) {
      for (let p = 0; p < 4; p++) {
        gameHistory[targetIdx].snapshot.players[p].score = startScores[p] - (newRiichi[p] ? 1000 : 0);
        gameHistory[targetIdx].snapshot.players[p].riichi = newRiichi[p];
      }
      gameHistory[targetIdx].scores = newEndScores
        .map((s, i) => `${state.players[i].wind}: ${s.toLocaleString()}`)
        .join('　');
    }
  }

  const oldRiichi = origRoundScores.riichiAtStart || [];
  for (let p = 0; p < 4; p++) {
    const wasRiichi = !!oldRiichi[p];
    const isRiichi = !!newRiichi[p];
    if (isRiichi && !wasRiichi) preEditLiveState.riichiCounts[p] = (preEditLiveState.riichiCounts[p] || 0) + 1;
    if (!isRiichi && wasRiichi) preEditLiveState.riichiCounts[p] = Math.max(0, (preEditLiveState.riichiCounts[p] || 0) - 1);
  }

  for (let k = targetIdx + 1; k < gameHistory.length; k++) {
    if (gameHistory[k]?.snapshot?.players) {
      for (let p = 0; p < 4; p++) gameHistory[k].snapshot.players[p].score += diffs[p];
      gameHistory[k].scores = gameHistory[k].snapshot.players
        .map(p => `${p.wind}: ${p.score.toLocaleString()}`)
        .join('　');
    }
    if (tableRoundLog[k]?.scoresBefore) {
      for (let p = 0; p < 4; p++) tableRoundLog[k].scoresBefore[p] += diffs[p];
    }
  }

  for (let p = 0; p < 4; p++) preEditLiveState.state.players[p].score += diffs[p];

  state = preEditLiveState.state;
  tableGameEnded = preEditLiveState.tableGameEnded;
  riichiCounts = preEditLiveState.riichiCounts;
  diffPlayer = preEditLiveState.diffPlayer;

  if (settingHakoshita && state.players.some(p => p.score < 0)) tableGameEnded = true;

  editingRoundIndex = null;
  preEditLiveState = null;
  origRoundScores = null;

  document.getElementById('roundEditBanner')?.classList.remove('active');
  closeAgariModal();
  document.querySelectorAll('.ag-overlay').forEach(el => {
    el.style.display = 'none';
    el.classList.remove('centered');
  });
  setBackFabVisible(true);
  saveGameProgress();
  publishRoomStateNow();
  render();
  if (tableGameEnded) showGameEnd();
}

function openHistoryModal() {
  const list = document.getElementById('historyList');
  if (gameHistory.length === 0) {
    list.innerHTML = '<div class="hist-empty">まだ履歴がありません</div>';
  } else {
    list.innerHTML = [...gameHistory].reverse().map((h, ri) => {
      const idx = gameHistory.length - 1 - ri;
      return `<div class="hist-item" data-idx="${idx}">
        <div class="hist-round">${escPersonal(h.roundLabel)}</div>
        <div class="hist-label">${escPersonal(h.label)}</div>
        <div class="hist-scores">${escPersonal(h.scores)}</div>
      </div>`;
    }).join('');
    list.querySelectorAll('.hist-item').forEach(item => {
      item.addEventListener('click', () => openHistDetailModal(+item.dataset.idx));
    });
  }
  document.getElementById('historyModal').style.display = 'flex';
  setBackFabVisible(false);
}

document.getElementById('historyBtn').addEventListener('click', openHistoryModal);
document.getElementById('historyClose').addEventListener('click', () => {
  document.getElementById('historyModal').style.display = 'none';
  setBackFabVisible(true);
});
document.getElementById('hdmEditBtn').addEventListener('click', () => {
  if (activeHistIdx >= 0) startRoundEdit(activeHistIdx);
});

function rewindToRound(targetIdx, needConfirm = true) {
  if (targetIdx < 0 || !gameHistory[targetIdx]) return false;
  const h = gameHistory[targetIdx];
  const discardedRounds = gameHistory.length - targetIdx;
  if (needConfirm) {
    if (!confirm(`「${h.roundLabel}」のアクション前に巻き戻しますか？\n（この局を含む直近 ${discardedRounds} 局分の結果は破棄されます）`)) return false;
  }

  rollbackEndKyotaku();
  const pLog = tableRoundLog[targetIdx];
  const startScores = [0, 1, 2, 3].map(i => {
    if (targetIdx === 0) {
      return (pLog?.scoresBefore ? pLog.scoresBefore[i] + (pLog.riichiAtStart?.[i] ? 1000 : 0) : h.snapshot.players[i].score + (h.snapshot.players[i].riichi ? 1000 : 0));
    }
    const prev = tableRoundLog[targetIdx - 1];
    if (prev?.scoresBefore && prev?.deltas) return prev.scoresBefore[i] + prev.deltas[i];
    return h.snapshot.players[i].score + (h.snapshot.players[i].riichi ? 1000 : 0);
  });

  const riichiCountInRound = (pLog?.riichiAtStart ? pLog.riichiAtStart.filter(Boolean).length : h.snapshot.players.filter(p => p.riichi).length);
  const carryKyotaku = Math.max(0, (h.snapshot.kyotaku || 0) - riichiCountInRound);

  state.players = h.snapshot.players.map((p, i) => ({
    ...p,
    score: startScores[i],
    riichi: false,
  }));
  state.honba = h.snapshot.honba;
  state.kyotaku = carryKyotaku;
  state.roundWind = h.snapshot.roundWind;
  state.roundNum = h.snapshot.roundNum;
  state.inEnchosen = h.snapshot.inEnchosen ?? false;
  gameHistory = gameHistory.slice(0, targetIdx);
  tableRoundLog = tableRoundLog.slice(0, targetIdx);
  riichiCounts = [0, 0, 0, 0];
  tableRoundLog.forEach(ev => {
    const ras = Array.isArray(ev?.riichiAtStart) ? ev.riichiAtStart : [];
    for (let i = 0; i < 4; i++) {
      if (ras[i]) riichiCounts[i]++;
    }
  });
  tableGameEnded = false;
  endKyotakuAwarded = 0;
  endKyotakuRecipient = -1;
  endKyotakuExcluded = 0;
  updateHistBadge();
  document.getElementById('histDetailModal').style.display = 'none';
  document.getElementById('historyModal').style.display = 'none';
  document.getElementById('gameEndModal').style.display = 'none';
  setBackFabVisible(true);
  saveGameProgress();
  render();
  publishRoomStateNow();
  return true;
}

document.getElementById('hdmRewindBtn').addEventListener('click', () => rewindToRound(activeHistIdx, true));
document.getElementById('hdmCloseBtn').addEventListener('click', () => {
  document.getElementById('histDetailModal').style.display = 'none';
  setBackFabVisible(true);
});
document.getElementById('rebCancelBtn')?.addEventListener('click', cancelRoundEdit);
document.getElementById('agariSelConfirm')?.addEventListener('click', () => tryCalcAgari());

// ── Dice roll ────────────────────────────────
const DIE_PIPS = [
  null,
  ['mc'],
  ['tr', 'bl'],
  ['tr', 'mc', 'bl'],
  ['tl', 'tr', 'bl', 'br'],
  ['tl', 'tr', 'mc', 'bl', 'br'],
  ['tl', 'tr', 'ml', 'mr', 'bl', 'br'],
];
const PIP_XY = {
  tl: [10, 10], tr: [26, 10], ml: [10, 18], mc: [18, 18],
  mr: [26, 18], bl: [10, 26], br: [26, 26],
};
const NS = 'http://www.w3.org/2000/svg';

function renderDie(svgEl, value) {
  svgEl.querySelectorAll('circle').forEach(c => c.remove());
  DIE_PIPS[value].forEach(key => {
    const [cx, cy] = PIP_XY[key];
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', cx);
    c.setAttribute('cy', cy);
    c.setAttribute('r', '3.5');
    c.setAttribute('fill', '#1a1a1a');
    svgEl.appendChild(c);
  });
}

const die0 = document.getElementById('die0');
const die1 = document.getElementById('die1');
renderDie(die0, 1);
renderDie(die1, 1);

const WIND_MOD = { 1: '東', 2: '南', 3: '西', 0: '北' };
function blinkDiceResult(sum) {
  const targetWind = WIND_MOD[sum % 4];
  const idx = state.players.findIndex(p => p.wind === targetWind);
  if (idx < 0) return;
  const card = document.getElementById(`pc${idx}`);
  card.classList.remove('blink');
  void card.offsetWidth;
  card.classList.add('blink');
  setTimeout(() => card.classList.remove('blink'), 1500);
}

let diceRolling = false;
document.querySelector('.tcw-circle').addEventListener('click', () => {
  if (diceRolling) return;
  diceRolling = true;
  [die0, die1].forEach(d => {
    d.classList.remove('rolling');
    void d.offsetWidth;
    d.classList.add('rolling');
  });
  let ticks = 0;
  const iv = setInterval(() => {
    renderDie(die0, Math.ceil(Math.random() * 6));
    renderDie(die1, Math.ceil(Math.random() * 6));
    if (++ticks >= 8) {
      clearInterval(iv);
      const v0 = Math.ceil(Math.random() * 6);
      const v1 = Math.ceil(Math.random() * 6);
      renderDie(die0, v0);
      renderDie(die1, v1);
      [die0, die1].forEach(d => d.classList.remove('rolling'));
      blinkDiceResult(v0 + v1);
      diceRolling = false;
    }
  }, 50);
});

// ── 対局終了 & ウマ/オカ精算・直接記録 ──────
function handleEndKyotaku() {
  if (endKyotakuAwarded > 0 || endKyotakuExcluded > 0) return;
  if (state.kyotaku <= 0) return;

  const pot = state.kyotaku * 1000;
  if (settingKyotakuEnd === 'top') {
    const topScore = Math.max(...state.players.map(p => p.score));
    const topCandidates = [0, 1, 2, 3].filter(i => state.players[i].score === topScore);
    topCandidates.sort((a, b) => ((a - kiichaSlot + 4) % 4) - ((b - kiichaSlot + 4) % 4));
    const topIdx = topCandidates[0];
    state.players[topIdx].score += pot;
    endKyotakuAwarded = pot;
    endKyotakuRecipient = topIdx;
    state.kyotaku = 0;
  } else {
    endKyotakuExcluded = pot;
  }
}

function rollbackEndKyotaku() {
  if (endKyotakuAwarded > 0 && endKyotakuRecipient >= 0) {
    if (state.players[endKyotakuRecipient]) {
      state.players[endKyotakuRecipient].score -= endKyotakuAwarded;
    }
    state.kyotaku += Math.round(endKyotakuAwarded / 1000);
  }
  endKyotakuAwarded = 0;
  endKyotakuRecipient = -1;
  endKyotakuExcluded = 0;
}

function readGameEndSettingsDOM() {
  return {
    init: Number(document.getElementById('ge-init')?.value || 250),
    oka: Number(document.getElementById('ge-oka')?.value || 300),
    uma: String(document.getElementById('ge-uma')?.value || '1030'),
    rate: Number(document.getElementById('ge-rate')?.value || 30),
    decimal: !!document.getElementById('ge-decimal')?.checked,
    tieSplit: !!document.getElementById('ge-tie')?.checked
  };
}

function syncGameEndSettingsDOM(settings) {
  if (document.getElementById('ge-init')) document.getElementById('ge-init').value = settings.init;
  if (document.getElementById('ge-oka')) document.getElementById('ge-oka').value = settings.oka;
  if (document.getElementById('ge-uma')) document.getElementById('ge-uma').value = settings.uma;
  if (document.getElementById('ge-rate')) document.getElementById('ge-rate').value = String(settings.rate);
  if (document.getElementById('ge-decimal')) document.getElementById('ge-decimal').checked = settings.decimal;
  if (document.getElementById('ge-tie')) document.getElementById('ge-tie').checked = settings.tieSplit;
}

function getRankedEndPlayers() {
  return state.players
    .map((p, idx) => ({ ...p, seatIdx: idx }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return ((a.seatIdx - kiichaSlot + 4) % 4) - ((b.seatIdx - kiichaSlot + 4) % 4);
    });
}

function renderGameEndSettlement() {
  const settings = readGameEndSettingsDOM();
  const sorted = getRankedEndPlayers();
  const kyotakuUnits = endKyotakuExcluded > 0 ? Math.round(endKyotakuExcluded / 100) : 0;

  const calc = calculateUmaOka({
    rankedScores: sorted.map(p => Math.round(p.score / 100)),
    init: settings.init,
    oka: settings.oka,
    uma: settings.uma,
    rate: settings.rate,
    decimal: settings.decimal,
    tieSplit: settings.tieSplit,
    kyotakuExcluded: kyotakuUnits
  });

  lastEndSettlement = sorted.map((p, i) => ({
    name: cleanName(p.name, `P${p.seatIdx + 1}`),
    wind: p.wind,
    score: p.score,
    pt: calc.results[i].pt,
    ptStr: calc.results[i].ptStr,
    money: calc.results[i].money,
    rank: i + 1
  }));

  const rowsHtml = lastEndSettlement.map((r, i) => {
    const ptCls = r.pt > 0 ? 'pos' : r.pt < 0 ? 'neg' : '';
    const moneyStr = (r.money > 0 ? '+' : '') + r.money.toLocaleString();
    return `<div class="ge-score-row${i === 0 ? ' is-top' : ''}">
      <div class="ge-rank">${r.rank}位</div>
      <div class="ge-name-col">
        <span class="ge-name">${escHtml(r.name)}</span>
        <span class="ge-raw">${r.score.toLocaleString()}点</span>
      </div>
      <div class="ge-pt ${ptCls}">${fmtPt(r.pt)}pt</div>
      <div class="ge-money">${moneyStr}</div>
    </div>`;
  }).join('');

  let noteHtml = '';
  if (endKyotakuAwarded > 0 && endKyotakuRecipient >= 0) {
    const recip = state.players[endKyotakuRecipient];
    noteHtml = `<div class="ge-kyotaku-note awarded">供託 ${endKyotakuAwarded.toLocaleString()}点を1位（${escHtml(recip.name)}）に加算</div>`;
  } else if (endKyotakuExcluded > 0) {
    noteHtml = `<div class="ge-kyotaku-note excluded">供託 ${endKyotakuExcluded.toLocaleString()}点（精算除外 / ▲${(endKyotakuExcluded / 1000).toFixed(1)}pt）</div>`;
  }

  document.getElementById('gameEndScores').innerHTML = `<div class="ge-scores-list">${rowsHtml}</div>${noteHtml}`;
}

function updateGameEndAuthUI() {
  const user = recordsUI.getCurrentUser();
  const authBox = document.getElementById('ge-auth-box');
  const recordBtn = document.getElementById('gameEndRecord');
  const viewRecordsBtn = document.getElementById('gameEndViewRecords');
  const rewindBtn = document.getElementById('gameEndRewind');
  const statusEl = document.getElementById('ge-record-status');
  if (!authBox || !recordBtn) return;

  if (rewindBtn) {
    rewindBtn.disabled = !!gameRecorded;
    rewindBtn.style.display = gameRecorded ? 'none' : '';
  }
  if (viewRecordsBtn) {
    viewRecordsBtn.style.display = gameRecorded ? '' : 'none';
  }

  if (user) {
    authBox.style.display = 'none';
    recordBtn.style.display = '';
    if (gameRecorded) {
      recordBtn.disabled = true;
      recordBtn.textContent = '記録済み';
      if (statusEl) {
        statusEl.textContent = '戦績に保存しました';
        statusEl.className = 'ge-record-status ok';
      }
    } else {
      recordBtn.disabled = false;
      recordBtn.textContent = '戦績記録';
      if (statusEl) {
        statusEl.textContent = '';
        statusEl.className = 'ge-record-status';
      }
    }
  } else {
    authBox.style.display = 'block';
    recordBtn.style.display = 'none';
    if (statusEl) {
      statusEl.textContent = '';
      statusEl.className = 'ge-record-status';
    }
  }
}

['ge-init', 'ge-oka', 'ge-uma', 'ge-rate', 'ge-decimal', 'ge-tie'].forEach(id => {
  const node = document.getElementById(id);
  if (!node) return;
  ['input', 'change'].forEach(ev => {
    node.addEventListener(ev, () => {
      const settings = readGameEndSettingsDOM();
      saveCalcSettings(settings);
      recordsUI.syncManualSettingsDOM(settings);
      renderGameEndSettlement();
    });
  });
});

document.getElementById('ge-login-btn')?.addEventListener('click', () => {
  recordsUI.signIn().catch(err => {
    console.error('ログインエラー:', err);
    toast('ログインに失敗しました', 'error');
  });
});

function showGameEnd() {
  tableGameEnded = true;
  handleEndKyotaku();
  saveGameProgress();
  syncGameEndSettingsDOM(loadCalcSettings());
  renderGameEndSettlement();
  updateGameEndAuthUI();
  document.getElementById('gameEndModal').style.display = 'flex';
  render();
  publishRoomStateNow();
}

document.getElementById('endBtn').addEventListener('click', () => {
  document.getElementById('endConfirmModal').style.display = 'flex';
  setBackFabVisible(false);
});
document.getElementById('endConfirmCancel').addEventListener('click', () => {
  document.getElementById('endConfirmModal').style.display = 'none';
  setBackFabVisible(true);
});
document.getElementById('endConfirmApply').addEventListener('click', () => {
  document.getElementById('endConfirmModal').style.display = 'none';
  showGameEnd();
});

document.getElementById('gameEndRewind').addEventListener('click', () => {
  if (gameRecorded) return;
  if (gameHistory.length === 0) {
    if (!confirm('対局終了を取り消して対局画面に戻りますか？')) return;
    tableGameEnded = false;
    rollbackEndKyotaku();
    document.getElementById('gameEndModal').style.display = 'none';
    setBackFabVisible(true);
    render();
    publishRoomStateNow();
    return;
  }
  rewindToRound(gameHistory.length - 1, true);
});

document.getElementById('gameEndViewRecords')?.addEventListener('click', () => {
  resetToStartScreen('records');
});

function resetToStartScreen(targetTab = 'kyoku') {
  document.getElementById('gameEndModal').style.display = 'none';
  clearSavedGame();
  state = freshState();
  gameHistory = [];
  tableRoundLog = [];
  riichiCounts = [0, 0, 0, 0];
  gameRecorded = false;
  tableGameEnded = false;
  endKyotakuAwarded = 0;
  endKyotakuRecipient = -1;
  endKyotakuExcluded = 0;
  updateHistBadge();
  playerWinds = ['東', '南', '西', '北'];
  renderStartWindBtns();
  activateStartTab(targetTab);
  document.getElementById('startScreen').style.display = '';
  setBackFabVisible(true);
}

document.getElementById('gameEndNewGame').addEventListener('click', () => {
  if (!gameRecorded && !confirm('【警告】これまでの対局記録やスコアはすべて破棄されます。\n\n本当に対局を終了して新規対局を開始しますか？')) {
    return;
  }
  resetToStartScreen('kyoku');
});

document.getElementById('gameEndRecord').addEventListener('click', async () => {
  if (!recordsUI.getCurrentUser() || !lastEndSettlement || gameRecorded) return;
  const btn = document.getElementById('gameEndRecord');
  const statusEl = document.getElementById('ge-record-status');
  btn.disabled = true;
  btn.textContent = '記録中';
  saveLastPlayers();

  const matchRecord = {
    recordedAt: new Date().toISOString(),
    source: 'table',
    players: lastEndSettlement.map(r => ({
      name: r.name,
      pt: r.pt,
      rank: r.rank
    })),
    tableGame: {
      playerNames: state.players.map(p => p.name),
      roundLog: tableRoundLog,
      riichiCounts: riichiCounts.slice(),
      kyotakuExcluded: endKyotakuExcluded
    }
  };

  try {
    await recordsUI.recordMatchFromTable(matchRecord, state.players.map(p => p.name));
    gameRecorded = true;
    autoSaveDisabled = true;
    clearSavedGame();
    updateGameEndAuthUI();
    toast('戦績に記録しました', 'success');
  } catch (err) {
    console.error('記録エラー:', err);
    btn.disabled = false;
    btn.textContent = '戦績記録';
    if (statusEl) {
      statusEl.textContent = '記録に失敗しました';
      statusEl.className = 'ge-record-status err';
    }
    toast('記録に失敗しました', 'error');
  }
});

// ── 終局選択 ──────────────────────────────────
function openKyokuChoice() {
  document.getElementById('kyokuChoiceModal').style.display = 'flex';
  setBackFabVisible(false);
}
document.getElementById('kcCancel').addEventListener('click', () => {
  document.getElementById('kyokuChoiceModal').style.display = 'none';
  setBackFabVisible(true);
});
document.getElementById('kcRyuu').addEventListener('click', () => {
  document.getElementById('kyokuChoiceModal').style.display = 'none';
  openRyuuModal();
});
document.getElementById('kcAgari').addEventListener('click', () => {
  document.getElementById('kyokuChoiceModal').style.display = 'none';
  openMultiWinModal();
});
document.getElementById('kcChonbo').addEventListener('click', () => {
  document.getElementById('kyokuChoiceModal').style.display = 'none';
  openChonboModal();
});

// ── 多人数和了 (ダブロン等) ──────────────────────
let mwWinners = new Set();
let mwLoser = -1;
let mwSortedWinners = [], mwWinnerStep = 0, mwWinnerData = [];
let mwHanIdx = -1, mwFu = -1;

function calcMwRonScore(winnerIdx, hanIdx, fu) {
  const dealerIdx = (winnerIdx + 1) % 4;
  const calc = calculateAgariDeltas({
    hanIdx,
    fu,
    winType: 'ron',
    winnerIdx,
    dealerIdx,
    players: state.players,
    honba: state.honba,
    kyotaku: 0
  });
  return calc ? calc.deltas[winnerIdx] : 0;
}

function sortMwWinners(winners, loserIdx) {
  const loserWindIdx = WINDS.indexOf(state.players[loserIdx].wind);
  return [...winners].sort((a, b) => {
    const da = (WINDS.indexOf(state.players[a].wind) - loserWindIdx + 4) % 4;
    const db = (WINDS.indexOf(state.players[b].wind) - loserWindIdx + 4) % 4;
    return da - db;
  });
}

function buildMwHanTree() {
  const container = document.getElementById('mwHanTree');
  container.innerHTML = '';
  const fuByHan = [
    [30, 40, 50, 60, 70, 80, 90, 100, 110],
    [25, 30, 40, 50, 60, 70, 80, 90, 100, 110],
    [25, 30, 40, 50, 60],
    [25, 30],
  ];
  for (let hi = 0; hi < 4; hi++) {
    const group = document.createElement('div');
    group.className = 'han-group';
    const row = document.createElement('div');
    row.className = 'han-row';
    row.dataset.idx = hi;
    row.innerHTML = `<span class="arr">▶</span>${hi + 1}翻<span class="han-score"></span>`;
    const fc = document.createElement('div');
    fc.className = 'fu-children';
    fuByHan[hi].forEach(fu => {
      const fr = document.createElement('div');
      fr.className = 'fu-row';
      fr.dataset.fu = fu;
      fr.innerHTML = `<span class="fu-dot"></span>${fu}符<span class="fu-score"></span>`;
      fc.appendChild(fr);
      fr.addEventListener('click', () => {
        fc.querySelectorAll('.fu-row').forEach(f => f.classList.remove('sel'));
        fr.classList.add('sel');
        mwHanIdx = hi;
        mwFu = fu;
        mwRenderFuScores(hi, fc);
        mwTryCalc();
      });
    });
    group.appendChild(row);
    group.appendChild(fc);
    container.appendChild(group);
    row.addEventListener('click', () => {
      const isOpen = row.classList.contains('open');
      document.querySelectorAll('#mwHanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
      document.querySelectorAll('#mwHanTree .fu-children').forEach(f => f.classList.remove('open'));
      document.querySelectorAll('#mwHanTree .fu-row').forEach(f => f.classList.remove('sel'));
      if (!isOpen) {
        row.classList.add('sel', 'open');
        fc.classList.add('open');
        mwHanIdx = hi;
        mwFu = -1;
        mwRenderFuScores(hi, fc);
      } else {
        mwHanIdx = -1;
        mwFu = -1;
      }
      mwTryCalc();
    });
  }
  const addMwLimitRow = (def, idx, parent = container) => {
    const row = document.createElement('div');
    row.className = 'han-row limit-row';
    row.dataset.idx = idx;
    row.innerHTML = `${def.name}<span class="han-score"></span>`;
    parent.appendChild(row);
    row.addEventListener('click', () => {
      const yakumanChildren = row.closest('.fu-children');
      document.querySelectorAll('#mwHanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
      document.querySelectorAll('#mwHanTree .fu-children').forEach(f => {
        if (f !== yakumanChildren) f.classList.remove('open');
      });
      document.querySelectorAll('#mwHanTree .fu-row').forEach(f => f.classList.remove('sel'));
      row.classList.add('sel');
      if (yakumanChildren) {
        yakumanChildren.classList.add('open');
        yakumanChildren.previousElementSibling?.classList.add('open');
      }
      mwHanIdx = idx;
      mwFu = -1;
      mwTryCalc();
    });
  };
  HAN_DEFS.slice(4, 9).forEach((def, i) => addMwLimitRow(def, i + 4));
  const yGroup = document.createElement('div');
  yGroup.className = 'han-group';
  const yHead = document.createElement('div');
  yHead.className = 'han-row yakuman-folder';
  yHead.innerHTML = '<span class="arr">▶</span>二倍以上';
  const yChildren = document.createElement('div');
  yChildren.className = 'fu-children';
  HAN_DEFS.slice(9).forEach((def, i) => addMwLimitRow(def, i + 9, yChildren));
  yGroup.append(yHead, yChildren);
  container.appendChild(yGroup);
  yHead.addEventListener('click', () => {
    const isOpen = yHead.classList.contains('open');
    document.querySelectorAll('#mwHanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
    document.querySelectorAll('#mwHanTree .fu-children').forEach(f => f.classList.remove('open'));
    document.querySelectorAll('#mwHanTree .fu-row').forEach(f => f.classList.remove('sel'));
    if (!isOpen) {
      yHead.classList.add('sel', 'open');
      yChildren.classList.add('open');
    }
    mwHanIdx = -1;
    mwFu = -1;
    mwTryCalc();
  });
  mwRenderLimitScores();
}

function mwRenderFuScores(hi, fc) {
  const winnerIdx = mwSortedWinners[mwWinnerStep];
  if (winnerIdx === undefined) return;
  const isParent = state.players[winnerIdx].wind === '東';
  fc.querySelectorAll('.fu-row').forEach(fr => {
    const fu = +fr.dataset.fu;
    let base = fu * Math.pow(2, hi + 3);
    if (base > 2000) base = 2000;
    const scoreEl = fr.querySelector('.fu-score');
    if (scoreEl) scoreEl.textContent = roundUp100(base * (isParent ? 6 : 4)).toLocaleString() + '点';
  });
}

function mwRenderLimitScores() {
  const winnerIdx = mwSortedWinners[mwWinnerStep];
  if (winnerIdx === undefined) return;
  const isParent = state.players[winnerIdx].wind === '東';
  document.querySelectorAll('#mwHanTree .limit-row').forEach(row => {
    const def = HAN_DEFS[+row.dataset.idx];
    if (!def || !def.base) return;
    const scoreEl = row.querySelector('.han-score');
    if (scoreEl) scoreEl.textContent = roundUp100(def.base * (isParent ? 6 : 4)).toLocaleString() + '点';
  });
}

function mwTryCalc() {
  const result = document.getElementById('mwCalcResult');
  const winnerIdx = mwSortedWinners[mwWinnerStep];
  const def = HAN_DEFS[mwHanIdx];
  if (!def) { result.innerHTML = '<div style="color:rgba(255,255,255,0.4)">飜数を選択してください</div>'; return; }
  if (def.needsFu && mwFu < 0) { result.innerHTML = '<div style="color:rgba(255,255,255,0.4)">符数を選択してください</div>'; return; }
  const score = calcMwRonScore(winnerIdx, mwHanIdx, mwFu);
  mwWinnerData[mwWinnerStep] = { hanIdx: mwHanIdx, fu: mwFu, score };
  const hanName = def.needsFu ? `${def.han}翻${mwFu}符` : def.name;
  const baseScore = score - state.honba * 300;
  let html = `<div class="ag-result-hl">${hanName}　${score.toLocaleString()}点</div>`;
  if (state.honba > 0) html += `<div style="font-size:11px;color:rgba(255,255,255,0.4)">基本 ${baseScore.toLocaleString()} + 本場 ${(state.honba * 300).toLocaleString()}</div>`;
  result.innerHTML = html;
}

function openMwPickerStep() {
  const winnerIdx = mwSortedWinners[mwWinnerStep];
  const p = state.players[winnerIdx];
  const total = mwSortedWinners.length;
  document.getElementById('mwWinnerLabel').innerHTML =
    `<span style="font-size:11px;opacity:0.45;margin-right:6px">${mwWinnerStep + 1} / ${total}</span><span style="color:#fbbf24">${escPersonal(p.wind)}</span>　${escPersonal(p.name)}`;
  mwHanIdx = mwWinnerData[mwWinnerStep].hanIdx;
  mwFu = mwWinnerData[mwWinnerStep].fu;
  if (editingRoundIndex !== null && mwHanIdx < 0 && mwWinnerStep === 0) {
    const parsed = parseHanFuFromRound(editingRoundIndex);
    mwHanIdx = parsed.hanIdx;
    mwFu = parsed.fu;
  }
  document.querySelectorAll('#mwHanTree .han-row').forEach(r => r.classList.remove('sel', 'open'));
  document.querySelectorAll('#mwHanTree .fu-children').forEach(fc => fc.classList.remove('open'));
  document.querySelectorAll('#mwHanTree .fu-row').forEach(fr => fr.classList.remove('sel'));
  if (mwHanIdx >= 0) {
    const row = document.querySelector(`#mwHanTree .han-row[data-idx="${mwHanIdx}"]`);
    if (row) {
      row.classList.add('sel');
      const fc = row.nextElementSibling;
      if (fc && fc.classList.contains('fu-children')) {
        row.classList.add('open');
        fc.classList.add('open');
        mwRenderFuScores(mwHanIdx, fc);
        if (mwFu >= 0) fc.querySelector(`.fu-row[data-fu="${mwFu}"]`)?.classList.add('sel');
      } else {
        const yakumanChildren = row.closest('.fu-children');
        if (yakumanChildren) {
          yakumanChildren.classList.add('open');
          yakumanChildren.previousElementSibling?.classList.add('open');
        }
      }
    }
  }
  mwRenderLimitScores();
  document.getElementById('mwPickerNext').textContent = mwWinnerStep === total - 1 ? '適　用' : '次　へ';
  mwTryCalc();
}

function applyMwAll() {
  const riichiPot = state.kyotaku * 1000;
  let total = 0;
  mwWinnerData.forEach(d => { total += d.score; });
  const histLabels = mwSortedWinners.map((idx, wi) => {
    const d = mwWinnerData[wi];
    const def = HAN_DEFS[d.hanIdx];
    return `${state.players[idx].wind}(${def ? (def.needsFu ? `${def.han}翻${d.fu}符` : def.name) : ''})`;
  });
  const mwDeltas = [0, 0, 0, 0];
  mwSortedWinners.forEach((idx, wi) => { mwDeltas[idx] = mwWinnerData[wi].score + (wi === 0 ? riichiPot : 0); });
  mwDeltas[mwLoser] -= total;

  if (editingRoundIndex !== null) {
    document.getElementById('multiWinModal').style.display = 'none';
    setBackFabVisible(true);
    const endScores = state.players.map((p, i) => p.score + mwDeltas[i]);
    const label = `和了: ${histLabels.join('・')} ← ${state.players[mwLoser].wind}`;
    finishRoundEdit(endScores, label, 'agari', {
      winnerIdxs: mwSortedWinners.slice(),
      loserIdx: mwLoser,
      winType: 'ron',
    });
    return;
  }

  tableRoundLog.push({
    type: 'agari',
    roundLabel: `${ROUND_WINDS[state.roundWind]}${state.roundNum}局 ${state.honba}本場`,
    winnerIdxs: mwSortedWinners.slice(),
    loserIdx: mwLoser,
    winType: 'ron',
    scoresBefore: state.players.map(p => p.score),
    deltas: mwDeltas,
    riichiAtStart: state.players.map(p => p.riichi),
  });
  pushHistory(`和了: ${histLabels.join('・')} ← ${state.players[mwLoser].wind}`);
  mwSortedWinners.forEach((idx, wi) => {
    state.players[idx].score += mwWinnerData[wi].score + (wi === 0 ? riichiPot : 0);
    state.players[idx].riichi = false;
  });
  state.players[mwLoser].score -= total;
  state.players[mwLoser].riichi = false;
  for (let i = 0; i < 4; i++) {
    if (!mwWinners.has(i) && i !== mwLoser) state.players[i].riichi = false;
  }
  state.kyotaku = 0;
  const eastWon = mwSortedWinners.some(i => state.players[i].wind === '東');
  let gameEnded = false;
  if (settingHakoshita && state.players.some(p => p.score < 0)) {
    gameEnded = true;
  } else if (eastWon) {
    state.honba++;
    if (state.inEnchosen && state.players.some(p => p.score >= settingKijunten)) gameEnded = true;
  } else {
    gameEnded = advanceRoundStateAfterWindChange();
    state.honba = 0;
  }
  document.getElementById('multiWinModal').style.display = 'none';
  setBackFabVisible(true);
  render();
  if (gameEnded) showGameEnd();
}

function openMultiWinModal() {
  mwWinners = new Set();
  mwLoser = -1;
  for (let i = 0; i < 4; i++) {
    const pHtml = `<span style="font-size:11px;opacity:0.5;font-weight:600;flex-shrink:0;min-width:14px;text-align:center">${escPersonal(state.players[i].wind)}</span><span style="font-size:14px;font-weight:800">${escPersonal(state.players[i].name)}</span>`;
    document.getElementById(`mww-${i}`).innerHTML = pHtml;
    document.getElementById(`mww-${i}`).classList.remove('sel');
    document.getElementById(`mwl-${i}`).innerHTML = pHtml;
    document.getElementById(`mwl-${i}`).classList.remove('sel');
    document.getElementById(`mwl-${i}`).disabled = false;
    document.getElementById(`mwl-${i}`).style.opacity = '';
  }
  if (editingRoundIndex !== null) {
    const pLog = tableRoundLog[editingRoundIndex];
    if (pLog) {
      if (Array.isArray(pLog.winnerIdxs)) {
        pLog.winnerIdxs.forEach(w => { mwWinners.add(w); document.getElementById(`mww-${w}`)?.classList.add('sel'); });
      } else if (pLog.winnerIdx >= 0) {
        mwWinners.add(pLog.winnerIdx);
        document.getElementById(`mww-${pLog.winnerIdx}`)?.classList.add('sel');
      }
      if (pLog.loserIdx >= 0) {
        mwLoser = pLog.loserIdx;
        document.getElementById(`mwl-${pLog.loserIdx}`)?.classList.add('sel');
      }
    }
  }
  document.getElementById('mwStep1').style.display = 'block';
  document.getElementById('mwStep2').style.display = 'none';
  document.getElementById('multiWinModal').style.display = 'flex';
  setBackFabVisible(false);
}

for (let i = 0; i < 4; i++) {
  document.getElementById(`mww-${i}`).addEventListener('click', () => {
    if (mwWinners.has(i)) {
      mwWinners.delete(i);
      document.getElementById(`mww-${i}`).classList.remove('sel');
    } else {
      mwWinners.add(i);
      document.getElementById(`mww-${i}`).classList.add('sel');
    }
    if (mwWinners.has(mwLoser)) {
      document.getElementById(`mwl-${mwLoser}`).classList.remove('sel');
      mwLoser = -1;
    }
    for (let j = 0; j < 4; j++) {
      const isWinner = mwWinners.has(j);
      document.getElementById(`mwl-${j}`).disabled = isWinner;
      document.getElementById(`mwl-${j}`).style.opacity = isWinner ? '0.28' : '';
    }
  });
  document.getElementById(`mwl-${i}`).addEventListener('click', () => {
    if (mwWinners.has(i)) return;
    mwLoser = (mwLoser === i) ? -1 : i;
    for (let j = 0; j < 4; j++) {
      document.getElementById(`mwl-${j}`).classList.toggle('sel', j === mwLoser);
    }
  });
}

document.getElementById('mwCancel').addEventListener('click', () => {
  document.getElementById('multiWinModal').style.display = 'none';
  setBackFabVisible(true);
});

document.getElementById('mwStep1Next').addEventListener('click', () => {
  if (mwWinners.size === 0) { toast('和了者を選択してください', 'error'); return; }
  if (mwLoser < 0) { toast('放銃者を選択してください', 'error'); return; }
  mwSortedWinners = sortMwWinners(mwWinners, mwLoser);
  mwWinnerStep = 0;
  mwWinnerData = mwSortedWinners.map(() => ({ hanIdx: -1, fu: -1, score: 0 }));
  buildMwHanTree();
  openMwPickerStep();
  document.getElementById('mwStep1').style.display = 'none';
  document.getElementById('mwStep2').style.display = 'block';
});

document.getElementById('mwPickerNext').addEventListener('click', () => {
  const def = HAN_DEFS[mwHanIdx];
  if (!def) { toast('飜数を選択してください', 'error'); return; }
  if (def.needsFu && mwFu < 0) { toast('符数を選択してください', 'error'); return; }
  const winnerIdx = mwSortedWinners[mwWinnerStep];
  mwWinnerData[mwWinnerStep] = { hanIdx: mwHanIdx, fu: mwFu, score: calcMwRonScore(winnerIdx, mwHanIdx, mwFu) };
  if (mwWinnerStep < mwSortedWinners.length - 1) {
    mwWinnerStep++;
    openMwPickerStep();
  } else {
    applyMwAll();
  }
});

document.getElementById('mwPickerBack').addEventListener('click', () => {
  if (mwWinnerStep > 0) {
    mwWinnerStep--;
    openMwPickerStep();
  } else {
    document.getElementById('mwStep2').style.display = 'none';
    document.getElementById('mwStep1').style.display = 'block';
  }
});

// ── チョンボ ──────────────────────────────────
let cbPlayer = -1, cbPenaltyType = '', cbHan = -1, cbFu = -1, cbDeltas = null;

function calcChonboDeltas(playerIdx, base) {
  const deltas = [0, 0, 0, 0];
  const isParent = state.players[playerIdx].wind === '東';
  if (isParent) {
    for (let i = 0; i < 4; i++) {
      if (i === playerIdx) continue;
      const pay = roundUp100(base * 2);
      deltas[playerIdx] -= pay;
      deltas[i] += pay;
    }
  } else {
    for (let i = 0; i < 4; i++) {
      if (i === playerIdx) continue;
      const pay = state.players[i].wind === '東' ? roundUp100(base * 2) : roundUp100(base);
      deltas[playerIdx] -= pay;
      deltas[i] += pay;
    }
  }
  return deltas;
}

function updateCbPreview() {
  const preview = document.getElementById('cbPreview');
  const nextBtn = document.getElementById('cbStep1Next');
  cbDeltas = null;
  nextBtn.disabled = true;
  nextBtn.style.opacity = '0.4';
  if (cbPlayer < 0 || cbPenaltyType === '') {
    preview.innerHTML = '<div style="color:rgba(255,255,255,0.4)">チョンボ者と罰則を選択してください</div>';
    return;
  }
  let base, penaltyName;
  if (cbPenaltyType === 'mangan') {
    base = 2000;
    penaltyName = '満貫払い';
  } else if (cbPenaltyType === 'baiman') {
    base = 4000;
    penaltyName = '倍満払い';
  } else {
    if (cbHan < 0) { preview.innerHTML = '<div style="color:rgba(255,255,255,0.4)">飜数を選択してください</div>'; return; }
    if (cbFu < 0) { preview.innerHTML = '<div style="color:rgba(255,255,255,0.4)">符数を選択してください</div>'; return; }
    base = Math.min(cbFu * Math.pow(2, cbHan + 2), 2000);
    penaltyName = `${cbHan}翻${cbFu}符`;
  }
  cbDeltas = calcChonboDeltas(cbPlayer, base);
  let html = `<div class="ag-result-hl">${penaltyName}</div>`;
  for (let i = 0; i < 4; i++) {
    const d = cbDeltas[i];
    if (d === 0) continue;
    const after = state.players[i].score + d;
    const sign = d > 0 ? '+' : '';
    const col = d > 0 ? '#4ade80' : '#f87171';
    html += `<div>${escPersonal(state.players[i].wind)}: ${state.players[i].score.toLocaleString()} → <b>${after.toLocaleString()}</b> <span style="color:${col}">(${sign}${d.toLocaleString()})</span></div>`;
  }
  preview.innerHTML = html;
  nextBtn.disabled = false;
  nextBtn.style.opacity = '1';
}

function openChonboModal() {
  cbPlayer = -1; cbPenaltyType = ''; cbHan = -1; cbFu = -1; cbDeltas = null;
  for (let i = 0; i < 4; i++) {
    document.getElementById(`cb-p${i}`).innerHTML = `<span style="font-size:11px;opacity:0.5;font-weight:600;flex-shrink:0;min-width:14px;text-align:center">${escPersonal(state.players[i].wind)}</span><span style="font-size:14px;font-weight:800">${escPersonal(state.players[i].name)}</span>`;
    document.getElementById(`cb-p${i}`).classList.remove('sel');
  }
  document.getElementById('cbMangan').classList.remove('sel');
  document.getElementById('cbBaiman').classList.remove('sel');
  document.getElementById('cbOther').classList.remove('sel');
  document.getElementById('cbOtherSel').style.display = 'none';
  document.getElementById('cbFuSec').style.display = 'none';
  document.getElementById('cbPreview').innerHTML = '<div style="color:rgba(255,255,255,0.4)">チョンボ者と罰則を選択してください</div>';
  const nextBtn = document.getElementById('cbStep1Next');
  nextBtn.disabled = true;
  nextBtn.style.opacity = '0.4';
  document.getElementById('cbStep1').style.display = 'block';
  document.getElementById('cbStep2').style.display = 'none';
  document.getElementById('chonboModal').style.display = 'flex';
  setBackFabVisible(false);
}

for (let i = 0; i < 4; i++) {
  document.getElementById(`cb-p${i}`).addEventListener('click', () => {
    cbPlayer = i;
    for (let j = 0; j < 4; j++) document.getElementById(`cb-p${j}`).classList.toggle('sel', j === i);
    updateCbPreview();
  });
}

document.getElementById('cbMangan').addEventListener('click', () => {
  cbPenaltyType = 'mangan'; cbHan = -1; cbFu = -1;
  document.getElementById('cbMangan').classList.add('sel');
  document.getElementById('cbBaiman').classList.remove('sel');
  document.getElementById('cbOther').classList.remove('sel');
  document.getElementById('cbOtherSel').style.display = 'none';
  updateCbPreview();
});
document.getElementById('cbBaiman').addEventListener('click', () => {
  cbPenaltyType = 'baiman'; cbHan = -1; cbFu = -1;
  document.getElementById('cbBaiman').classList.add('sel');
  document.getElementById('cbMangan').classList.remove('sel');
  document.getElementById('cbOther').classList.remove('sel');
  document.getElementById('cbOtherSel').style.display = 'none';
  updateCbPreview();
});
document.getElementById('cbOther').addEventListener('click', () => {
  cbPenaltyType = 'other'; cbHan = -1; cbFu = -1;
  document.getElementById('cbOther').classList.add('sel');
  document.getElementById('cbMangan').classList.remove('sel');
  document.getElementById('cbBaiman').classList.remove('sel');
  document.getElementById('cbOtherSel').style.display = 'block';
  document.querySelectorAll('#cbHanRow [data-han]').forEach(b => b.classList.remove('sel'));
  document.getElementById('cbFuSec').style.display = 'none';
  updateCbPreview();
});

document.querySelectorAll('#cbHanRow [data-han]').forEach(btn => {
  btn.addEventListener('click', () => {
    cbHan = +btn.dataset.han; cbFu = -1;
    document.querySelectorAll('#cbHanRow [data-han]').forEach(b => b.classList.remove('sel'));
    btn.classList.add('sel');
    const fuOptions = { 1: [30, 40, 50, 60, 70, 80, 90, 100, 110], 2: [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110], 3: [20, 25, 30, 40, 50, 60], 4: [20, 25, 30] }[cbHan] || [];
    const fuRow = document.getElementById('cbFuRow');
    fuRow.innerHTML = '';
    fuOptions.forEach(fu => {
      const b = document.createElement('button');
      b.className = 'wtype';
      b.dataset.fu = fu;
      b.textContent = fu + '符';
      b.style.cssText = 'flex:0 0 auto;padding:7px 10px;font-size:12px';
      b.addEventListener('click', () => {
        cbFu = fu;
        fuRow.querySelectorAll('[data-fu]').forEach(fb => fb.classList.remove('sel'));
        b.classList.add('sel');
        updateCbPreview();
      });
      fuRow.appendChild(b);
    });
    document.getElementById('cbFuSec').style.display = 'block';
    updateCbPreview();
  });
});

document.getElementById('cbCancel').addEventListener('click', () => {
  document.getElementById('chonboModal').style.display = 'none';
  setBackFabVisible(true);
});
document.getElementById('cbStep1Next').addEventListener('click', () => {
  if (!cbDeltas) return;
  document.getElementById('cbFinalPreview').innerHTML = document.getElementById('cbPreview').innerHTML;
  document.getElementById('cbStep1').style.display = 'none';
  document.getElementById('cbStep2').style.display = 'block';
});
document.getElementById('cbBack').addEventListener('click', () => {
  document.getElementById('cbStep2').style.display = 'none';
  document.getElementById('cbStep1').style.display = 'block';
});

function applyChonbo(kyokuAction) {
  if (!cbDeltas) return;
  const penaltyName = cbPenaltyType === 'mangan' ? '満貫払い' : cbPenaltyType === 'baiman' ? '倍満払い' : `${cbHan}翻${cbFu}符`;
  const label = `チョンボ: ${state.players[cbPlayer].wind}(${state.players[cbPlayer].name}) ${penaltyName}`;
  if (editingRoundIndex !== null) {
    document.getElementById('chonboModal').style.display = 'none';
    setBackFabVisible(true);
    const endScores = state.players.map((p, i) => p.score + cbDeltas[i]);
    finishRoundEdit(endScores, label, 'chonbo', { playerIdx: cbPlayer });
    return;
  }
  tableRoundLog.push({
    type: 'chonbo',
    roundLabel: `${ROUND_WINDS[state.roundWind]}${state.roundNum}局 ${state.honba}本場`,
    playerIdx: cbPlayer,
    scoresBefore: state.players.map(p => p.score),
    deltas: cbDeltas.slice(),
    riichiAtStart: state.players.map(p => p.riichi),
  });
  pushHistory(label);
  for (let i = 0; i < 4; i++) {
    state.players[i].score += cbDeltas[i];
    state.players[i].riichi = false;
  }
  let gameEnded = false;
  if (settingHakoshita && state.players.some(p => p.score < 0)) {
    gameEnded = true;
  } else if (kyokuAction === 'ryuu') {
    state.honba++;
    gameEnded = advanceRoundStateAfterWindChange();
  } else if (kyokuAction === 'yariyari') {
    state.honba++;
  }
  document.getElementById('chonboModal').style.display = 'none';
  setBackFabVisible(true);
  render();
  if (gameEnded) showGameEnd();
}

document.getElementById('cbKyokuContinue').addEventListener('click', () => applyChonbo('continue'));
document.getElementById('cbKyokuRyuu').addEventListener('click', () => applyChonbo('ryuu'));
document.getElementById('cbKyokuYariyari').addEventListener('click', () => applyChonbo('yariyari'));

// ── プレイヤー名補完 & 引き継ぎ ───────────────
function getStartNames(excludeIdx) {
  try {
    const names = recordsUI.getPlayerHistory().length
      ? recordsUI.getPlayerHistory()
      : JSON.parse(localStorage.getItem('mahjong_playerHistory') || '[]');
    const taken = new Set([0, 1, 2, 3]
      .filter(j => j !== excludeIdx)
      .map(j => document.getElementById(`sn${j}`)?.value.trim())
      .filter(Boolean));
    return names.filter(n => !taken.has(n));
  } catch {
    return [];
  }
}

for (let i = 0; i < 4; i++) {
  const inp = document.getElementById(`sn${i}`);
  if (inp && typeof window.makeAutocomplete === 'function') {
    window.makeAutocomplete(inp, () => getStartNames(i));
  }
}

function saveLastPlayers() {
  try {
    const names = [0, 1, 2, 3].map(i => {
      const node = document.getElementById(`sn${i}`);
      return node ? node.value.trim() : '';
    });
    localStorage.setItem(LAST_PLAYERS_KEY, JSON.stringify(names));
  } catch {}
}

function restoreLastPlayers() {
  try {
    const savedRaw = localStorage.getItem(LAST_PLAYERS_KEY);
    if (savedRaw) {
      const savedNames = JSON.parse(savedRaw);
      if (Array.isArray(savedNames)) {
        savedNames.forEach((name, i) => {
          const inp = document.getElementById(`sn${i}`);
          if (inp && name) inp.value = name;
        });
      }
    }
  } catch {}

  try {
    const p1Inp = document.getElementById('sn0');
    if (p1Inp && !p1Inp.value) {
      const historyRaw = localStorage.getItem('mahjong_playerHistory');
      if (historyRaw) {
        const history = JSON.parse(historyRaw);
        if (Array.isArray(history) && history.length > 0) p1Inp.value = history[0];
      }
    }
  } catch {}
}

for (let i = 0; i < 4; i++) {
  const inp = document.getElementById(`sn${i}`);
  if (inp) {
    inp.addEventListener('input', saveLastPlayers);
    inp.addEventListener('change', saveLastPlayers);
  }
}

document.getElementById('resetNamesBtn')?.addEventListener('click', () => {
  for (let i = 1; i < 4; i++) {
    const inp = document.getElementById(`sn${i}`);
    if (inp) inp.value = '';
  }
  saveLastPlayers();
});

// ── 点数修正 ──────────────────────────────────
let seRoundWind = 0, seRoundNum = 0;

function getScoreEditTargetUnits() {
  return 1000 - (Number(state.kyotaku) || 0) * 10;
}

function openScoreEditModal() {
  const container = document.getElementById('seRows');
  container.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const p = state.players[i];
    const row = document.createElement('div');
    row.className = 'se-row';
    row.innerHTML = `
      <div class="se-wind${p.wind === '東' ? ' east' : ''}">${escPersonal(p.wind)}</div>
      <div class="se-name">${escPersonal(p.name)}</div>
      <div class="se-inp-wrap">
        <input class="se-inp" id="sei${i}" type="number" inputmode="numeric"
          value="${Math.round(p.score / 100)}" step="1">
        <span class="se-suffix">00</span>
      </div>
      <button class="se-auto-btn" id="se-auto-${i}" type="button">＝</button>`;
    container.appendChild(row);
  }
  for (let i = 0; i < 4; i++) {
    document.getElementById(`sei${i}`).addEventListener('input', updateSeSum);
    document.getElementById(`se-auto-${i}`).addEventListener('click', () => {
      let others = 0;
      for (let j = 0; j < 4; j++) {
        if (j !== i) others += parseInt(document.getElementById(`sei${j}`).value, 10) || 0;
      }
      document.getElementById(`sei${i}`).value = getScoreEditTargetUnits() - others;
      updateSeSum();
    });
  }

  seRoundWind = state.roundWind;
  seRoundNum = state.roundNum - 1;
  for (let i = 0; i < 4; i++) {
    document.getElementById(`seRW-${i}`).classList.toggle('sel', i === seRoundWind);
    document.getElementById(`seRN-${i}`).classList.toggle('sel', i === seRoundNum);
  }
  document.getElementById('seHonba').value = state.honba;

  updateSeSum();
  document.getElementById('scoreEditModal').style.display = 'flex';
  setBackFabVisible(false);
}

for (let i = 0; i < 4; i++) {
  document.getElementById(`seRW-${i}`).addEventListener('click', () => {
    seRoundWind = i;
    for (let j = 0; j < 4; j++) document.getElementById(`seRW-${j}`).classList.toggle('sel', j === i);
  });
  document.getElementById(`seRN-${i}`).addEventListener('click', () => {
    seRoundNum = i;
    for (let j = 0; j < 4; j++) document.getElementById(`seRN-${j}`).classList.toggle('sel', j === i);
  });
}

function updateSeSum() {
  const targetUnits = getScoreEditTargetUnits();
  let total = 0;
  for (let i = 0; i < 4; i++) total += parseInt(document.getElementById(`sei${i}`).value, 10) || 0;
  const pts = total * 100;
  const targetPts = targetUnits * 100;
  const kyotakuPts = (Number(state.kyotaku) || 0) * 1000;
  const sumEl = document.getElementById('seSumVal');
  sumEl.textContent = kyotakuPts > 0
    ? `${pts.toLocaleString()} / ${targetPts.toLocaleString()}（供託${kyotakuPts.toLocaleString()}）`
    : pts.toLocaleString();
  const ok = total === targetUnits;
  sumEl.classList.toggle('ok', ok);
  sumEl.classList.toggle('ng', !ok);
  const applyBtn = document.getElementById('seApply');
  applyBtn.disabled = !ok;
  applyBtn.style.opacity = ok ? '1' : '0.4';
}

document.getElementById('scoreEditBtn').addEventListener('click', openScoreEditModal);
document.getElementById('seCancel').addEventListener('click', () => {
  document.getElementById('scoreEditModal').style.display = 'none';
  setBackFabVisible(true);
});

document.getElementById('seApply').addEventListener('click', () => {
  const targetUnits = getScoreEditTargetUnits();
  let total = 0;
  for (let i = 0; i < 4; i++) total += parseInt(document.getElementById(`sei${i}`).value, 10) || 0;
  if (total !== targetUnits) return;
  const beforeScores = state.players.map(p => p.score);
  const newScores = [];
  for (let i = 0; i < 4; i++) newScores[i] = (parseInt(document.getElementById(`sei${i}`).value, 10) || 0) * 100;
  if (editingRoundIndex !== null) {
    document.getElementById('scoreEditModal').style.display = 'none';
    setBackFabVisible(true);
    finishRoundEdit(newScores, '点数修正', 'scoreEdit', {});
    return;
  }
  tableRoundLog.push({
    type: 'scoreEdit',
    roundLabel: `${ROUND_WINDS[state.roundWind]}${state.roundNum}局 ${state.honba}本場`,
    scoresBefore: beforeScores,
    deltas: newScores.map((s, i) => s - beforeScores[i]),
    riichiAtStart: state.players.map(p => p.riichi),
  });
  pushHistory('点数修正');
  for (let i = 0; i < 4; i++) state.players[i].score = newScores[i];
  state.roundWind = seRoundWind;
  state.roundNum = seRoundNum + 1;
  state.honba = Math.max(0, parseInt(document.getElementById('seHonba').value, 10) || 0);
  const eastIdx = (kiichaSlot + (state.roundNum - 1)) % 4;
  for (let i = 0; i < 4; i++) state.players[i].wind = WINDS[(i - eastIdx + 4) % 4];
  document.getElementById('scoreEditModal').style.display = 'none';
  setBackFabVisible(true);
  render();
  publishRoomStateNow();
});

document.getElementById('deviceShareBtn').addEventListener('click', openShareModal);
document.getElementById('deviceShareClose').addEventListener('click', () => {
  document.getElementById('deviceShareModal').style.display = 'none';
  setBackFabVisible(true);
});
document.getElementById('deviceShareRefresh').addEventListener('click', refreshShareModal);
document.getElementById('deviceShareCopy').addEventListener('click', async () => {
  const url = document.getElementById('deviceShareUrl').textContent;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    updateShareStatus('URLをコピーしました');
  } catch {
    updateShareStatus('URLを選択してコピーしてください');
  }
});

personalCtrl.startPersonalSubscription();
restoreLastPlayers();
