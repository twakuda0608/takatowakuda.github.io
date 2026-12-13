/**
 * 麻雀ツール（役一覧・ウマ/オカ精算・総合ポイント精算・逆転計算）
 * 完全クライアント完結（Firebase 不使用）
 */
import { initYakuTab } from "./yaku-app.js";
import { calcAutoScore, calculateUmaOka, settleTotalPoints } from "../mahjong-shared/calc-uma.js";
import { ceilTo100, minHand, calcDealerPay } from "../mahjong-shared/calc-reversal.js";
import { cleanName, escHtml } from "../mahjong-shared/stats.js";

if (location.hash === '#t3') {
  location.replace('/mahjong-table/#records');
}

const el = id => document.getElementById(id);

function getLocalPlayerHistory() {
  try {
    const raw = localStorage.getItem('mahjong_playerHistory');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(n => cleanName(n)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

const playerHistory = getLocalPlayerHistory();

function attachAutocomplete(input, getNames) {
  if (input && typeof window.makeAutocomplete === 'function') {
    window.makeAutocomplete(input, getNames);
  }
}

function getPlayerSlotNames(useFallback = true) {
  return [1, 2, 3, 4].map(slot =>
    cleanName(el(`sn${slot}_1`)?.value, useFallback ? `P${slot}` : '')
  );
}

function getRankedSlotIndexes() {
  return [0, 1, 2, 3].sort((a, b) =>
    Number(el(`sr${a + 1}_1`)?.value || a + 1) - Number(el(`sr${b + 1}_1`)?.value || b + 1)
  );
}

function getRankNames(useFallback = true) {
  const slotNames = getPlayerSlotNames(useFallback);
  return getRankedSlotIndexes().map(slotIndex => slotNames[slotIndex]);
}

function reorderScoreRowsByRank() {
  const container = el('score-rows');
  if (!container) return;
  Array.from(container.querySelectorAll('.score-row'))
    .sort((a, b) => {
      const aSlot = a.dataset.playerSlot;
      const bSlot = b.dataset.playerSlot;
      return Number(el(`sr${aSlot}_1`)?.value || 9) - Number(el(`sr${bSlot}_1`)?.value || 9);
    })
    .forEach(row => container.appendChild(row));
}

// ====== Tab switching ======
function activateTab(tabId) {
  document.querySelectorAll('.tabbtn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  const btn = document.querySelector(`[data-tab="${tabId}"]`);
  if (btn) btn.classList.add('active');
  const target = document.getElementById(tabId);
  if (target) target.classList.add('active');
}

document.querySelectorAll('.tabbtn').forEach(btn => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});

window.addEventListener('hashchange', () => {
  if (location.hash === '#t3') {
    location.replace('/mahjong-table/#records');
    return;
  }
  const hashId = location.hash.slice(1);
  if (hashId.startsWith('yaku-')) activateTab('t-yaku');
  else if (document.getElementById(hashId)) activateTab(hashId);
});

// 役一覧タブ初期化
initYakuTab();

if (location.hash) {
  const hashId = location.hash.slice(1);
  if (hashId.startsWith('yaku-')) {
    activateTab('t-yaku');
  } else if (document.getElementById(hashId)) {
    activateTab(hashId);
  }
}

// ====== Tab 1: ウマ/オカ精算 ======
const init1 = el('init1'), oka1 = el('oka1'), uma1 = el('uma1'), rate1 = el('rate1');
const s1_1 = el('s1_1'), s2_1 = el('s2_1'), s3_1 = el('s3_1'), s4_1 = el('s4_1');
const r1_1 = el('r1_1'), r2_1 = el('r2_1'), r3_1 = el('r3_1'), r4_1 = el('r4_1');
const decimal1 = el('decimal1'), tie1 = el('tie1');

function updateRankNames() {
  const rankNames = getRankNames(false);
  [1, 2, 3, 4].forEach(i => {
    const nameEl = el(`rn${i}_1`);
    if (!nameEl) return;
    const name = rankNames[i - 1];
    nameEl.textContent = name ? ` · ${name}` : '';
  });
}

function computeTab1() {
  const I = Number(init1.value || 0);
  const O = Number(oka1.value || 0);
  const R = Number(rate1.value || 0);

  const scoreInputs = [s1_1, s2_1, s3_1, s4_1];
  const topSlotIndex = getRankedSlotIndexes()[0];
  const autoScoreInput = scoreInputs[topSlotIndex];
  const manualScoreInputs = scoreInputs.filter((_, slotIndex) => slotIndex !== topSlotIndex);

  scoreInputs.forEach((input, slotIndex) => {
    const isAuto = slotIndex === topSlotIndex;
    input.readOnly = isAuto;
    input.placeholder = isAuto ? '自動計算' : '';
  });

  if (manualScoreInputs.some(input => input.value.trim() === '')) {
    autoScoreInput.value = '';
    [r1_1, r2_1, r3_1, r4_1].forEach(result => { result.textContent = '—'; });
    updateRankNames();
    return;
  }

  const autoScore = calcAutoScore({
    init: I,
    manualScores: manualScoreInputs.map(input => Number(input.value)),
    kyotakuExcluded: 0
  });
  autoScoreInput.value = autoScore;

  const slotScores = scoreInputs.map(input => Number(input.value));
  const rankedScores = getRankedSlotIndexes().map(slotIndex => slotScores[slotIndex]);

  const { results } = calculateUmaOka({
    rankedScores,
    init: I,
    oka: O,
    uma: uma1.value,
    rate: R,
    decimal: !!(decimal1 && decimal1.checked),
    tieSplit: !!(tie1 && tie1.checked),
    kyotakuExcluded: 0
  });

  [r1_1, r2_1, r3_1, r4_1].forEach((resEl, idx) => {
    const f = results[idx];
    resEl.textContent = `${f.ptStr}pt × ${R} = ${f.money}`;
  });
  updateRankNames();
}

['input', 'change'].forEach(ev => {
  [init1, oka1, uma1, rate1, s1_1, s2_1, s3_1, s4_1, decimal1, tie1].forEach(e =>
    e.addEventListener(ev, computeTab1)
  );
});

function getScoreInputNames(rank) {
  const taken = new Set();
  [1, 2, 3, 4].forEach(r => {
    if (r === rank) return;
    const f = el(`sn${r}_1`);
    if (f) { const v = f.value.trim(); if (v) taken.add(v); }
  });
  return playerHistory.filter(n => !taken.has(n));
}

[1, 2, 3, 4].forEach(slot => {
  const inp = el(`sn${slot}_1`);
  if (inp) {
    inp.addEventListener('input', updateRankNames);
    attachAutocomplete(inp, () => getScoreInputNames(slot));
  }

  const rankSelect = el(`sr${slot}_1`);
  if (!rankSelect) return;
  rankSelect.dataset.previousRank = rankSelect.value;
  rankSelect.addEventListener('change', () => {
    const previousRank = rankSelect.dataset.previousRank;
    const nextRank = rankSelect.value;
    const otherSelect = [1, 2, 3, 4]
      .filter(otherSlot => otherSlot !== slot)
      .map(otherSlot => el(`sr${otherSlot}_1`))
      .find(select => select?.value === nextRank);
    if (otherSelect) {
      otherSelect.value = previousRank;
      otherSelect.dataset.previousRank = previousRank;
    }
    rankSelect.dataset.previousRank = nextRank;
    reorderScoreRowsByRank();
    computeTab1();
  });
});

computeTab1();

// ====== Tab 2: 総合ポイント精算 ======
const rate2 = el('rate2');
const n1_2 = el('n1_2'), n2_2 = el('n2_2'), n3_2 = el('n3_2'), n4_2 = el('n4_2');
const p1_2 = el('p1_2'), p2_2 = el('p2_2'), p3_2 = el('p3_2'), p4_2 = el('p4_2');
const resultList2 = el('resultList2');
const check2 = el('check2');

function computeTab2() {
  const R = Number(rate2.value);
  const names = [n1_2.value || '1', n2_2.value || '2', n3_2.value || '3', n4_2.value || '4'];
  const pts = [p1_2.value, p2_2.value, p3_2.value, p4_2.value].map(v => Number(v) || 0);
  const amounts = pts.map(pt => Math.round(pt * R));
  const sum = amounts.reduce((a, b) => a + b, 0);
  check2.textContent = `チェック: 合計 = ${sum} （0ならOK）`;
  resultList2.innerHTML = '';
  if (sum === 0) {
    settleTotalPoints(names, amounts).forEach(t => {
      const li = document.createElement('li');
      li.textContent = `${t.from} → ${t.to}: ${t.amount}`;
      resultList2.appendChild(li);
    });
  }
}

['input', 'change'].forEach(ev => {
  [rate2, n1_2, n2_2, n3_2, n4_2, p1_2, p2_2, p3_2, p4_2].forEach(e => e.addEventListener(ev, computeTab2));
});
[n1_2, n2_2, n3_2, n4_2].forEach(inp => attachAutocomplete(inp, () => playerHistory));

// URLクエリパラメータ連携 (?names=A,B,C,D&pts=32.5,-10.0,-5.5,-17.0)
(function applyTab2QueryParams() {
  const params = new URLSearchParams(location.search);
  const namesRaw = params.get('names');
  const ptsRaw = params.get('pts');
  const rateRaw = params.get('rate');
  if (!namesRaw && !ptsRaw) return;

  if (namesRaw) {
    const names = namesRaw.split(',');
    [n1_2, n2_2, n3_2, n4_2].forEach((inp, i) => {
      if (inp && names[i] !== undefined) inp.value = names[i].trim();
    });
  }
  if (ptsRaw) {
    const pts = ptsRaw.split(',');
    [p1_2, p2_2, p3_2, p4_2].forEach((inp, i) => {
      if (inp && pts[i] !== undefined && pts[i].trim() !== '') {
        const val = Number(pts[i]);
        if (Number.isFinite(val)) inp.value = String(val);
      }
    });
  }
  if (rateRaw && ['10', '20', '30', '50', '100'].includes(rateRaw)) {
    rate2.value = rateRaw;
  }
  if (!location.hash || location.hash === '#t2') {
    activateTab('t2');
  }
})();

computeTab2();

// ====== Tab 4: 逆転計算 ======
let oppIdx4 = 0;

function revCell4(required, mode, honba, tsumoOppIsOya = false, tieOk = false, scores = null) {
  const h = minHand(required, mode, tsumoOppIsOya, tieOk);
  if (h.label === '任意') return '<span class="rev-any">任意でOK</span>';
  if (h.pay === null) return '<span class="rev-tag rev-tag-ng">達成不可</span>';

  function payStr(hand) {
    const { label, pay } = hand;
    const bold = `<strong>${label}</strong>`;
    if (mode === 'tsumoOya') {
      const act = pay + honba * 100;
      return honba > 0
        ? `${bold} 本場込 ${act.toLocaleString()}点オール`
        : `${bold} ${pay.toLocaleString()}点オール`;
    }
    if (mode === 'tsumoKo') {
      const dealer = calcDealerPay(hand);
      const act_ko = pay + honba * 100, act_dealer = dealer + honba * 100;
      return honba > 0
        ? `${bold} 本場込 ${act_ko.toLocaleString()}-${act_dealer.toLocaleString()}点`
        : `${bold} ${pay.toLocaleString()}-${dealer.toLocaleString()}点`;
    }
    const act = pay + honba * 300;
    return honba > 0
      ? `${bold} 本場込 ${act.toLocaleString()}点`
      : `${bold} ${pay.toLocaleString()}点`;
  }

  function scoreStr(hand) {
    if (!scores) return '';
    let myGain, oppLoss;
    if (mode === 'tsumoOya') {
      const act = hand.pay + honba * 100;
      myGain = 3 * act;
      oppLoss = act;
    } else if (mode === 'tsumoKo') {
      const dealer = calcDealerPay(hand);
      const act_ko = hand.pay + honba * 100;
      const act_deal = dealer + honba * 100;
      myGain = 2 * act_ko + act_deal;
      oppLoss = tsumoOppIsOya ? act_deal : act_ko;
    } else {
      const act = hand.pay + honba * 300;
      myGain = act;
      oppLoss = scores.oppPays ? act : 0;
    }
    const myFinal = scores.my + myGain + (scores.kyoutaku || 0);
    const oppFinal = scores.opp - oppLoss;
    const winning = myFinal > oppFinal;
    const myStyle = `color:${winning ? '#059669' : '#dc2626'};font-weight:600`;
    return `<span class="rev-final">→ <span style="${myStyle}">${myFinal.toLocaleString()}点</span> / 相手 ${oppFinal.toLocaleString()}点</span>`;
  }

  let html = payStr(h) + scoreStr(h);
  if (h.alt) {
    html += `<span class="rev-alt">または ${payStr(h.alt)}</span>`;
  }
  return html;
}

function computeTab4() {
  const honba = Number(el('honba4').value || 0);
  const kyoutaku = Number(el('kyoutaku4').value || 0) * 1000;
  const tieOk = el('tie4').checked;
  const myScore = Number(el('my-score4').value || 0) * 100;

  const autoRow = document.querySelector('#opponents4 .opp-row[data-auto]');
  if (autoRow) {
    const manualTotal = Array.from(
      document.querySelectorAll('#opponents4 .opp-row:not([data-auto]) .opp-score')
    ).reduce((s, inp) => s + Number(inp.value || 0) * 100, 0);
    autoRow.querySelector('.opp-score').value = (100000 - kyoutaku - myScore - manualTotal) / 100;
  }
  const isMyOya = el('my-role4').value === 'oya';
  const opponents = Array.from(document.querySelectorAll('#opponents4 .opp-row')).map((row, i) => ({
    name: row.querySelector('.opp-name').value.trim() || `相手${i + 1}`,
    score: Number(row.querySelector('.opp-score').value || 0) * 100,
    isOya: row.querySelector('.opp-role').value === 'oya'
  }));

  const result = el('result4');
  if (opponents.length === 0) { result.innerHTML = ''; return; }

  result.innerHTML = opponents.map(opp => {
    const diff = opp.score - myScore;
    const hdr = `<div class="rev-card-hdr">
      <span class="rev-opp-name">${escHtml(opp.name)}</span>
      <span class="rev-diff">${opp.score.toLocaleString()} − ${myScore.toLocaleString()} = <strong>${Math.abs(diff).toLocaleString()}点差</strong></span>
    </div>`;

    if (diff < 0) return `<div class="rev-card">${hdr}<p class="rev-ahead">✓ 既にトップ</p></div>`;
    if (diff === 0) return `<div class="rev-card">${hdr}<p class="rev-ahead">${tieOk ? '同点可ルール — 任意の和了でOK' : '△ 同点 — 逆転には1点以上の差が必要'}</p></div>`;

    const h400 = honba * 400;
    const h300 = honba * 300;
    const h600 = honba * 600;

    const tsumoBase = isMyOya ? ceilTo100((diff - h400 - kyoutaku) / 4) : (diff - h400 - kyoutaku);
    const ronElseBase = ceilTo100(diff - h300 - kyoutaku);
    const ronDirBase = ceilTo100((diff - h600 - kyoutaku) / 2);

    const tsumoMode = isMyOya ? 'tsumoOya' : 'tsumoKo';
    const ronMode = isMyOya ? 'ronOya' : 'ronKo';

    return `<div class="rev-card">
      ${hdr}
      <table class="rev-tbl">
        <thead><tr><th>和了</th><th>必要な手</th></tr></thead>
        <tbody>
          <tr>
            <td class="rev-method">ツモ</td>
            <td class="rev-amount">${revCell4(tsumoBase, tsumoMode, honba, opp.isOya, tieOk, { my: myScore, opp: opp.score, oppPays: true, kyoutaku })}</td>
          </tr>
          <tr>
            <td class="rev-method">他家ロン</td>
            <td class="rev-amount">${revCell4(ronElseBase, ronMode, honba, false, tieOk, { my: myScore, opp: opp.score, oppPays: false, kyoutaku })}</td>
          </tr>
          <tr>
            <td class="rev-method">直撃</td>
            <td class="rev-amount">${revCell4(ronDirBase, ronMode, honba, false, tieOk, { my: myScore, opp: opp.score, oppPays: true, kyoutaku })}</td>
          </tr>
        </tbody>
      </table>
    </div>`;
  }).join('');
}

function addOppRow4(idx) {
  const div = document.createElement('div');
  div.className = 'opp-row';
  div.innerHTML = `
    <input class="opp-name player-name-input" placeholder="相手${idx}" autocomplete="off">
    <input class="opp-score score-num" type="number" value="250" min="0">
    <select class="opp-role">
      <option value="ko">子</option>
      <option value="oya">親</option>
    </select>
    <button class="opp-del-btn rec-del-btn" title="削除">×</button>
  `;
  div.querySelector('.opp-del-btn').addEventListener('click', () => {
    div.remove();
    document.querySelector('#opponents4 .opp-row[data-auto]')?.remove();
    updateDeleteButtons4();
    updateAddButton4();
    computeTab4();
  });
  ['input', 'change'].forEach(ev => {
    div.querySelector('.opp-name').addEventListener(ev, computeTab4);
    div.querySelector('.opp-score').addEventListener(ev, computeTab4);
  });
  attachAutocomplete(div.querySelector('.opp-name'), () => playerHistory);
  const roleEl = div.querySelector('.opp-role');
  roleEl.addEventListener('change', () => { enforceOya4(roleEl); computeTab4(); });
  el('opponents4').appendChild(div);
}

function addAutoOpp4(idx) {
  const div = document.createElement('div');
  div.className = 'opp-row opp-row-auto';
  div.dataset.auto = 'true';
  div.innerHTML = `
    <input class="opp-name player-name-input" placeholder="相手${idx}" autocomplete="off">
    <input class="opp-score score-num" type="number" value="0" readonly tabindex="-1">
    <select class="opp-role">
      <option value="ko">子</option>
      <option value="oya">親</option>
    </select>
    <span class="opp-del-placeholder auto-badge-cell"><span class="auto-badge">自動</span></span>
  `;
  ['input', 'change'].forEach(ev =>
    div.querySelector('.opp-name').addEventListener(ev, computeTab4)
  );
  attachAutocomplete(div.querySelector('.opp-name'), () => playerHistory);
  const roleEl = div.querySelector('.opp-role');
  roleEl.addEventListener('change', () => { enforceOya4(roleEl); computeTab4(); });
  el('opponents4').appendChild(div);
}

function updateDeleteButtons4() {
  const manualRows = document.querySelectorAll('#opponents4 .opp-row:not([data-auto])');
  const show = manualRows.length > 1;
  manualRows.forEach(row => {
    const btn = row.querySelector('.opp-del-btn');
    if (btn) btn.style.display = show ? '' : 'none';
  });
}

function updateAddButton4() {
  const hasAuto = !!document.querySelector('#opponents4 .opp-row[data-auto]');
  el('add-opp4').style.display = hasAuto ? 'none' : '';
}

function enforceOya4(changedEl) {
  if (changedEl.value !== 'oya') return;
  const myRole = el('my-role4');
  if (myRole !== changedEl) myRole.value = 'ko';
  document.querySelectorAll('#opponents4 .opp-role').forEach(sel => {
    if (sel !== changedEl) sel.value = 'ko';
  });
}

addOppRow4(++oppIdx4);
updateDeleteButtons4();

el('add-opp4').addEventListener('click', () => {
  addOppRow4(++oppIdx4);
  addAutoOpp4(++oppIdx4);
  updateDeleteButtons4();
  updateAddButton4();
  computeTab4();
});
['input', 'change'].forEach(ev => {
  el('honba4').addEventListener(ev, computeTab4);
  el('kyoutaku4').addEventListener(ev, computeTab4);
  el('my-score4').addEventListener(ev, computeTab4);
});
el('my-role4').addEventListener('change', () => { enforceOya4(el('my-role4')); computeTab4(); });
el('tie4').addEventListener('change', computeTab4);
computeTab4();
