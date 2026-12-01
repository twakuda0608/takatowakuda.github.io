import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot, query, orderBy,
  serverTimestamp, Timestamp, doc, setDoc, getDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBC0X3taGcEclIO8g7Lg7odIdTwaA6gnGY",
  authDomain: "wakuda-tools.firebaseapp.com",
  projectId: "wakuda-tools",
  storageBucket: "wakuda-tools.firebasestorage.app",
  messagingSenderId: "812175144918",
  appId: "1:812175144918:web:e93ea5bec2fcad8810d677"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const ENTRY_KEY = "buzzer_entry_v1";
const PLAYER_KEY = "buzzer_player_id_v1";
const WAKE_LOCK_KEY = "buzzer_wake_lock_enabled_v1";
const EVENT_TTL_MS = 6 * 60 * 60 * 1000;
const BUZZER_SOUND_SRC = "quiz-button.mp3";

const entryView = document.getElementById("entry-view");
const roomView = document.getElementById("room-view");
const roomInput = document.getElementById("room-input");
const nameInput = document.getElementById("name-input");
const randomBtn = document.getElementById("random-btn");
const hostTab = document.getElementById("host-tab");
const playerTab = document.getElementById("player-tab");
const newRoomTab = document.getElementById("new-room-tab");
const continueRoomTab = document.getElementById("continue-room-tab");
const joinBtn = document.getElementById("join-btn");
const roomCodeLabel = document.getElementById("room-code-label");
const toolbarPlayerCount = document.getElementById("toolbar-player-count");
const roleLabel = document.getElementById("role-label");
const roundLabel = document.getElementById("round-label");
const winnerCard = document.getElementById("winner-card");
const winnerName = document.getElementById("winner-name");
const winnerTime = document.getElementById("winner-time");
const hostActions = document.getElementById("host-actions");
const resetBtn = document.getElementById("reset-btn");
const gameToggleBtn = document.getElementById("game-toggle-btn");
const scoreResetBtn = document.getElementById("score-reset-btn");
const winnerJudgeActions = document.getElementById("winner-judge-actions");
const judgeCorrectBtn = document.getElementById("judge-correct-btn");
const judgeWrongBtn = document.getElementById("judge-wrong-btn");
const winnerJudgeBadge = document.getElementById("winner-judge-badge");
const gameModeBadge = document.getElementById("game-mode-badge");
const playerPanel = document.getElementById("player-panel");
const buzzBtn = document.getElementById("buzz-btn");
const wakeLockControl = document.getElementById("wake-lock-control");
const wakeLockToggle = document.getElementById("wake-lock-toggle");
const wakeLockState = document.getElementById("wake-lock-state");
const playersList = document.getElementById("players-list");
const emptyPlayers = document.getElementById("empty-players");
const kickedList = document.getElementById("kicked-list");
const emptyKicked = document.getElementById("empty-kicked");
const kickedCount = document.getElementById("kicked-count");
const rankingList = document.getElementById("ranking-list");
const emptyRanking = document.getElementById("empty-ranking");
const playerCount = document.getElementById("player-count");
const qrBtn = document.getElementById("qr-btn");
const copyBtn = document.getElementById("copy-btn");
const leaveBtn = document.getElementById("leave-btn");
const qrModal = document.getElementById("qr-modal");
const qrBackdrop = document.getElementById("qr-backdrop");
const qrCloseBtn = document.getElementById("qr-close-btn");
const qrContainer = document.getElementById("qr-container");
const qrUrl = document.getElementById("qr-url");
const qrRoomCode = document.getElementById("qr-room-code");

let role = "host";
let roomMode = "new";
let roomCode = "";
let playerName = "";
let playerId = getPlayerId();
let unsubscribeEvents = null;
let unsubscribeState = null;
let events = [];
let roomState = makeDefaultState();
let currentRound = 1;
let currentSessionId = "";
let currentWinnerId = null;
let lastWinnerId = null;
let lastHandledJudgeId = null;
let currentKicked = false;
let wakeLock = null;
let wakeLockEnabled = readWakeLockPreference();
let wakeLockWasReleased = false;

restoreEntry();
updateWakeLockUi();

randomBtn.addEventListener("click", () => {
  roomInput.value = makeRoomCode();
  roomInput.select();
});

hostTab.addEventListener("click", () => setRole("host"));
playerTab.addEventListener("click", () => setRole("player"));
newRoomTab.addEventListener("click", () => setRoomMode("new"));
continueRoomTab.addEventListener("click", () => setRoomMode("continue"));
joinBtn.addEventListener("click", enterRoom);
roomInput.addEventListener("keydown", e => {
  if (e.key === "Enter") enterRoom();
});
nameInput.addEventListener("keydown", e => {
  if (e.key === "Enter") enterRoom();
});

resetBtn.addEventListener("click", resetRound);
gameToggleBtn?.addEventListener("click", toggleGameMode);
scoreResetBtn?.addEventListener("click", resetScores);
judgeCorrectBtn?.addEventListener("click", () => judgeCurrentWinner("correct"));
judgeWrongBtn?.addEventListener("click", () => judgeCurrentWinner("wrong"));
winnerJudgeBadge?.addEventListener("click", () => clearWinnerJudgment());
buzzBtn.addEventListener("click", buzz);
copyBtn.addEventListener("click", copyRoomUrl);
qrBtn.addEventListener("click", showQr);
leaveBtn.addEventListener("click", leaveRoom);
qrBackdrop.addEventListener("click", hideQr);
qrCloseBtn.addEventListener("click", hideQr);
wakeLockToggle.addEventListener("click", toggleWakeLock);
document.addEventListener("keydown", handleShortcut);
document.addEventListener("visibilitychange", handleVisibilityChange);

function restoreEntry() {
  const saved = readJson(ENTRY_KEY) || {};
  const hashCode = normalizeCode(location.hash.slice(1));
  roomInput.value = hashCode || saved.roomCode || makeRoomCode();
  nameInput.value = saved.name || "";
  setRoomMode(saved.roomMode || "new");
  setRole(hashCode ? "player" : (saved.role || "host"));
}

function setRole(nextRole) {
  role = nextRole === "player" ? "player" : "host";
  hostTab.classList.toggle("active", role === "host");
  playerTab.classList.toggle("active", role === "player");
  entryView.classList.toggle("host-selected", role === "host");
}

function setRoomMode(nextMode) {
  roomMode = nextMode === "continue" ? "continue" : "new";
  newRoomTab.classList.toggle("active", roomMode === "new");
  continueRoomTab.classList.toggle("active", roomMode === "continue");
}

function handleShortcut(e) {
  const tagName = e.target?.tagName?.toLowerCase();
  const isTyping = tagName === "input" || tagName === "textarea" || tagName === "select";
  if (isTyping || role !== "host" || !roomCode || e.code !== "Space" || e.repeat) return;
  e.preventDefault();
  if (!resetBtn.disabled) resetRound();
}

async function enterRoom() {
  const nextCode = normalizeCode(roomInput.value);
  const nextName = nameInput.value.trim() || "名無し";
  if (nextCode.length < 6) {
    roomInput.setCustomValidity("ルームコードは6文字以上で入力してください");
    roomInput.reportValidity();
    roomInput.focus();
    return;
  }
  roomInput.setCustomValidity("");

  roomCode = nextCode;
  playerName = nextName;
  saveEntry();
  try {
    await prepareRoomState();
  } catch (error) {
    buzzBtn.textContent = "通信エラー";
    console.error(error);
    return;
  }
  roomCodeLabel.textContent = roomCode;
  roleLabel.textContent = role === "host" ? "親機" : "子機";
  hostActions.classList.toggle("hidden", role !== "host");
  playerPanel.classList.toggle("hidden", role !== "player");
  wakeLockControl.classList.toggle("hidden", role !== "player");
  document.body.classList.toggle("player-room", role === "player");
  document.body.classList.toggle("host-room", role === "host");
  entryView.classList.add("hidden");
  roomView.classList.remove("hidden");
  history.replaceState(null, "", `#${roomCode}`);
  updateWakeLockUi();
  if (role === "player" && wakeLockEnabled) requestWakeLock();

  startListening();
  try {
    if (role === "player" && !isPlayerKicked(playerId)) {
      await sendEvent("join", { text: `[早押し] ${playerName} 参加` });
    }
  } catch (error) {
    buzzBtn.textContent = "通信エラー";
    console.error(error);
  }
}

function leaveRoom() {
  releaseWakeLock();
  stopListening();
  roomCode = "";
  events = [];
  roomState = makeDefaultState();
  currentRound = 1;
  currentSessionId = "";
  currentWinnerId = null;
  lastWinnerId = null;
  lastHandledJudgeId = null;
  hideQr();
  document.body.classList.remove("player-room", "host-room");
  wakeLockControl.classList.add("hidden");
  roomView.classList.add("hidden");
  entryView.classList.remove("hidden");
  history.replaceState(null, "", location.pathname);
}

async function toggleWakeLock() {
  if (!("wakeLock" in navigator)) return;
  if (wakeLockEnabled && wakeLockWasReleased && (!wakeLock || wakeLock.released)) {
    await requestWakeLock();
    return;
  }
  wakeLockEnabled = !wakeLockEnabled;
  wakeLockWasReleased = false;
  saveWakeLockPreference();

  if (wakeLockEnabled) {
    await requestWakeLock();
  } else {
    await releaseWakeLock();
  }
  updateWakeLockUi();
}

async function requestWakeLock() {
  if (!("wakeLock" in navigator) || !wakeLockEnabled || role !== "player" || !roomCode) {
    updateWakeLockUi();
    return false;
  }
  if (document.visibilityState !== "visible") {
    updateWakeLockUi();
    return false;
  }
  if (wakeLock && !wakeLock.released) {
    updateWakeLockUi();
    return true;
  }

  try {
    const sentinel = await navigator.wakeLock.request("screen");
    wakeLock = sentinel;
    wakeLockWasReleased = false;
    sentinel.addEventListener("release", () => {
      if (wakeLock === sentinel) wakeLock = null;
      wakeLockWasReleased = true;
      updateWakeLockUi();
    });
    updateWakeLockUi();
    return true;
  } catch (error) {
    wakeLock = null;
    wakeLockWasReleased = true;
    console.warn("画面点灯保持を開始できませんでした", error);
    updateWakeLockUi();
    return false;
  }
}

async function releaseWakeLock() {
  const sentinel = wakeLock;
  wakeLock = null;
  if (sentinel && !sentinel.released) {
    try {
      await sentinel.release();
    } catch (_) {}
  }
  updateWakeLockUi();
}

async function handleVisibilityChange() {
  if (document.visibilityState === "visible" && role === "player" && roomCode && wakeLockEnabled) {
    await requestWakeLock();
  } else {
    updateWakeLockUi();
  }
}

function updateWakeLockUi() {
  const supported = "wakeLock" in navigator;
  let state = "waiting";
  let label = "準備中";

  if (!supported) {
    state = "unsupported";
    label = "非対応";
  } else if (!wakeLockEnabled) {
    state = "off";
    label = "オフ";
  } else if (wakeLock && !wakeLock.released) {
    state = "active";
    label = "オン";
  } else if (document.visibilityState !== "visible") {
    label = "待機中";
  } else if (wakeLockWasReleased) {
    state = "released";
    label = "解除";
  }

  wakeLockToggle.dataset.state = state;
  wakeLockToggle.disabled = !supported;
  wakeLockToggle.setAttribute("aria-pressed", String(wakeLockEnabled && supported));
  wakeLockState.textContent = label;
}

function readWakeLockPreference() {
  try {
    return localStorage.getItem(WAKE_LOCK_KEY) !== "false";
  } catch (_) {
    return true;
  }
}

function saveWakeLockPreference() {
  try {
    localStorage.setItem(WAKE_LOCK_KEY, String(wakeLockEnabled));
  } catch (_) {}
}

function startListening() {
  stopListening();
  unsubscribeState = onSnapshot(roomStateRef(), snapshot => {
    if (snapshot.exists()) {
      roomState = normalizeState(snapshot.data());
      currentSessionId = roomState.sessionId;
      applyRound(roomState.currentRound);
      render();
    }
  }, error => {
    buzzBtn.textContent = "通信エラー";
    console.error(error);
  });

  const q = query(collection(db, "rooms", roomCode, "clips"), orderBy("createdAt", "asc"));
  unsubscribeEvents = onSnapshot(q, snapshot => {
    events = snapshot.docs
      .map(docSnap => ({ id: docSnap.id, ...docSnap.data() }))
      .filter(item => item.type === "buzzer")
      .map(item => ({
        ...item,
        sessionId: item.sessionId || "",
        createdMs: item.createdAt?.toMillis?.() || item.clientMs || 0
      }));
    const judgeEvents = events.filter(item => item.action === "judge");
    const latestJudge = judgeEvents[judgeEvents.length - 1];
    if (latestJudge && latestJudge.id !== lastHandledJudgeId && (Date.now() - latestJudge.createdMs < 8000)) {
      lastHandledJudgeId = latestJudge.id;
      if (role === "player") {
        if (latestJudge.result === "correct") playCorrectSound();
        else if (latestJudge.result === "wrong") playWrongSound();
      }
    }
    render();
  }, error => {
    buzzBtn.textContent = "通信エラー";
    console.error(error);
  });
}

function stopListening() {
  if (unsubscribeEvents) {
    unsubscribeEvents();
    unsubscribeEvents = null;
  }
  if (unsubscribeState) {
    unsubscribeState();
    unsubscribeState = null;
  }
}

async function prepareRoomState() {
  const snapshot = await getDoc(roomStateRef());
  const existing = snapshot.exists() ? normalizeState(snapshot.data()) : null;

  if (role === "host" && roomMode === "new") {
    roomState = makeDefaultState(makeSessionId());
    await setDoc(roomStateRef(), {
      ...roomState,
      hostId: playerId,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } else if (existing) {
    roomState = existing;
    if (!snapshot.data().sessionId) {
      await setDoc(roomStateRef(), {
        sessionId: roomState.sessionId,
        currentRound: roomState.currentRound,
        kicked: roomState.kicked,
        updatedAt: serverTimestamp()
      }, { merge: true });
    }
  } else {
    roomState = makeDefaultState(makeSessionId());
    await setDoc(roomStateRef(), {
      ...roomState,
      updatedAt: serverTimestamp()
    }, { merge: true });
  }

  currentSessionId = roomState.sessionId;
  applyRound(roomState.currentRound);
}

async function resetRound() {
  if (role !== "host" || !roomCode) return;
  const nextRound = currentRound + 1;
  const nextKicked = compactKickedForNewRound(roomState.kicked);
  resetBtn.disabled = true;
  applyRound(nextRound);
  renderWinner(null);
  renderRanking([]);
  renderPlayerState([]);
  try {
    roomState = normalizeState({
      ...roomState,
      currentRound: nextRound,
      sessionId: currentSessionId || roomState.sessionId || makeSessionId(),
      kicked: nextKicked,
      roundJudgments: {}
    });
    currentSessionId = roomState.sessionId;
    await setDoc(roomStateRef(), {
      currentRound: nextRound,
      sessionId: roomState.sessionId,
      kicked: nextKicked,
      roundJudgments: {},
      updatedAt: serverTimestamp(),
      resetBy: playerId
    }, { merge: true });
    await sendEvent("reset", {
      round: nextRound,
      text: `[早押し] 第${nextRound}問 リセット`
    });
  } catch (error) {
    buzzBtn.textContent = "通信エラー";
    console.error(error);
  } finally {
    resetBtn.disabled = false;
  }
}

async function buzz() {
  if (currentKicked) {
    leaveRoom();
    return;
  }
  const alreadyBuzzed = events.some(item =>
    belongsToCurrentSession(item) &&
    item.action === "buzz" &&
    Number(item.round) === currentRound &&
    item.playerId === playerId &&
    !isClearedBuzz(item)
  );
  if (alreadyBuzzed) return;
  playerName = nameInput.value.trim() || playerName || "名無し";
  saveEntry();
  buzzBtn.disabled = true;
  buzzBtn.classList.add("pressed");
  buzzBtn.textContent = "送信中";
  vibrate();
  try {
    await sendEvent("buzz", {
      round: currentRound,
      playerId,
      playerName,
      text: `[早押し] ${playerName} 回答`
    });
  } catch (error) {
    buzzBtn.disabled = false;
    buzzBtn.classList.remove("pressed");
    buzzBtn.textContent = "通信エラー";
    console.error(error);
  }
}

async function sendEvent(action, extra = {}) {
  if (!roomCode) return;
  const expireAt = Timestamp.fromMillis(Date.now() + EVENT_TTL_MS);
  await addDoc(collection(db, "rooms", roomCode, "clips"), {
    type: "buzzer",
    action,
    sessionId: currentSessionId || roomState.sessionId || "",
    round: extra.round || currentRound,
    playerId: extra.playerId || playerId,
    playerName: extra.playerName || playerName,
    targetPlayerId: extra.targetPlayerId || "",
    targetPlayerName: extra.targetPlayerName || "",
    text: extra.text || `[早押し] ${action}`,
    clientMs: Date.now(),
    createdAt: serverTimestamp(),
    expireAt
  });
}

function render() {
  applyRound(roomState.currentRound || currentRound);
  const isGame = Boolean(roomState.gameActive);
  gameModeBadge?.classList.toggle("hidden", !isGame);
  if (gameToggleBtn) {
    gameToggleBtn.textContent = isGame ? "ゲーム終了" : "ゲーム開始";
    gameToggleBtn.classList.toggle("is-active", isGame);
  }
  scoreResetBtn?.classList.toggle("hidden", !isGame || role !== "host");
  const sessionEvents = events.filter(belongsToCurrentSession);

  const roundBuzzes = uniqueByPlayer(sessionEvents
    .filter(item => item.action === "buzz")
    .filter(item => Number(item.round) === currentRound)
    .filter(item => !isClearedBuzz(item))
    .sort((a, b) => a.createdMs - b.createdMs));

  const players = buildPlayers(sessionEvents);
  const activePlayerIds = new Set(players.map(item => item.id));
  const activeRoundBuzzes = roundBuzzes.filter(item => activePlayerIds.has(item.playerId));

  const winner = activeRoundBuzzes[0] || null;
  currentWinnerId = winner ? winner.playerId : null;
  currentKicked = role === "player" && isPlayerKicked(playerId);

  roundLabel.textContent = `第${currentRound}問`;
  playerCount.textContent = `${players.length}人`;
  toolbarPlayerCount.textContent = `${players.length}人`;
  renderWinner(winner);
  renderPlayers(players, activeRoundBuzzes);
  renderKickedPlayers();
  renderRanking(activeRoundBuzzes);
  renderPlayerState(activeRoundBuzzes);

  if (winner && winner.playerId !== lastWinnerId && role === "host") playChime();
  lastWinnerId = winner ? winner.playerId : null;
}

function buildPlayers(sourceEvents = events.filter(belongsToCurrentSession)) {
  const players = new Map();

  sourceEvents.forEach(item => {
    if (item.action === "join" || item.action === "buzz") {
      if (!item.playerId) return;
      const player = players.get(item.playerId) || {
        id: item.playerId,
        name: item.playerName || "名無し",
        lastSeenMs: 0
      };
      player.name = item.playerName || player.name || "名無し";
      player.lastSeenMs = Math.max(player.lastSeenMs, item.createdMs || 0);
      players.set(item.playerId, player);
    }
  });

  return [...players.values()]
    .filter(item => !isPlayerKicked(item.id))
    .sort((a, b) => a.lastSeenMs - b.lastSeenMs);
}

function isPlayerKicked(id) {
  return isKickedEntry(roomState.kicked?.[id]);
}

function renderPlayers(players, roundBuzzes) {
  playersList.innerHTML = "";
  emptyPlayers.classList.toggle("hidden", players.length > 0);
  const answerOrder = new Map(roundBuzzes.map((item, index) => [item.playerId, index + 1]));

  const isGame = Boolean(roomState.gameActive);
  const displayPlayers = isGame
    ? [...players].sort((a, b) => {
        const scoreA = Number(roomState.scores?.[a.id]) || 0;
        const scoreB = Number(roomState.scores?.[b.id]) || 0;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.lastSeenMs - b.lastSeenMs;
      })
    : players;

  displayPlayers.forEach(player => {
    const order = answerOrder.get(player.id);
    const item = document.createElement("li");
    const stateClass = order ? "is-answered" : "is-waiting";
    item.className = `player-item ${stateClass}`;
    const score = Number(roomState.scores?.[player.id]) || 0;
    let scoreHtml = "";
    if (isGame) {
      if (role === "host") {
        scoreHtml = `
          <div class="player-score-ctrl">
            <button class="score-step-btn score-minus-btn" type="button" data-delta="-1" title="1点減点">−</button>
            <span class="player-score-badge">${score}pt</span>
            <button class="score-step-btn score-plus-btn" type="button" data-delta="1" title="1点加点">＋</button>
          </div>
        `;
      } else {
        scoreHtml = `<span class="player-score-badge">${score}pt</span>`;
      }
    }
    item.innerHTML = `
      <div class="player-main">
        <span class="player-name"></span>
        <span class="player-device">端末 ${shortId(player.id)}</span>
      </div>
      ${scoreHtml}
      <span class="player-status ${stateClass}">${order ? `${order}着` : "未回答"}</span>
      ${role === "host" ? '<button class="kick-btn" type="button">キック</button>' : ""}
    `;
    item.querySelector(".player-name").textContent = player.name || "名無し";
    item.querySelector(".kick-btn")?.addEventListener("click", () => kickPlayer(player));
    if (isGame && role === "host") {
      item.querySelectorAll(".score-step-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const delta = Number(btn.dataset.delta) || 0;
          adjustScore(player.id, delta);
        });
      });
    }
    playersList.appendChild(item);
  });
}

async function kickPlayer(player) {
  if (role !== "host" || !roomCode) return;
  const previous = roomState.kicked?.[player.id] || {};
  const previousHistory = { ...previous };
  delete previousHistory.active;
  delete previousHistory.restoredAt;
  delete previousHistory.restoredBy;
  const kicked = {
    ...(roomState.kicked || {}),
    [player.id]: {
      ...previousHistory,
      name: player.name || "名無し",
      kickedAt: Date.now(),
      by: playerId
    }
  };
  roomState = normalizeState({ ...roomState, kicked });
  await setDoc(roomStateRef(), {
    kicked,
    sessionId: roomState.sessionId,
    currentRound: roomState.currentRound,
    updatedAt: serverTimestamp()
  }, { merge: true });
  await sendEvent("kick", {
    targetPlayerId: player.id,
    targetPlayerName: player.name,
    text: `[早押し] ${player.name} キック`
  });
}

function renderKickedPlayers() {
  const kickedPlayers = Object.entries(roomState.kicked || {})
    .filter(([, data]) => isKickedEntry(data))
    .map(([id, data]) => ({
      id,
      name: data?.name || "名無し",
      kickedAt: Number(data?.kickedAt) || 0
    }))
    .sort((a, b) => b.kickedAt - a.kickedAt);

  kickedList.innerHTML = "";
  kickedCount.textContent = `${kickedPlayers.length}人`;
  emptyKicked.classList.toggle("hidden", kickedPlayers.length > 0);

  kickedPlayers.forEach(player => {
    const item = document.createElement("li");
    item.className = "kicked-item";
    item.innerHTML = `
      <div class="kicked-main">
        <span class="kicked-name"></span>
        <span class="kicked-meta"></span>
      </div>
      <button class="restore-btn" type="button">復帰</button>
    `;
    item.querySelector(".kicked-name").textContent = player.name;
    item.querySelector(".kicked-meta").textContent = player.kickedAt
      ? `端末 ${shortId(player.id)} ・ ${formatKickedTime(player.kickedAt)}`
      : `端末 ${shortId(player.id)}`;
    const restoreBtn = item.querySelector(".restore-btn");
    restoreBtn.addEventListener("click", async () => {
      restoreBtn.disabled = true;
      try {
        await restorePlayer(player);
      } finally {
        restoreBtn.disabled = false;
      }
    });
    kickedList.appendChild(item);
  });
}

async function restorePlayer(player) {
  if (role !== "host" || !roomCode) return;
  const previousKicked = { ...(roomState.kicked || {}) };
  const previous = previousKicked[player.id];
  if (!isKickedEntry(previous)) return;

  const playerBuzzIds = events
    .filter(item => belongsToCurrentSession(item))
    .filter(item => item.action === "buzz")
    .filter(item => Number(item.round) === currentRound)
    .filter(item => item.playerId === player.id)
    .map(item => item.id)
    .filter(Boolean);
  const clearedBuzzIds = [...new Set([
    ...(Array.isArray(previous.clearedBuzzIds) ? previous.clearedBuzzIds : []),
    ...playerBuzzIds
  ])].slice(-50);
  const kicked = {
    ...previousKicked,
    [player.id]: {
      ...previous,
      active: false,
      clearedBuzzIds
    }
  };

  roomState = normalizeState({ ...roomState, kicked });
  try {
    await setDoc(roomStateRef(), {
      kicked,
      sessionId: roomState.sessionId,
      currentRound: roomState.currentRound,
      updatedAt: serverTimestamp()
    }, { merge: true });
    await sendEvent("restore", {
      targetPlayerId: player.id,
      targetPlayerName: player.name,
      text: `[早押し] ${player.name} 復帰`
    });
  } catch (error) {
    roomState = normalizeState({ ...roomState, kicked: previousKicked });
    renderKickedPlayers();
    console.error("復帰エラー:", error);
  }
}

function applyRound(round) {
  const nextRound = Math.max(1, Number(round) || 1);
  if (nextRound !== currentRound) {
    currentRound = nextRound;
    currentWinnerId = null;
    lastWinnerId = null;
  }
  roundLabel.textContent = `第${currentRound}問`;
}

function renderWinner(winner) {
  winnerCard.classList.toggle("waiting", !winner);
  winnerName.textContent = winner ? winner.playerName || "名無し" : "待機中";
  winnerTime.textContent = winner
    ? formatTime(winner.createdMs)
    : "子機の回答を待っています";

  const isGame = Boolean(roomState.gameActive);
  if (!isGame || !winner) {
    winnerJudgeActions?.classList.add("hidden");
    winnerJudgeBadge?.classList.add("hidden");
    return;
  }

  const judgment = roomState.roundJudgments?.[winner.playerId];
  if (role === "host") {
    if (judgment) {
      winnerJudgeActions?.classList.add("hidden");
      winnerJudgeBadge?.classList.remove("hidden");
      winnerJudgeBadge.className = `winner-judge-badge is-${judgment}`;
      winnerJudgeBadge.textContent = judgment === "correct" ? "◯ 正解 (+1pt)" : "✕ 不正解";
      winnerJudgeBadge.title = "タップで判定解除";
    } else {
      winnerJudgeActions?.classList.remove("hidden");
      winnerJudgeBadge?.classList.add("hidden");
    }
  } else {
    winnerJudgeActions?.classList.add("hidden");
    if (judgment) {
      winnerJudgeBadge?.classList.remove("hidden");
      winnerJudgeBadge.className = `winner-judge-badge is-${judgment}`;
      winnerJudgeBadge.textContent = judgment === "correct" ? "◯ 正解！" : "✕ 不正解";
      winnerJudgeBadge.removeAttribute("title");
    } else {
      winnerJudgeBadge?.classList.add("hidden");
    }
  }
}

function renderRanking(roundBuzzes) {
  rankingList.innerHTML = "";
  emptyRanking.classList.toggle("hidden", roundBuzzes.length > 0);
  const firstMs = roundBuzzes[0]?.createdMs || 0;
  const isGame = Boolean(roomState.gameActive);
  roundBuzzes.forEach((item, index) => {
    const li = document.createElement("li");
    const judgment = roomState.roundJudgments?.[item.playerId];
    let judgeHtml = "";
    if (isGame) {
      if (role === "host") {
        if (judgment) {
          judgeHtml = `<span class="judge-status-badge ${judgment}" title="タップで判定解除">${judgment === "correct" ? "◯ 正解" : "✕ 不正解"}</span>`;
        } else {
          judgeHtml = `
            <div class="rank-judge-group">
              <button class="judge-mini-btn judge-mini-correct" type="button" title="正解 (+1pt)">◯</button>
              <button class="judge-mini-btn judge-mini-wrong" type="button" title="不正解">✕</button>
            </div>
          `;
        }
      } else if (judgment) {
        judgeHtml = `<span class="judge-status-badge ${judgment}">${judgment === "correct" ? "◯" : "✕"}</span>`;
      }
    }
    li.innerHTML = `
      <span class="rank-number">${index + 1}着</span>
      <span class="rank-name"></span>
      <span class="rank-time">${formatTime(item.createdMs)}</span>
      <span class="rank-diff">${formatDiff(item.createdMs - firstMs)}</span>
      ${judgeHtml}
    `;
    li.querySelector(".rank-name").textContent = item.playerName || "名無し";
    if (isGame && role === "host") {
      const correctBtn = li.querySelector(".judge-mini-correct");
      const wrongBtn = li.querySelector(".judge-mini-wrong");
      const badge = li.querySelector(".judge-status-badge");
      correctBtn?.addEventListener("click", () => judgePlayer(item.playerId, item.playerName, "correct"));
      wrongBtn?.addEventListener("click", () => judgePlayer(item.playerId, item.playerName, "wrong"));
      badge?.addEventListener("click", () => judgePlayer(item.playerId, item.playerName, "clear"));
    }
    rankingList.appendChild(li);
  });
}

function renderPlayerState(roundBuzzes) {
  if (role !== "player") return;
  if (currentKicked) {
    buzzBtn.disabled = false;
    buzzBtn.textContent = "退室";
    buzzBtn.classList.add("kicked");
    buzzBtn.classList.remove("pressed");
    return;
  }

  buzzBtn.classList.remove("kicked");
  const ownIndex = roundBuzzes.findIndex(item => item.playerId === playerId);
  const ownBuzz = ownIndex >= 0;
  buzzBtn.disabled = ownBuzz;

  if (ownBuzz) {
    buzzBtn.classList.add("pressed");
    buzzBtn.textContent = `${ownIndex + 1}着`;
  } else {
    buzzBtn.classList.remove("pressed");
    buzzBtn.textContent = "回答";
  }
}

function uniqueByPlayer(items) {
  const seen = new Set();
  return items.filter(item => {
    if (seen.has(item.playerId)) return false;
    seen.add(item.playerId);
    return true;
  });
}

function showQr() {
  const url = roomUrl();
  qrRoomCode.textContent = roomCode;
  qrUrl.textContent = url;
  qrContainer.innerHTML = "";
  qrModal.classList.remove("hidden");
  new QRCode(qrContainer, { text: url, width: 210, height: 210, correctLevel: QRCode.CorrectLevel.M });
}

function hideQr() {
  qrModal.classList.add("hidden");
}

async function copyRoomUrl() {
  const url = roomUrl();
  try {
    await navigator.clipboard.writeText(url);
    copyBtn.textContent = "済み";
    setTimeout(() => { copyBtn.textContent = "コピー"; }, 1200);
  } catch (_) {
    buzzBtn.textContent = "コピー失敗";
  }
}

function roomUrl() {
  return `${location.origin}${location.pathname}#${roomCode}`;
}

function roomStateRef() {
  return doc(db, "rooms", roomCode, "clips", "room_state");
}

function makeDefaultState(sessionId = makeSessionId()) {
  return {
    type: "state",
    currentRound: 1,
    sessionId,
    kicked: {},
    gameActive: false,
    scores: {},
    roundJudgments: {}
  };
}

function normalizeState(state = {}) {
  return {
    currentRound: Math.max(1, Number(state.currentRound) || 1),
    sessionId: state.sessionId || makeSessionId(),
    kicked: state.kicked && typeof state.kicked === "object" ? state.kicked : {},
    gameActive: Boolean(state.gameActive),
    scores: state.scores && typeof state.scores === "object" ? state.scores : {},
    roundJudgments: state.roundJudgments && typeof state.roundJudgments === "object" ? state.roundJudgments : {}
  };
}

function isKickedEntry(entry) {
  return Boolean(entry && entry.active !== false);
}

function compactKickedForNewRound(source = {}) {
  return Object.fromEntries(Object.entries(source)
    .filter(([, entry]) => isKickedEntry(entry))
    .map(([id, entry]) => [id, { ...entry, clearedBuzzIds: [] }]));
}

function belongsToCurrentSession(item) {
  return !currentSessionId || item.sessionId === currentSessionId;
}

function isClearedBuzz(item) {
  const clearedIds = roomState.kicked?.[item?.playerId]?.clearedBuzzIds;
  return Boolean(item?.id && Array.isArray(clearedIds) && clearedIds.includes(item.id));
}

function saveEntry() {
  localStorage.setItem(ENTRY_KEY, JSON.stringify({ roomCode, name: playerName, role, roomMode }));
}

function normalizeCode(value) {
  return (value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 24);
}

function makeRoomCode() {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join("");
}

function makeSessionId() {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
}

function getPlayerId() {
  let id = localStorage.getItem(PLAYER_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
    localStorage.setItem(PLAYER_KEY, id);
  }
  return id;
}

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch (_) {
    return null;
  }
}

function formatTime(ms) {
  return new Intl.DateTimeFormat("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
    hour12: false
  }).format(new Date(ms));
}

function formatDiff(ms) {
  if (ms <= 0) return "+0.000秒";
  return `+${(ms / 1000).toFixed(3)}秒`;
}

function formatKickedTime(ms) {
  return new Intl.DateTimeFormat("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(new Date(ms));
}

function shortId(id) {
  return String(id || "").replace(/-/g, "").slice(0, 8) || "unknown";
}

function playChime() {
  try {
    const sound = new Audio(BUZZER_SOUND_SRC);
    sound.volume = 1;
    sound.play();
  } catch (_) {}
}

function vibrate() {
  if (navigator.vibrate) navigator.vibrate(40);
}

// ── 効果音合成 (Web Audio API) ──────────────────────────────────
let audioCtx = null;
function getAudioContext() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) audioCtx = new AudioContext();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playCorrectSound() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1音目: 2093Hz (C7)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(2093, now);
    gain1.gain.setValueAtTime(0.3, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    // 2音目: 1568Hz (G6) - 少し遅れて高らかに鳴る
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(1568, now + 0.28);
    gain2.gain.setValueAtTime(0.35, now + 0.28);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.28);
    osc2.stop(now + 0.85);
  } catch (_) {}
}

function playWrongSound() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1回目の「ブッ」
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(140, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.18);

    // 2回目の「ブッ」
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sawtooth";
    osc2.frequency.setValueAtTime(140, now + 0.25);
    gain2.gain.setValueAtTime(0.25, now + 0.25);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.25);
    osc2.stop(now + 0.5);
  } catch (_) {}
}

// ── ゲームモード & 判定ロジック ─────────────────────────────────
async function toggleGameMode() {
  if (role !== "host" || !roomCode) return;
  const nextActive = !Boolean(roomState.gameActive);
  try {
    roomState = normalizeState({
      ...roomState,
      gameActive: nextActive
    });
    render();
    await setDoc(roomStateRef(), {
      gameActive: nextActive,
      updatedAt: serverTimestamp()
    }, { merge: true });
    await sendEvent("gameMode", {
      active: nextActive,
      text: nextActive ? "[早押し] ゲーム開始" : "[早押し] ゲーム終了"
    });
  } catch (error) {
    console.error("ゲームモード切り替えエラー:", error);
  }
}

async function resetScores() {
  if (role !== "host" || !roomCode) return;
  if (!confirm("スコアをすべてリセットしますか？")) return;
  try {
    roomState = normalizeState({
      ...roomState,
      scores: {},
      roundJudgments: {}
    });
    render();
    await setDoc(roomStateRef(), {
      scores: {},
      roundJudgments: {},
      updatedAt: serverTimestamp()
    }, { merge: true });
    await sendEvent("scoreReset", {
      text: "[早押し] スコアリセット"
    });
  } catch (error) {
    console.error("スコアリセットエラー:", error);
  }
}

function judgeCurrentWinner(result) {
  if (!currentWinnerId) return;
  const winner = events
    .filter(belongsToCurrentSession)
    .find(item => item.action === "buzz" && Number(item.round) === currentRound && item.playerId === currentWinnerId);
  const name = winner?.playerName || "名無し";
  judgePlayer(currentWinnerId, name, result);
}

function clearWinnerJudgment() {
  if (!currentWinnerId) return;
  const winner = events
    .filter(belongsToCurrentSession)
    .find(item => item.action === "buzz" && Number(item.round) === currentRound && item.playerId === currentWinnerId);
  const name = winner?.playerName || "名無し";
  judgePlayer(currentWinnerId, name, "clear");
}

async function judgePlayer(targetPlayerId, targetPlayerName, result) {
  if (role !== "host" || !roomCode || !targetPlayerId) return;
  const currentJudgments = { ...(roomState.roundJudgments || {}) };
  const currentScores = { ...(roomState.scores || {}) };
  const prev = currentJudgments[targetPlayerId];

  if (result === "clear" || prev === result) {
    // 判定解除（取り消し）
    if (prev === "correct") {
      currentScores[targetPlayerId] = Math.max(0, (Number(currentScores[targetPlayerId]) || 0) - 1);
    }
    delete currentJudgments[targetPlayerId];
  } else {
    // 新規判定または変更
    if (prev === "correct") {
      currentScores[targetPlayerId] = Math.max(0, (Number(currentScores[targetPlayerId]) || 0) - 1);
    }
    if (result === "correct") {
      currentScores[targetPlayerId] = (Number(currentScores[targetPlayerId]) || 0) + 1;
      playCorrectSound();
    } else if (result === "wrong") {
      playWrongSound();
    }
    currentJudgments[targetPlayerId] = result;
  }

  try {
    roomState = normalizeState({
      ...roomState,
      scores: currentScores,
      roundJudgments: currentJudgments
    });
    render();
    await setDoc(roomStateRef(), {
      scores: currentScores,
      roundJudgments: currentJudgments,
      updatedAt: serverTimestamp()
    }, { merge: true });
    await sendEvent("judge", {
      round: currentRound,
      targetPlayerId,
      targetPlayerName,
      result: currentJudgments[targetPlayerId] || "clear",
      text: `[早押し] ${targetPlayerName}：${result === "correct" ? "正解 (+1pt)" : result === "wrong" ? "不正解" : "判定解除"}`
    });
  } catch (error) {
    console.error("判定エラー:", error);
  }
}

async function adjustScore(targetPlayerId, delta) {
  if (role !== "host" || !roomCode || !targetPlayerId) return;
  const currentScores = { ...(roomState.scores || {}) };
  currentScores[targetPlayerId] = Math.max(0, (Number(currentScores[targetPlayerId]) || 0) + delta);
  try {
    roomState = normalizeState({
      ...roomState,
      scores: currentScores
    });
    render();
    await setDoc(roomStateRef(), {
      scores: currentScores,
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (error) {
    console.error("スコア変更エラー:", error);
  }
}



