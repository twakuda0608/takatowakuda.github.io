/**
 * 和了点数・支払い（deltas）計算の共通純粋モジュール
 */

export const HAN_DEFS = [
  { han: 1, needsFu: true },
  { han: 2, needsFu: true },
  { han: 3, needsFu: true },
  { han: 4, needsFu: true },
  { base: 2000, name: '満貫' },
  { base: 3000, name: '跳満' },
  { base: 4000, name: '倍満' },
  { base: 6000, name: '三倍満' },
  { base: 8000, name: '役満' },
  { base: 16000, name: '二倍役満' },
  { base: 24000, name: '三倍役満' },
  { base: 32000, name: '四倍役満' },
  { base: 40000, name: '五倍役満' },
  { base: 48000, name: '六倍役満' },
];

export function roundUp100(n) {
  return Math.ceil(n / 100) * 100;
}

export function calcBasePoints(hanIdx, fu = -1) {
  const def = HAN_DEFS[hanIdx];
  if (!def) return null;
  if (def.needsFu && fu < 0) return null;

  let base;
  let limitName = '';
  if (def.needsFu) {
    base = fu * Math.pow(2, def.han + 2);
    if (base > 2000) {
      base = 2000;
      limitName = '満貫';
    }
  } else {
    base = def.base;
    limitName = def.name;
  }
  const hanName = def.needsFu ? `${def.han}翻${fu}符` : def.name;
  return { def, base, limitName, hanName };
}

export function formatAgariBaseLabel(base, isParent, winType) {
  if (winType === 'ron') {
    return `${roundUp100(base * (isParent ? 6 : 4)).toLocaleString()}点`;
  }
  if (isParent) {
    return `${roundUp100(base * 2).toLocaleString()}点オール`;
  }
  return `${roundUp100(base).toLocaleString()}-${roundUp100(base * 2).toLocaleString()}点`;
}

/**
 * 和了時の各プレイヤー点数増減（deltas）と表示テキストを算出する
 */
export function calculateAgariDeltas({
  hanIdx,
  fu = -1,
  winType,
  winnerIdx,
  dealerIdx = -1,
  players = [],
  honba = 0,
  kyotaku = 0
}) {
  const info = calcBasePoints(hanIdx, fu);
  if (!info) return null;
  if (winnerIdx < 0 || winnerIdx >= players.length) return null;
  if (winType === 'ron' && (dealerIdx < 0 || dealerIdx >= players.length || dealerIdx === winnerIdx)) return null;

  const { base, limitName, hanName } = info;
  const isParent = players[winnerIdx]?.wind === '東';
  const h = Math.max(0, Number(honba) || 0);
  const riichiPot = Math.max(0, Number(kyotaku) || 0) * 1000;
  const deltas = [0, 0, 0, 0];
  let scoreText = '';

  if (winType === 'ron') {
    const pay = roundUp100(base * (isParent ? 6 : 4));
    const honbaPay = h * 300;
    deltas[winnerIdx] += pay + honbaPay + riichiPot;
    deltas[dealerIdx] -= pay + honbaPay;
    scoreText = `${pay.toLocaleString()}点${h ? ` +${honbaPay}(本場)` : ''}`;
  } else if (isParent) {
    const each = roundUp100(base * 2);
    const honbaEach = h * 100;
    let get = riichiPot;
    for (let i = 0; i < 4; i++) {
      if (i === winnerIdx) continue;
      deltas[i] -= each + honbaEach;
      get += each + honbaEach;
    }
    deltas[winnerIdx] = get;
    scoreText = `オール${each.toLocaleString()}点${h ? ` +${honbaEach}(本場)` : ''}`;
  } else {
    const parentPay = roundUp100(base * 2);
    const childPay = roundUp100(base);
    const honbaEach = h * 100;
    let get = riichiPot;
    for (let i = 0; i < 4; i++) {
      if (i === winnerIdx) continue;
      const pay = (players[i]?.wind === '東' ? parentPay : childPay) + honbaEach;
      deltas[i] -= pay;
      get += pay;
    }
    deltas[winnerIdx] = get;
    scoreText = `親${parentPay.toLocaleString()} / 子${childPay.toLocaleString()}${h ? ` +${honbaEach}(本場)` : ''}`;
  }

  return { deltas, scoreText, hanName, limitName, riichiPot, base };
}
