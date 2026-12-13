/**
 * 麻雀テーブル 統合戦績UI（戦績一覧・詳細グラフ・統計・画像生成・編集・手動追加・プレイヤー管理）
 */
import {
  subscribeAuth,
  signInWithGoogle,
  signOutUser,
  subscribeMatches,
  addMatch,
  updateMatch,
  deleteMatch,
  loadProfile,
  saveProfile,
  renamePlayer
} from "../mahjong-shared/firebase-repo.js";
import {
  cleanName,
  escHtml,
  fmtPt,
  formatMatchTime,
  formatMatchClock,
  getMatchPlayerRank,
  groupMatches,
  getSessionStats,
  getSessionDetailedStats,
  getSingleMatchDetail,
  computeAlltimeTotals,
  syncTableGameNames
} from "../mahjong-shared/stats.js";
import { calcAutoScore, calculateUmaOka } from "../mahjong-shared/calc-uma.js";

const CALC_SETTINGS_KEY = 'mahjong_table_calc_settings_v1';
const COLORS = ['#fbbf24', '#4ade80', '#60a5fa', '#f87171'];

const el = id => document.getElementById(id);

export function loadCalcSettings() {
  const defaults = { init: 250, oka: 300, uma: '1030', rate: 30, decimal: true, tieSplit: false };
  try {
    const raw = localStorage.getItem(CALC_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      init: Number.isFinite(Number(parsed.init)) ? Number(parsed.init) : 250,
      oka: Number.isFinite(Number(parsed.oka)) ? Number(parsed.oka) : 300,
      uma: ['510', '1020', '1030', '2030'].includes(String(parsed.uma)) ? String(parsed.uma) : '1030',
      rate: [10, 20, 30, 50, 100].includes(Number(parsed.rate)) ? Number(parsed.rate) : 30,
      decimal: parsed.decimal !== undefined ? !!parsed.decimal : true,
      tieSplit: !!parsed.tieSplit
    };
  } catch {
    return defaults;
  }
}

export function saveCalcSettings(settings) {
  try {
    localStorage.setItem(CALC_SETTINGS_KEY, JSON.stringify({
      init: Number(settings.init) || 250,
      oka: Number(settings.oka) || 300,
      uma: String(settings.uma || '1030'),
      rate: Number(settings.rate) || 30,
      decimal: !!settings.decimal,
      tieSplit: !!settings.tieSplit
    }));
  } catch {}
}

function ptTextClass(pt) {
  if (pt > 0) return 'rec-pt-pos';
  if (pt < 0) return 'rec-pt-neg';
  return 'rec-pt-zero';
}

function toast(msg, type = 'info') {
  if (typeof window.showToast === 'function') {
    window.showToast(msg, type);
  }
}

function attachAutocomplete(input, getNames) {
  if (input && typeof window.makeAutocomplete === 'function') {
    window.makeAutocomplete(input, getNames);
  }
}

export function createRecordsUI({ onAuthChanged, onProfileChanged, onSettingsSynced } = {}) {
  let currentUser = null;
  let matchesUnsub = null;
  let matches = [];
  let myName = '';
  let playerHistory = [];
  let manualLastResult = null;
  let currentPreviewObjectUrl = null;
  let currentPreviewBlob = null;
  let currentPreviewFileName = '';

  function updateHistoryWithNames(names) {
    names.map(n => cleanName(n)).filter(Boolean).reverse().forEach(name => {
      playerHistory = [name, ...playerHistory.filter(n => n !== name)];
    });
    playerHistory = playerHistory.slice(0, 30);
  }

  async function persistPlayerHistory() {
    if (!currentUser) return;
    await saveProfile(currentUser.uid, { playerNames: playerHistory });
    renderPlayerHistory();
    onProfileChanged?.({ myName, playerHistory });
  }

  // ── Image Preview Dialog ───────────────────
  function initImagePreviewDialog() {
    const dialog = el('image-preview-dialog');
    if (!dialog) return;
    el('image-preview-close-btn')?.addEventListener('click', () => dialog.close());
    el('image-preview-cancel-btn')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      const img = el('image-preview-img');
      if (img) img.src = '';
      if (currentPreviewObjectUrl) {
        URL.revokeObjectURL(currentPreviewObjectUrl);
        currentPreviewObjectUrl = null;
      }
      currentPreviewBlob = null;
      currentPreviewFileName = '';
    });
    el('image-preview-download-btn')?.addEventListener('click', () => {
      if (!currentPreviewBlob || !currentPreviewFileName) return;
      const url = URL.createObjectURL(currentPreviewBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = currentPreviewFileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  function openImagePreview(blob, fileName) {
    const dialog = el('image-preview-dialog');
    const img = el('image-preview-img');
    if (!dialog || !img) return;
    if (currentPreviewObjectUrl) {
      URL.revokeObjectURL(currentPreviewObjectUrl);
      currentPreviewObjectUrl = null;
    }
    currentPreviewBlob = blob;
    currentPreviewFileName = fileName;
    currentPreviewObjectUrl = URL.createObjectURL(blob);
    img.src = currentPreviewObjectUrl;
    dialog.showModal();
  }

  function drawRoundRect(ctx, x, y, width, height, radius, fill, stroke = null) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function fitCanvasText(ctx, value, maxWidth) {
    const text = String(value);
    if (ctx.measureText(text).width <= maxWidth) return text;
    let fitted = text;
    while (fitted.length && ctx.measureText(`${fitted}…`).width > maxWidth) fitted = fitted.slice(0, -1);
    return `${fitted}…`;
  }

  async function generateSessionImage(group) {
    const width = 1200;
    const margin = 72;
    const contentWidth = width - margin * 2;
    const stats = getSessionStats(group);
    const playerNames = stats.map(stat => stat.name);
    const detailedStats = getSessionDetailedStats(group);
    const summaryRowHeight = 76;
    const matchHeaderHeight = 70;
    const matchRowHeight = 82;
    const totalRowHeight = 78;
    const detailedHeaderHeight = 56;
    const detailedRowHeight = 62;

    let totalHeight = 176 + 58 + stats.length * summaryRowHeight;
    totalHeight += 48 + 52 + matchHeaderHeight + group.matches.length * matchRowHeight + totalRowHeight;
    if (detailedStats.hasAnyStats) {
      totalHeight += 48 + 52 + detailedHeaderHeight + stats.length * detailedRowHeight;
    }
    totalHeight += 64;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable');

    const fontFamily = '"Noto Sans JP", "Hiragino Kaku Gothic ProN", Meiryo, sans-serif';
    const colors = {
      ink: '#172033', muted: '#64748b', line: '#dbe4ef', brand: '#0078d7',
      pale: '#eff7ff', positive: '#059669', negative: '#dc2626', white: '#ffffff'
    };

    ctx.fillStyle = '#edf4fb';
    ctx.fillRect(0, 0, width, totalHeight);
    drawRoundRect(ctx, 32, 32, width - 64, totalHeight - 64, 28, colors.white);

    ctx.fillStyle = colors.brand;
    ctx.fillRect(32, 32, 10, totalHeight - 64);
    ctx.fillStyle = colors.ink;
    ctx.font = `700 42px ${fontFamily}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('麻雀 日別成績', margin, 104);
    ctx.fillStyle = colors.muted;
    ctx.font = `600 24px ${fontFamily}`;
    ctx.fillText(group.date, margin, 144);
    ctx.textAlign = 'right';
    ctx.fillText(`${group.matches.length}試合`, width - margin, 144);
    ctx.textAlign = 'left';

    let y = 176;
    ctx.fillStyle = colors.brand;
    ctx.font = `700 24px ${fontFamily}`;
    ctx.fillText('総合順位', margin, y + 32);
    y += 58;

    stats.forEach((stat, index) => {
      const rowY = y + index * summaryRowHeight;
      drawRoundRect(ctx, margin, rowY + 5, contentWidth, summaryRowHeight - 10, 14,
        index === 0 ? '#eef8ff' : '#f8fafc');
      const rankColors = ['#f59e0b', '#94a3b8', '#b7791f', '#64748b'];
      drawRoundRect(ctx, margin + 16, rowY + 17, 42, 42, 21, rankColors[index] || colors.muted);
      ctx.fillStyle = colors.white;
      ctx.font = `700 20px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(index + 1), margin + 37, rowY + 38);

      ctx.textAlign = 'left';
      ctx.fillStyle = colors.ink;
      ctx.font = `700 24px ${fontFamily}`;
      ctx.fillText(fitCanvasText(ctx, stat.name, 260), margin + 78, rowY + 39);

      ctx.fillStyle = colors.muted;
      ctx.font = `500 18px ${fontFamily}`;
      const average = stat.averageRank == null ? '—' : `${stat.averageRank.toFixed(2)}位`;
      const distribution = stat.rankCounts.map((count, rank) => `${rank + 1}着 ${count}`).join('  ');
      ctx.fillText(`平均 ${average}　${distribution}`, margin + 360, rowY + 39);

      ctx.textAlign = 'right';
      ctx.fillStyle = stat.total > 0 ? colors.positive : stat.total < 0 ? colors.negative : colors.ink;
      ctx.font = `700 28px ${fontFamily}`;
      ctx.fillText(`${fmtPt(stat.total)} pt`, width - margin - 18, rowY + 39);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    });
    y += stats.length * summaryRowHeight;

    y += 48;
    ctx.fillStyle = colors.brand;
    ctx.font = `700 24px ${fontFamily}`;
    ctx.fillText('各試合', margin, y + 32);
    y += 52;

    const labelWidth = 196;
    const playerWidth = (contentWidth - labelWidth) / Math.max(playerNames.length, 1);
    drawRoundRect(ctx, margin, y, contentWidth, matchHeaderHeight, 14, colors.pale);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.muted;
    ctx.font = `700 18px ${fontFamily}`;
    ctx.fillText('試合', margin + labelWidth / 2, y + matchHeaderHeight / 2);
    playerNames.forEach((name, index) => {
      const x = margin + labelWidth + playerWidth * index;
      ctx.fillStyle = colors.ink;
      ctx.font = `700 21px ${fontFamily}`;
      ctx.fillText(fitCanvasText(ctx, name, playerWidth - 24), x + playerWidth / 2, y + matchHeaderHeight / 2);
    });
    y += matchHeaderHeight;

    group.matches.forEach((match, matchIndex) => {
      const rowY = y + matchIndex * matchRowHeight;
      ctx.fillStyle = matchIndex % 2 ? '#fbfdff' : colors.white;
      ctx.fillRect(margin, rowY, contentWidth, matchRowHeight);
      ctx.strokeStyle = colors.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(margin, rowY + matchRowHeight);
      ctx.lineTo(margin + contentWidth, rowY + matchRowHeight);
      ctx.stroke();

      const source = match.tableGame || match.source === 'table' ? 'テーブル' : '点数';
      const clock = formatMatchClock(match.recordedAt);
      ctx.textAlign = 'left';
      ctx.fillStyle = colors.ink;
      ctx.font = `700 20px ${fontFamily}`;
      ctx.fillText(`第${matchIndex + 1}試合`, margin + 18, rowY + 32);
      ctx.fillStyle = colors.muted;
      ctx.font = `500 15px ${fontFamily}`;
      ctx.fillText([clock, source].filter(Boolean).join('  ·  '), margin + 18, rowY + 58);

      playerNames.forEach((name, playerIndex) => {
        const player = (match.players || []).find(p => p.name === name);
        const point = player && typeof player.pt === 'number' ? player.pt : 0;
        const rank = getMatchPlayerRank(match, name);
        const centerX = margin + labelWidth + playerWidth * playerIndex + playerWidth / 2;
        ctx.textAlign = 'center';
        ctx.fillStyle = colors.muted;
        ctx.font = `600 15px ${fontFamily}`;
        ctx.fillText(rank ? `${rank}位` : '—', centerX, rowY + 28);
        ctx.fillStyle = point > 0 ? colors.positive : point < 0 ? colors.negative : colors.ink;
        ctx.font = `700 23px ${fontFamily}`;
        ctx.fillText(fmtPt(point), centerX, rowY + 57);
      });
    });
    y += group.matches.length * matchRowHeight;

    ctx.fillStyle = colors.pale;
    ctx.fillRect(margin, y, contentWidth, totalRowHeight);
    ctx.textAlign = 'left';
    ctx.fillStyle = colors.ink;
    ctx.font = `700 21px ${fontFamily}`;
    ctx.fillText('合計', margin + 18, y + totalRowHeight / 2);
    playerNames.forEach((name, index) => {
      const stat = stats.find(item => item.name === name);
      const centerX = margin + labelWidth + playerWidth * index + playerWidth / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = stat.total > 0 ? colors.positive : stat.total < 0 ? colors.negative : colors.ink;
      ctx.font = `700 26px ${fontFamily}`;
      ctx.fillText(fmtPt(stat.total), centerX, y + totalRowHeight / 2);
    });
    y += totalRowHeight;

    if (detailedStats.hasAnyStats) {
      y += 48;
      ctx.fillStyle = colors.brand;
      ctx.font = `700 24px ${fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('プレイヤー統計', margin, y + 32);
      y += 52;

      drawRoundRect(ctx, margin, y, contentWidth, detailedHeaderHeight, 14, colors.pale);
      ctx.textBaseline = 'middle';
      ctx.fillStyle = colors.muted;
      ctx.font = `700 17px ${fontFamily}`;

      const colWidths = [256, 130, 130, 130, 130, 140, 140];
      const colHeaders = ['名前', 'ロン', 'ツモ', '放銃', 'リーチ', '和了率', '放銃率'];

      let curX = margin;
      ctx.textAlign = 'left';
      ctx.fillText(colHeaders[0], curX + 24, y + detailedHeaderHeight / 2);
      curX += colWidths[0];

      ctx.textAlign = 'center';
      for (let c = 1; c < colHeaders.length; c++) {
        ctx.fillText(colHeaders[c], curX + colWidths[c] / 2, y + detailedHeaderHeight / 2);
        curX += colWidths[c];
      }
      y += detailedHeaderHeight;

      stats.forEach((stat, index) => {
        const pStat = detailedStats.stats.find(item => item.name === stat.name) || {
          ron: 0, tsumo: 0, houju: 0, riichi: 0, totalRounds: 0, hasStats: false
        };
        const rowY = y + index * detailedRowHeight;
        ctx.fillStyle = index % 2 ? '#fbfdff' : colors.white;
        ctx.fillRect(margin, rowY, contentWidth, detailedRowHeight);
        ctx.strokeStyle = colors.line;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(margin, rowY + detailedRowHeight);
        ctx.lineTo(margin + contentWidth, rowY + detailedRowHeight);
        ctx.stroke();

        const agari = pStat.ron + pStat.tsumo;
        const rounds = pStat.totalRounds || 0;
        const agariPct = rounds > 0 ? `${Math.round(agari / rounds * 100)}%` : '—';
        const houjuPct = rounds > 0 ? `${Math.round(pStat.houju / rounds * 100)}%` : '—';

        let rowX = margin;
        ctx.textAlign = 'left';
        ctx.fillStyle = colors.ink;
        ctx.font = `700 20px ${fontFamily}`;
        ctx.fillText(fitCanvasText(ctx, stat.name, colWidths[0] - 36), rowX + 24, rowY + detailedRowHeight / 2);
        rowX += colWidths[0];

        ctx.textAlign = 'center';
        ctx.font = `600 20px ${fontFamily}`;
        ctx.fillStyle = colors.ink;
        ctx.fillText(pStat.hasStats ? String(pStat.ron) : '—', rowX + colWidths[1] / 2, rowY + detailedRowHeight / 2);
        rowX += colWidths[1];
        ctx.fillText(pStat.hasStats ? String(pStat.tsumo) : '—', rowX + colWidths[2] / 2, rowY + detailedRowHeight / 2);
        rowX += colWidths[2];
        ctx.fillStyle = pStat.houju > 0 ? colors.negative : colors.ink;
        ctx.fillText(pStat.hasStats ? String(pStat.houju) : '—', rowX + colWidths[3] / 2, rowY + detailedRowHeight / 2);
        rowX += colWidths[3];
        ctx.fillStyle = colors.ink;
        ctx.fillText(pStat.hasStats ? String(pStat.riichi) : '—', rowX + colWidths[4] / 2, rowY + detailedRowHeight / 2);
        rowX += colWidths[4];
        ctx.font = `700 20px ${fontFamily}`;
        ctx.fillStyle = (rounds > 0 && agari > 0) ? colors.positive : colors.ink;
        ctx.fillText(agariPct, rowX + colWidths[5] / 2, rowY + detailedRowHeight / 2);
        rowX += colWidths[5];
        ctx.fillStyle = (rounds > 0 && pStat.houju > 0) ? colors.negative : colors.muted;
        ctx.fillText(houjuPct, rowX + colWidths[6] / 2, rowY + detailedRowHeight / 2);
      });
    }

    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image creation failed');
    const safeDate = group.date.replace(/[\\/:*?"<>|\s()（）]+/g, '-').replace(/-+$/g, '');
    return { blob, fileName: `麻雀_日別成績_${safeDate}.png` };
  }

  // ── Match Detail & Group Stats Overlay ──────
  function buildLineGraph(timeline, n) {
    const W = 300, H = 130;
    const PX = 6, PY = 8;
    const iW = W - 2 * PX, iH = H - 2 * PY;
    const steps = timeline.length - 1;
    const xStep = steps > 0 ? iW / steps : iW;
    const all = timeline.flat();
    let minS = Math.min(...all), maxS = Math.max(...all);
    const rng = (maxS - minS) || 5000;
    minS -= rng * 0.08;
    maxS += rng * 0.08;
    const yRng = maxS - minS;
    const tx = i => PX + i * xStep;
    const ty = s => PY + (1 - (s - minS) / yRng) * iH;

    const initAvg = timeline[0].reduce((a, b) => a + b, 0) / n;
    const zy = ty(initAvg);
    let svg = '';
    if (zy > PY && zy < H - PY) {
      svg += `<line x1="${PX}" y1="${zy.toFixed(1)}" x2="${W - PX}" y2="${zy.toFixed(1)}" stroke="rgba(255,255,255,0.1)" stroke-width="1" stroke-dasharray="3,3"/>`;
    }
    for (let pi = 0; pi < n && pi < COLORS.length; pi++) {
      const pts = timeline.map((row, ri) => `${tx(ri).toFixed(1)},${ty(row[pi]).toFixed(1)}`).join(' ');
      svg += `<polyline points="${pts}" fill="none" stroke="${COLORS[pi]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
      timeline.forEach((row, ri) => {
        svg += `<circle cx="${tx(ri).toFixed(1)}" cy="${ty(row[pi]).toFixed(1)}" r="2.5" fill="${COLORS[pi]}"/>`;
      });
    }
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;display:block">${svg}</svg>`;
  }

  function buildDetailContent(match) {
    const detail = getSingleMatchDetail(match);
    const { rankPlayers, hasTableGame } = detail;

    const resultRows = rankPlayers.map((p, idx) => {
      const rank = Number.isFinite(p.rank) && p.rank > 0 ? p.rank : (getMatchPlayerRank(match, p.name) ?? idx + 1);
      const col = p.pt > 0 ? '#4ade80' : p.pt < 0 ? '#f87171' : 'rgba(255,255,255,0.6)';
      return `<div class="detail-result-row">
        <span style="width:28px;font-size:11px;color:rgba(255,255,255,0.4)">${rank}位</span>
        <span style="flex:1;font-size:13px;font-weight:700;color:rgba(255,255,255,0.85)">${escHtml(p.name || '?')}</span>
        <span style="font-size:14px;font-weight:800;color:${col}">${fmtPt(p.pt)}</span>
      </div>`;
    }).join('');
    let html = `<div style="margin-bottom:16px">${resultRows}</div>`;

    if (!hasTableGame) {
      html += `<div style="color:rgba(255,255,255,0.28);font-size:12px;text-align:center;padding:32px 0;line-height:2">
        このゲームの詳細データはありません<br>
        <span style="font-size:11px">麻雀テーブルで対局すると詳細が記録されます</span>
      </div>`;
      return html;
    }

    const { seatNames, roundLog, riichiCounts, timeline, stats, totalRounds, southDummyExcluded } = detail;
    const n = seatNames.length;
    const playerChip = idx => `<span class="detail-player-chip" style="--p-color:${COLORS[idx] || '#fff'}">${escHtml(seatNames[idx] || '?')}</span>`;
    const fmtScore = score => Number(score || 0).toLocaleString();
    const roundMoves = ev => {
      const before = Array.isArray(ev.scoresBefore) ? ev.scoresBefore : [];
      const deltas = Array.isArray(ev.deltas) ? ev.deltas : [];
      const rows = [];
      for (let j = 0; j < n; j++) {
        const delta = Number(deltas[j] || 0);
        if (delta === 0) continue;
        const start = Number(before[j] || 0);
        const after = start + delta;
        const deltaClass = delta > 0 ? 'pos' : 'neg';
        const sign = delta > 0 ? '+' : '';
        rows.push(`<span class="detail-move-chip" style="--p-color:${COLORS[j] || '#fff'}">${playerChip(j)} <span>${fmtScore(start)}→${fmtScore(after)}</span> <span class="detail-move-delta ${deltaClass}">(${sign}${fmtScore(delta)})</span></span>`);
      }
      if (rows.length) return rows.join('');
      if (before.length) {
        return before.map((score, j) => `<span class="detail-move-chip" style="--p-color:${COLORS[j] || '#fff'}">${playerChip(j)} <span>${fmtScore(score)}</span></span>`).join('');
      }
      return '<span class="detail-move-empty">点数移動なし</span>';
    };

    html += `<div class="detail-sec-lbl">スコア推移</div>
      <div class="detail-graph-wrap">
        ${buildLineGraph(timeline, n)}
        <div class="detail-legend">
          ${seatNames.map((name, i) => `<div class="detail-legend-item"><div class="detail-legend-dot" style="background:${COLORS[i]}"></div><span>${escHtml(name)}</span></div>`).join('')}
        </div>
      </div>`;

    html += `<div class="detail-sec-lbl" style="margin-top:16px">プレイヤー統計（基本成績）</div>
      <div class="detail-stats-scroll">
      <table class="detail-stats-table">
        <thead><tr>
          <th>名前</th><th>ロン</th><th>ツモ</th><th>放銃</th><th>リーチ</th><th>和了率</th><th>放銃率</th>
        </tr></thead>
        <tbody>${seatNames.map((name, i) => {
          const s = stats[i];
          const agari = s.ron + s.tsumo;
          return `<tr style="--p-color:${COLORS[i] || '#fff'}">
            <td><span class="detail-stats-name"><span class="detail-stats-dot"></span><span>${escHtml(name)}</span></span></td>
            <td>${s.ron}</td><td>${s.tsumo}</td><td>${s.houju}</td>
            <td>${riichiCounts[i] ?? '—'}</td>
            <td>${Math.round(agari / totalRounds * 100)}%</td>
            <td>${Math.round(s.houju / totalRounds * 100)}%</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
      </div>

      <div class="detail-sec-lbl" style="margin-top:16px">打点・リーチ・流局分析</div>
      <div class="detail-stats-scroll">
      <table class="detail-stats-table">
        <thead><tr>
          <th>名前</th><th>和了平均</th><th>放銃平均</th><th>立直和了</th><th>立直討死</th><th>流局聴牌</th>
        </tr></thead>
        <tbody>${seatNames.map((name, i) => {
          const s = stats[i];
          const agari = s.ron + s.tsumo;
          const avgAgari = agari > 0 ? Math.round(s.totalAgariScore / agari).toLocaleString() + '点' : '—';
          const avgHouju = s.houju > 0 ? Math.round(s.totalHoujuScore / s.houju).toLocaleString() + '点' : '—';
          const riichiAgariPct = s.riichiRounds > 0 ? Math.round(s.riichiAgari / s.riichiRounds * 100) + '%' : '—';
          const riichiHoujuPct = s.riichiRounds > 0 ? Math.round(s.riichiHouju / s.riichiRounds * 100) + '%' : '—';
          const tenpaiPct = s.ryukyokuRounds > 0 ? Math.round(s.tenpaiRounds / s.ryukyokuRounds * 100) + '%' : '—';
          return `<tr style="--p-color:${COLORS[i] || '#fff'}">
            <td><span class="detail-stats-name"><span class="detail-stats-dot"></span><span>${escHtml(name)}</span></span></td>
            <td>${avgAgari}</td>
            <td>${avgHouju}</td>
            <td>${riichiAgariPct}</td>
            <td>${riichiHoujuPct}</td>
            <td>${tenpaiPct}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
      </div>
      <div class="detail-stats-note">※和了平均・放銃平均＝1回あたりの平均打点 / 立直和了＝リーチ時の和了率 / 立直討死＝リーチ時の放銃率 / 流局聴牌＝流局時のテンパイ率</div>`;

    if (southDummyExcluded) {
      html += `<div class="detail-stats-note" style="margin-top:-8px">※南1〜南4のノーテン流局4連続は東風終了扱いとして集計・表示から除外しています</div>`;
    }

    if (roundLog.length > 0) {
      html += `<div class="detail-sec-lbl" style="margin-top:16px">ラウンド履歴</div>
        <div class="detail-roundlog">${roundLog.map((ev, i) => {
          let text = '';
          if (ev.type === 'agari') {
            const winners = ev.winnerIdxs || (ev.winnerIdx >= 0 ? [ev.winnerIdx] : []);
            const wNames = winners.map(wi => playerChip(wi)).join('・');
            const wt = ev.winType === 'ron' ? 'ロン' : 'ツモ';
            const loser = ev.loserIdx >= 0 ? ` ← ${playerChip(ev.loserIdx)}` : '';
            text = `和了: ${wNames} (${wt})${loser}`;
          } else if (ev.type === 'ryukyoku') {
            const t = (ev.tenpai || []).map((b, j) => b ? playerChip(j) : null).filter(Boolean);
            text = t.length === 0 ? '流局 (全ノーテン)' : t.length === 4 ? '流局 (全聴牌)' : `流局: ${t.join('・')}聴牌`;
          } else if (ev.type === 'chonbo') {
            text = `チョンボ: ${playerChip(ev.playerIdx)}`;
          } else {
            text = ev.type || '—';
          }
          return `<div class="detail-round-item">
            <div class="detail-round-label">${escHtml(ev.roundLabel || '')}　#${i + 1}</div>
            <div class="detail-round-text">${text}</div>
            <div class="detail-round-scores">${roundMoves(ev)}</div>
          </div>`;
        }).join('')}</div>`;
    }

    return html;
  }

  function buildGroupStatsContent(group) {
    const { colPlayers, matches: gMatches } = group;
    const sessionStats = getSessionStats(group);
    const detailed = getSessionDetailedStats(group);

    const resultRows = sessionStats.map((stat, ri) => {
      const col = stat.total > 0 ? '#4ade80' : stat.total < 0 ? '#f87171' : 'rgba(255,255,255,0.6)';
      const avg = stat.averageRank == null ? '—' : `平均 ${stat.averageRank.toFixed(2)}位`;
      return `<div class="detail-result-row">
        <span style="width:28px;font-size:11px;color:rgba(255,255,255,0.4)">${ri + 1}位</span>
        <span style="flex:1;font-size:13px;font-weight:700;color:rgba(255,255,255,0.85)">${escHtml(stat.name)}</span>
        <span style="font-size:11px;color:rgba(255,255,255,0.45);margin-right:8px">${avg}</span>
        <span style="font-size:14px;font-weight:800;color:${col}">${fmtPt(stat.total)}</span>
      </div>`;
    }).join('');

    let html = `<div class="detail-sec-lbl">通算成績（${gMatches.length}試合）</div>
      <div style="margin-bottom:16px">${resultRows}</div>`;

    if (detailed.hasAnyStats) {
      html += `<div class="detail-sec-lbl" style="margin-top:16px">プレイヤー統計（基本成績）</div>
        <div class="detail-stats-scroll">
        <table class="detail-stats-table">
          <thead><tr>
            <th>名前</th><th>ロン</th><th>ツモ</th><th>放銃</th><th>リーチ</th><th>和了率</th><th>放銃率</th>
          </tr></thead>
          <tbody>${colPlayers.map((name, i) => {
            const s = detailed.stats[i];
            const agari = s.ron + s.tsumo;
            const rounds = s.totalRounds || 1;
            const agariPct = s.totalRounds > 0 ? Math.round(agari / rounds * 100) + '%' : '—';
            const houjuPct = s.totalRounds > 0 ? Math.round(s.houju / rounds * 100) + '%' : '—';
            const colorIdx = i % COLORS.length;
            return `<tr style="--p-color:${COLORS[colorIdx]}">
              <td><span class="detail-stats-name"><span class="detail-stats-dot"></span><span>${escHtml(name)}</span></span></td>
              <td>${s.ron}</td><td>${s.tsumo}</td><td>${s.houju}</td>
              <td>${s.riichi}</td>
              <td>${agariPct}</td>
              <td>${houjuPct}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>
        </div>

        <div class="detail-sec-lbl" style="margin-top:16px">打点・リーチ・流局分析</div>
        <div class="detail-stats-scroll">
        <table class="detail-stats-table">
          <thead><tr>
            <th>名前</th><th>和了平均</th><th>放銃平均</th><th>立直和了</th><th>立直討死</th><th>流局聴牌</th>
          </tr></thead>
          <tbody>${colPlayers.map((name, i) => {
            const s = detailed.stats[i];
            const agari = s.ron + s.tsumo;
            const avgAgari = agari > 0 ? Math.round(s.totalAgariScore / agari).toLocaleString() + '点' : '—';
            const avgHouju = s.houju > 0 ? Math.round(s.totalHoujuScore / s.houju).toLocaleString() + '点' : '—';
            const riichiAgariPct = s.riichiRounds > 0 ? Math.round(s.riichiAgari / s.riichiRounds * 100) + '%' : '—';
            const riichiHoujuPct = s.riichiRounds > 0 ? Math.round(s.riichiHouju / s.riichiRounds * 100) + '%' : '—';
            const tenpaiPct = s.ryukyokuRounds > 0 ? Math.round(s.tenpaiRounds / s.ryukyokuRounds * 100) + '%' : '—';
            const colorIdx = i % COLORS.length;
            return `<tr style="--p-color:${COLORS[colorIdx]}">
              <td><span class="detail-stats-name"><span class="detail-stats-dot"></span><span>${escHtml(name)}</span></span></td>
              <td>${avgAgari}</td>
              <td>${avgHouju}</td>
              <td>${riichiAgariPct}</td>
              <td>${riichiHoujuPct}</td>
              <td>${tenpaiPct}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>
        </div>
        <div class="detail-stats-note">※和了平均・放銃平均＝1回あたりの平均打点 / 立直和了＝リーチ局の和了率 / 立直討死＝リーチ局の放銃率 / 流局聴牌＝流局時のテンパイ率</div>`;
    } else {
      html += `<div style="color:rgba(255,255,255,0.28);font-size:12px;text-align:center;padding:24px 0;line-height:2">
        プレイヤー統計データがありません<br>
        <span style="font-size:11px">麻雀テーブルで対局すると詳細が記録されます</span>
      </div>`;
    }

    return html;
  }

  function openMatchDetail(match, matchIdx) {
    const overlay = el('matchDetailOverlay');
    const body = el('detailBody');
    const title = el('detailTitle');
    const d = match.recordedAt ? new Date(match.recordedAt) : null;
    const date = d && !Number.isNaN(d.getTime())
      ? d.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
      : '?';
    title.textContent = `${date}　${matchIdx + 1}試合目`;
    body.innerHTML = buildDetailContent(match);
    overlay.style.display = 'flex';
  }

  function openGroupStats(group) {
    const overlay = el('matchDetailOverlay');
    const body = el('detailBody');
    const title = el('detailTitle');
    title.textContent = `${group.date}　通算統計`;
    body.innerHTML = buildGroupStatsContent(group);
    overlay.style.display = 'flex';
  }

  el('detailBackBtn')?.addEventListener('click', () => {
    el('matchDetailOverlay').style.display = 'none';
  });

  // ── Inline Edit Row ─────────────────────────
  function calcExpectedMatchSum(match) {
    const raw = Number(match?.tableGame?.kyotakuExcluded || 0);
    if (!raw || !Number.isFinite(raw) || raw <= 0) return 0;
    const origSum = Math.round((match.players || []).reduce((s, p) => s + (Number(p?.pt) || 0), 0) * 10) / 10;
    const candA = -Math.round((raw >= 100 ? raw / 1000 : raw / 10) * 10) / 10;
    const candB = -Math.round((raw / 1000) * 10) / 10;
    const candC = -Math.round((raw / 10) * 10) / 10;
    if (Math.abs(origSum - candA) < 1e-9) return candA;
    if (Math.abs(origSum - candB) < 1e-9) return candB;
    if (Math.abs(origSum - candC) < 1e-9) return candC;
    return candA;
  }

  function buildEditRow(match, displayRow, colPlayers) {
    const tr = document.createElement('tr');
    tr.className = 'rec-edit-row';

    const labelTd = document.createElement('td');
    labelTd.textContent = formatMatchClock(match.recordedAt) || '編集';
    labelTd.style.fontSize = '10px';
    labelTd.style.color = 'rgba(255,255,255,0.5)';
    tr.appendChild(labelTd);

    const orderedPlayers = colPlayers.map(colName => {
      const found = (match.players || []).find(p => p.name === colName);
      return found || { name: colName, pt: 0 };
    });

    const inputs = orderedPlayers.map((p, i) => {
      const td = document.createElement('td');

      const nameInp = document.createElement('input');
      nameInp.type = 'text';
      nameInp.value = cleanName(p.name, `P${i + 1}`);
      nameInp.className = 'rec-edit-name';
      nameInp.placeholder = '名前';
      attachAutocomplete(nameInp, () => playerHistory);

      const ptInp = document.createElement('input');
      ptInp.type = 'number';
      ptInp.step = '0.1';
      ptInp.value = typeof p.pt === 'number' ? p.pt : 0;
      ptInp.className = 'rec-edit-pt';

      td.append(nameInp, ptInp);
      tr.appendChild(td);
      return { nameInp, ptInp, original: p };
    });

    const actionTd = document.createElement('td');
    const sumSpan = document.createElement('span');
    sumSpan.className = 'rec-edit-sum';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.textContent = '保存';
    saveBtn.className = 'rec-edit-save';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = '×';
    cancelBtn.className = 'rec-act-btn';
    actionTd.append(sumSpan, saveBtn, cancelBtn);
    tr.appendChild(actionTd);

    const expectedSum = calcExpectedMatchSum(match);

    function checkSum() {
      const sum = inputs.reduce((s, item) => s + (Number(item.ptInp.value) || 0), 0);
      const rounded = Math.round(sum * 10) / 10;
      const ok = Math.abs(rounded - expectedSum) < 1e-9;
      if (ok) {
        sumSpan.textContent = expectedSum === 0 ? '合計:0' : `合計:${rounded.toFixed(1)} (供託抜)`;
      } else {
        sumSpan.textContent = `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
      }
      sumSpan.className = 'rec-edit-sum ' + (ok ? 'ok' : 'ng');
      saveBtn.disabled = !ok;
    }

    inputs.forEach(item => item.ptInp.addEventListener('input', checkSum));
    checkSum();

    cancelBtn.addEventListener('click', () => tr.replaceWith(displayRow));

    saveBtn.addEventListener('click', async () => {
      const sum = inputs.reduce((s, item) => s + (Number(item.ptInp.value) || 0), 0);
      if (Math.abs((Math.round(sum * 10) / 10) - expectedSum) > 1e-9) return;
      const updatedPlayers = inputs.map((item, i) => ({
        ...item.original,
        name: cleanName(item.nameInp.value, `P${i + 1}`),
        pt: Number(item.ptInp.value) || 0
      }));
      // Re-assign rank based on edited pts if rank was missing or pts changed
      const sortedIdx = updatedPlayers
        .map((p, idx) => ({ p, idx }))
        .sort((a, b) => b.p.pt - a.p.pt);
      sortedIdx.forEach((entry, rankIdx) => {
        entry.p.rank = rankIdx + 1;
      });

      saveBtn.disabled = true;
      saveBtn.textContent = '保存中';
      try {
        const patch = { players: updatedPlayers };
        if (match.tableGame) patch.tableGame = syncTableGameNames(match.tableGame, updatedPlayers);
        await updateMatch(currentUser.uid, match.id, patch);
        updateHistoryWithNames(updatedPlayers.map(p => p.name));
        await persistPlayerHistory();
        toast('試合を更新しました', 'success');
      } catch (err) {
        console.error('保存エラー:', err);
        toast('保存に失敗しました', 'error');
        saveBtn.disabled = false;
        saveBtn.textContent = '保存';
      }
    });

    return tr;
  }

  // ── Manual "点数のみ" Entry Form ────────────
  function getManualRankedSlots() {
    return [1, 2, 3, 4].sort((a, b) =>
      Number(el(`rec-m-rank-${a}`)?.value || a) - Number(el(`rec-m-rank-${b}`)?.value || b)
    );
  }

  function reorderManualRows() {
    const container = el('rec-m-rows');
    if (!container) return;
    Array.from(container.querySelectorAll('.rec-manual-row'))
      .sort((a, b) => {
        const sa = a.dataset.slot;
        const sb = b.dataset.slot;
        return Number(el(`rec-m-rank-${sa}`)?.value || 9) - Number(el(`rec-m-rank-${sb}`)?.value || 9);
      })
      .forEach(row => container.appendChild(row));
  }

  function readManualSettingsFromDOM() {
    return {
      init: Number(el('rec-m-init')?.value || 250),
      oka: Number(el('rec-m-oka')?.value || 300),
      uma: String(el('rec-m-uma')?.value || '1030'),
      rate: Number(el('rec-m-rate')?.value || 30),
      decimal: !!el('rec-m-decimal')?.checked,
      tieSplit: !!el('rec-m-tie')?.checked
    };
  }

  function syncManualSettingsDOM(settings) {
    if (el('rec-m-init')) el('rec-m-init').value = settings.init;
    if (el('rec-m-oka')) el('rec-m-oka').value = settings.oka;
    if (el('rec-m-uma')) el('rec-m-uma').value = settings.uma;
    if (el('rec-m-rate')) el('rec-m-rate').value = String(settings.rate);
    if (el('rec-m-decimal')) el('rec-m-decimal').checked = settings.decimal;
    if (el('rec-m-tie')) el('rec-m-tie').checked = settings.tieSplit;
  }

  function computeManualEntry(persist = false) {
    const settings = readManualSettingsFromDOM();
    if (persist) {
      saveCalcSettings(settings);
      onSettingsSynced?.(settings);
      document.querySelectorAll('#rec-sessions-list a.rec-session-btn.accent').forEach(a => {
        try {
          const u = new URL(a.getAttribute('href'), location.origin);
          u.searchParams.set('rate', String(settings.rate));
          a.setAttribute('href', u.pathname + u.search + u.hash);
        } catch {}
      });
    }

    const rankedSlots = getManualRankedSlots();
    const topSlot = rankedSlots[0];
    const manualSlots = rankedSlots.slice(1);

    [1, 2, 3, 4].forEach(slot => {
      const inp = el(`rec-m-score-${slot}`);
      if (!inp) return;
      const isAuto = slot === topSlot;
      inp.readOnly = isAuto;
      inp.placeholder = isAuto ? '自動' : '';
    });

    const previewEl = el('rec-m-preview');
    const submitBtn = el('rec-m-submit');

    if (manualSlots.some(slot => (el(`rec-m-score-${slot}`)?.value || '').trim() === '')) {
      if (el(`rec-m-score-${topSlot}`)) el(`rec-m-score-${topSlot}`).value = '';
      if (previewEl) previewEl.innerHTML = '';
      manualLastResult = null;
      if (submitBtn) submitBtn.disabled = true;
      return;
    }

    const manualScores = manualSlots.map(slot => Number(el(`rec-m-score-${slot}`).value));
    const autoScore = calcAutoScore({ init: settings.init, manualScores, kyotakuExcluded: 0 });
    el(`rec-m-score-${topSlot}`).value = autoScore;

    const rankedScores = rankedSlots.map(slot => Number(el(`rec-m-score-${slot}`).value));
    const calc = calculateUmaOka({
      rankedScores,
      init: settings.init,
      oka: settings.oka,
      uma: settings.uma,
      rate: settings.rate,
      decimal: settings.decimal,
      tieSplit: settings.tieSplit,
      kyotakuExcluded: 0
    });

    manualLastResult = rankedSlots.map((slot, i) => ({
      name: cleanName(el(`rec-m-name-${slot}`)?.value, `P${slot}`),
      pt: calc.results[i].pt,
      ptStr: calc.results[i].ptStr,
      money: calc.results[i].money,
      rank: i + 1
    }));

    if (previewEl) {
      previewEl.innerHTML = manualLastResult.map(r => {
        const cls = r.pt > 0 ? 'pos' : r.pt < 0 ? 'neg' : '';
        return `<div class="rec-manual-prev-item">
          <span>${r.rank}位 ${escHtml(r.name)}</span>
          <span class="rec-manual-prev-pt ${cls}">${fmtPt(r.pt)}</span>
        </div>`;
      }).join('');
    }
    if (submitBtn) submitBtn.disabled = !currentUser;
  }

  function prefillManualNames() {
    let lastPlayers = [];
    try {
      const raw = localStorage.getItem('mahjong_table_last_players');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        lastPlayers = parsed.slice(0, 4).map(n => cleanName(n));
      }
    } catch {}

    const inputs = [1, 2, 3, 4].map(slot => el(`rec-m-name-${slot}`));
    inputs.forEach((inp, i) => {
      if (inp && !inp.value.trim() && lastPlayers[i]) {
        inp.value = lastPlayers[i];
      }
    });

    const firstInp = inputs[0];
    const cleanMyName = cleanName(myName);
    if (firstInp && !firstInp.value.trim() && cleanMyName) {
      const usedElsewhere = inputs.slice(1).some(inp => inp && inp.value.trim() === cleanMyName);
      if (!usedElsewhere) firstInp.value = cleanMyName;
    }
  }

  function initManualEntry() {
    const toggleBtn = el('rec-manual-toggle');
    const card = el('rec-manual-card');
    if (!toggleBtn || !card) return;

    syncManualSettingsDOM(loadCalcSettings());

    toggleBtn.addEventListener('click', () => {
      const open = card.style.display === 'none';
      if (open) {
        syncManualSettingsDOM(loadCalcSettings());
        prefillManualNames();
      }
      card.style.display = open ? 'block' : 'none';
      computeManualEntry(false);
    });

    ['rec-m-init', 'rec-m-oka', 'rec-m-uma', 'rec-m-rate', 'rec-m-decimal', 'rec-m-tie'].forEach(id => {
      const node = el(id);
      if (!node) return;
      ['input', 'change'].forEach(ev => node.addEventListener(ev, () => computeManualEntry(true)));
    });

    [1, 2, 3, 4].forEach(slot => {
      const nameInp = el(`rec-m-name-${slot}`);
      const scoreInp = el(`rec-m-score-${slot}`);
      const rankSel = el(`rec-m-rank-${slot}`);
      if (nameInp) {
        attachAutocomplete(nameInp, () => {
          const taken = new Set([1, 2, 3, 4]
            .filter(s => s !== slot)
            .map(s => el(`rec-m-name-${s}`)?.value.trim())
            .filter(Boolean));
          return playerHistory.filter(n => !taken.has(n));
        });
        nameInp.addEventListener('input', () => computeManualEntry(false));
      }
      if (scoreInp) {
        scoreInp.addEventListener('input', () => computeManualEntry(false));
      }
      if (rankSel) {
        rankSel.dataset.previousRank = rankSel.value;
        rankSel.addEventListener('change', () => {
          const prev = rankSel.dataset.previousRank;
          const next = rankSel.value;
          const other = [1, 2, 3, 4]
            .filter(s => s !== slot)
            .map(s => el(`rec-m-rank-${s}`))
            .find(sel => sel?.value === next);
          if (other) {
            other.value = prev;
            other.dataset.previousRank = prev;
          }
          rankSel.dataset.previousRank = next;
          reorderManualRows();
          computeManualEntry(false);
        });
      }
    });

    el('rec-m-submit')?.addEventListener('click', async () => {
      if (!currentUser || !manualLastResult) return;
      const btn = el('rec-m-submit');
      const msg = el('rec-m-msg');
      btn.disabled = true;
      btn.textContent = '記録中';
      const players = manualLastResult.map(r => ({ name: r.name, pt: r.pt, rank: r.rank }));
      try {
        await addMatch(currentUser.uid, {
          recordedAt: new Date().toISOString(),
          source: 'score',
          players
        });
        updateHistoryWithNames(players.map(p => p.name));
        await persistPlayerHistory();
        [1, 2, 3, 4].forEach(slot => {
          const sInp = el(`rec-m-score-${slot}`);
          if (sInp) sInp.value = '';
        });
        computeManualEntry(false);
        if (msg) {
          msg.textContent = '記録しました';
          msg.className = 'rec-msg ok';
          setTimeout(() => { msg.textContent = ''; msg.className = 'rec-msg'; }, 3000);
        }
        toast('試合を記録しました', 'success');
      } catch (err) {
        console.error('手動記録エラー:', err);
        if (msg) {
          msg.textContent = '記録失敗';
          msg.className = 'rec-msg err';
        }
        toast('記録に失敗しました', 'error');
      } finally {
        btn.disabled = !manualLastResult;
        btn.textContent = '試合記録';
      }
    });

    computeManualEntry(false);
  }

  // ── Render Matches / Sessions / All-time ────
  function renderMatches(allMatches) {
    const container = el('rec-sessions-list');
    if (!container) return;
    if (allMatches.length === 0) {
      container.innerHTML = '<div class="rec-empty">まだ記録がありません</div>';
      renderAlltimeTotals([]);
      return;
    }

    const groups = groupMatches(allMatches);
    container.innerHTML = groups.map((group, gi) => {
      const { date, colPlayers, matches: gMatches } = group;
      const tableCount = gMatches.filter(m => m.tableGame || m.source === 'table').length;
      const scoreCount = gMatches.length - tableCount;
      const sourceSummary = [
        tableCount ? `テーブル${tableCount}` : '',
        scoreCount ? `点数${scoreCount}` : ''
      ].filter(Boolean).join(' / ');

      const totals = colPlayers.map(() => 0);
      gMatches.forEach(m => {
        colPlayers.forEach((pname, ci) => {
          const found = (m.players || []).find(p => p.name === pname);
          if (found && typeof found.pt === 'number') totals[ci] += found.pt;
        });
      });

      const matchRows = gMatches.map((m, mi) => {
        const isTable = !!(m.tableGame || m.source === 'table');
        const clock = formatMatchTime(m.recordedAt);
        return `<tr class="rec-row-clickable" data-mid="${escHtml(m.id)}" data-midx="${mi}" data-gidx="${gi}">
          <td>
            <button type="button" class="rec-match-btn ${isTable ? 'is-table' : ''}" title="${escHtml(clock || (isTable ? 'テーブル' : '点数'))}">G${mi + 1}</button>
          </td>
          ${colPlayers.map(pname => {
            const found = (m.players || []).find(p => p.name === pname);
            const pt = found && typeof found.pt === 'number' ? found.pt : 0;
            return `<td class="${ptTextClass(pt)}">${fmtPt(pt)}</td>`;
          }).join('')}
          <td>
            <button type="button" class="rec-act-btn rec-edit-btn" data-mid="${escHtml(m.id)}" data-gidx="${gi}" title="編集">✎</button>
            <button type="button" class="rec-act-btn del rec-del-btn" data-mid="${escHtml(m.id)}" title="削除">×</button>
          </td>
        </tr>`;
      }).join('');

      const sessionStats = getSessionStats(group);
      const settleNames = sessionStats.map(s => s.name).join(',');
      const settlePts = sessionStats.map(s => (Math.round(s.total * 10) / 10).toFixed(1)).join(',');
      const { rate } = loadCalcSettings();
      const settleUrl = `/mahjong/?names=${encodeURIComponent(settleNames)}&pts=${encodeURIComponent(settlePts)}&rate=${encodeURIComponent(rate)}#t2`;

      return `<div class="rec-session-card">
        <div class="rec-session-header">
          <div>
            <div class="rec-session-date">${escHtml(date)}</div>
            <div class="rec-session-players">${colPlayers.map(escHtml).join(' · ')}</div>
          </div>
          <span class="rec-session-source">${escHtml(sourceSummary)}</span>
        </div>
        <div class="rec-tbl-wrap">
          <table class="rec-tbl">
            <colgroup>
              <col class="rec-col-match">
              ${colPlayers.map(() => '<col>').join('')}
              <col class="rec-col-actions">
            </colgroup>
            <thead><tr>
              <th></th>
              ${colPlayers.map(n => `<th title="${escHtml(n)}">${escHtml(n)}</th>`).join('')}
              <th></th>
            </tr></thead>
            <tbody>${matchRows}</tbody>
            <tfoot><tr>
              <th>合計</th>
              ${totals.map(t => `<th class="${ptTextClass(Math.round(t * 10) / 10)}">${fmtPt(Math.round(t * 10) / 10)}</th>`).join('')}
              <th></th>
            </tr></tfoot>
          </table>
        </div>
        <div class="rec-session-footer">
          <span class="rec-session-count">${gMatches.length}試合</span>
          <div class="rec-session-btns">
            <button type="button" class="rec-session-btn rec-stats-btn" data-gidx="${gi}">日別統計</button>
            <button type="button" class="rec-session-btn rec-image-btn" data-gidx="${gi}">結果画像</button>
            <a class="rec-session-btn accent" href="${settleUrl}">総合ポイント精算</a>
          </div>
        </div>
      </div>`;
    }).join('');

    const matchMap = {};
    allMatches.forEach(m => { matchMap[m.id] = m; });

    container.querySelectorAll('.rec-row-clickable').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('.rec-edit-btn, .rec-del-btn')) return;
        const match = matchMap[row.dataset.mid];
        if (match) openMatchDetail(match, Number(row.dataset.midx));
      });
    });

    container.querySelectorAll('.rec-edit-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const match = matchMap[btn.dataset.mid];
        const group = groups[Number(btn.dataset.gidx)];
        if (!match || !group) return;
        const displayRow = btn.closest('tr');
        displayRow.replaceWith(buildEditRow(match, displayRow, group.colPlayers));
      });
    });

    container.querySelectorAll('.rec-del-btn').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        if (!confirm('この試合の記録を削除しますか？')) return;
        try {
          await deleteMatch(currentUser.uid, btn.dataset.mid);
          toast('記録を削除しました', 'info');
        } catch (err) {
          console.error('削除エラー:', err);
          toast('削除に失敗しました', 'error');
        }
      });
    });

    container.querySelectorAll('.rec-stats-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const g = groups[Number(btn.dataset.gidx)];
        if (g) openGroupStats(g);
      });
    });

    container.querySelectorAll('.rec-image-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const group = groups[Number(btn.dataset.gidx)];
        if (!group) return;
        const origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = '作成中…';
        try {
          const { blob, fileName } = await generateSessionImage(group);
          openImagePreview(blob, fileName);
        } catch (err) {
          console.error('結果画像エラー:', err);
          toast('結果画像を作成できませんでした', 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = origText;
        }
      });
    });

    renderAlltimeTotals(allMatches);
  }

  function renderAlltimeTotals(allMatches) {
    const sec = el('rec-alltime-section');
    const body = el('rec-alltime-table');
    if (!sec || !body) return;
    const { totalMatches, entries } = computeAlltimeTotals(allMatches);
    if (!entries.length) {
      sec.style.display = 'none';
      return;
    }
    sec.style.display = 'block';
    body.innerHTML = `
      <div class="rec-panel-note">のべ ${totalMatches} 試合</div>
      ${entries.map(e => `
        <div class="rec-alltime-row">
          <span class="rec-alltime-name">${escHtml(e.name)}</span>
          <span class="${ptTextClass(e.pt)}">${fmtPt(e.pt)}</span>
        </div>`).join('')}`;
  }

  // ── Player History List (Rename / Delete) ───
  function confirmPlayerDeletion(name) {
    const dialog = el('player-delete-dialog');
    if (!dialog) return Promise.resolve(confirm(`「${name}」をプレイヤー一覧から削除しますか？`));
    el('player-delete-name').textContent = `「${name}」`;
    dialog.returnValue = 'cancel';
    dialog.showModal();
    return new Promise(resolve => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'delete'), { once: true });
    });
  }

  function renderPlayerHistory() {
    const sec = el('rec-player-history-section');
    const container = el('rec-player-history-list');
    if (!sec || !container) return;
    if (!playerHistory.length) {
      sec.style.display = 'none';
      return;
    }
    sec.style.display = 'block';
    container.innerHTML = `<div class="rec-players-grid">${
      playerHistory.map(name => `
        <div class="rec-player-item">
          <span class="rec-player-name">${escHtml(name)}</span>
          <div class="rec-player-acts">
            <button type="button" class="rec-p-btn rec-p-edit" data-name="${escHtml(name)}">編集</button>
            <button type="button" class="rec-p-btn del rec-p-del" data-name="${escHtml(name)}">削除</button>
          </div>
        </div>`).join('')
    }</div>`;

    container.querySelectorAll('.rec-p-edit').forEach(btn => {
      btn.addEventListener('click', () => {
        const oldName = btn.dataset.name;
        const row = btn.closest('.rec-player-item');
        if (!row) return;
        row.classList.add('is-editing');
        row.innerHTML = `
          <input class="rec-p-inp" value="${escHtml(oldName)}" maxlength="30" aria-label="${escHtml(oldName)}の新しい名前">
          <div class="rec-player-acts">
            <button type="button" class="rec-p-btn save">保存</button>
            <button type="button" class="rec-p-btn cancel">取消</button>
          </div>
          <span class="rec-p-err" aria-live="polite"></span>`;
        const input = row.querySelector('.rec-p-inp');
        const saveBtn = row.querySelector('.save');
        const cancelBtn = row.querySelector('.cancel');
        const errEl = row.querySelector('.rec-p-err');

        const saveEdit = async () => {
          const newName = cleanName(input.value);
          if (!newName) { errEl.textContent = '名前を入力してください'; return; }
          if (newName === oldName) { renderPlayerHistory(); return; }
          if (playerHistory.includes(newName) || matches.some(m => (m.players || []).some(p => p.name === newName))) {
            errEl.textContent = '同じ名前が既にあります';
            return;
          }
          input.disabled = true;
          saveBtn.disabled = true;
          cancelBtn.disabled = true;
          saveBtn.textContent = '保存中';
          try {
            const res = await renamePlayer(currentUser.uid, oldName, newName, {
              playerHistory,
              myName,
              matches
            });
            playerHistory = res.renamedHistory;
            myName = res.newMyName;
            matches = matches.map(match => {
              const item = res.matchPatches.find(c => c.id === match.id);
              return item ? { ...match, ...item.patch } : match;
            });
            if (el('my-name-input')) el('my-name-input').value = myName;
            renderPlayerHistory();
            renderMatches(matches);
            onProfileChanged?.({ myName, playerHistory, renamed: { oldName, newName } });
            toast('名前を変更しました', 'success');
          } catch (err) {
            console.error('名前変更エラー:', err);
            input.disabled = false;
            saveBtn.disabled = false;
            cancelBtn.disabled = false;
            saveBtn.textContent = '保存';
            errEl.textContent = '名前変更に失敗しました';
          }
        };

        saveBtn.addEventListener('click', saveEdit);
        cancelBtn.addEventListener('click', () => renderPlayerHistory());
        input.addEventListener('keydown', e => {
          if (e.key === 'Enter') saveEdit();
          if (e.key === 'Escape') renderPlayerHistory();
        });
        input.focus();
        input.select();
      });
    });

    container.querySelectorAll('.rec-p-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        const name = btn.dataset.name;
        if (!await confirmPlayerDeletion(name)) return;
        const prev = playerHistory.slice();
        playerHistory = playerHistory.filter(n => n !== name);
        try {
          await persistPlayerHistory();
          toast('プレイヤーを削除しました', 'info');
        } catch (err) {
          console.error('プレイヤー削除エラー:', err);
          playerHistory = prev;
          renderPlayerHistory();
          toast('削除に失敗しました', 'error');
        }
      });
    });
  }

  // ── My Name Save ───────────────────────────
  el('my-name-save')?.addEventListener('click', async () => {
    if (!currentUser) return;
    const name = cleanName(el('my-name-input')?.value);
    myName = name;
    const msg = el('my-name-msg');
    try {
      await saveProfile(currentUser.uid, { myName: name });
      if (name) {
        updateHistoryWithNames([name]);
        await persistPlayerHistory();
      } else {
        onProfileChanged?.({ myName, playerHistory });
      }
      if (msg) {
        msg.textContent = '保存済';
        msg.className = 'rec-msg ok';
        setTimeout(() => { msg.textContent = ''; msg.className = 'rec-msg'; }, 2000);
      }
    } catch (err) {
      console.error(err);
      if (msg) {
        msg.textContent = '保存失敗';
        msg.className = 'rec-msg err';
      }
    }
  });
  if (el('my-name-input')) {
    attachAutocomplete(el('my-name-input'), () => playerHistory);
  }

  // ── Auth State & Wiring ────────────────────
  el('rec-login-btn')?.addEventListener('click', () => {
    signInWithGoogle().catch(err => {
      console.error('ログインエラー:', err);
      toast('ログインに失敗しました', 'error');
    });
  });
  el('rec-logout-btn')?.addEventListener('click', () => signOutUser());

  function updateAuthUI(user) {
    const wall = el('rec-login-wall');
    const content = el('rec-content');
    if (wall && content) {
      wall.style.display = user ? 'none' : 'flex';
      content.style.display = user ? 'block' : 'none';
    }
    if (user) {
      if (el('rec-avatar')) el('rec-avatar').src = user.photoURL || '';
      if (el('rec-username')) el('rec-username').textContent = user.displayName || user.email || '';
    }
  }

  subscribeAuth(async user => {
    currentUser = user;
    updateAuthUI(user);
    if (matchesUnsub) { matchesUnsub(); matchesUnsub = null; }

    if (user) {
      try {
        const profile = await loadProfile(user.uid);
        myName = profile.myName;
        playerHistory = profile.playerNames;
        if (el('my-name-input')) el('my-name-input').value = myName;
        renderPlayerHistory();
        onProfileChanged?.({ myName, playerHistory });
      } catch (err) {
        console.error('プロフィール読込エラー:', err);
      }

      matchesUnsub = subscribeMatches(user.uid, list => {
        matches = list;
        renderMatches(matches);
      });
    } else {
      matches = [];
      myName = '';
      playerHistory = [];
      renderMatches([]);
      renderPlayerHistory();
      onProfileChanged?.({ myName, playerHistory });
    }
    computeManualEntry(false);
    onAuthChanged?.(user);
  });

  initImagePreviewDialog();
  initManualEntry();

  async function recordMatchFromTable(matchRecord, playerNames) {
    if (!currentUser) throw new Error('Not logged in');
    await addMatch(currentUser.uid, matchRecord);
    updateHistoryWithNames(playerNames);
    await persistPlayerHistory();
  }

  return {
    getCurrentUser: () => currentUser,
    getPlayerHistory: () => playerHistory,
    getMyName: () => myName,
    signIn: () => signInWithGoogle(),
    recordMatchFromTable,
    loadCalcSettings,
    saveCalcSettings,
    syncManualSettingsDOM: s => {
      syncManualSettingsDOM(s);
      computeManualEntry(false);
    }
  };
}
