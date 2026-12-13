/**
 * Firebase 初期化・認証・戦績 CRUD・ルーム同期リポジトリモジュール
 * 主に /mahjong-table/ から利用する（/mahjong/ からは読み込まない）
 */
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot,
  orderBy, query, deleteDoc, doc,
  updateDoc, getDoc, setDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { firebaseConfig } from "/firebase-config.js";
import { cleanName } from "./stats.js";

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const provider = new GoogleAuthProvider();

const ROOM_COLLECTION = 'mahjong_table_rooms';

// ── Auth ─────────────────────────────────────
export function signInWithGoogle() {
  return signInWithPopup(auth, provider);
}

export function signOutUser() {
  return signOut(auth);
}

export function subscribeAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

// ── Matches CRUD ─────────────────────────────
export function subscribeMatches(uid, callback) {
  const ref = collection(db, 'mahjong_records', uid, 'matches');
  const q = query(ref, orderBy('recordedAt', 'desc'));
  return onSnapshot(q, snap => {
    const list = [];
    snap.forEach(d => list.push({ id: d.id, ...d.data() }));
    callback(list);
  });
}

export function addMatch(uid, matchRecord) {
  return addDoc(collection(db, 'mahjong_records', uid, 'matches'), matchRecord);
}

export function updateMatch(uid, matchId, patch) {
  return updateDoc(doc(db, 'mahjong_records', uid, 'matches', matchId), patch);
}

export function deleteMatch(uid, matchId) {
  return deleteDoc(doc(db, 'mahjong_records', uid, 'matches', matchId));
}

// ── Profile (myName & playerNames) ───────────
export async function loadProfile(uid) {
  const ref = doc(db, 'mahjong_records', uid, 'settings', 'profile');
  const snap = await getDoc(ref);
  let myName = '';
  let playerNames = [];
  if (snap.exists()) {
    myName = snap.data().myName || '';
    playerNames = Array.isArray(snap.data().playerNames) ? snap.data().playerNames : [];
  } else {
    try {
      const cached = JSON.parse(localStorage.getItem('mahjong_playerHistory') || '[]');
      playerNames = Array.isArray(cached) ? cached : [];
    } catch {
      playerNames = [];
    }
  }
  playerNames = playerNames.map(n => cleanName(n)).filter(Boolean);
  try { localStorage.setItem('mahjong_playerHistory', JSON.stringify(playerNames)); } catch {}
  return { myName, playerNames };
}

export async function saveProfile(uid, patch) {
  await setDoc(
    doc(db, 'mahjong_records', uid, 'settings', 'profile'),
    patch,
    { merge: true }
  );
  if (Array.isArray(patch.playerNames)) {
    try { localStorage.setItem('mahjong_playerHistory', JSON.stringify(patch.playerNames)); } catch {}
  }
}

export async function renamePlayer(uid, oldName, newName, { playerHistory = [], myName = '', matches = [] }) {
  const renamedHistory = playerHistory.map(name => name === oldName ? newName : name);
  const profilePatch = { playerNames: renamedHistory };
  if (myName === oldName) profilePatch.myName = newName;

  const matchPatches = matches.flatMap(match => {
    if (!(match.players || []).some(player => player.name === oldName)) return [];
    const updatedPlayers = match.players.map(player =>
      player.name === oldName ? { ...player, name: newName } : player
    );
    const patch = { players: updatedPlayers };
    if (match.tableGame) {
      patch.tableGame = {
        ...match.tableGame,
        playerNames: Array.isArray(match.tableGame.playerNames)
          ? match.tableGame.playerNames.map(name => name === oldName ? newName : name)
          : match.tableGame.playerNames
      };
    }
    return [{ id: match.id, patch }];
  });

  const chunks = [];
  for (let i = 0; i < matchPatches.length; i += 400) chunks.push(matchPatches.slice(i, i + 400));
  if (chunks.length === 0) chunks.push([]);

  for (const chunk of chunks) {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'mahjong_records', uid, 'settings', 'profile'),
      profilePatch,
      { merge: true }
    );
    chunk.forEach(item => {
      batch.update(doc(db, 'mahjong_records', uid, 'matches', item.id), item.patch);
    });
    await batch.commit();
  }

  try { localStorage.setItem('mahjong_playerHistory', JSON.stringify(renamedHistory)); } catch {}

  return {
    renamedHistory,
    matchPatches,
    newMyName: myName === oldName ? newName : myName
  };
}

// ── Room / Personal View Sync ────────────────
export function writeRoomPayload(roomId, { gameEnded, payload }) {
  return setDoc(doc(db, ROOM_COLLECTION, roomId), {
    roomId,
    active: true,
    gameEnded: !!gameEnded,
    updatedAt: serverTimestamp(),
    payload
  }, { merge: true });
}

export function subscribeRoom(roomId, onData, onError) {
  return onSnapshot(doc(db, ROOM_COLLECTION, roomId), onData, onError);
}

export async function sendRoomRequest(roomId, extraPayload) {
  const docRef = await addDoc(collection(db, ROOM_COLLECTION, roomId, 'requests'), {
    status: 'pending',
    createdAt: serverTimestamp(),
    clientAt: Date.now(),
    ...extraPayload
  });
  return docRef.id;
}

export function subscribeRoomRequests(roomId, onAdded, onError) {
  const q = query(
    collection(db, ROOM_COLLECTION, roomId, 'requests'),
    orderBy('clientAt', 'asc')
  );
  return onSnapshot(q, snap => {
    snap.docChanges().forEach(change => {
      if (change.type === 'added') onAdded(change);
    });
  }, onError);
}

export function updateRoomRequestStatus(roomId, requestId, patch) {
  return updateDoc(doc(db, ROOM_COLLECTION, roomId, 'requests', requestId), {
    ...patch,
    processedAt: serverTimestamp()
  });
}
