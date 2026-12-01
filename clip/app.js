import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot, deleteDoc, doc,
  query, where, orderBy, serverTimestamp, Timestamp, updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBC0X3taGcEclIO8g7Lg7odIdTwaA6gnGY",
  authDomain: "wakuda-tools.firebaseapp.com",
  projectId: "wakuda-tools",
  storageBucket: "wakuda-tools.firebasestorage.app",
  messagingSenderId: "812175144918",
  appId: "1:812175144918:web:e93ea5bec2fcad8810d677"
};

const app      = initializeApp(firebaseConfig);
const db       = getFirestore(app);
const auth     = getAuth(app);
const provider = new GoogleAuthProvider();

const EXPIRE_MS = 3 * 60 * 1000;
const EXPIRY_OPTIONS = [
  { label: "3分", ms: 3 * 60 * 1000 },
  { label: "10分", ms: 10 * 60 * 1000 },
  { label: "1時間", ms: 60 * 60 * 1000 },
  { label: "今日中", endOfDay: true }
];
const LONG_CLIP_CHARS = 360;
const LONG_CLIP_LINES = 8;
const MIN_ROOM_CODE_LEN = 8;

function sanitizeRoomCode(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
}

function makeRandomRoomCode(length = 10) {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join("");
}

// DOM
const loginScreen     = document.getElementById("login-screen");
const mainScreen      = document.getElementById("main-screen");
const loginBtn        = document.getElementById("login-btn");
const logoutBtn       = document.getElementById("logout-btn");
const leaveRoomBtn    = document.getElementById("leave-room-btn");
const userAvatar      = document.getElementById("user-avatar");
const userNameEl      = document.getElementById("user-name");
const roomLabel       = document.getElementById("room-label");
const textInput       = document.getElementById("text-input");
const postBtn         = document.getElementById("post-btn");
const clipsList       = document.getElementById("clips-list");
const emptyMsg        = document.getElementById("empty-msg");
const roomInput         = document.getElementById("room-input");
const roomBtn           = document.getElementById("room-btn");
const roomRandomBtn     = document.getElementById("room-random-btn");
const roomErrorEl       = document.getElementById("room-error");
const mainRoomInput     = document.getElementById("main-room-input");
const mainRoomBtn       = document.getElementById("main-room-btn");
const mainRoomRandomBtn = document.getElementById("main-room-random-btn");
const mainRoomErrorEl   = document.getElementById("main-room-error");
const mainRoomSection   = document.getElementById("main-room-section");
const roomSwitchInput   = document.getElementById("room-switch-input");
const roomSwitchConfirm = document.getElementById("room-switch-confirm");
const qrBtn             = document.getElementById("qr-btn");
const qrModal           = document.getElementById("qr-modal");
const qrContainer       = document.getElementById("qr-container");
const qrCardUrl         = document.getElementById("qr-card-url");
const qrCloseBtn        = document.getElementById("qr-close-btn");
const qrBackdrop        = document.getElementById("qr-backdrop");
const floatingPostBtn   = document.getElementById("floating-post-btn");
const postTargetRow   = document.getElementById("post-target-row");
const targetUserBtn   = document.getElementById("target-user-btn");
const targetRoomBtn   = document.getElementById("target-room-btn");

let currentUser      = null;
let roomCode         = null;
let postTarget       = "user"; // "user" | "room"
const initialHash    = location.hash.slice(1).toLowerCase(); // room code from URL, if any
let   hashHandled    = false;
let unsubscribeUser  = null;
let unsubscribeRoom  = null;
let tickInterval     = null;
let userClips        = [];
let roomClips        = [];

// ---- QR code ----
qrBtn.addEventListener("click", showQR);
qrCloseBtn.addEventListener("click", hideQR);
qrBackdrop.addEventListener("click", hideQR);

function showQR() {
  const url = `${location.origin}${location.pathname}#${roomCode}`;
  qrCardUrl.textContent = url;
  qrModal.style.display = "flex";   // show modal first
  qrContainer.innerHTML = "";        // clear previous QR
  new QRCode(qrContainer, { text: url, width: 200, height: 200, correctLevel: QRCode.CorrectLevel.M });
}

function hideQR() {
  qrModal.style.display = "none";
}

// ---- Room label inline edit ----
roomLabel.addEventListener("click", openRoomSwitchUI);

roomSwitchConfirm.addEventListener("mousedown", e => e.preventDefault()); // prevent blur on input
roomSwitchConfirm.addEventListener("click", confirmRoomSwitch);

roomSwitchInput.addEventListener("keydown", e => {
  if (e.key === "Enter")  confirmRoomSwitch();
  if (e.key === "Escape") cancelRoomSwitch();
});

roomSwitchInput.addEventListener("blur", cancelRoomSwitch);

function openRoomSwitchUI() {
  roomLabel.style.display         = "none";
  roomSwitchInput.value           = roomCode || "";
  roomSwitchInput.style.display   = "inline";
  roomSwitchConfirm.style.display = "inline";
  roomSwitchInput.select();
  roomSwitchInput.focus();
}

function confirmRoomSwitch() {
  const newCode = sanitizeRoomCode(roomSwitchInput.value);
  closeRoomSwitchUI();
  if (newCode.length >= MIN_ROOM_CODE_LEN && newCode !== roomCode) {
    roomClips = [];
    enterRoom(newCode);
  } else {
    roomLabel.style.display = "inline";
  }
}

function cancelRoomSwitch() {
  closeRoomSwitchUI();
  roomLabel.style.display = "inline";
}

function closeRoomSwitchUI() {
  roomSwitchInput.style.display   = "none";
  roomSwitchConfirm.style.display = "none";
}

// ---- Post target toggle ----
targetUserBtn.addEventListener("click", () => setPostTarget("user"));
targetRoomBtn.addEventListener("click", () => setPostTarget("room"));

function setPostTarget(target) {
  postTarget = target;
  targetUserBtn.classList.toggle("active", target === "user");
  targetRoomBtn.classList.toggle("active", target === "room");
}

function updatePostTargetRow() {
  const combined = !!(currentUser && roomCode);
  postTargetRow.style.display = combined ? "flex" : "none";
  if (!combined) setPostTarget("user"); // reset when leaving combined mode
}

// ---- Auth ----
loginBtn.addEventListener("click", () => signInWithPopup(auth, provider));

logoutBtn.addEventListener("click", () => {
  if (!currentUser && roomCode) leaveRoom(); // room-only mode
  else signOut(auth);
});

leaveRoomBtn.addEventListener("click", leaveRoom);

onAuthStateChanged(auth, user => {
  currentUser = user;

  // Auto-join from URL hash on first auth resolution
  if (!hashHandled && initialHash) {
    hashHandled = true;
    enterRoom(initialHash);
    return;
  }

  if (roomCode) return; // already in room mode — don't rebuild UI

  if (user) {
    showMain();
    userAvatar.src                = user.photoURL || "";
    userNameEl.textContent        = user.displayName || user.email;
    userAvatar.style.display      = "";
    roomLabel.style.display       = "none";
    leaveRoomBtn.style.display    = "none";
    mainRoomSection.style.display = "block";
    logoutBtn.textContent         = "ログアウト";
    startListeningUser(user.uid);
    startTick();
  } else {
    showLogin();
    stopUserListener();
    stopRoomListener();
    stopTick();
    userClips = [];
    roomClips = [];
    renderClips();
  }
});

// ---- Room mode ----
function setRoomError(msg) {
  [roomErrorEl, mainRoomErrorEl].forEach(el => {
    if (!el) return;
    el.textContent = msg || "";
    el.style.display = msg ? "block" : "none";
  });
}

roomRandomBtn?.addEventListener("click", () => {
  setRoomError("");
  roomInput.value = makeRandomRoomCode();
  roomInput.focus();
  roomInput.select();
});
mainRoomRandomBtn?.addEventListener("click", () => {
  setRoomError("");
  mainRoomInput.value = makeRandomRoomCode();
  mainRoomInput.focus();
  mainRoomInput.select();
});

roomBtn.addEventListener("click",     () => enterRoom(roomInput.value));
mainRoomBtn.addEventListener("click", () => enterRoom(mainRoomInput.value));
roomInput.addEventListener("keydown",     e => { if (e.key === "Enter") enterRoom(roomInput.value); });
mainRoomInput.addEventListener("keydown", e => { if (e.key === "Enter") enterRoom(mainRoomInput.value); });
roomInput.addEventListener("input", () => setRoomError(""));
mainRoomInput.addEventListener("input", () => setRoomError(""));

function enterRoom(raw) {
  const code = sanitizeRoomCode(raw);
  if (!code) return;
  if (code.length < MIN_ROOM_CODE_LEN) {
    setRoomError(`ルームコードは${MIN_ROOM_CODE_LEN}文字以上の英数字・記号（-_）にしてください`);
    return;
  }
  setRoomError("");
  roomClips = [];
  roomCode  = code;
  showMain();
  history.replaceState(null, "", `#${code}`);
  roomLabel.textContent         = `🔑 ${code}`;
  roomLabel.style.display       = "inline";
  qrBtn.style.display           = "inline";
  mainRoomSection.style.display = "none";

  if (currentUser) {
    // combined mode: keep avatar + logout btn; add ✕ to leave room only
    leaveRoomBtn.style.display = "inline";
    updatePostTargetRow();
    if (!unsubscribeUser) {
      // not yet listening (e.g. joined via URL hash before auth resolved)
      startListeningUser(currentUser.uid);
      startTick();
    }
  } else {
    // room-only mode: no avatar, logout btn becomes 退出
    userAvatar.style.display   = "none";
    leaveRoomBtn.style.display = "none";
    logoutBtn.textContent      = "退出";
    startTick();
  }

  startListeningRoom(code);
}

function leaveRoom() {
  roomCode = null;
  stopRoomListener();
  roomClips           = [];
  roomInput.value     = "";
  mainRoomInput.value = "";
  history.replaceState(null, "", location.pathname);
  hideQR();
  qrBtn.style.display = "none";

  if (currentUser) {
    // combined → personal only
    roomLabel.style.display       = "none";
    leaveRoomBtn.style.display    = "none";
    mainRoomSection.style.display = "block";
    updatePostTargetRow();
    renderClips();
  } else {
    // room-only → login screen
    stopTick();
    showLogin();
  }
}

// ---- Post ----
postBtn.addEventListener("click", async () => {
  const text = textInput.value.trim();
  if (!text || (!currentUser && !roomCode)) return;
  postBtn.disabled = true;
  updateFloatingPostButton();
  const expireAt = Timestamp.fromMillis(Date.now() + EXPIRE_MS);
  if (currentUser && (!roomCode || postTarget === "user")) {
    await addDoc(collection(db, "clips"), {
      uid: currentUser.uid,
      text,
      createdAt: serverTimestamp(),
      expireAt
    });
  } else {
    // room-only mode, or logged in + chose room
    await addDoc(collection(db, "rooms", roomCode, "clips"), {
      text,
      createdAt: serverTimestamp(),
      expireAt
    });
  }
  textInput.value  = "";
  autoGrow(textInput);
  postBtn.disabled = false;
  updateFloatingPostButton();
});

function autoGrow(el) {
  el.style.height = "auto";
  el.style.height = el.scrollHeight + "px";
}

function updateFloatingPostButton() {
  const hasText = textInput.value.trim().length > 0;
  const isTyping = document.activeElement === textInput;
  floatingPostBtn.classList.toggle("show", hasText || isTyping);
  floatingPostBtn.disabled = postBtn.disabled || !hasText || (!currentUser && !roomCode);
}

floatingPostBtn.addEventListener("pointerdown", e => e.preventDefault());
floatingPostBtn.addEventListener("click", () => postBtn.click());

textInput.addEventListener("input", () => {
  autoGrow(textInput);
  updateFloatingPostButton();
});
textInput.addEventListener("focus", updateFloatingPostButton);
textInput.addEventListener("blur", () => setTimeout(updateFloatingPostButton, 120));

textInput.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") postBtn.click();
});

// ---- Firestore listeners ----
function startListeningUser(uid) {
  stopUserListener();
  const q = query(
    collection(db, "clips"),
    where("uid", "==", uid),
    orderBy("createdAt", "desc")
  );
  unsubscribeUser = onSnapshot(q, snapshot => {
    userClips = snapshot.docs.filter(d => d.data().createdAt).map(mapClip("user"));
    purgeExpired();
    renderClips();
  });
}

function startListeningRoom(code) {
  stopRoomListener();
  const q = query(
    collection(db, "rooms", code, "clips"),
    orderBy("createdAt", "desc")
  );
  unsubscribeRoom = onSnapshot(q, snapshot => {
    roomClips = snapshot.docs.filter(d => d.data().createdAt).map(mapClip("room"));
    purgeExpired();
    renderClips();
  });
}

function mapClip(source) {
  return d => {
    const data      = d.data();
    const createdAt = data.createdAt.toMillis();
    const expireAt  = data.expireAt
      ? data.expireAt.toMillis()
      : createdAt + EXPIRE_MS;
    return { id: d.id, source, text: data.text, createdAt, expireAt };
  };
}

function stopUserListener() {
  if (unsubscribeUser) { unsubscribeUser(); unsubscribeUser = null; }
}

function stopRoomListener() {
  if (unsubscribeRoom) { unsubscribeRoom(); unsubscribeRoom = null; }
}

// ---- Tick ----
function startTick() {
  stopTick();
  tickInterval = setInterval(() => { purgeExpired(); updateTimers(); }, 1000);
}

function stopTick() {
  if (tickInterval) { clearInterval(tickInterval); tickInterval = null; }
}

// ---- Expiry ----
async function purgeExpired() {
  const now = Date.now();
  for (const c of userClips.filter(c => now >= c.expireAt)) {
    await deleteDoc(doc(db, "clips", c.id));
  }
  if (roomCode) {
    for (const c of roomClips.filter(c => now >= c.expireAt)) {
      await deleteDoc(doc(db, "rooms", roomCode, "clips", c.id));
    }
  }
}

function clipRef(clip) {
  return clip.source === "room"
    ? doc(db, "rooms", roomCode, "clips", clip.id)
    : doc(db, "clips", clip.id);
}

// ---- Render ----
function renderClips() {
  clipsList.querySelectorAll(".clip-item").forEach(el => el.remove());
  const now      = Date.now();
  const combined = currentUser && roomCode; // show source badges only when both are active
  const alive    = [...userClips, ...roomClips]
    .filter(c => now < c.expireAt)
    .sort((a, b) => b.createdAt - a.createdAt);
  emptyMsg.style.display = alive.length === 0 ? "block" : "none";
  for (const clip of alive) {
    clipsList.appendChild(buildClipEl(clip, combined));
  }
}

function buildClipElLegacy(clip, showSource) {
  const item = document.createElement("div");
  item.className  = "clip-item";
  item.dataset.id = clip.id;

  if (showSource) {
    const badge = document.createElement("div");
    badge.className   = `clip-source ${clip.source === "room" ? "clip-source-room" : "clip-source-user"}`;
    badge.textContent = clip.source === "room" ? `🔑 ${roomCode}` : "👤 アカウント";
    item.appendChild(badge);
  }

  const textEl = document.createElement("div");
  textEl.className   = "clip-text";
  textEl.textContent = clip.text;

  const footer = document.createElement("div");
  footer.className = "clip-footer";

  const timer = document.createElement("span");
  timer.className      = "clip-timer";
  timer.dataset.expire = clip.expireAt;
  refreshTimer(timer, clip.expireAt);

  const actions = document.createElement("div");
  actions.className = "clip-actions";

  const copyBtn = document.createElement("button");
  copyBtn.className   = "copy-btn";
  copyBtn.textContent = "コピー";
  copyBtn.addEventListener("click", () => {
    navigator.clipboard.writeText(clip.text).then(() => {
      copyBtn.textContent = "コピー済み";
      setTimeout(() => { copyBtn.textContent = "コピー"; }, 1500);
    });
  });

  const extBtn = document.createElement("button");
  extBtn.className   = "extend-btn";
  extBtn.textContent = "+3分";
  extBtn.addEventListener("click", async () => {
    extBtn.disabled = true;
    await updateDoc(clipRef(clip), {
      expireAt: Timestamp.fromMillis(Date.now() + EXPIRE_MS)
    });
    extBtn.disabled = false;
  });

  const delBtn = document.createElement("button");
  delBtn.className   = "delete-btn";
  delBtn.textContent = "削除";
  delBtn.addEventListener("click", () => deleteDoc(clipRef(clip)));

  actions.append(copyBtn, delBtn);
  footer.append(timer, extBtn, actions);
  const previews = buildLinkPreviews(clip.text);
  item.append(footer, textEl, ...previews);
  return item;
}

function isLongClip(text) {
  return text.length > LONG_CLIP_CHARS || text.split(/\r?\n/).length > LONG_CLIP_LINES;
}

function expireTimeFromOption(option) {
  if (option.endOfDay) {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return end.getTime();
  }
  return Date.now() + option.ms;
}

function buildClipEl(clip, showSource) {
  const item = document.createElement("div");
  item.className  = "clip-item";
  item.dataset.id = clip.id;

  if (showSource) {
    const badge = document.createElement("div");
    badge.className   = `clip-source ${clip.source === "room" ? "clip-source-room" : "clip-source-user"}`;
    badge.textContent = clip.source === "room" ? `🔑 ${roomCode}` : "👤 アカウント";
    item.appendChild(badge);
  }

  const textEl = document.createElement("div");
  textEl.className   = "clip-text";
  textEl.textContent = clip.text;

  const isLong = isLongClip(clip.text);
  if (isLong) textEl.classList.add("collapsed");

  const expandBtn = document.createElement("button");
  expandBtn.className = "expand-btn";
  expandBtn.type = "button";
  expandBtn.textContent = "もっと見る";
  expandBtn.style.display = isLong ? "" : "none";
  expandBtn.addEventListener("click", () => {
    const collapsed = textEl.classList.toggle("collapsed");
    expandBtn.textContent = collapsed ? "もっと見る" : "閉じる";
  });

  const editArea = document.createElement("textarea");
  editArea.className = "clip-edit-input";
  editArea.value = clip.text;
  editArea.style.display = "none";

  const footer = document.createElement("div");
  footer.className = "clip-footer";

  const timer = document.createElement("span");
  timer.className      = "clip-timer";
  timer.dataset.expire = clip.expireAt;
  refreshTimer(timer, clip.expireAt);

  const expirySelect = document.createElement("select");
  expirySelect.className = "expiry-select";
  expirySelect.title = "期限を延長";
  expirySelect.innerHTML = `<option value="">延長</option>${EXPIRY_OPTIONS.map((opt, i) => `<option value="${i}">${opt.label}</option>`).join("")}`;
  expirySelect.addEventListener("change", async () => {
    if (expirySelect.value === "") return;
    expirySelect.disabled = true;
    await updateDoc(clipRef(clip), {
      expireAt: Timestamp.fromMillis(expireTimeFromOption(EXPIRY_OPTIONS[Number(expirySelect.value)]))
    });
    expirySelect.value = "";
    expirySelect.disabled = false;
  });

  const actions = document.createElement("div");
  actions.className = "clip-actions";

  const copyBtn = document.createElement("button");
  copyBtn.className   = "copy-btn";
  copyBtn.type        = "button";
  copyBtn.textContent = "コピー";
  copyBtn.addEventListener("click", () => {
    navigator.clipboard.writeText(clip.text).then(() => {
      copyBtn.textContent = "済み";
      setTimeout(() => { copyBtn.textContent = "コピー"; }, 1500);
    });
  });

  const editBtn = document.createElement("button");
  editBtn.className   = "edit-btn";
  editBtn.type        = "button";
  editBtn.textContent = "編集";

  const delBtn = document.createElement("button");
  delBtn.className   = "delete-btn";
  delBtn.type        = "button";
  delBtn.textContent = "削除";
  delBtn.addEventListener("click", () => deleteDoc(clipRef(clip)));

  const editActions = document.createElement("div");
  editActions.className = "clip-edit-actions";
  editActions.style.display = "none";

  const saveBtn = document.createElement("button");
  saveBtn.className   = "save-btn";
  saveBtn.type        = "button";
  saveBtn.textContent = "保存";

  const cancelBtn = document.createElement("button");
  cancelBtn.className   = "cancel-btn";
  cancelBtn.type        = "button";
  cancelBtn.textContent = "キャンセル";

  function setEditing(editing) {
    textEl.style.display = editing ? "none" : "";
    expandBtn.style.display = !editing && isLong ? "" : "none";
    editArea.style.display = editing ? "block" : "none";
    editActions.style.display = editing ? "flex" : "none";
    editBtn.style.display = editing ? "none" : "";
    if (editing) {
      editArea.value = clip.text;
      autoGrow(editArea);
      editArea.focus();
    }
  }

  editBtn.addEventListener("click", () => setEditing(true));
  cancelBtn.addEventListener("click", () => setEditing(false));
  saveBtn.addEventListener("click", async () => {
    const nextText = editArea.value.trim();
    if (!nextText) return;
    saveBtn.disabled = true;
    await updateDoc(clipRef(clip), { text: nextText });
    saveBtn.disabled = false;
    setEditing(false);
  });
  editArea.addEventListener("input", () => autoGrow(editArea));
  editArea.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") saveBtn.click();
    if (e.key === "Escape") setEditing(false);
  });

  actions.append(copyBtn, editBtn, delBtn);
  editActions.append(saveBtn, cancelBtn);
  footer.append(timer, expirySelect, actions);
  const previews = buildLinkPreviews(clip.text);
  item.append(footer, textEl, expandBtn, editArea, editActions, ...previews);
  return item;
}

const URL_RE = /https?:\/\/[^\s]+|www\.[^\s]+/g;

function extractUrls(text) {
  return [...new Set(
    (text.match(URL_RE) || []).map(u => u.replace(/[.,;:!?)'"]+$/, ""))
  )];
}

function buildLinkPreviews(text) {
  const urls = extractUrls(text);
  return urls.flatMap(url => {
    const href = url.startsWith("http") ? url : `https://${url}`;
    let parsed;
    try {
      parsed = new URL(href);
    } catch {
      return [];
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return [];
    const domain = parsed.hostname.replace(/^www\./, "");

    const a = document.createElement("a");
    a.href      = parsed.href;
    a.target    = "_blank";
    a.rel       = "noopener noreferrer";
    a.className = "link-preview";

    const favicon = document.createElement("img");
    favicon.src    = `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
    favicon.width  = 16;
    favicon.height = 16;
    favicon.className = "link-favicon";
    favicon.onerror   = () => { favicon.style.display = "none"; };

    const domainEl = document.createElement("span");
    domainEl.className   = "link-domain";
    domainEl.textContent = domain;

    const urlEl = document.createElement("span");
    urlEl.className   = "link-url";
    urlEl.textContent = href.length > 60 ? href.slice(0, 60) + "…" : href;

    a.append(favicon, domainEl, urlEl);
    return [a];
  });
}

function updateTimers() {
  clipsList.querySelectorAll(".clip-timer[data-expire]").forEach(el => {
    refreshTimer(el, Number(el.dataset.expire));
  });
}

function refreshTimer(el, expireMs) {
  const remaining = expireMs - Date.now();
  if (remaining <= 0) { el.textContent = "期限切れ"; return; }
  const sec = Math.ceil(remaining / 1000);
  const m   = Math.floor(sec / 60);
  const s   = sec % 60;
  el.textContent = `⏱ ${m}:${s.toString().padStart(2, "0")}`;
  el.classList.toggle("urgent", remaining < 30000);
}

// ---- Helpers ----
function showMain()  { mainScreen.style.display = "block"; loginScreen.style.display = "none"; }
function showLogin() { loginScreen.style.display = "flex"; mainScreen.style.display  = "none"; }
