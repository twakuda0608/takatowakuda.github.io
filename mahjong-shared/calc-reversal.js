/**
 * 逆転計算・目標順位計算の純粋関数モジュール
 */

export function ceilTo100(x) {
  return x <= 0 ? 0 : Math.ceil(x / 100) * 100;
}

export const FU_BY_HAN_ALL = {
  1: [30, 40, 50, 60, 70, 80, 90, 100, 110],
  2: [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110],
  3: [20, 25, 30, 40, 50, 60],
  4: [20, 25, 30],
};

export const FU_BY_HAN_STANDARD = {
  1: [30, 40],
  2: [20, 25, 30, 40],
  3: [20, 25, 30, 40],
  4: [20, 25, 30],
};

export const MANGAN_PAY = {
  ronOya: 12000,
  ronKo: 8000,
  tsumoOya: 4000,
  tsumoKo: 2000,
};

export const ABOVE_MANGAN = {
  ronOya:   [[12000, '満貫'], [18000, '跳満'], [24000, '倍満'], [36000, '三倍満'], [48000, '役満'], [96000, '二倍役満']],
  ronKo:    [[8000, '満貫'], [12000, '跳満'], [16000, '倍満'], [24000, '三倍満'], [32000, '役満'], [64000, '二倍役満']],
  tsumoOya: [[4000, '満貫'], [6000, '跳満'], [8000, '倍満'], [12000, '三倍満'], [16000, '役満'], [32000, '二倍役満']],
  tsumoKo:  [[2000, '満貫'], [3000, '跳満'], [4000, '倍満'], [6000, '三倍満'], [8000, '役満'], [16000, '二倍役満']],
};

export function calcDealerPay(hand) {
  return (hand.han != null && hand.fu != null)
    ? Math.ceil(hand.fu * (1 << (hand.han + 2)) * 2 / 100) * 100
    : hand.pay * 2;
}

export function findManganPlus(required, mode, tsumoOppIsOya = false, tieOk = false, { includeDoubleYakuman = false } = {}) {
  if (mode === 'tsumoKo') {
    const above = [
      [2000, 4000, '満貫'],
      [3000, 6000, '跳満'],
      [4000, 8000, '倍満'],
      [6000, 12000, '三倍満'],
      [8000, 16000, '役満'],
    ];
    if (includeDoubleYakuman) above.push([16000, 32000, '二倍役満']);
    for (const [ko, dealer, lbl] of above) {
      const netChange = tsumoOppIsOya ? (2 * ko + 2 * dealer) : (3 * ko + dealer);
      if (tieOk ? netChange >= required : netChange > required) return { label: lbl, pay: ko };
    }
  } else {
    const list = includeDoubleYakuman ? ABOVE_MANGAN[mode] : ABOVE_MANGAN[mode].slice(0, 5);
    for (const [amt, lbl] of list) {
      if (tieOk ? amt >= required : amt > required) return { label: lbl, pay: amt };
    }
  }
  return null;
}

/**
 * 1対1の必要点差を満たす最小の手を計算する（/mahjong/ 逆転計算用）
 */
export function minHand(required, mode, tsumoOppIsOya = false, tieOk = false, options = {}) {
  if (required <= 0) return { label: '任意', pay: 0 };

  const manganPay = MANGAN_PAY[mode];
  const isRon = mode.startsWith('ron');
  const fuTable = options.fuTable || FU_BY_HAN_ALL;
  const includeDoubleYakuman = !!options.includeDoubleYakuman;

  function search(fuLimit) {
    let minPay = Infinity;
    let best = null;
    for (let han = 1; han <= 4; han++) {
      for (const fu of (fuTable[han] || [])) {
        if (fu > fuLimit) continue;
        if (isRon && fu === 20) continue;   // 20符はツモのみ
        if (fu === 25 && han < 2) continue; // 七対子は2飜以上
        const basic = fu * (1 << (han + 2));
        if (mode === 'tsumoKo') {
          const ko = Math.ceil(basic / 100) * 100;
          if (ko >= manganPay) continue;
          const dealer = Math.ceil(basic * 2 / 100) * 100;
          const netChange = tsumoOppIsOya ? (2 * ko + 2 * dealer) : (3 * ko + dealer);
          if (tieOk ? netChange < required : netChange <= required) continue;
          if (ko < minPay || (ko === minPay && (fu < best.fu || (fu === best.fu && han < best.han)))) {
            minPay = ko;
            best = { han, fu };
          }
        } else {
          let raw;
          if (mode === 'ronOya') raw = Math.ceil(basic * 6 / 100) * 100;
          else if (mode === 'ronKo') raw = Math.ceil(basic * 4 / 100) * 100;
          else raw = Math.ceil(basic * 2 / 100) * 100;
          if (raw >= manganPay || (tieOk ? raw < required : raw <= required)) continue;
          if (raw < minPay || (raw === minPay && (fu < best.fu || (fu === best.fu && han < best.han)))) {
            minPay = raw;
            best = { han, fu };
          }
        }
      }
    }
    return best ? { han: best.han, fu: best.fu, pay: minPay } : null;
  }

  const b = search(110);
  if (b) {
    if (b.fu > 50) {
      const a = search(50) || findManganPlus(required, mode, tsumoOppIsOya, tieOk, { includeDoubleYakuman });
      if (a) {
        return {
          ...(a.han != null ? { label: `${a.han}飜${a.fu}符`, han: a.han, fu: a.fu } : { label: a.label }),
          pay: a.pay,
          alt: { label: `${b.han}飜${b.fu}符`, pay: b.pay, han: b.han, fu: b.fu }
        };
      }
    }
    return { label: `${b.han}飜${b.fu}符`, pay: b.pay, han: b.han, fu: b.fu };
  }

  const mg = findManganPlus(required, mode, tsumoOppIsOya, tieOk, { includeDoubleYakuman });
  return mg || { label: '役満でも届かない', pay: null };
}

/**
 * 指定モードの可能な和了手一覧を昇順で返す（対局テーブル目標モーダル用）
 */
export function getAllPossibleHands(mode, { fuTable = FU_BY_HAN_STANDARD, includeDoubleYakuman = true } = {}) {
  const isRon = mode.startsWith('ron');
  const manganPay = MANGAN_PAY[mode];
  const list = [];

  for (let han = 1; han <= 4; han++) {
    for (const fu of (fuTable[han] || [])) {
      if (isRon && fu === 20) continue;
      if (fu === 25 && han < 2) continue;
      const basic = fu * (1 << (han + 2));
      let pay;
      if (mode === 'tsumoKo') pay = Math.ceil(basic / 100) * 100;
      else if (mode === 'tsumoOya') pay = Math.ceil(basic * 2 / 100) * 100;
      else if (mode === 'ronKo') pay = Math.ceil(basic * 4 / 100) * 100;
      else pay = Math.ceil(basic * 6 / 100) * 100;
      if (pay >= manganPay) continue;
      list.push({ han, fu, pay, label: `${han}翻${fu}符` });
    }
  }

  const aboveList = includeDoubleYakuman ? ABOVE_MANGAN[mode] : ABOVE_MANGAN[mode].slice(0, 5);
  for (const [pay, label] of aboveList) {
    list.push({ han: null, fu: null, pay, label });
  }

  list.sort((a, b) => {
    if (a.pay !== b.pay) return a.pay - b.pay;
    const fuA = a.fu != null ? a.fu : 999;
    const fuB = b.fu != null ? b.fu : 999;
    if (fuA !== fuB) return fuA - fuB;
    const hanA = a.han != null ? a.han : 99;
    const hanB = b.han != null ? b.han : 99;
    return hanA - hanB;
  });

  return list;
}

export function getRankInScores(playerIdx, scores, kiichaSlot = 0) {
  let rank = 1;
  const myScore = scores[playerIdx];
  const mySeat = (playerIdx - kiichaSlot + 4) % 4;

  for (let i = 0; i < 4; i++) {
    if (i === playerIdx) continue;
    const oppScore = scores[i];
    const oppSeat = (i - kiichaSlot + 4) % 4;
    if (oppScore > myScore) rank++;
    else if (oppScore === myScore && oppSeat < mySeat) rank++;
  }
  return rank;
}

export function goalCutoffOpponent(players, playerIdx, targetRank, kiichaSlot = 0) {
  const scores = players.map(p => p.score);
  const rank = getRankInScores(playerIdx, scores, kiichaSlot);
  if (rank <= targetRank) return null;
  const order = [0, 1, 2, 3].sort((a, b) => {
    if (players[b].score !== players[a].score) {
      return players[b].score - players[a].score;
    }
    return ((a - kiichaSlot + 4) % 4) - ((b - kiichaSlot + 4) % 4);
  });
  return order[targetRank - 1];
}

export function simulateAfterScores(players, playerIdx, method, targetOppIdx, hand, honba = 0, kyotakuPoints = 0) {
  const scores = players.map(p => p.score);
  const me = players[playerIdx];
  const isOya = me.wind === '東';

  if (method === 'tsumo') {
    let myGain = 0;
    for (let i = 0; i < 4; i++) {
      if (i === playerIdx) continue;
      const isOppOya = players[i].wind === '東';
      let loss = 0;
      if (isOya) {
        loss = hand.pay + honba * 100;
      } else {
        const dealer = calcDealerPay(hand);
        loss = (isOppOya ? dealer : hand.pay) + honba * 100;
      }
      scores[i] -= loss;
      myGain += loss;
    }
    scores[playerIdx] += myGain + kyotakuPoints;
  } else if (method === 'direct') {
    const act = hand.pay + honba * 300;
    scores[targetOppIdx] -= act;
    scores[playerIdx] += act + kyotakuPoints;
  } else {
    const otherIdxs = [0, 1, 2, 3].filter(i => i !== playerIdx && i !== targetOppIdx);
    otherIdxs.sort((a, b) => scores[a] - scores[b]);
    const loser = otherIdxs[0];
    const act = hand.pay + honba * 300;
    if (loser !== undefined) scores[loser] -= act;
    scores[playerIdx] += act + kyotakuPoints;
  }
  return scores;
}

export function findGoalHand(players, playerIdx, targetRank, method, targetOppIdx, honba = 0, kyotakuPoints = 0, kiichaSlot = 0) {
  const me = players[playerIdx];
  const isOya = me.wind === '東';
  const mode = method === 'tsumo' ? (isOya ? 'tsumoOya' : 'tsumoKo') : (isOya ? 'ronOya' : 'ronKo');

  const hands = getAllPossibleHands(mode);
  let found = null;
  let foundAfterScores = null;

  for (const hand of hands) {
    const after = simulateAfterScores(players, playerIdx, method, targetOppIdx, hand, honba, kyotakuPoints);
    const rank = getRankInScores(playerIdx, after, kiichaSlot);
    if (rank <= targetRank) {
      found = hand;
      foundAfterScores = after;
      break;
    }
  }

  if (!found) {
    return { hand: { label: '役満でも届かない', pay: null }, mode, cutoffScore: null, afterScores: null };
  }

  const myScore = foundAfterScores[playerIdx];
  const mySeat = (playerIdx - kiichaSlot + 4) % 4;
  let highestBelowScore = null;
  let highestBelowIdx = -1;

  for (let i = 0; i < 4; i++) {
    if (i === playerIdx) continue;
    const s = foundAfterScores[i];
    const seat = (i - kiichaSlot + 4) % 4;
    const isBelow = s < myScore || (s === myScore && seat > mySeat);
    if (isBelow) {
      if (highestBelowScore === null || s > highestBelowScore || (s === highestBelowScore && seat < (highestBelowIdx - kiichaSlot + 4) % 4)) {
        highestBelowScore = s;
        highestBelowIdx = i;
      }
    }
  }

  const cutoffScore = highestBelowScore != null ? highestBelowScore : foundAfterScores[targetOppIdx];

  return {
    hand: found,
    mode,
    cutoffScore,
    afterScores: foundAfterScores
  };
}
