/**
 * 戦績集計・グルーピング・フォーマットの共通純粋関数モジュール
 */

export function cleanName(name, fallback = '') {
  const trimmed = String(name || '').trim();
  return trimmed || fallback;
}

export function normalizeNameList(names, fallbackPrefix = 'P') {
  return [0, 1, 2, 3].map(i => cleanName(names?.[i], `${fallbackPrefix}${i + 1}`));
}

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtPt(pt) {
  if (typeof pt !== 'number' || Number.isNaN(pt)) return '—';
  const abs = Math.abs(pt).toFixed(1);
  if (pt > 0) return `+${abs}`;
  if (pt < 0) return `▲${abs}`;
  return abs;
}

export function ptClass(pt) {
  return pt > 0 ? 'pt-pos' : pt < 0 ? 'pt-neg' : '';
}

export function formatMatchTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${min}`;
}

export function formatMatchClock(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * 過去データ互換：rankが未定義の試合でもpt降順から順位を算出する
 */
export function getMatchPlayerRank(match, playerName) {
  const players = (match?.players || []).filter(p => p && p.name);
  const found = players.find(p => p.name === playerName);
  if (!found) return null;
  if (Number.isFinite(found.rank) && found.rank > 0) return found.rank;

  const sorted = players.slice().sort((a, b) => {
    const pointDiff = (Number(b.pt) || 0) - (Number(a.pt) || 0);
    return pointDiff || String(a.name).localeCompare(String(b.name), 'ja');
  });
  const index = sorted.findIndex(p => p === found);
  return index >= 0 ? index + 1 : null;
}

/**
 * 同一メンバー・5時間以内の試合をセッションとしてグルーピングする
 */
export function groupMatches(allMatches) {
  const sorted = [...allMatches].sort((a, b) =>
    (a.recordedAt || '') < (b.recordedAt || '') ? -1 : 1
  );

  const SESSION_GAP_MS = 5 * 60 * 60 * 1000;
  const groups = [];

  sorted.forEach(m => {
    const sortedNames = (m.players || []).map(p => p?.name || '').sort().join('|');
    const ts = m.recordedAt ? new Date(m.recordedAt).getTime() : null;

    const existing = groups.find(g =>
      g.sortedNames === sortedNames &&
      ts !== null && !Number.isNaN(ts) &&
      g.lastTs !== null && !Number.isNaN(g.lastTs) &&
      (ts - g.lastTs) <= SESSION_GAP_MS
    );

    if (existing) {
      existing.matches.push(m);
      if (ts !== null && !Number.isNaN(ts)) existing.lastTs = ts;
    } else {
      const d = m.recordedAt ? new Date(m.recordedAt) : null;
      const date = d && !Number.isNaN(d.getTime())
        ? d.toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' })
        : '?';
      const colPlayers = (m.players || []).map(p => p?.name || '').filter(Boolean).sort();
      groups.push({ date, sortedNames, colPlayers, matches: [m], lastTs: (ts !== null && !Number.isNaN(ts)) ? ts : null });
    }
  });

  groups.reverse();
  return groups;
}

/**
 * セッション内の各プレイヤーの合計pt・平均順位・着順分布を計算する
 */
export function getSessionStats(group) {
  return group.colPlayers.map(name => {
    let total = 0;
    const ranks = [];
    const rankCounts = [0, 0, 0, 0];

    group.matches.forEach(match => {
      const player = (match.players || []).find(p => p.name === name);
      if (player && typeof player.pt === 'number') total += player.pt;
      const rank = getMatchPlayerRank(match, name);
      if (rank) {
        ranks.push(rank);
        if (rank <= rankCounts.length) rankCounts[rank - 1]++;
      }
    });

    return {
      name,
      total: Math.round(total * 10) / 10,
      averageRank: ranks.length ? ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length : null,
      rankCounts
    };
  }).sort((a, b) =>
    b.total - a.total ||
    (a.averageRank ?? 99) - (b.averageRank ?? 99) ||
    a.name.localeCompare(b.name, 'ja')
  );
}

/**
 * 半荘を途中で東風戦として強制終了するために行われた
 * 「南1局〜南4局の全員ノーテン・点数移動0・リーチなし流局4連続」かを判定する
 */
export function hasSkippedSouthDummy(roundLog) {
  if (!Array.isArray(roundLog) || roundLog.length < 4) return false;
  const head = roundLog.slice(0, -4);
  if (head.some(ev => /^南/.test(String(ev?.roundLabel || '')))) return false;

  const tail = roundLog.slice(-4);
  return tail.every((ev, idx) => {
    if (ev?.type !== 'ryukyoku') return false;
    if (!new RegExp(`^南${idx + 1}局`).test(String(ev?.roundLabel || ''))) return false;
    const tenpai = Array.isArray(ev.tenpai) ? ev.tenpai : [];
    const deltas = Array.isArray(ev.deltas) ? ev.deltas : [];
    const riichiAtStart = Array.isArray(ev.riichiAtStart) ? ev.riichiAtStart : [];
    return !tenpai.some(Boolean)
      && deltas.every(d => Number(d || 0) === 0)
      && !riichiAtStart.some(Boolean);
  });
}

/**
 * ダミーの南場4連続流局を除外した roundLog を返す
 */
export function normalizeRoundLog(roundLog) {
  if (!Array.isArray(roundLog)) return [];
  return hasSkippedSouthDummy(roundLog) ? roundLog.slice(0, -4) : roundLog;
}

/**
 * セッション内の詳細統計（ロン/ツモ/放銃/リーチ/和了率/放銃率/打点平均等）を集計する
 */
export function getSessionDetailedStats(group) {
  const stats = group.colPlayers.map(name => ({
    name,
    ron: 0,
    tsumo: 0,
    houju: 0,
    riichi: 0,
    totalRounds: 0,
    totalAgariScore: 0,
    totalHoujuScore: 0,
    riichiRounds: 0,
    riichiAgari: 0,
    riichiHouju: 0,
    ryukyokuRounds: 0,
    tenpaiRounds: 0,
    hasStats: false
  }));

  let hasAnyStats = false;

  group.matches.forEach(m => {
    const tg = m.tableGame;
    if (!tg) return;
    hasAnyStats = true;
    const roundLog = normalizeRoundLog(tg.roundLog);
    const riichiCounts = Array.isArray(tg.riichiCounts) ? tg.riichiCounts : [0, 0, 0, 0];
    const tgNames = (Array.isArray(tg.playerNames) && tg.playerNames.length)
      ? tg.playerNames.slice()
      : (m.players || []).map(p => p.name);

    const seatToGroup = tgNames.map(nm => group.colPlayers.indexOf(nm));
    const tgN = tgNames.length;
    const validRounds = roundLog.filter(e => e.type === 'agari' || e.type === 'ryukyoku').length;

    for (let si = 0; si < tgN; si++) {
      const gi = seatToGroup[si];
      if (gi < 0) continue;
      stats[gi].riichi += (riichiCounts[si] || 0);
      stats[gi].totalRounds += validRounds;
      stats[gi].hasStats = true;
    }

    for (const ev of roundLog) {
      const isRiichi = Array.isArray(ev.riichiAtStart) ? ev.riichiAtStart : [];
      if (ev.type === 'agari') {
        const winners = ev.winnerIdxs || (ev.winnerIdx >= 0 ? [ev.winnerIdx] : []);
        const deltas = Array.isArray(ev.deltas) ? ev.deltas : [0, 0, 0, 0];

        for (let si = 0; si < tgN; si++) {
          const gi = seatToGroup[si];
          if (gi >= 0 && isRiichi[si]) stats[gi].riichiRounds++;
        }

        if (ev.winType === 'ron') {
          winners.forEach(wi => {
            const gi = seatToGroup[wi];
            if (gi >= 0) {
              stats[gi].ron++;
              stats[gi].totalAgariScore += Math.max(0, deltas[wi] || 0);
              if (isRiichi[wi]) stats[gi].riichiAgari++;
            }
          });
          const li = seatToGroup[ev.loserIdx];
          if (li >= 0) {
            stats[li].houju++;
            stats[li].totalHoujuScore += Math.abs(deltas[ev.loserIdx] || 0);
            if (isRiichi[ev.loserIdx]) stats[li].riichiHouju++;
          }
        } else {
          winners.forEach(wi => {
            const gi = seatToGroup[wi];
            if (gi >= 0) {
              stats[gi].tsumo++;
              stats[gi].totalAgariScore += Math.max(0, deltas[wi] || 0);
              if (isRiichi[wi]) stats[gi].riichiAgari++;
            }
          });
        }
      } else if (ev.type === 'ryukyoku') {
        const tenpai = Array.isArray(ev.tenpai) ? ev.tenpai : [];
        for (let si = 0; si < tgN; si++) {
          const gi = seatToGroup[si];
          if (gi < 0) continue;
          stats[gi].ryukyokuRounds++;
          if (tenpai[si]) stats[gi].tenpaiRounds++;
          if (isRiichi[si]) stats[gi].riichiRounds++;
        }
      }
    }
  });

  return { hasAnyStats, stats };
}

/**
 * 編集後のplayers順位に合わせてtableGame.playerNamesを同期する
 */
export function syncTableGameNames(tableGame, players) {
  if (!tableGame || !Array.isArray(tableGame.roundLog)) return tableGame;
  const n = Array.isArray(tableGame.playerNames) && tableGame.playerNames.length
    ? tableGame.playerNames.length
    : 4;
  const roundLog = tableGame.roundLog;
  if (!roundLog.length) {
    return { ...tableGame, playerNames: normalizeNameList(players.map(p => p.name)) };
  }

  const initial = Array.isArray(roundLog[0]?.scoresBefore)
    ? roundLog[0].scoresBefore.slice(0, n)
    : Array(n).fill(25000);
  const finalScores = initial.slice();
  roundLog.forEach(ev => {
    const deltas = ev.deltas || [];
    for (let i = 0; i < n; i++) finalScores[i] += deltas[i] || 0;
  });

  const names = Array.from({ length: n }, (_, i) => tableGame.playerNames?.[i] || `P${i + 1}`);
  const seatOrder = Array.from({ length: n }, (_, i) => i).sort((a, b) => finalScores[b] - finalScores[a]);
  const rankOrder = players.slice().sort((a, b) => (a.rank || 9) - (b.rank || 9));
  seatOrder.forEach((seatIdx, rankIdx) => {
    const name = cleanName(rankOrder[rankIdx]?.name);
    if (name) names[seatIdx] = name;
  });
  return { ...tableGame, playerNames: names };
}

/**
 * 1試合詳細表示用の座席名・タイムライン・統計データを構築する
 */
export function getSingleMatchDetail(match) {
  const tg = match?.tableGame || null;
  const rawPlayers = Array.isArray(match?.players) ? match.players : [];
  const rankPlayers = rawPlayers.slice().sort((a, b) => {
    const ra = Number.isFinite(a?.rank) && a.rank > 0 ? a.rank : (getMatchPlayerRank(match, a?.name) ?? 9);
    const rb = Number.isFinite(b?.rank) && b.rank > 0 ? b.rank : (getMatchPlayerRank(match, b?.name) ?? 9);
    return ra - rb;
  });

  if (!tg) {
    return { rankPlayers, hasTableGame: false, southDummyExcluded: false };
  }

  const rawRoundLog = Array.isArray(tg.roundLog) ? tg.roundLog : [];
  const southDummyExcluded = hasSkippedSouthDummy(rawRoundLog);
  const roundLog = southDummyExcluded ? rawRoundLog.slice(0, -4) : rawRoundLog;
  const riichiCounts = Array.isArray(tg.riichiCounts) ? tg.riichiCounts : [0, 0, 0, 0];

  const baseNames = Array.isArray(tg.playerNames) && tg.playerNames.length
    ? tg.playerNames.slice()
    : rankPlayers.map(p => p.name);
  const n = baseNames.length || 4;
  const seatNames = Array.from({ length: n }, (_, i) => baseNames[i] || `P${i + 1}`);

  if (roundLog.length && rankPlayers.length) {
    const firstScores = Array.isArray(roundLog[0]?.scoresBefore)
      ? roundLog[0].scoresBefore.slice(0, n)
      : Array(n).fill(25000);
    const finalScores = firstScores.slice();
    for (const ev of roundLog) {
      const deltas = ev.deltas || [];
      for (let i = 0; i < n; i++) finalScores[i] += deltas[i] || 0;
    }
    const seatOrder = Array.from({ length: n }, (_, i) => i).sort((a, b) => finalScores[b] - finalScores[a]);
    seatOrder.forEach((seatIdx, rankIdx) => {
      const editedName = rankPlayers[rankIdx]?.name;
      if (editedName) seatNames[seatIdx] = editedName;
    });
  }

  const initial = roundLog.length > 0 && Array.isArray(roundLog[0]?.scoresBefore)
    ? roundLog[0].scoresBefore.slice(0, n)
    : Array(n).fill(25000);
  const timeline = [initial.slice()];
  const cur = initial.slice();
  for (const ev of roundLog) {
    const deltas = Array.isArray(ev.deltas) ? ev.deltas : [];
    for (let i = 0; i < n; i++) cur[i] += deltas[i] || 0;
    timeline.push(cur.slice());
  }

  const stats = Array.from({ length: n }, () => ({
    ron: 0,
    tsumo: 0,
    houju: 0,
    totalAgariScore: 0,
    totalHoujuScore: 0,
    riichiRounds: 0,
    riichiAgari: 0,
    riichiHouju: 0,
    ryukyokuRounds: 0,
    tenpaiRounds: 0,
  }));

  for (const ev of roundLog) {
    const isRiichi = Array.isArray(ev.riichiAtStart) ? ev.riichiAtStart : [];
    if (ev.type === 'agari') {
      const winners = ev.winnerIdxs || (ev.winnerIdx >= 0 ? [ev.winnerIdx] : []);
      const deltas = Array.isArray(ev.deltas) ? ev.deltas : [0, 0, 0, 0];

      for (let si = 0; si < n; si++) {
        if (isRiichi[si]) stats[si].riichiRounds++;
      }

      if (ev.winType === 'ron') {
        winners.forEach(wi => {
          if (wi >= 0 && wi < n) {
            stats[wi].ron++;
            stats[wi].totalAgariScore += Math.max(0, deltas[wi] || 0);
            if (isRiichi[wi]) stats[wi].riichiAgari++;
          }
        });
        if (ev.loserIdx >= 0 && ev.loserIdx < n) {
          stats[ev.loserIdx].houju++;
          stats[ev.loserIdx].totalHoujuScore += Math.abs(deltas[ev.loserIdx] || 0);
          if (isRiichi[ev.loserIdx]) stats[ev.loserIdx].riichiHouju++;
        }
      } else {
        winners.forEach(wi => {
          if (wi >= 0 && wi < n) {
            stats[wi].tsumo++;
            stats[wi].totalAgariScore += Math.max(0, deltas[wi] || 0);
            if (isRiichi[wi]) stats[wi].riichiAgari++;
          }
        });
      }
    } else if (ev.type === 'ryukyoku') {
      const tenpai = Array.isArray(ev.tenpai) ? ev.tenpai : [];
      for (let si = 0; si < n; si++) {
        stats[si].ryukyokuRounds++;
        if (tenpai[si]) stats[si].tenpaiRounds++;
        if (isRiichi[si]) stats[si].riichiRounds++;
      }
    }
  }

  const totalRounds = roundLog.filter(e => e.type === 'agari' || e.type === 'ryukyoku').length || 1;

  return {
    rankPlayers,
    hasTableGame: true,
    southDummyExcluded,
    seatNames,
    roundLog,
    riichiCounts,
    timeline,
    stats,
    totalRounds
  };
}

/**
 * 全期間集計を算出する
 */
export function computeAlltimeTotals(allMatches) {
  const totalsMap = {};
  const countsMap = {};
  let totalMatches = 0;

  allMatches.forEach(m => {
    totalMatches++;
    (m.players || []).forEach(p => {
      if (!p || !p.name) return;
      totalsMap[p.name] = (totalsMap[p.name] || 0) + (typeof p.pt === 'number' ? p.pt : 0);
      countsMap[p.name] = (countsMap[p.name] || 0) + 1;
    });
  });

  const entries = Object.entries(totalsMap)
    .map(([name, pt]) => ({
      name,
      pt: Math.round(pt * 10) / 10,
      matchCount: countsMap[name] || 0
    }))
    .sort((a, b) => b.pt - a.pt);

  return { totalMatches, entries };
}
