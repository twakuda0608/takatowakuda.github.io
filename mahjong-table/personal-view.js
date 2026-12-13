/**
 * 麻雀テーブル 個人端末表示（子機ビュー: ?view=personal&room=...）
 */

export function createPersonalController(ctx) {
  let personalSeatIndex = Number(localStorage.getItem(`mahjong_personal_seat_${ctx.getTableRoomId()}`) ?? -1);
  let personalRoomLoaded = false;
  let personalDiffOn = false;
  let personalPendingMove = null;
  let personalActiveMove = null;
  let personalMoveResizeTimer = null;
  let personalScoreOverrides = null;
  let personalStateOverride = null;
  let personalResultIntroShown = false;
  let personalResultIntroTimer = null;
  let personalActionRequests = { riichi: null, agari: null };
  let personalAgariOpen = false;
  let personalAgariInput = { winType: 'ron', dealerIdx: -1, hanIdx: -1, fu: -1, confirm: false };
  let personalAgariDealerPrompt = false;
  let personalYakumanOpen = false;
  let personalAgariScrollTop = 0;
  let personalKichaObserver = null;

  function fmtPersonalScore(score) {
    return Number(score || 0).toLocaleString();
  }

  function escPersonal(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function buildPointFlows(deltas) {
    const positives = [];
    const negatives = [];
    deltas.forEach((raw, idx) => {
      const amount = Number(raw || 0);
      if (amount > 0) positives.push({ idx, amount });
      if (amount < 0) negatives.push({ idx, amount: -amount });
    });
    const flows = [];
    let pi = 0;
    let ni = 0;
    while (pi < positives.length && ni < negatives.length) {
      const amount = Math.min(positives[pi].amount, negatives[ni].amount);
      if (amount > 0) {
        flows.push({ from: negatives[ni].idx, to: positives[pi].idx, amount });
      }
      positives[pi].amount -= amount;
      negatives[ni].amount -= amount;
      if (positives[pi].amount <= 0) pi++;
      if (negatives[ni].amount <= 0) ni++;
    }
    return flows;
  }

  function rectCenter(el) {
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2
    };
  }

  function personalFxBounds() {
    const view = document.getElementById('personalView');
    const rect = view?.getBoundingClientRect();
    return {
      left: (rect?.left || 0) + 12,
      right: (rect?.right || innerWidth) - 12,
      top: (rect?.top || 0) + 12,
      bottom: (rect?.bottom || innerHeight) - 12,
    };
  }

  function clampPersonalPoint(point, pad = 18) {
    const b = personalFxBounds();
    return {
      x: Math.min(b.right - pad, Math.max(b.left + pad, point.x)),
      y: Math.min(b.bottom - pad, Math.max(b.top + pad, point.y)),
    };
  }

  function personalDeltaLabelPoint(card) {
    const rect = card.getBoundingClientRect();
    const pos = card.dataset.seatPos;
    let point;
    const tight = innerHeight < 430;
    const offset = tight ? 6 : 14;
    if (pos === 'bottom') {
      point = { x: rect.left + rect.width / 2, y: rect.top - offset };
    } else if (pos === 'top') {
      point = { x: rect.left + rect.width / 2, y: rect.bottom + offset };
    } else if (pos === 'left') {
      point = { x: rect.right + offset, y: rect.top + rect.height / 2 };
    } else if (pos === 'right') {
      point = { x: rect.left - offset, y: rect.top + rect.height / 2 };
    } else {
      point = rectCenter(card);
    }
    return clampPersonalPoint(point, 32);
  }

  function personalOuterElbow(start, end) {
    const a = { x: end.x, y: start.y };
    const b = { x: start.x, y: end.y };
    const cx = innerWidth / 2;
    const cy = innerHeight / 2;
    const da = Math.hypot(a.x - cx, a.y - cy);
    const db = Math.hypot(b.x - cx, b.y - cy);
    return clampPersonalPoint(db > da ? b : a, 10);
  }

  function isPersonalOppositeSeat(fromPos, toPos) {
    return (fromPos === 'left' && toPos === 'right')
      || (fromPos === 'right' && toPos === 'left')
      || (fromPos === 'top' && toPos === 'bottom')
      || (fromPos === 'bottom' && toPos === 'top');
  }

  function setPersonalScoreText(idx, score) {
    const el = document.querySelector(`.personal-score[data-score-idx="${idx}"]`);
    if (el) {
      const text = fmtPersonalScore(score);
      el.textContent = text;
      el.classList.toggle('long-score', text.length >= 7);
    }
  }

  function animatePersonalScores(scoresBefore, deltas) {
    if (!Array.isArray(scoresBefore) || !Array.isArray(deltas)) return;
    const duration = 1100;
    const startAt = performance.now();
    const finalScores = scoresBefore.map((score, i) => Number(score || 0) + Number(deltas[i] || 0));
    const tick = now => {
      const t = Math.min(1, (now - startAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      scoresBefore.forEach((score, i) => {
        const next = Math.round((Number(score || 0) + (finalScores[i] - Number(score || 0)) * eased) / 100) * 100;
        setPersonalScoreText(i, next);
      });
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        personalScoreOverrides = null;
        finalScores.forEach((score, i) => setPersonalScoreText(i, score));
      }
    };
    requestAnimationFrame(tick);
  }

  function personalTimeline() {
    const state = ctx.getState();
    const tableRoundLog = ctx.getTableRoundLog();
    const n = state.players.length;
    const initial = tableRoundLog.length && Array.isArray(tableRoundLog[0]?.scoresBefore)
      ? tableRoundLog[0].scoresBefore.slice(0, n).map(score => Number(score || 0))
      : Array(n).fill(25000);
    const timeline = [initial.slice()];
    const cur = initial.slice();
    tableRoundLog.forEach(ev => {
      const deltas = Array.isArray(ev.deltas) ? ev.deltas : [];
      for (let i = 0; i < n; i++) cur[i] += Number(deltas[i] || 0);
      timeline.push(cur.slice());
    });
    return timeline;
  }

  function buildPersonalGraph(timeline) {
    const state = ctx.getState();
    const n = state.players.length;
    const W = 360, H = 180, PX = 28, PY = 18;
    const iW = W - PX * 2;
    const iH = H - PY * 2;
    const steps = Math.max(1, timeline.length - 1);
    const all = timeline.flat();
    let minS = Math.min(...all);
    let maxS = Math.max(...all);
    const rng = (maxS - minS) || 5000;
    minS -= rng * 0.08;
    maxS += rng * 0.08;
    const yRng = maxS - minS || 1;
    const tx = i => PX + iW * (i / steps);
    const ty = s => PY + (1 - (s - minS) / yRng) * iH;
    let svg = '<line x1="28" y1="90" x2="332" y2="90" stroke="rgba(255,255,255,0.1)" stroke-width="1" stroke-dasharray="4 4"/>';
    for (let pi = 0; pi < n; pi++) {
      const color = ctx.PERSONAL_COLORS[pi] || '#fff';
      const pts = timeline.map((row, ri) => `${tx(ri).toFixed(1)},${ty(row[pi]).toFixed(1)}`).join(' ');
      svg += `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
      timeline.forEach((row, ri) => {
        svg += `<circle cx="${tx(ri).toFixed(1)}" cy="${ty(row[pi]).toFixed(1)}" r="2.4" fill="${color}" stroke="rgba(0,0,0,0.5)" stroke-width="0.8"/>`;
      });
    }
    return `<svg viewBox="0 0 ${W} ${H}" class="personal-result-graph" preserveAspectRatio="none">${svg}</svg>`;
  }

  function renderPersonalGraphLegend() {
    const state = ctx.getState();
    return `
      <div class="personal-graph-legend">
        ${state.players.map((p, i) => `
          <div class="personal-graph-legend-item" style="--p-color:${ctx.PERSONAL_COLORS[i] || '#fff'}">
            <span class="personal-graph-legend-dot"></span>
            <span class="personal-graph-legend-name">${escPersonal(p.name)}</span>
          </div>
        `).join('')}
      </div>`;
  }

  function personalStats() {
    const state = ctx.getState();
    const tableRoundLog = ctx.getTableRoundLog();
    const riichiCounts = ctx.getRiichiCounts();
    const stats = state.players.map(() => ({ ron: 0, tsumo: 0, houju: 0, riichi: 0 }));
    tableRoundLog.forEach(ev => {
      if (ev.type !== 'agari') return;
      const winners = ev.winnerIdxs || (Number.isInteger(ev.winnerIdx) ? [ev.winnerIdx] : []);
      winners.forEach(idx => {
        if (idx < 0 || !stats[idx]) return;
        if (ev.winType === 'tsumo') stats[idx].tsumo++;
        else stats[idx].ron++;
      });
      if (ev.winType === 'ron' && ev.loserIdx >= 0 && stats[ev.loserIdx]) stats[ev.loserIdx].houju++;
    });
    riichiCounts.forEach((count, i) => { if (stats[i]) stats[i].riichi = Number(count || 0); });
    return stats;
  }

  function personalRoundHistory() {
    const state = ctx.getState();
    const tableRoundLog = ctx.getTableRoundLog();
    const myIdx = Number.isInteger(personalSeatIndex) ? personalSeatIndex : -1;
    return tableRoundLog.map((ev, i) => {
      const deltas = Array.isArray(ev.deltas) ? ev.deltas : [];
      const myDelta = Number(deltas[myIdx] || 0);
      const winners = ev.winnerIdxs || (Number.isInteger(ev.winnerIdx) ? [ev.winnerIdx] : []);
      const winnerNames = winners.map(idx => state.players[idx]?.name || `P${idx + 1}`).join('・');
      const loserName = ev.loserIdx >= 0 ? (state.players[ev.loserIdx]?.name || `P${ev.loserIdx + 1}`) : '';
      let role = '';
      let detail = '';
      if (ev.type === 'agari') {
        const winType = ev.winType === 'tsumo' ? 'ツモ' : 'ロン';
        role = `${winnerNames} ${winType}`;
        detail = ev.winType === 'ron' && loserName ? `${loserName} 放銃` : '全員支払い';
        if (winners.includes(myIdx)) role = `自分の和了 ${winType}`;
        else if (ev.winType === 'ron' && ev.loserIdx === myIdx) role = '自分の放銃';
      } else if (ev.type === 'ryukyoku') {
        const tenpai = Array.isArray(ev.tenpai) ? ev.tenpai : [];
        const tenpaiNames = tenpai.map((v, idx) => v ? state.players[idx]?.name : null).filter(Boolean);
        role = '流局';
        detail = tenpaiNames.length ? `${tenpaiNames.join('・')} 聴牌` : '全員ノーテン';
      } else if (ev.type === 'chonbo') {
        const playerName = ev.playerIdx >= 0 ? (state.players[ev.playerIdx]?.name || `P${ev.playerIdx + 1}`) : '';
        role = ev.playerIdx === myIdx ? '自分のチョンボ' : 'チョンボ';
        detail = playerName;
      } else {
        role = '記録';
        detail = '';
      }
      const deltaClass = myDelta > 0 ? 'plus' : myDelta < 0 ? 'minus' : '';
      const itemClass = myDelta > 0 ? 'my-plus' : myDelta < 0 ? 'my-minus' : '';
      return {
        idx: i,
        roundLabel: ev.roundLabel || `${i + 1}局`,
        role,
        detail,
        myDelta,
        deltaClass,
        itemClass,
      };
    }).reverse();
  }

  function renderPersonalHistory() {
    const history = personalRoundHistory();
    if (!history.length) return '<div class="personal-history-empty">履歴なし</div>';
    return history.map(item => `
      <div class="personal-history-item ${item.itemClass}">
        <div class="personal-history-head">
          <span class="personal-history-round">${escPersonal(item.roundLabel)}</span>
          <span class="personal-history-delta ${item.deltaClass}">${item.myDelta > 0 ? '+' : ''}${fmtPersonalScore(item.myDelta)}</span>
        </div>
        <div class="personal-history-role">${escPersonal(item.role)}</div>
        <div class="personal-history-detail">${escPersonal(item.detail)}</div>
      </div>
    `).join('');
  }

  function personalFuOptions(hanIdx) {
    return [
      [30, 40, 50, 60, 70, 80, 90, 100, 110],
      [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110],
      [20, 25, 30, 40, 50, 60],
      [20, 25, 30],
    ][hanIdx] || [];
  }

  function personalFuAllowed(hanIdx, fu) {
    if (personalAgariInput.winType === 'tsumo' && hanIdx === 1 && fu === 25) return false;
    if (personalAgariInput.winType === 'ron' && ((hanIdx === 1 && fu === 20) || (hanIdx === 2 && fu === 20) || (hanIdx === 3 && fu === 20))) return false;
    return true;
  }

  function renderPersonalAgariTree() {
    const low = [0, 1, 2, 3].map(hi => `
      <div class="han-group">
        <div class="han-row${personalAgariInput.hanIdx === hi ? ' sel open' : ''}" data-p-han="${hi}">
          <span class="arr">▶</span>${hi + 1}翻
        </div>
        <div class="fu-children${personalAgariInput.hanIdx === hi ? ' open' : ''}">
          ${personalFuOptions(hi).filter(fu => personalFuAllowed(hi, fu)).map(fu => `
            <div class="fu-row${personalAgariInput.hanIdx === hi && personalAgariInput.fu === fu ? ' sel' : ''}" data-p-fu="${fu}">
              <span class="fu-dot"></span>${fu}符
            </div>
          `).join('')}
        </div>
      </div>`).join('');
    const limits = ctx.HAN_DEFS.slice(4, 9).map((def, i) => {
      const idx = i + 4;
      return `<div class="han-row limit-row${personalAgariInput.hanIdx === idx ? ' sel' : ''}" data-p-limit="${idx}">${def.name}</div>`;
    }).join('');
    const yakuman = `
      <div class="han-group">
        <div class="han-row yakuman-folder${personalYakumanOpen || personalAgariInput.hanIdx >= 9 ? ' open' : ''}" data-p-folder="yakuman"><span class="arr">▶</span>二倍以上</div>
        <div class="fu-children${personalYakumanOpen || personalAgariInput.hanIdx >= 9 ? ' open' : ''}">
          ${ctx.HAN_DEFS.slice(9).map((def, i) => {
            const idx = i + 9;
            return `<div class="han-row limit-row${personalAgariInput.hanIdx === idx ? ' sel' : ''}" data-p-limit="${idx}">${def.name}</div>`;
          }).join('')}
        </div>
      </div>`;
    return `${low}${limits}${yakuman}`;
  }

  function personalAgariReady() {
    const def = ctx.HAN_DEFS[personalAgariInput.hanIdx];
    return !!def
      && (def.needsFu ? personalAgariInput.fu >= 0 : true)
      && (personalAgariInput.winType === 'tsumo' || personalAgariInput.dealerIdx >= 0);
  }

  function personalAgariHandReady() {
    const def = ctx.HAN_DEFS[personalAgariInput.hanIdx];
    return !!def && (def.needsFu ? personalAgariInput.fu >= 0 : true);
  }

  function maybePersonalAgariConfirm() {
    if (personalAgariReady()) {
      personalAgariDealerPrompt = false;
      personalAgariInput.confirm = true;
    } else if (personalAgariInput.winType === 'ron' && personalAgariHandReady() && personalAgariInput.dealerIdx < 0) {
      personalAgariDealerPrompt = true;
    }
  }

  function calcPersonalAgariPreview() {
    const state = ctx.getState();
    const winnerIdx = personalSeatIndex;
    const def = ctx.HAN_DEFS[personalAgariInput.hanIdx];
    if (!def) return null;
    let base = def.needsFu
      ? personalAgariInput.fu * Math.pow(2, def.han + 2)
      : def.base;
    if (def.needsFu && base > 2000) base = 2000;
    const isParent = state.players[winnerIdx]?.wind === '東';
    const honba = state.honba;
    const riichiPot = state.kyotaku * 1000;
    const deltas = [0, 0, 0, 0];
    let scoreText = '';
    if (personalAgariInput.winType === 'ron') {
      const pay = isParent ? ctx.roundUp100(base * 6) : ctx.roundUp100(base * 4);
      const honbaPay = honba * 300;
      deltas[winnerIdx] += pay + honbaPay + riichiPot;
      deltas[personalAgariInput.dealerIdx] -= pay + honbaPay;
      scoreText = `${pay.toLocaleString()}点${honba ? ` +${honbaPay}(本場)` : ''}`;
    } else if (isParent) {
      const each = ctx.roundUp100(base * 2);
      const honbaEach = honba * 100;
      let get = riichiPot;
      for (let i = 0; i < 4; i++) {
        if (i === winnerIdx) continue;
        deltas[i] -= each + honbaEach;
        get += each + honbaEach;
      }
      deltas[winnerIdx] = get;
      scoreText = `オール${each.toLocaleString()}点${honba ? ` +${honbaEach}(本場)` : ''}`;
    } else {
      const parentPay = ctx.roundUp100(base * 2);
      const childPay = ctx.roundUp100(base);
      const honbaEach = honba * 100;
      let get = riichiPot;
      for (let i = 0; i < 4; i++) {
        if (i === winnerIdx) continue;
        const pay = (state.players[i]?.wind === '東' ? parentPay : childPay) + honbaEach;
        deltas[i] -= pay;
        get += pay;
      }
      deltas[winnerIdx] = get;
      scoreText = `親${parentPay.toLocaleString()} / 子${childPay.toLocaleString()}`;
      if (honba) scoreText += ` +${honbaEach}(本場)`;
    }
    const hanName = def.needsFu ? `${def.han}翻${personalAgariInput.fu}符` : def.name;
    return { deltas, scoreText, hanName, riichiPot };
  }

  function renderPersonalAgariConfirm() {
    const state = ctx.getState();
    const preview = calcPersonalAgariPreview();
    if (!preview) return '';
    return `
      <div class="ag-result" style="margin-bottom:0">
        <div class="ag-result-hl">${escPersonal(preview.hanName)}　${escPersonal(preview.scoreText)}</div>
        ${preview.deltas.map((d, i) => {
          if (!d) return '';
          const after = Number(state.players[i]?.score || 0) + d;
          const sign = d > 0 ? '+' : '';
          const col = d > 0 ? '#4ade80' : '#f87171';
          return `<div>${escPersonal(state.players[i]?.wind || '')}: ${Number(state.players[i]?.score || 0).toLocaleString()} → <b>${after.toLocaleString()}</b> <span style="color:${col}">(${sign}${d.toLocaleString()})</span></div>`;
        }).join('')}
        ${preview.riichiPot > 0 ? `<div style="color:rgba(255,255,255,0.4);font-size:11px;margin-top:4px">リーチ棒 +${preview.riichiPot.toLocaleString()}</div>` : ''}
      </div>`;
  }

  function renderPersonalAgariModal() {
    if (!personalAgariOpen) return '';
    const state = ctx.getState();
    const me = state.players[personalSeatIndex] || {};
    const canSend = personalAgariReady();
    return `
      <div class="personal-agari-modal">
        <div class="personal-agari-card">
          <div class="personal-agari-head">${escPersonal(me.name || '')} の和了</div>
          ${personalAgariInput.confirm ? `
            ${renderPersonalAgariConfirm()}
            <div class="personal-agari-actions">
              <button class="ag-apply" id="personalAgariSend" ${canSend ? '' : 'disabled'}>適用</button>
              <button class="ag-cancel" id="personalAgariBack">戻る</button>
            </div>
          ` : `
          <div class="personal-agari-sec">
            <div class="personal-agari-label">和了方法</div>
            <div class="personal-agari-row">
              <button class="wtype${personalAgariInput.winType === 'ron' ? ' sel' : ''}" data-p-win="ron">ロン</button>
              <button class="wtype${personalAgariInput.winType === 'tsumo' ? ' sel' : ''}" data-p-win="tsumo">ツモ</button>
            </div>
          </div>
          ${personalAgariInput.winType === 'ron' ? `
            <div class="personal-agari-sec${personalAgariDealerPrompt ? ' needs-input' : ''}" id="personalDealerSec">
              <div class="personal-agari-label">放銃者</div>
              <div class="psel-col">
                ${state.players.map((p, i) => i === personalSeatIndex ? '' : `
                  <button class="psel${personalAgariInput.dealerIdx === i ? ' sel' : ''}" data-p-dealer="${i}">
                    <span style="font-size:11px;opacity:0.5;font-weight:600;min-width:14px;text-align:center">${escPersonal(p.wind)}</span>
                    <span style="font-size:14px;font-weight:800">${escPersonal(p.name)}</span>
                  </button>
                `).join('')}
              </div>
              <div class="dealer-hint">放銃者の選択</div>
            </div>` : ''}
          <div class="personal-agari-sec">
            <div class="personal-agari-label">飜数</div>
            <div class="han-tree personal-agari-tree">${renderPersonalAgariTree()}</div>
          </div>
          <div class="personal-agari-actions">
            <button class="ag-apply" id="personalAgariSend" ${canSend ? '' : 'disabled'}>適用</button>
            <button class="ag-cancel" id="personalAgariClose">閉じる</button>
          </div>
          `}
        </div>
      </div>`;
  }

  async function sendPersonalRequest(type, extra = {}) {
    const roomId = ctx.getTableRoomId();
    if (!ctx.isPersonalView || !roomId || personalSeatIndex < 0 || personalSeatIndex > 3) return;
    return ctx.sendRoomRequest(roomId, {
      type,
      seatIndex: personalSeatIndex,
      ...extra
    });
  }

  async function cancelPersonalRequest(targetType) {
    const targetRequestId = personalActionRequests[targetType];
    await sendPersonalRequest('cancel', { targetType, targetRequestId: targetRequestId || '' });
    personalActionRequests[targetType] = null;
    renderPersonalView();
  }

  function bindPersonalAgariModal() {
    if (!personalAgariOpen) return;
    const agariCard = document.querySelector('.personal-agari-card');
    if (agariCard) agariCard.scrollTop = personalAgariScrollTop;
    if (personalAgariDealerPrompt) {
      document.getElementById('personalDealerSec')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    const rerenderPersonalAgari = () => {
      const card = document.querySelector('.personal-agari-card');
      personalAgariScrollTop = card ? card.scrollTop : 0;
      renderPersonalView();
    };
    document.getElementById('personalAgariClose')?.addEventListener('click', () => {
      personalAgariOpen = false;
      personalAgariDealerPrompt = false;
      personalAgariScrollTop = 0;
      renderPersonalView();
    });
    document.getElementById('personalAgariBack')?.addEventListener('click', () => {
      personalAgariInput.confirm = false;
      rerenderPersonalAgari();
    });
    document.querySelectorAll('[data-p-win]').forEach(btn => {
      btn.addEventListener('click', () => {
        personalAgariInput.winType = btn.dataset.pWin;
        personalAgariInput.dealerIdx = -1;
        personalAgariInput.confirm = false;
        personalAgariDealerPrompt = false;
        if (personalAgariInput.hanIdx >= 0 && ctx.HAN_DEFS[personalAgariInput.hanIdx]?.needsFu && !personalFuAllowed(personalAgariInput.hanIdx, personalAgariInput.fu)) {
          personalAgariInput.fu = -1;
        }
        maybePersonalAgariConfirm();
        rerenderPersonalAgari();
      });
    });
    document.querySelectorAll('[data-p-dealer]').forEach(btn => {
      btn.addEventListener('click', () => {
        personalAgariInput.dealerIdx = Number(btn.dataset.pDealer);
        personalAgariDealerPrompt = false;
        maybePersonalAgariConfirm();
        rerenderPersonalAgari();
      });
    });
    document.querySelectorAll('[data-p-han]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.pHan);
        personalAgariInput.hanIdx = personalAgariInput.hanIdx === idx ? -1 : idx;
        personalAgariInput.fu = -1;
        personalAgariInput.confirm = false;
        personalAgariDealerPrompt = false;
        personalYakumanOpen = false;
        rerenderPersonalAgari();
      });
    });
    document.querySelectorAll('[data-p-fu]').forEach(btn => {
      btn.addEventListener('click', () => {
        personalAgariInput.fu = Number(btn.dataset.pFu);
        maybePersonalAgariConfirm();
        rerenderPersonalAgari();
      });
    });
    document.querySelectorAll('[data-p-limit]').forEach(btn => {
      btn.addEventListener('click', () => {
        personalAgariInput.hanIdx = Number(btn.dataset.pLimit);
        personalAgariInput.fu = -1;
        personalYakumanOpen = personalAgariInput.hanIdx >= 9;
        maybePersonalAgariConfirm();
        rerenderPersonalAgari();
      });
    });
    document.querySelectorAll('[data-p-folder]').forEach(btn => {
      btn.addEventListener('click', () => {
        personalYakumanOpen = !personalYakumanOpen;
        rerenderPersonalAgari();
      });
    });
    document.getElementById('personalAgariSend')?.addEventListener('click', () => {
      const sendBtn = document.getElementById('personalAgariSend');
      if (!sendBtn || sendBtn.disabled) return;
      sendBtn.disabled = true;
      sendBtn.textContent = '送信中';
      sendPersonalRequest('agari', {
        winType: personalAgariInput.winType,
        dealerIdx: personalAgariInput.winType === 'ron' ? personalAgariInput.dealerIdx : -1,
        hanIdx: personalAgariInput.hanIdx,
        fu: personalAgariInput.fu,
      }).then(id => {
        personalActionRequests.agari = id || true;
        personalAgariOpen = false;
        personalAgariScrollTop = 0;
        renderPersonalView();
      }).catch(() => {
        sendBtn.disabled = false;
        sendBtn.textContent = '適用';
      });
    });
  }

  function renderPersonalResult() {
    const root = document.getElementById('personalView');
    if (!root) return;
    const state = ctx.getState();
    const sorted = state.players
      .map((p, i) => ({ ...p, idx: i }))
      .sort((a, b) => b.score - a.score);
    const timeline = personalTimeline();
    const stats = personalStats();
    root.innerHTML = `
      <div class="personal-result-shell">
        <section class="personal-result-panel scrollable">
          <div class="personal-result-title">対局結果</div>
          <div class="personal-result-list">
            ${sorted.map((p, i) => `
              <div class="personal-result-row">
                <span class="personal-result-rank">${i + 1}位</span>
                <span class="personal-result-name">${escPersonal(p.name)}</span>
                <span class="personal-result-score">${fmtPersonalScore(p.score)}</span>
              </div>
            `).join('')}
          </div>
          <div class="personal-stat-table-wrap">
            <div class="personal-result-title" style="font-size:clamp(15px,3.6vh,22px);margin-bottom:6px">統計</div>
            <table class="personal-stat-table">
              <thead>
                <tr><th>名前</th><th>ロン</th><th>ツモ</th><th>放銃</th><th>リーチ</th></tr>
              </thead>
              <tbody>
                ${state.players.map((p, i) => {
                  const s = stats[i];
                  return `<tr>
                    <td>
                      <span class="personal-stat-player" style="--p-color:${ctx.PERSONAL_COLORS[i] || '#fff'}">
                        <span class="personal-stat-dot"></span>
                        <span class="personal-stat-player-name">${escPersonal(p.name)}</span>
                      </span>
                    </td>
                    <td>${s.ron}</td>
                    <td>${s.tsumo}</td>
                    <td>${s.houju}</td>
                    <td>${s.riichi}</td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
          <div class="personal-history-wrap">
            <div class="personal-result-title" style="font-size:clamp(15px,3.6vh,22px);margin-bottom:0">ラウンド履歴</div>
            ${renderPersonalHistory()}
          </div>
        </section>
        <section class="personal-result-panel">
          <div class="personal-result-title">スコア推移</div>
          ${renderPersonalGraphLegend()}
          ${buildPersonalGraph(timeline)}
        </section>
      </div>
      <div class="portrait-hint">横向きにしてください<br>この画面は横向き専用です</div>`;
  }

  function renderPersonalResultIntro() {
    const root = document.getElementById('personalView');
    if (!root) return;
    const state = ctx.getState();
    const sorted = state.players
      .map((p, i) => ({ ...p, idx: i }))
      .sort((a, b) => b.score - a.score);
    root.innerHTML = `
      <div class="personal-result-intro">
        <div class="personal-result-intro-inner">
          <div class="personal-result-intro-title">最終順位</div>
          <div class="personal-result-intro-list">
            ${sorted.map((p, i) => `
              <div class="personal-result-intro-row" style="--rank-delay:${i * 520}ms">
                <span class="personal-result-intro-rank">${i + 1}位</span>
                <span class="personal-result-intro-name">${escPersonal(p.name)}</span>
                <span class="personal-result-intro-score">${fmtPersonalScore(p.score)}</span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
      <div class="portrait-hint">横向きにしてください<br>この画面は横向き専用です</div>`;
  }

  function drawPersonalPointMoveFx(deltas, moveInfo = null) {
    if (!ctx.isPersonalView || !Array.isArray(deltas)) return;
    const root = document.getElementById('personalView');
    if (!root) return;
    const flows = buildPointFlows(deltas).slice(0, 8);
    if (!flows.length) return;
    const layer = root.querySelector('.personal-fx-layer');
    if (!layer) return;
    layer.innerHTML = '';
    const drawSegment = (start, end, hasHead = true, delay = 0, duration = 720) => {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const length = Math.hypot(dx, dy);
      if (length < 16) return;
      const angle = Math.atan2(dy, dx) * 180 / Math.PI;
      const arrow = document.createElement('div');
      arrow.className = `personal-move-arrow${hasHead ? '' : ' no-head'}`;
      arrow.style.left = `${start.x}px`;
      arrow.style.top = `${start.y}px`;
      arrow.style.width = `${Math.max(0, length - (hasHead ? 10 : 0))}px`;
      arrow.style.transform = `rotate(${angle}deg) scaleX(0)`;
      layer.appendChild(arrow);
      arrow.animate([
        { transform: `rotate(${angle}deg) scaleX(0)`, opacity: 1 },
        { transform: `rotate(${angle}deg) scaleX(1)`, opacity: 1 }
      ], {
        duration,
        delay,
        easing: 'cubic-bezier(.2,.7,.2,1)',
        fill: 'forwards'
      });
    };
    flows.forEach(() => {});
    flows.forEach(flow => {
      const fromCard = root.querySelector(`.personal-score-card[data-player-idx="${flow.from}"]`);
      const toCard = root.querySelector(`.personal-score-card[data-player-idx="${flow.to}"]`);
      if (!fromCard || !toCard) return;
      const fromPos = fromCard.dataset.seatPos;
      const toPos = toCard.dataset.seatPos;
      const from = rectCenter(fromCard);
      const to = rectCenter(toCard);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const angleRad = Math.atan2(dy, dx);
      const startPad = 44;
      const endPad = 44;
      const start = clampPersonalPoint({
        x: from.x + Math.cos(angleRad) * startPad,
        y: from.y + Math.sin(angleRad) * startPad
      }, 12);
      const end = clampPersonalPoint({
        x: to.x - Math.cos(angleRad) * endPad,
        y: to.y - Math.sin(angleRad) * endPad
      }, 12);
      const isCornerMove = Math.abs(dx) > 80 && Math.abs(dy) > 80;
      const isTsumoToWinner = moveInfo?.winType === 'tsumo'
        && Number(moveInfo.winnerIdx) === flow.to;
      const useElbow = isTsumoToWinner
        ? !isPersonalOppositeSeat(fromPos, toPos)
        : isCornerMove;
      if (useElbow) {
        const corner = personalOuterElbow(start, end);
        drawSegment(start, corner, false, 0, 430);
        drawSegment(corner, end, true, 430, 430);
      } else {
        drawSegment(start, end, true, 0, 720);
      }
    });
    deltas.forEach((raw, idx) => {
      const amount = Number(raw || 0);
      if (!amount) return;
      const card = root.querySelector(`.personal-score-card[data-player-idx="${idx}"]`);
      if (!card) return;
      const center = personalDeltaLabelPoint(card);
      const label = document.createElement('div');
      label.className = `personal-move-label ${amount > 0 ? 'plus' : 'minus'}`;
      label.textContent = `${amount > 0 ? '+' : ''}${fmtPersonalScore(amount)}`;
      label.style.left = `${center.x}px`;
      label.style.top = `${center.y}px`;
      layer.appendChild(label);
      label.animate([
        { opacity: 0, transform: 'translate(-50%, -50%) scale(0.88)' },
        { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
      ], {
        duration: 260,
        delay: 980,
        easing: 'ease-out',
        fill: 'forwards'
      });
    });
  }

  function showPersonalPointMove(deltas, scoresBefore = null, moveInfo = null) {
    if (!ctx.isPersonalView || !Array.isArray(deltas)) return;
    personalActiveMove = {
      deltas: deltas.slice(0, 4),
      moveInfo: moveInfo ? { ...moveInfo } : null
    };
    drawPersonalPointMoveFx(deltas, moveInfo);
    setTimeout(() => animatePersonalScores(scoresBefore, deltas), 1700);
    setTimeout(() => {
      const layer = document.getElementById('personalView')?.querySelector('.personal-fx-layer');
      if (layer) layer.innerHTML = '';
      personalActiveMove = null;
      personalStateOverride = null;
      renderPersonalView();
    }, 5000);
  }

  function redrawPersonalPointMoveOnResize() {
    if (!personalActiveMove) return;
    clearTimeout(personalMoveResizeTimer);
    personalMoveResizeTimer = setTimeout(() => {
      if (!personalActiveMove) return;
      drawPersonalPointMoveFx(personalActiveMove.deltas, personalActiveMove.moveInfo);
    }, 120);
  }

  function updatePersonalKichaPlacement() {
    if (!ctx.isPersonalView) return;
    const meCard = document.querySelector('.personal-score-card.is-me');
    if (!meCard) return;
    const kicha = meCard.querySelector('.personal-kicha-mark');
    if (!kicha) return;
    const isWide = window.matchMedia('(min-aspect-ratio: 1/1)').matches;
    if (isWide) {
      meCard.classList.remove('kicha-touch-bottom');
      return;
    }
    const rect = meCard.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    meCard.classList.toggle('kicha-touch-bottom', spaceBelow < 34);
  }

  window.addEventListener('resize', () => {
    redrawPersonalPointMoveOnResize();
    updatePersonalKichaPlacement();
  });
  window.addEventListener('orientationchange', () => {
    redrawPersonalPointMoveOnResize();
    updatePersonalKichaPlacement();
  });
  document.addEventListener('pointerup', () => {
    if (!personalDiffOn) return;
    personalDiffOn = false;
    renderPersonalView();
  });

  function applyRoomSnapshot(roomDoc) {
    const payload = roomDoc?.payload || roomDoc;
    if (!payload?.state || !Array.isArray(payload.state.players)) return;
    const state = ctx.getState();
    const s = payload.state;
    const previousPersonalState = {
      players: state.players.map(p => ({ ...p })),
      honba: state.honba,
      kyotaku: state.kyotaku,
      roundWind: state.roundWind,
      roundNum: state.roundNum,
    };
    const nextState = ctx.freshState();
    nextState.players = s.players.slice(0, 4).map((p, i) => ({
      score: Number(p.score ?? 25000),
      wind: ctx.WINDS.includes(p.wind) ? p.wind : ctx.WINDS[i],
      riichi: !!p.riichi,
      name: p.name || `P${i + 1}`,
    }));
    nextState.honba = Number(s.honba || 0);
    nextState.kyotaku = Number(s.kyotaku || 0);
    nextState.roundWind = Number(s.roundWind || 0);
    nextState.roundNum = Number(s.roundNum || 1);
    nextState.inEnchosen = !!s.inEnchosen;
    ctx.setState(nextState);

    const prevRoundLogLength = ctx.getTableRoundLog().length;
    const nextRoundLog = Array.isArray(payload.tableRoundLog) ? payload.tableRoundLog : [];
    const shouldAnimateMove = ctx.isPersonalView
      && personalRoomLoaded
      && nextRoundLog.length > prevRoundLogLength
      && nextRoundLog[nextRoundLog.length - 1]?.type === 'agari'
      && Array.isArray(nextRoundLog[nextRoundLog.length - 1]?.deltas);
    if (ctx.isPersonalView && personalRoomLoaded && nextRoundLog.length > prevRoundLogLength) {
      personalActionRequests = { riichi: null, agari: null };
    }
    ctx.setTableRoundLog(nextRoundLog);

    if (shouldAnimateMove) {
      const lastMove = nextRoundLog[nextRoundLog.length - 1];
      const beforeScores = Array.isArray(lastMove.scoresBefore)
        ? lastMove.scoresBefore.slice(0, 4).map(score => Number(score || 0))
        : null;
      if (beforeScores && beforeScores.length === 4) personalScoreOverrides = beforeScores;
      if (previousPersonalState.players.length === 4) {
        personalStateOverride = {
          ...previousPersonalState,
          players: previousPersonalState.players.map((p, i) => ({
            ...p,
            riichi: !!nextState.players[i]?.riichi,
            wind: nextState.players[i]?.wind || p.wind,
          })),
          honba: nextState.honba,
          kyotaku: nextState.kyotaku,
          roundWind: nextState.roundWind,
          roundNum: nextState.roundNum,
        };
      }
      personalPendingMove = {
        deltas: lastMove.deltas.slice(0, 4),
        scoresBefore: beforeScores,
        winType: lastMove.winType,
        winnerIdx: Number(lastMove.winnerIdx),
        token: Date.now()
      };
    }

    const rc = Array.isArray(payload.riichiCounts) ? payload.riichiCounts.slice(0, 4) : [0, 0, 0, 0];
    while (rc.length < 4) rc.push(0);
    ctx.setRiichiCounts(rc);

    let kiicha = Number.isInteger(payload.kiichaSlot) ? payload.kiichaSlot : nextState.players.findIndex(p => p.wind === '東');
    if (kiicha < 0) kiicha = 0;
    ctx.setKiichaSlot(kiicha);

    const pw = Array.isArray(payload.playerWinds) ? payload.playerWinds.slice(0, 4) : nextState.players.map(p => p.wind);
    while (pw.length < 4) pw.push(ctx.WINDS[pw.length]);
    ctx.setPlayerWinds(pw);

    const settings = payload.settings || {};
    ctx.applyRoomSettings(settings);

    personalRoomLoaded = true;
    const ended = !!(payload.gameEnded || roomDoc?.gameEnded);
    ctx.setTableGameEnded(ended);
    if (!ended) {
      personalResultIntroShown = false;
      if (personalResultIntroTimer) {
        clearTimeout(personalResultIntroTimer);
        personalResultIntroTimer = null;
      }
    }
    ctx.syncSettingsUI();
    ctx.renderStartWindBtns();
    document.getElementById('startScreen').style.display = 'none';
    document.querySelectorAll('.ag-overlay').forEach(el => { el.style.display = 'none'; });
    ctx.setBackFabVisible(false);
    ctx.render();
  }

  function renderPersonalView() {
    if (!ctx.isPersonalView) return;
    const root = document.getElementById('personalView');
    if (!root) return;
    const state = ctx.getState();
    const roomId = ctx.getTableRoomId();

    if (!personalRoomLoaded) {
      root.innerHTML = '<div class="personal-empty">卓に接続中</div>';
      return;
    }
    if (ctx.getTableGameEnded() && !personalPendingMove && !personalStateOverride) {
      if (!personalResultIntroShown) {
        renderPersonalResultIntro();
        if (!personalResultIntroTimer) {
          personalResultIntroTimer = setTimeout(() => {
            personalResultIntroShown = true;
            personalResultIntroTimer = null;
            renderPersonalView();
          }, 4300);
        }
        return;
      }
      try {
        renderPersonalResult();
      } catch {
        root.innerHTML = `<div class="personal-empty">対局終了<br>${state.players
          .slice()
          .sort((a, b) => b.score - a.score)
          .map((p, i) => `${i + 1}位 ${escPersonal(p.name)} ${fmtPersonalScore(p.score)}`)
          .join('<br>')}</div>`;
      }
      return;
    }
    if (personalSeatIndex < 0 || personalSeatIndex > 3) {
      root.innerHTML = `
        <div>
          <div class="personal-seat-grid">
            ${state.players.map((p, i) => `
              <button class="personal-seat-card" data-seat="${i}">
                <span class="personal-seat-name${String(p.name || '').length >= 8 ? ' long-name' : ''}">${escPersonal(p.name)}</span>
              </button>
            `).join('')}
          </div>
          <div class="portrait-hint">横向きにしてください<br>この画面は横向き専用です</div>
        </div>`;
      root.querySelectorAll('[data-seat]').forEach(btn => {
        btn.addEventListener('click', () => {
          personalSeatIndex = Number(btn.dataset.seat);
          localStorage.setItem(`mahjong_personal_seat_${roomId}`, String(personalSeatIndex));
          renderPersonalView();
        });
      });
      return;
    }

    const displayState = personalStateOverride || state;
    const displayPlayers = displayState.players || state.players;
    const me = displayPlayers[personalSeatIndex] || displayPlayers[0] || state.players[0];
    const seatPositions = [
      { pos: 'bottom', idx: personalSeatIndex },
      { pos: 'right', idx: (personalSeatIndex + 1) % 4 },
      { pos: 'top', idx: (personalSeatIndex + 2) % 4 },
      { pos: 'left', idx: (personalSeatIndex + 3) % 4 },
    ];
    const kiichaSlot = ctx.getKiichaSlot();
    const settingHakoshita = ctx.getSettingHakoshita();
    const settingHakoshitaRiichi = ctx.getSettingHakoshitaRiichi();

    const cardHtml = ({ pos, idx }) => {
      const p = displayPlayers[idx] || state.players[idx] || {};
      const livePlayer = state.players[idx] || p;
      const isMe = idx === personalSeatIndex;
      const displayScore = Array.isArray(personalScoreOverrides)
        ? Number(personalScoreOverrides[idx] || 0)
        : Number(p.score || 0);
      const diff = Number(me.score || 0) - Number(p.score || 0);
      const scoreText = personalDiffOn && !isMe
        ? `${diff >= 0 ? '+' : ''}${fmtPersonalScore(diff)}`
        : fmtPersonalScore(displayScore);
      const isLongScore = scoreText.length >= 7;
      const diffClass = personalDiffOn && !isMe
        ? diff >= 0 ? ' diff-pos' : ' diff-neg'
        : '';
      const riichiPending = isMe && !!personalActionRequests.riichi;
      const isRiichi = !!livePlayer.riichi || riichiPending;
      const canPersonalRiichi = isMe && (isRiichi || !(settingHakoshita && !settingHakoshitaRiichi && Number(livePlayer.score || 0) < 1000));
      return `
        <div class="personal-seat ${pos}">
          <div class="personal-score-card ${pos}${isMe ? ' is-me' : ''}" data-player-idx="${idx}" data-seat-pos="${pos}">
            <div class="personal-score-card-inner">
              <div class="personal-name-line">
                <span class="personal-wind${p.wind === '東' ? ' east' : ''}">${escPersonal(p.wind)}</span>
                <span class="personal-name">${escPersonal(p.name)}</span>
              </div>
              <div class="personal-score-line">
                ${isMe ? `<button class="goal-btn" id="personalGoalBtn">目標</button>` : ''}
                <div class="personal-score${isLongScore ? ' long-score' : ''}${diffClass}" data-score-idx="${idx}" ${isMe ? 'id="personalAgariScore"' : ''}>${scoreText}</div>
                ${isMe ? `<button class="personal-diff-btn${personalDiffOn ? ' active' : ''}" id="personalDiffBtn" aria-label="点差"><span class="plus">+</span><span class="slash">/</span><span class="minus">−</span></button>` : ''}
              </div>
              <div class="personal-riichi-stick${isRiichi ? ' on' : ''}" aria-label="${isRiichi ? 'リーチ' : ''}"></div>
              ${isMe ? `
                <div class="personal-command-row">
                  <button class="personal-command-btn${isRiichi ? ' on' : ''}" id="personalRiichiBtn" ${canPersonalRiichi ? '' : 'disabled'}>リーチ</button>
                </div>` : ''}
            </div>
            ${idx === kiichaSlot ? `<span class="personal-kicha-mark">${escPersonal(ctx.ROUND_WINDS[displayState.roundWind])}</span>` : ''}
          </div>
        </div>`;
    };
    const opponents = seatPositions.filter(s => s.pos !== 'bottom');
    const meSeat = seatPositions.find(s => s.pos === 'bottom');

    root.innerHTML = `
      <div class="personal-shell">
        <div class="personal-top-bar">
          <div class="personal-board-info">
            <div class="personal-board-round">${ctx.GT_NAMES[ctx.getSettingGameType()]}　${ctx.ROUND_WINDS[displayState.roundWind]}${displayState.roundNum}局</div>
            <div class="personal-board-info-sub">${displayState.honba}本場　供託${displayState.kyotaku}本</div>
          </div>
          <button class="personal-action personal-seat-change-top" id="personalSeatChange">席変更</button>
        </div>
        <div class="personal-main-stage">
          <div class="personal-table-zone">
            ${opponents.map(cardHtml).join('')}
            <div class="personal-center-square"></div>
            ${meSeat ? cardHtml(meSeat) : ''}
          </div>
        </div>
        <div class="personal-fx-layer"></div>
        <div class="portrait-hint">横向きにしてください<br>この画面は横向き専用です</div>
      </div>
      ${renderPersonalAgariModal()}`;

    document.getElementById('personalSeatChange').addEventListener('click', () => {
      personalSeatIndex = -1;
      personalDiffOn = false;
      localStorage.removeItem(`mahjong_personal_seat_${roomId}`);
      renderPersonalView();
    });
    const diffBtn = document.getElementById('personalDiffBtn');
    if (diffBtn) {
      diffBtn.addEventListener('pointerdown', e => {
        e.preventDefault();
        personalDiffOn = true;
        renderPersonalView();
      });
    }
    const riichiBtn = document.getElementById('personalRiichiBtn');
    if (riichiBtn) {
      riichiBtn.addEventListener('click', () => {
        if (personalActionRequests.riichi || state.players[personalSeatIndex]?.riichi) {
          riichiBtn.disabled = true;
          riichiBtn.textContent = '取消中';
          cancelPersonalRequest('riichi').catch(() => {
            riichiBtn.disabled = false;
            riichiBtn.textContent = 'リーチ';
          });
          return;
        }
        riichiBtn.disabled = true;
        riichiBtn.textContent = '送信中';
        sendPersonalRequest('riichi')
          .then(id => {
            personalActionRequests.riichi = id || true;
            renderPersonalView();
          })
          .catch(() => {
            riichiBtn.disabled = false;
            riichiBtn.textContent = 'リーチ';
          });
      });
    }
    const goalBtn = document.getElementById('personalGoalBtn');
    if (goalBtn) {
      goalBtn.addEventListener('click', e => {
        e.stopPropagation();
        ctx.openGoalModal(personalSeatIndex);
      });
    }
    const agariScore = document.getElementById('personalAgariScore');
    if (agariScore) {
      agariScore.addEventListener('click', () => {
        if (personalActionRequests.agari) {
          cancelPersonalRequest('agari').catch(() => {
            personalActionRequests.agari = true;
            renderPersonalView();
          });
          return;
        }
        personalAgariOpen = true;
        personalAgariInput = { winType: 'ron', dealerIdx: -1, hanIdx: -1, fu: -1, confirm: false };
        personalAgariDealerPrompt = false;
        personalYakumanOpen = false;
        personalAgariScrollTop = 0;
        renderPersonalView();
      });
    }
    bindPersonalAgariModal();
    if (personalPendingMove) {
      const move = personalPendingMove;
      personalPendingMove = null;
      requestAnimationFrame(() => showPersonalPointMove(move.deltas, move.scoresBefore, move));
    }
    updatePersonalKichaPlacement();
    if (!personalKichaObserver && window.ResizeObserver) {
      personalKichaObserver = new ResizeObserver(() => {
        updatePersonalKichaPlacement();
      });
      personalKichaObserver.observe(root);
    }
  }

  function startPersonalSubscription() {
    const roomId = ctx.getTableRoomId();
    if (!ctx.isPersonalView || !roomId) return;
    ctx.subscribeRoom(roomId, snap => {
      if (!snap.exists()) {
        const root = document.getElementById('personalView');
        if (root) root.innerHTML = '<div class="personal-empty">卓が見つかりません<br>QRを読み直してください</div>';
        return;
      }
      applyRoomSnapshot(snap.data());
    }, () => {
      const root = document.getElementById('personalView');
      if (root) root.innerHTML = '<div class="personal-empty">接続できませんでした</div>';
    });
  }

  return {
    renderPersonalView,
    startPersonalSubscription,
    escPersonal
  };
}
