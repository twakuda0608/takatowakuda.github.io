/**
 * ウマ/オカ精算・総合ポイント精算の純粋計算モジュール
 */

export function parseUma(val) {
  const v = Number(val);
  const x = Math.round(v / 100);
  const y = v - x * 100;
  return { x, y };
}

export function thousandRoundPt(realScore, useDecimal = true) {
  const score = Number(realScore) || 0;
  if (useDecimal) return score / 1000;
  return Math.round((score - 100) / 1000);
}

/**
 * 2〜4位の点数と供託抜きオフセットから1位の点数を自動計算する（百点単位）
 */
export function calcAutoScore({ init = 250, manualScores = [], kyotakuExcluded = 0 }) {
  const manualSum = manualScores.reduce((sum, s) => sum + (Number(s) || 0), 0);
  return (Number(init) || 0) * 4 - (Number(kyotakuExcluded) || 0) - manualSum;
}

/**
 * 順位順（1位〜4位）の点数配列（百点単位）からウマ/オカ精算を行う
 * @param {object} params
 * @param {number[]} params.rankedScores - 1位〜4位の持ち点（百点単位、例: 350 = 35,000点）
 * @param {number} [params.init=250] - 初期点（百点単位）
 * @param {number} [params.oka=300] - オカ（点返し、百点単位）
 * @param {string|number} [params.uma='1030'] - ウマ ('510'|'1020'|'1030'|'2030')
 * @param {number} [params.rate=30] - レート
 * @param {boolean} [params.decimal=true] - 小数点（0.1pt）計算
 * @param {boolean} [params.tieSplit=false] - 同点時ウマ分け
 * @param {number} [params.kyotakuExcluded=0] - 供託抜きオフセット（百点単位、例: 10 = 1,000点）
 */
export function calculateUmaOka({
  rankedScores,
  init = 250,
  oka = 300,
  uma = '1030',
  rate = 30,
  decimal = true,
  tieSplit = false,
  kyotakuExcluded = 0
}) {
  const S = rankedScores.map(s => Number(s) || 0);
  const O = Number(oka) || 0;
  const R = Number(rate) || 0;
  const kyotakuOffset = Number(kyotakuExcluded) || 0;
  const kyotakuPt = (kyotakuOffset * 100) / 1000;
  const { x: UX, y: UY } = parseUma(uma);
  const okaPt = (O * 100) / 1000;

  let rawPts;

  if (tieSplit) {
    const umaArr = [UY, UX, -UX, -UY];
    let i = 0;
    while (i < 4) {
      let j = i + 1;
      while (j < 4 && S[j] === S[i]) j++;
      if (j - i > 1) {
        const avg = umaArr.slice(i, j).reduce((a, b) => a + b, 0) / (j - i);
        for (let k = i; k < j; k++) umaArr[k] = avg;
      }
      i = j;
    }

    const direct = S.map((s, idx) => thousandRoundPt(s * 100, decimal) + umaArr[idx] - okaPt);
    const surplus = -direct.reduce((a, b) => a + b, 0) - kyotakuPt;
    const maxS = Math.max(...S);
    const topCount = S.filter(s => s === maxS).length;
    rawPts = direct.map((d, idx) => d + (S[idx] === maxS ? surplus / topCount : 0));
  } else {
    const p2 = thousandRoundPt(S[1] * 100, decimal) + UX - okaPt;
    const p3 = thousandRoundPt(S[2] * 100, decimal) - UX - okaPt;
    const p4 = thousandRoundPt(S[3] * 100, decimal) - UY - okaPt;
    const p1 = -(p2 + p3 + p4) - kyotakuPt;
    rawPts = [p1, p2, p3, p4];
  }

  const results = rawPts.map(pt => {
    const clean = Math.abs(pt) < 1e-9 ? 0 : pt;
    const ptStr = decimal ? clean.toFixed(1) : String(Math.round(clean));
    const ptNum = decimal ? Math.round(clean * 10) / 10 : Math.round(clean);
    const money = Math.round(clean * R);
    return {
      pt: Math.abs(ptNum) < 1e-9 ? 0 : ptNum,
      ptStr,
      money
    };
  });

  return {
    results,
    pts: results.map(r => r.pt),
    ptStrs: results.map(r => r.ptStr)
  };
}

/**
 * 総合ポイント精算（最小送金回数に近い貪欲法）
 * @param {string[]} names
 * @param {number[]} amounts - 換算値配列
 * @returns {{ from: string, to: string, amount: number }[]}
 */
export function settleTotalPoints(names, amounts) {
  const creditors = [];
  const debtors = [];
  names.forEach((nm, i) => {
    const a = Math.round(amounts[i]);
    if (a > 0) creditors.push({ name: nm, amt: a });
    else if (a < 0) debtors.push({ name: nm, amt: -a });
  });
  creditors.sort((a, b) => b.amt - a.amt);
  debtors.sort((a, b) => b.amt - a.amt);
  const res = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const pay = Math.min(creditors[ci].amt, debtors[di].amt);
    res.push({ from: debtors[di].name, to: creditors[ci].name, amount: pay });
    creditors[ci].amt -= pay;
    debtors[di].amt -= pay;
    if (creditors[ci].amt === 0) ci++;
    if (debtors[di].amt === 0) di++;
    if (ci + 1 < creditors.length && creditors[ci]?.amt < creditors[ci + 1]?.amt) {
      creditors.sort((a, b) => b.amt - a.amt);
    }
    if (di + 1 < debtors.length && debtors[di]?.amt < debtors[di + 1]?.amt) {
      debtors.sort((a, b) => b.amt - a.amt);
    }
  }
  return res;
}
