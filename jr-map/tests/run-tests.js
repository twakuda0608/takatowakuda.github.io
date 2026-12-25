#!/usr/bin/env node
/**
 * JR Passenger Rules Golden Test Runner
 * tracks.js を読み込まず Node.js 標準モジュールのみで高速実行する。
 *
 * Usage:
 *   node tests/run-tests.js
 *   node tests/run-tests.js --rule B-01
 *   node tests/run-tests.js --id active-east-under-100km
 *   node tests/run-tests.js --verbose
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const CASES_PATH = path.resolve(__dirname, 'golden-cases.json');

// エンジン内の console.warn を退避（テスト出力を汚さないため）
const engineWarnings = [];
console.warn = (...args) => {
  engineWarnings.push(args.map(a => String(a)).join(' '));
};

// ブラウザグローバル互換シム & tracks.js の読み込みスキップ
global.window = global.window || global;
const tracksPath = path.resolve(ROOT_DIR, 'data', 'tracks.js');
require.cache[tracksPath] = {
  id: tracksPath,
  filename: tracksPath,
  loaded: true,
  exports: {}
};
window.JR_TRACKS = {};

const buildData = require(path.resolve(ROOT_DIR, 'data', 'build-data.js'));
const STATIONS = buildData.JR_STATIONS || {};
const LINES = buildData.JR_LINES || [];
const CATEGORIES = buildData.JR_CATEGORIES || [];

window.JR_STATIONS = STATIONS;
window.STATIONS = STATIONS;
window.JR_LINES = LINES;
window.JR_CATEGORIES = CATEGORIES;

require(path.resolve(ROOT_DIR, 'data', 'official-kilos.js'));
const FareRulesData = require(path.resolve(ROOT_DIR, 'data', 'fare-rules-data.js'));
const FareEngine = require(path.resolve(ROOT_DIR, 'fare-engine.js'));
const RouteEngine = require(path.resolve(ROOT_DIR, 'route-engine.js'));
const OptimizerEngine = require(path.resolve(ROOT_DIR, 'optimizer-engine.js'));

// -------------------------------------------------------
// 駅解決ヘルパー（cli.js 同等の決定論的解決）
// -------------------------------------------------------
function getPrefAbbr(pref) {
  if (!pref) return '';
  if (pref === '北海道') return '北海道';
  return pref.replace(/[都府県]$/, '');
}

function distKm(a, b) {
  if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') return Infinity;
  const meanLatRad = ((a.lat + b.lat) * 0.5) * (Math.PI / 180);
  const dx = (a.lng - b.lng) * 111.32 * Math.cos(meanLatRad);
  const dy = (a.lat - b.lat) * 111.32;
  return Math.sqrt(dx * dx + dy * dy);
}

function resolveStationId(input, refStation) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('駅指定が空です');

  if (STATIONS[raw]) return STATIONS[raw];
  const lower = raw.toLowerCase();
  for (const id in STATIONS) {
    if (id.toLowerCase() === lower) return STATIONS[id];
  }

  const parenMatch = raw.match(/^(.+?)[（(]([^）)]+)[）)]$/);
  if (parenMatch) {
    const baseName = parenMatch[1].trim();
    const prefRaw = parenMatch[2].trim();
    const prefAbbr = getPrefAbbr(prefRaw);
    const matches = Object.values(STATIONS).filter(st => {
      if (!st) return false;
      if (st.name !== baseName) return false;
      return st.pref === prefRaw || getPrefAbbr(st.pref || '') === prefAbbr;
    });
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      matches.sort((a, b) => (refStation ? distKm(refStation, a) - distKm(refStation, b) : 0));
      return matches[0];
    }
    throw new Error(`駅が見つかりません: ${raw}`);
  }

  const exactMatches = Object.values(STATIONS).filter(st => st && st.name === raw);
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1) {
    const sorted = exactMatches.slice().sort((a, b) => {
      if (refStation) {
        const da = distKm(refStation, a);
        const db = distKm(refStation, b);
        if (Math.abs(da - db) > 0.1) return da - db;
      }
      return (b.lines ? b.lines.length : 0) - (a.lines ? a.lines.length : 0);
    });
    return sorted[0];
  }

  throw new Error(`駅が見つかりません: ${raw}`);
}

function pickRefStation(inputs) {
  for (const raw of inputs) {
    if (!raw) continue;
    const s = String(raw).trim();
    if (STATIONS[s]) return STATIONS[s];
    const m = Object.values(STATIONS).filter(st => st && st.name === s);
    if (m.length === 1) return m[0];
  }
  return null;
}

// -------------------------------------------------------
// 引数パース
// -------------------------------------------------------
function parseCliArgs(argv) {
  const filters = { rules: [], ids: [], verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--verbose' || a === '-v') {
      filters.verbose = true;
    } else if (a === '--rule' && i + 1 < argv.length) {
      argv[++i].split(',').forEach(s => { if (s.trim()) filters.rules.push(s.trim()); });
    } else if (a.startsWith('--rule=')) {
      a.slice(7).split(',').forEach(s => { if (s.trim()) filters.rules.push(s.trim()); });
    } else if (a === '--id' && i + 1 < argv.length) {
      argv[++i].split(',').forEach(s => { if (s.trim()) filters.ids.push(s.trim()); });
    } else if (a.startsWith('--id=')) {
      a.slice(5).split(',').forEach(s => { if (s.trim()) filters.ids.push(s.trim()); });
    }
  }
  return filters;
}

// -------------------------------------------------------
// ケース実行とアサーション
// -------------------------------------------------------
function executeCase(tc) {
  const inp = tc.input || {};
  const cmd = tc.command || 'route';

  if (cmd === 'route' || cmd === 'split' || cmd === 'split-all' || cmd === 'split-manual') {
    const viaInputs = Array.isArray(inp.via) ? inp.via : [];
    const deptRef = pickRefStation([inp.dest, ...viaInputs]);
    const deptSt = resolveStationId(inp.dept, deptRef);
    const destSt = resolveStationId(inp.dest, deptSt);

    const viaSts = [];
    let prev = deptSt;
    for (const v of viaInputs) {
      const vSt = resolveStationId(v, prev);
      viaSts.push(vSt);
      prev = vSt;
    }

    const shinkansenSegments = [];
    if (Array.isArray(inp.shinkansenSegments)) {
      for (const seg of inp.shinkansenSegments) {
        const fSt = resolveStationId(seg.from, deptSt);
        const tSt = resolveStationId(seg.to, fSt);
        shinkansenSegments.push({ fromId: fSt.id, toId: tSt.id });
      }
    }

    const routeRes = RouteEngine.searchMarsRoute(deptSt.id, viaSts.map(s => s.id), destSt.id, {
      useShinkansen: !!inp.useShinkansen,
      searchMode: inp.searchMode || (inp.requireOneWay ? 'oneway' : 'shortest'),
      shinkansenSegments,
      forceShinkansenOnlyInSegments: shinkansenSegments.length > 0,
      fareType: inp.fareType || 'adult',
      skipGeometry: true,
      tracks: {}
    });

    if (cmd === 'route') {
      return { type: 'route', result: routeRes };
    }

    if (!routeRes || !routeRes.success) {
      return { type: 'split', result: { success: false, error: routeRes ? routeRes.error : 'route failed', routeResult: routeRes } };
    }

    let stopoverRanges;
    if (Array.isArray(inp.stopoverRanges)) {
      stopoverRanges = inp.stopoverRanges.map(r => {
        if (Number.isInteger(r.startIdx) && Number.isInteger(r.endIdx)) {
          return { startIdx: r.startIdx, endIdx: r.endIdx };
        }
        const fSt = resolveStationId(r.from, deptSt);
        const tSt = resolveStationId(r.to, fSt);
        return { fromId: fSt.id, toId: tSt.id };
      });
    }

    if (cmd === 'split-all') {
      if (!routeRes || !routeRes.success) {
        return { type: 'split-all', result: { success: false, error: routeRes ? routeRes.error : 'route failed', routeResult: routeRes } };
      }
      if (typeof OptimizerEngine.findAllSplitPatterns !== 'function') {
        return { type: 'split-all', result: { success: false, missingFn: true } };
      }
      const allRes = OptimizerEngine.findAllSplitPatterns(routeRes, {
        fareType: inp.fareType || 'adult',
        maxSplits: inp.maxSplits,
        maxPatternsPerSplit: inp.maxPatternsPerSplit,
        stopoverRanges,
        allowSplitInsideStopoverRange: inp.allowSplitInsideStopoverRange,
        allowOverlapAcrossSplits: !!inp.allowOverlapAcrossSplits,
        skipGeometry: true,
        tracks: {}
      });
      return { type: 'split-all', result: allRes, routeResult: routeRes, maxPatternsPerSplit: inp.maxPatternsPerSplit || 20, stopoverRanges };
    }

    if (cmd === 'split-manual') {
      if (!routeRes || !routeRes.success) {
        return { type: 'split-manual', result: { success: false, error: routeRes ? routeRes.error : 'route failed', routeResult: routeRes } };
      }
      if (Array.isArray(inp.splitStations) || Array.isArray(inp.splitIndices)) {
        if (typeof OptimizerEngine.evaluateManualSplitAtStations !== 'function') {
          return { type: 'split-manual', result: { success: false, missingFn: true } };
        }
        let indices = Array.isArray(inp.splitIndices) ? inp.splitIndices.slice() : [];
        if (Array.isArray(inp.splitStations)) {
          const segs = routeRes.fullSegments || [];
          const nodeIds = segs.length > 0 ? [segs[0].from, ...segs.map(s => s.to)] : [];
          indices = inp.splitStations.map(stInput => {
            const targetSt = resolveStationId(stInput, deptSt);
            return nodeIds.findIndex((id, i) => i > 0 && i < nodeIds.length - 1 && id === targetSt.id);
          });
        }
        const multiRes = OptimizerEngine.evaluateManualSplitAtStations(routeRes, indices, {
          fareType: inp.fareType || 'adult',
          adjustForCityZones: inp.adjustForCityZones,
          skipGeometry: true,
          tracks: {}
        });
        return { type: 'split-manual', result: multiRes, routeResult: routeRes };
      }
      if (typeof OptimizerEngine.evaluateManualSplitAtStation !== 'function') {
        return { type: 'split-manual', result: { success: false, missingFn: true } };
      }
      let splitIdx = inp.splitIdx;
      if (splitIdx === undefined && inp.splitStation) {
        const segs = routeRes.fullSegments || [];
        const nodeIds = segs.length > 0 ? [segs[0].from, ...segs.map(s => s.to)] : [];
        const targetSt = resolveStationId(inp.splitStation, deptSt);
        splitIdx = nodeIds.findIndex((id, i) => i > 0 && i < nodeIds.length - 1 && id === targetSt.id);
      }
      const manualRes = OptimizerEngine.evaluateManualSplitAtStation(routeRes, splitIdx, {
        fareType: inp.fareType || 'adult',
        adjustForCityZones: inp.adjustForCityZones,
        skipGeometry: true,
        tracks: {}
      });
      return { type: 'split-manual', result: manualRes, routeResult: routeRes };
    }

    const splitRes = OptimizerEngine.findOptimalSplitTickets(routeRes, {
      fareType: inp.fareType || 'adult',
      stopoverRanges,
      allowSplitInsideStopoverRange: inp.allowSplitInsideStopoverRange,
      allowOverlapAcrossSplits: !!inp.allowOverlapAcrossSplits,
      skipGeometry: true,
      tracks: {}
    });
    return { type: 'split', result: splitRes, routeResult: routeRes, stopoverRanges };
  }

  if (cmd === 'cheapest') {
    const visitInputs = Array.isArray(inp.visits) ? inp.visits : [];
    const returnToStart = inp.returnToStart !== undefined ? !!inp.returnToStart : true;
    const deptRef = pickRefStation([...visitInputs, inp.dest]);
    const deptSt = resolveStationId(inp.dept, deptRef);

    const visitSts = [];
    let prev = deptSt;
    for (const v of visitInputs) {
      const vSt = resolveStationId(v, prev);
      visitSts.push(vSt);
      prev = vSt;
    }

    let destSt = null;
    if (!returnToStart && inp.dest) {
      destSt = resolveStationId(inp.dest, prev);
    }

    const optRes = OptimizerEngine.findCheapestTicketPlan(deptSt.id, visitSts.map(s => s.id), {
      returnToStart,
      destId: returnToStart ? null : (destSt ? destSt.id : null),
      keepOrder: !!inp.keepOrder,
      preferStopover: !!inp.preferStopover,
      useShinkansen: !!inp.useShinkansen,
      fareType: inp.fareType || 'adult',
      maxPlans: inp.maxPlans || 5,
      skipGeometry: true,
      tracks: {}
    });
    return { type: 'cheapest', result: optRes };
  }

  if (cmd === 'stopover-check') {
    const viaInputs = Array.isArray(inp.via) ? inp.via : [];
    const deptRef = pickRefStation([inp.dest, ...viaInputs]);
    const deptSt = resolveStationId(inp.dept, deptRef);
    const destSt = resolveStationId(inp.dest, deptSt);

    const viaSts = [];
    let prev = deptSt;
    for (const v of viaInputs) {
      const vSt = resolveStationId(v, prev);
      viaSts.push(vSt);
      prev = vSt;
    }

    const shinkansenSegments = [];
    if (Array.isArray(inp.shinkansenSegments)) {
      for (const seg of inp.shinkansenSegments) {
        const fSt = resolveStationId(seg.from, deptSt);
        const tSt = resolveStationId(seg.to, fSt);
        shinkansenSegments.push({ fromId: fSt.id, toId: tSt.id });
      }
    }

    const routeRes = RouteEngine.searchMarsRoute(deptSt.id, viaSts.map(s => s.id), destSt.id, {
      useShinkansen: !!inp.useShinkansen,
      searchMode: inp.searchMode || 'shortest',
      shinkansenSegments,
      forceShinkansenOnlyInSegments: shinkansenSegments.length > 0,
      fareType: inp.fareType || 'adult',
      skipGeometry: true,
      tracks: {}
    });

    if (!routeRes || !routeRes.success) {
      return { type: 'stopover-check', result: { success: false, error: routeRes ? routeRes.error : 'route failed' } };
    }
    if (typeof OptimizerEngine.canStopoverAndDrop !== 'function') {
      return { type: 'stopover-check', result: { success: true, allowed: null, missingFn: true } };
    }

    const midStopIds = (Array.isArray(inp.midStops) ? inp.midStops : []).map(n => resolveStationId(n, deptSt).id);
    const dropId = inp.drop ? resolveStationId(inp.drop, destSt).id : null;
    const allowed = OptimizerEngine.canStopoverAndDrop(routeRes, midStopIds, dropId, STATIONS);
    return { type: 'stopover-check', result: { success: true, allowed } };
  }

  if (cmd === 'same-fare-area') {
    const viaInputs = Array.isArray(inp.via) ? inp.via : [];
    const deptRef = pickRefStation([inp.dest, ...viaInputs]);
    const deptSt = resolveStationId(inp.dept, deptRef);
    const destSt = resolveStationId(inp.dest, deptSt);

    const viaSts = [];
    let prev = deptSt;
    for (const v of viaInputs) {
      const vSt = resolveStationId(v, prev);
      viaSts.push(vSt);
      prev = vSt;
    }

    const shinkansenSegments = [];
    if (Array.isArray(inp.shinkansenSegments)) {
      for (const seg of inp.shinkansenSegments) {
        const fSt = resolveStationId(seg.from, deptSt);
        const tSt = resolveStationId(seg.to, fSt);
        shinkansenSegments.push({ fromId: fSt.id, toId: tSt.id });
      }
    }

    const routeRes = RouteEngine.searchMarsRoute(deptSt.id, viaSts.map(s => s.id), destSt.id, {
      useShinkansen: !!inp.useShinkansen,
      searchMode: inp.searchMode || 'shortest',
      shinkansenSegments,
      forceShinkansenOnlyInSegments: shinkansenSegments.length > 0,
      fareType: inp.fareType || 'adult',
      skipGeometry: true,
      tracks: {}
    });

    if (!routeRes || !routeRes.success) {
      return { type: 'same-fare-area', result: { success: false, error: routeRes ? routeRes.error : 'route failed' } };
    }
    if (typeof OptimizerEngine.findSameFareReachableEndpoints !== 'function') {
      return { type: 'same-fare-area', result: { success: false, missingFn: true } };
    }

    const areaRes = OptimizerEngine.findSameFareReachableEndpoints(routeRes, {
      fareType: inp.fareType || 'adult',
      maxExtraKm: inp.maxExtraKm,
      maxHops: inp.maxHops,
      maxEvaluations: inp.maxEvaluations
    });
    return { type: 'same-fare-area', result: areaRes };
  }

  throw new Error(`未対応コマンド: ${cmd}`);
}

function compareValue(field, actual, expected, mismatches) {
  if (typeof expected === 'number') {
    if (typeof actual !== 'number' || Number.isNaN(actual)) {
      mismatches.push(`${field}: expected ${expected}, got ${actual}`);
      return;
    }
    if (Math.abs(actual - expected) > 0.05) {
      mismatches.push(`${field}: expected ${expected}, got ${actual}`);
    }
    return;
  }
  if (actual !== expected) {
    mismatches.push(`${field}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertCase(tc, execOut) {
  const exp = tc.expected || {};
  const mismatches = [];
  const res = execOut.result;
  const expectedSuccess = exp.success !== undefined ? exp.success : true;

  if (res && res.missingFn) {
    mismatches.push(`${execOut.type}: target engine function is not defined`);
    return mismatches;
  }

  if (!res || !!res.success !== expectedSuccess) {
    mismatches.push(`success: expected ${expectedSuccess}, got ${res ? res.success : res} (error: ${res && res.error ? res.error : 'none'})`);
    return mismatches;
  }

  if (!expectedSuccess) {
    return mismatches;
  }

  if (execOut.type === 'route') {
    const fr = res.fareRules || {};
    const routeDirectFields = [
      'isOneWayTrip', 'totalKm', 'actualKm', 'marsString',
      'isLoopRoute', 'hasEstimatedDistance'
    ];
    for (const k of routeDirectFields) {
      if (exp[k] !== undefined) compareValue(k, res[k], exp[k], mismatches);
    }

    if (exp.article70Applied !== undefined) {
      const actual70 = fr.article70Applied !== undefined ? fr.article70Applied : res.article70Applied;
      compareValue('article70Applied', actual70, exp.article70Applied, mismatches);
    }
    if (exp.article70Paragraph3Applied !== undefined) {
      const actual70_3 = fr.article70Paragraph3Applied !== undefined ? fr.article70Paragraph3Applied : false;
      compareValue('article70Paragraph3Applied', actual70_3, exp.article70Paragraph3Applied, mismatches);
    }
    if (exp.article70ShortenKm !== undefined) {
      const actual70Km = fr.article70ShortenKm !== undefined ? fr.article70ShortenKm : res.article70ShortenKm;
      compareValue('article70ShortenKm', actual70Km, exp.article70ShortenKm, mismatches);
    }

    const fareRulesFields = [
      'fareKm', 'adultFare', 'childFare', 'studentFare', 'isStudentEligible',
      'addonFare', 'barrierFreeFee',
      'stopoverAllowed', 'validityDays', 'displayDeptName', 'displayDestName',
      'deptZoneApplied', 'destZoneApplied', 'article69Applied', 'hasBranchShortening', 'branchShortenKm',
      'isSuburbanOnly', 'suburbanAreaName', 'isInterCompany', 'primaryCompany',
      'eastKm', 'centralKm', 'westKm', 'hokkaidoKm', 'shikokuKm', 'kyushuKm',
      'trunkKm', 'localKm', 'marsRouteCount', 'isMarsIssuable',
      'marsConnectionCodeCount', 'marsTicketSize', 'marsViaBytes', 'marsPrintOverflow',
      'marsPrintedString', 'marsUsedShortNames', 'marsPrintedBytes',
      'isAvailable'
    ];
    for (const k of fareRulesFields) {
      if (exp[k] !== undefined) compareValue(k, fr[k], exp[k], mismatches);
    }

    if (Array.isArray(exp.marsOverflowTokens)) {
      const actualOverflow = Array.isArray(fr.marsOverflowTokens) ? fr.marsOverflowTokens : [];
      if (JSON.stringify(actualOverflow) !== JSON.stringify(exp.marsOverflowTokens)) {
        mismatches.push(`marsOverflowTokens: expected ${JSON.stringify(exp.marsOverflowTokens)}, got ${JSON.stringify(actualOverflow)}`);
      }
    }
    if (Array.isArray(exp.marsPrintedTokens)) {
      const actualPrinted = Array.isArray(fr.marsPrintedTokens) ? fr.marsPrintedTokens : [];
      if (JSON.stringify(actualPrinted) !== JSON.stringify(exp.marsPrintedTokens)) {
        mismatches.push(`marsPrintedTokens: expected ${JSON.stringify(exp.marsPrintedTokens)}, got ${JSON.stringify(actualPrinted)}`);
      }
    }
    if (exp.marsContains !== undefined) {
      const ms = String(res.marsString || '');
      const targets = Array.isArray(exp.marsContains) ? exp.marsContains : [exp.marsContains];
      for (const sub of targets) {
        if (!ms.includes(sub)) {
          mismatches.push(`marsContains: "${ms}" does not include "${sub}"`);
        }
      }
    }
    if (exp.marsNotContains !== undefined) {
      const ms = String(res.marsString || '');
      const targets = Array.isArray(exp.marsNotContains) ? exp.marsNotContains : [exp.marsNotContains];
      for (const sub of targets) {
        if (ms.includes(sub)) {
          mismatches.push(`marsNotContains: "${ms}" unexpectedly includes "${sub}"`);
        }
      }
    }
    if (Array.isArray(exp.appliedCorridorIds)) {
      const actualIds = (fr.article69Details || []).map(c => c.id);
      for (const cid of exp.appliedCorridorIds) {
        if (!actualIds.includes(cid)) {
          mismatches.push(`appliedCorridorIds: missing "${cid}" in [${actualIds.join(', ')}]`);
        }
      }
    }
    if (Array.isArray(exp.appliedRuleIds)) {
      const actualRuleIds = (fr.appliedRules || []).map(r => r.ruleId);
      if (JSON.stringify(actualRuleIds) !== JSON.stringify(exp.appliedRuleIds)) {
        mismatches.push(`appliedRuleIds: expected ${JSON.stringify(exp.appliedRuleIds)}, got ${JSON.stringify(actualRuleIds)}`);
      }
    }
    if (Array.isArray(exp.appliedRuleIdsIncludes)) {
      const actualRuleIds = (fr.appliedRules || []).map(r => r.ruleId);
      for (const rid of exp.appliedRuleIdsIncludes) {
        if (!actualRuleIds.includes(rid)) {
          mismatches.push(`appliedRuleIdsIncludes: missing "${rid}" in [${actualRuleIds.join(', ')}]`);
        }
      }
    }
    if (exp.appliedSpecialFare !== undefined) {
      if (exp.appliedSpecialFare === null) {
        if (fr.appliedSpecialFare) {
          mismatches.push(`appliedSpecialFare: expected null, got ${JSON.stringify(fr.appliedSpecialFare)}`);
        }
      } else {
        if (!fr.appliedSpecialFare) {
          mismatches.push(`appliedSpecialFare: expected ${JSON.stringify(exp.appliedSpecialFare)}, got ${JSON.stringify(fr.appliedSpecialFare)}`);
        } else {
          if (exp.appliedSpecialFare.name !== undefined && fr.appliedSpecialFare.name !== exp.appliedSpecialFare.name) {
            mismatches.push(`appliedSpecialFare.name: expected ${JSON.stringify(exp.appliedSpecialFare.name)}, got ${JSON.stringify(fr.appliedSpecialFare.name)}`);
          }
          if (exp.appliedSpecialFare.fare !== undefined && fr.appliedSpecialFare.fare !== exp.appliedSpecialFare.fare) {
            mismatches.push(`appliedSpecialFare.fare: expected ${exp.appliedSpecialFare.fare}, got ${fr.appliedSpecialFare.fare}`);
          }
        }
      }
    }
    if (Array.isArray(exp.badgeLabelsIncludes)) {
      const labels = (res.parallelRuleBadges || []).map(b => b.label || '');
      for (const sub of exp.badgeLabelsIncludes) {
        if (!labels.some(l => l.includes(sub))) {
          mismatches.push(`badgeLabelsIncludes: missing "${sub}" in [${labels.join(', ')}]`);
        }
      }
    }
    if (Array.isArray(exp.badgeLabelsExcludes)) {
      const labels = (res.parallelRuleBadges || []).map(b => b.label || '');
      for (const sub of exp.badgeLabelsExcludes) {
        if (labels.some(l => l.includes(sub))) {
          mismatches.push(`badgeLabelsExcludes: unexpectedly found "${sub}" in [${labels.join(', ')}]`);
        }
      }
    }
    if (Array.isArray(exp.badgeDetailsIncludes)) {
      const details = (res.parallelRuleBadges || []).map(b => b.detail || '');
      for (const sub of exp.badgeDetailsIncludes) {
        if (!details.some(d => d.includes(sub))) {
          mismatches.push(`badgeDetailsIncludes: missing "${sub}" in [${details.join(', ')}]`);
        }
      }
    }
  } else if (execOut.type === 'split') {
    const fields = ['throughFare', 'hasCheaperSplit', 'cheapestSplitFare', 'maxSavings', 'hasValidSolution', 'hasStopoverConstraint', 'throughSatisfiesStopover', 'usesOverlapRoute'];
    for (const k of fields) {
      if (exp[k] !== undefined) compareValue(k, res[k], exp[k], mismatches);
    }
    if (exp.verifyNoInternalOverlap) {
      const targetSplit = (res.splits && res.splits.length > 0) ? res.splits[res.splits.length - 1] : null;
      const ticketsToCheck = targetSplit && Array.isArray(targetSplit.tickets)
        ? targetSplit.tickets
        : (res.hasValidSolution && res.throughSatisfiesStopover && execOut.routeResult ? [{
            deptName: execOut.routeResult.deptName,
            destName: execOut.routeResult.destName,
            routeResult: execOut.routeResult
          }] : []);
      if (ticketsToCheck.length === 0) {
        mismatches.push('verifyNoInternalOverlap: no tickets found');
      }
      for (const tk of ticketsToCheck) {
        const segs = (tk.routeResult && Array.isArray(tk.routeResult.fullSegments)) ? tk.routeResult.fullSegments : [];
        const nodes = segs.length > 0 ? [segs[0].from, ...segs.map(s => s.to)] : [];
        const isSimpleLoop = nodes.length >= 3 && nodes[0] === nodes[nodes.length - 1];
        const stSeen = new Set();
        for (let idx = 0; idx < nodes.length; idx++) {
          if (isSimpleLoop && idx === nodes.length - 1) continue;
          if (stSeen.has(nodes[idx])) {
            mismatches.push(`verifyNoInternalOverlap: duplicate station ${nodes[idx]} inside ticket ${tk.deptName}->${tk.destName}`);
            break;
          }
          stSeen.add(nodes[idx]);
        }
        const edgeSeen = new Set();
        for (const s of segs) {
          const eKey = s.from < s.to ? `${s.lineId}::${s.from}::${s.to}` : `${s.lineId}::${s.to}::${s.from}`;
          if (edgeSeen.has(eKey)) {
            mismatches.push(`verifyNoInternalOverlap: duplicate edge ${eKey} inside ticket ${tk.deptName}->${tk.destName}`);
            break;
          }
          edgeSeen.add(eKey);
        }
      }
    }
    if (exp.infeasibleReasonCode !== undefined) {
      compareValue('infeasibleReasonCode', res.infeasibleReason ? res.infeasibleReason.code : null, exp.infeasibleReasonCode, mismatches);
    }
    if (exp.hasShinkansenBypassSuggestion !== undefined) {
      const hasSugg = !!(res.infeasibleReason && Array.isArray(res.infeasibleReason.shinkansenBypassSuggestions) && res.infeasibleReason.shinkansenBypassSuggestions.length > 0);
      compareValue('hasShinkansenBypassSuggestion', hasSugg, exp.hasShinkansenBypassSuggestion, mismatches);
    }
    if (exp.cheapestSplitFareMax !== undefined && (typeof res.cheapestSplitFare !== 'number' || res.cheapestSplitFare > exp.cheapestSplitFareMax)) {
      mismatches.push(`cheapestSplitFareMax: expected <= ${exp.cheapestSplitFareMax}, got ${res.cheapestSplitFare}`);
    }
    const cheapestSplit = (res.splits && res.splits.length > 0) ? res.splits[res.splits.length - 1] : null;
    if (exp.splitCount !== undefined) {
      compareValue('splitCount', cheapestSplit ? cheapestSplit.splitCount : 0, exp.splitCount, mismatches);
    }
    if (exp.verifyStopoverRanges) {
      const ticketsToCheck = cheapestSplit && Array.isArray(cheapestSplit.tickets)
        ? cheapestSplit.tickets
        : (res.hasValidSolution && res.throughSatisfiesStopover && execOut.routeResult ? [{
            sliceStart: 0,
            sliceEnd: (execOut.routeResult.fullSegments || []).length,
            totalKm: execOut.routeResult.totalKm,
            stopoverAllowed: !!(execOut.routeResult.fareRules && execOut.routeResult.fareRules.stopoverAllowed),
            coversStopoverRange: true,
            routeResult: execOut.routeResult
          }] : []);
      const covering = ticketsToCheck.filter(t => t.coversStopoverRange);
      if (covering.length === 0) {
        mismatches.push('verifyStopoverRanges: no covering ticket marked coversStopoverRange');
      }
      for (const ct of covering) {
        if (!ct.stopoverAllowed) {
          mismatches.push(`verifyStopoverRanges: covering ticket ${ct.deptName}->${ct.destName} has stopoverAllowed=false`);
        }
        if (!(ct.totalKm > 100)) {
          mismatches.push(`verifyStopoverRanges: covering ticket km=${ct.totalKm} is not > 100`);
        }
        if (ct.routeResult && Array.isArray(ct.stopoverTargetIds) && ct.stopoverTargetIds.length > 0) {
          if (!OptimizerEngine.canStopoverAll(ct.routeResult, ct.stopoverTargetIds, STATIONS)) {
            mismatches.push(`verifyStopoverRanges: canStopoverAll failed for ${ct.deptName}->${ct.destName}`);
          }
        }
      }
      if (exp.coveringTicketMinKm !== undefined && covering.some(ct => !(ct.totalKm >= exp.coveringTicketMinKm))) {
        mismatches.push(`coveringTicketMinKm: expected >= ${exp.coveringTicketMinKm}`);
      }
    }
    if (Array.isArray(exp.splitStationNames)) {
      const names = cheapestSplit ? (cheapestSplit.splitStationNames || []) : [];
      if (JSON.stringify(names) !== JSON.stringify(exp.splitStationNames)) {
        mismatches.push(`splitStationNames: expected ${JSON.stringify(exp.splitStationNames)}, got ${JSON.stringify(names)}`);
      }
    }
    if (Array.isArray(exp.ticketFares)) {
      const fares = cheapestSplit && Array.isArray(cheapestSplit.tickets) ? cheapestSplit.tickets.map(t => t.fare) : [];
      if (JSON.stringify(fares) !== JSON.stringify(exp.ticketFares)) {
        mismatches.push(`ticketFares: expected ${JSON.stringify(exp.ticketFares)}, got ${JSON.stringify(fares)}`);
      }
    }
    if (Array.isArray(exp.ticketMarsRouteCounts)) {
      const counts = cheapestSplit && Array.isArray(cheapestSplit.tickets)
        ? cheapestSplit.tickets.map(t => (t.routeResult && t.routeResult.fareRules) ? t.routeResult.fareRules.marsRouteCount : null)
        : [];
      if (JSON.stringify(counts) !== JSON.stringify(exp.ticketMarsRouteCounts)) {
        mismatches.push(`ticketMarsRouteCounts: expected ${JSON.stringify(exp.ticketMarsRouteCounts)}, got ${JSON.stringify(counts)}`);
      }
    }
  } else if (execOut.type === 'split-all') {
    if (res.missingFn) {
      mismatches.push('OptimizerEngine.findAllSplitPatterns is not defined');
      return mismatches;
    }
    const fields = ['throughFare', 'cheapestSplitFare', 'hasCheaperSplit', 'maxSavings'];
    for (const k of fields) {
      if (exp[k] !== undefined) compareValue(k, res[k], exp[k], mismatches);
    }
    const levels = Array.isArray(res.levels) ? res.levels : [];
    if (exp.levelCount !== undefined) {
      compareValue('levelCount', levels.length, exp.levelCount, mismatches);
    }
    if (Array.isArray(exp.splitCounts)) {
      const actualCounts = levels.map(l => l.splitCount);
      if (JSON.stringify(actualCounts) !== JSON.stringify(exp.splitCounts)) {
        mismatches.push(`splitCounts: expected ${JSON.stringify(exp.splitCounts)}, got ${JSON.stringify(actualCounts)}`);
      }
    }
    // 構造不変条件チェック: 厳密単調減少・各レベル内の全パターン同額・重複なし・枚数一致
    const maxCap = execOut.maxPatternsPerSplit || 20;
    for (let lIdx = 0; lIdx < levels.length; lIdx++) {
      const lvl = levels[lIdx];
      if (lIdx === 0 && lvl.splitCount !== 1 && res.throughSatisfiesStopover !== false) {
        mismatches.push(`level[0].splitCount: expected 1 (0分割), got ${lvl.splitCount}`);
      }
      if (lIdx > 0 && !(lvl.bestFare < levels[lIdx - 1].bestFare)) {
        mismatches.push(`level[${lIdx}] (splitCount=${lvl.splitCount}): bestFare ${lvl.bestFare} is not strictly less than previous ${levels[lIdx - 1].bestFare}`);
      }
      const patterns = Array.isArray(lvl.patterns) ? lvl.patterns : [];
      if (patterns.length === 0) {
        mismatches.push(`level ${lvl.splitCount}: patterns is empty`);
        continue;
      }
      if (patterns.length > maxCap) {
        mismatches.push(`level ${lvl.splitCount}: patterns.length ${patterns.length} exceeds max ${maxCap}`);
      }
      const seenKeys = new Set();
      for (const p of patterns) {
        if (p.totalFare !== lvl.bestFare) {
          mismatches.push(`level ${lvl.splitCount}: pattern totalFare ${p.totalFare} !== bestFare ${lvl.bestFare}`);
        }
        if (!Array.isArray(p.tickets) || p.tickets.length !== lvl.splitCount) {
          mismatches.push(`level ${lvl.splitCount}: pattern tickets.length ${p.tickets ? p.tickets.length : 0} !== ${lvl.splitCount}`);
        } else {
          const sumFares = p.tickets.reduce((s, t) => s + (t.fare || 0), 0);
          if (sumFares !== p.totalFare) {
            mismatches.push(`level ${lvl.splitCount}: sum(ticket.fare) ${sumFares} !== pattern.totalFare ${p.totalFare}`);
          }
        }
        const pKey = p.patternKey || (Array.isArray(p.boundaries) ? p.boundaries.join(',') : JSON.stringify(p.splitStationIds));
        if (seenKeys.has(pKey)) {
          mismatches.push(`level ${lvl.splitCount}: duplicate patternKey "${pKey}"`);
        }
        seenKeys.add(pKey);
      }
    }
    if (Array.isArray(exp.levelChecks)) {
      for (const lc of exp.levelChecks) {
        const lvl = levels.find(l => l.splitCount === lc.splitCount);
        if (!lvl) {
          mismatches.push(`levelChecks: missing splitCount ${lc.splitCount}`);
          continue;
        }
        if (lc.bestFare !== undefined) compareValue(`level[${lc.splitCount}].bestFare`, lvl.bestFare, lc.bestFare, mismatches);
        if (lc.diffFromThrough !== undefined) compareValue(`level[${lc.splitCount}].diffFromThrough`, lvl.diffFromThrough, lc.diffFromThrough, mismatches);
        if (lc.exactPatternCount !== undefined) compareValue(`level[${lc.splitCount}].patternCount`, lvl.patterns.length, lc.exactPatternCount, mismatches);
        if (lc.minPatternCount !== undefined && lvl.patterns.length < lc.minPatternCount) {
          mismatches.push(`level[${lc.splitCount}].patternCount: expected >= ${lc.minPatternCount}, got ${lvl.patterns.length}`);
        }
        if (Array.isArray(lc.expectedPatternsInclude)) {
          const actualNamesList = lvl.patterns.map(p => JSON.stringify(p.splitStationNames || []));
          for (const expNames of lc.expectedPatternsInclude) {
            const key = JSON.stringify(expNames);
            if (!actualNamesList.includes(key)) {
              mismatches.push(`level[${lc.splitCount}]: missing expected pattern ${key} in [${actualNamesList.join('; ')}]`);
            }
          }
        }
      }
    }
  } else if (execOut.type === 'split-manual') {
    if (res.missingFn) {
      mismatches.push('OptimizerEngine.evaluateManualSplitAtStation is not defined');
      return mismatches;
    }
    const fields = ['splitStationName', 'throughFare', 'totalFare', 'diffFromThrough', 'savings', 'hasZoneAdjustment'];
    for (const k of fields) {
      if (exp[k] !== undefined) compareValue(k, res[k], exp[k], mismatches);
    }
    if (exp.ticketCount !== undefined) {
      compareValue('ticketCount', Array.isArray(res.tickets) ? res.tickets.length : 0, exp.ticketCount, mismatches);
    }
    if (Array.isArray(exp.splitIndices)) {
      if (JSON.stringify(res.splitIndices || []) !== JSON.stringify(exp.splitIndices)) {
        mismatches.push(`splitIndices: expected ${JSON.stringify(exp.splitIndices)}, got ${JSON.stringify(res.splitIndices)}`);
      }
    }
    if (Array.isArray(exp.requestedSplitStationNames)) {
      if (JSON.stringify(res.requestedSplitStationNames || []) !== JSON.stringify(exp.requestedSplitStationNames)) {
        mismatches.push(`requestedSplitStationNames: expected ${JSON.stringify(exp.requestedSplitStationNames)}, got ${JSON.stringify(res.requestedSplitStationNames)}`);
      }
    }
    if (Array.isArray(exp.splitStationNames)) {
      if (JSON.stringify(res.splitStationNames || []) !== JSON.stringify(exp.splitStationNames)) {
        mismatches.push(`splitStationNames: expected ${JSON.stringify(exp.splitStationNames)}, got ${JSON.stringify(res.splitStationNames)}`);
      }
    }
    if (exp.firstDisplayDeptName !== undefined) compareValue('firstDisplayDeptName', res.firstTicket && res.firstTicket.routeResult && res.firstTicket.routeResult.fareRules && res.firstTicket.routeResult.fareRules.displayDeptName, exp.firstDisplayDeptName, mismatches);
    if (exp.firstDisplayDestName !== undefined) compareValue('firstDisplayDestName', res.firstTicket && res.firstTicket.routeResult && res.firstTicket.routeResult.fareRules && res.firstTicket.routeResult.fareRules.displayDestName, exp.firstDisplayDestName, mismatches);
    if (exp.secondDisplayDeptName !== undefined) compareValue('secondDisplayDeptName', res.secondTicket && res.secondTicket.routeResult && res.secondTicket.routeResult.fareRules && res.secondTicket.routeResult.fareRules.displayDeptName, exp.secondDisplayDeptName, mismatches);
    if (exp.secondDisplayDestName !== undefined) compareValue('secondDisplayDestName', res.secondTicket && res.secondTicket.routeResult && res.secondTicket.routeResult.fareRules && res.secondTicket.routeResult.fareRules.displayDestName, exp.secondDisplayDestName, mismatches);
    if (Array.isArray(exp.ticketFares)) {
      const actualFares = Array.isArray(res.tickets) ? res.tickets.map(t => t.fare) : [];
      if (JSON.stringify(actualFares) !== JSON.stringify(exp.ticketFares)) {
        mismatches.push(`ticketFares: expected ${JSON.stringify(exp.ticketFares)}, got ${JSON.stringify(actualFares)}`);
      }
    }
    if (exp.firstFare !== undefined) compareValue('firstFare', res.firstTicket && res.firstTicket.fare, exp.firstFare, mismatches);
    if (exp.firstKm !== undefined) compareValue('firstKm', res.firstTicket && res.firstTicket.totalKm, exp.firstKm, mismatches);
    if (exp.firstValidDays !== undefined) compareValue('firstValidDays', res.firstTicket && res.firstTicket.validDays, exp.firstValidDays, mismatches);
    if (exp.firstStopoverAllowed !== undefined) compareValue('firstStopoverAllowed', res.firstTicket && res.firstTicket.stopoverAllowed, exp.firstStopoverAllowed, mismatches);
    if (exp.secondFare !== undefined) compareValue('secondFare', res.secondTicket && res.secondTicket.fare, exp.secondFare, mismatches);
    if (exp.secondKm !== undefined) compareValue('secondKm', res.secondTicket && res.secondTicket.totalKm, exp.secondKm, mismatches);
    if (exp.secondValidDays !== undefined) compareValue('secondValidDays', res.secondTicket && res.secondTicket.validDays, exp.secondValidDays, mismatches);
    if (exp.secondStopoverAllowed !== undefined) compareValue('secondStopoverAllowed', res.secondTicket && res.secondTicket.stopoverAllowed, exp.secondStopoverAllowed, mismatches);
  } else if (execOut.type === 'stopover-check') {
    if (res.missingFn) {
      mismatches.push('OptimizerEngine.canStopoverAndDrop is not defined');
    } else if (exp.allowed !== undefined) {
      compareValue('allowed', res.allowed, exp.allowed, mismatches);
    }
  } else if (execOut.type === 'same-fare-area') {
    if (res.missingFn) {
      mismatches.push('OptimizerEngine.findSameFareReachableEndpoints is not defined');
      return mismatches;
    }
    const fields = ['supported', 'baseFare'];
    for (const k of fields) {
      if (exp[k] !== undefined) compareValue(k, res[k], exp[k], mismatches);
    }
    if (exp.forwardMinCount !== undefined) {
      const cnt = res.forward && Array.isArray(res.forward.frontierStations) ? res.forward.frontierStations.length : 0;
      if (cnt < exp.forwardMinCount) mismatches.push(`forwardMinCount: expected >= ${exp.forwardMinCount}, got ${cnt}`);
    }
    if (exp.backwardMinCount !== undefined) {
      const cnt = res.backward && Array.isArray(res.backward.frontierStations) ? res.backward.frontierStations.length : 0;
      if (cnt < exp.backwardMinCount) mismatches.push(`backwardMinCount: expected >= ${exp.backwardMinCount}, got ${cnt}`);
    }
    if (Array.isArray(exp.forwardIncludes)) {
      const names = (res.forward && Array.isArray(res.forward.frontierStations)) ? res.forward.frontierStations.map(s => s.stationName) : [];
      for (const n of exp.forwardIncludes) {
        if (!names.includes(n)) mismatches.push(`forwardIncludes: missing "${n}" in [${names.join(', ')}]`);
      }
    }
    if (Array.isArray(exp.backwardIncludes)) {
      const names = (res.backward && Array.isArray(res.backward.frontierStations)) ? res.backward.frontierStations.map(s => s.stationName) : [];
      for (const n of exp.backwardIncludes) {
        if (!names.includes(n)) mismatches.push(`backwardIncludes: missing "${n}" in [${names.join(', ')}]`);
      }
    }
  } else if (execOut.type === 'cheapest') {
    const fields = ['baselineFare', 'cheapestFare', 'cheapestEffectiveFare'];
    for (const k of fields) {
      if (exp[k] !== undefined) compareValue(k, res[k], exp[k], mismatches);
    }
    const topPlan = (res.plans && res.plans.length > 0) ? res.plans[0] : null;
    if (exp.topPlanTitleIncludes !== undefined) {
      const title = topPlan ? (topPlan.title || '') : '';
      if (!title.includes(exp.topPlanTitleIncludes)) {
        mismatches.push(`topPlanTitleIncludes: "${title}" does not include "${exp.topPlanTitleIncludes}"`);
      }
    }
    if (exp.topPlanTicketCount !== undefined) {
      compareValue('topPlanTicketCount', topPlan ? topPlan.ticketCount : 0, exp.topPlanTicketCount, mismatches);
    }
    if (exp.topPlanStopoverAllowed !== undefined) {
      const actualStopover = topPlan ? !!topPlan.allMainTicketsStopover : false;
      compareValue('topPlanStopoverAllowed', actualStopover, exp.topPlanStopoverAllowed, mismatches);
    }
    if (exp.anyPlanHasTagIncludes !== undefined) {
      const allTags = (res.plans || []).flatMap(p => p.tags || p.strategyTags || []);
      if (!allTags.some(t => t.includes(exp.anyPlanHasTagIncludes))) {
        mismatches.push(`anyPlanHasTagIncludes: missing "${exp.anyPlanHasTagIncludes}"`);
      }
    }
    if (exp.noPlanHasTagIncludes !== undefined) {
      const allTags = (res.plans || []).flatMap(p => p.tags || p.strategyTags || []);
      const hit = allTags.find(t => t.includes(exp.noPlanHasTagIncludes));
      if (hit) {
        mismatches.push(`noPlanHasTagIncludes: unexpectedly found tag "${hit}"`);
      }
    }
    if (exp.noPlanSummaryNoteIncludes !== undefined) {
      const notes = (res.plans || []).map(p => p.summaryNote || '');
      const hit = notes.find(n => n.includes(exp.noPlanSummaryNoteIncludes));
      if (hit) {
        mismatches.push(`noPlanSummaryNoteIncludes: unexpectedly found "${exp.noPlanSummaryNoteIncludes}" in "${hit}"`);
      }
    }
    if (exp.anyPlanSummaryNoteIncludes !== undefined) {
      const notes = (res.plans || []).map(p => p.summaryNote || '');
      if (!notes.some(n => n.includes(exp.anyPlanSummaryNoteIncludes))) {
        mismatches.push(`anyPlanSummaryNoteIncludes: missing "${exp.anyPlanSummaryNoteIncludes}"`);
      }
    }
    if (exp.extensionPlanStopoverTier !== undefined) {
      const extPlan = (res.plans || []).find(p => Array.isArray(p.tickets) && p.tickets.some(t => t.role === 'extension'));
      if (!extPlan) {
        mismatches.push('extensionPlanStopoverTier: no extension plan found');
      } else {
        compareValue('extensionPlanStopoverTier', extPlan.stopoverTier, exp.extensionPlanStopoverTier, mismatches);
      }
    }
  }

  return mismatches;
}

// -------------------------------------------------------
// 駅ID実在検証（主要ルール・新幹線バイパス定義の自動整合チェック）
// -------------------------------------------------------
function validateHardcodedStationIds() {
  const errors = [];
  const checkId = (source, id) => {
    if (!id || !STATIONS[id]) {
      errors.push(`${source}: unknown station ID "${id}"`);
    }
  };

  // 1. data/fare-rules-data.js の分岐・折り返し特例 / 加算運賃区間
  const exemptionLists = [
    ['fare-rules-data.BRANCH_PASS_EXEMPTIONS', FareRulesData.BRANCH_PASS_EXEMPTIONS || []],
    ['fare-rules-data.SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS', FareRulesData.SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS || []],
    ['fare-rules-data.ARTICLE_160_2_EXEMPTIONS', FareRulesData.ARTICLE_160_2_EXEMPTIONS || []],
    ['fare-rules-data.ARTICLE_160_5_EXEMPTIONS', FareRulesData.ARTICLE_160_5_EXEMPTIONS || []]
  ];
  for (const [srcName, list] of exemptionLists) {
    for (const item of list) {
      checkId(`${srcName}(${item.id}).branchStationId`, item.branchStationId);
      checkId(`${srcName}(${item.id}).turnaroundStationId`, item.turnaroundStationId);
      (item.intermediateStationIds || []).forEach(id => checkId(`${srcName}(${item.id}).intermediate`, id));
      (item.shinkansenBypassConfigs || []).forEach(cfg => {
        checkId(`${srcName}(${item.id}).adjStationId`, cfg.adjStationId);
        (cfg.passedMainNeighborIds || []).forEach(id => checkId(`${srcName}(${item.id}).passedMainNeighbor`, id));
      });
    }
  }
  if (Array.isArray(FareRulesData.ADDON_FARE_SECTIONS)) {
    for (const sec of FareRulesData.ADDON_FARE_SECTIONS) {
      checkId(`fare-rules-data.ADDON_FARE_SECTIONS(${sec.id}).fromId`, sec.fromId);
      checkId(`fare-rules-data.ADDON_FARE_SECTIONS(${sec.id}).toId`, sec.toId);
      if (Array.isArray(sec.stationIds)) {
        sec.stationIds.forEach(id => checkId(`fare-rules-data.ADDON_FARE_SECTIONS(${sec.id}).stationIds`, id));
      }
    }
  }

  // 2. fare-engine.js の境界駅・中心駅定義
  const borderTable = FareEngine.BORDER_TO_CENTER_KILOS || {};
  for (const key of Object.keys(borderTable)) {
    const parts = key.split('::');
    if (parts.length === 2) checkId(`fare-engine.BORDER_TO_CENTER_KILOS(${key})`, parts[1]);
  }
  for (const [zid, zone] of Object.entries(FareRulesData.SPECIFIC_CITY_ZONES || {})) {
    if (zone && zone.centerId) checkId(`SPECIFIC_CITY_ZONES.${zid}.centerId`, zone.centerId);
  }

  // 3. route-engine.js / optimizer-engine.js / app.js の新幹線バイパス・代表駅配列
  const extractStringsFromBlocks = (fileName, patterns) => {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, fileName), 'utf8');
    for (const { label, regex, mode } of patterns) {
      const m = src.match(regex);
      if (!m) {
        errors.push(`${fileName}:${label}: definition block not found for ID audit`);
        continue;
      }
      if (mode === 'pairs') {
        const pairRe = /(?:fromId|toId)\s*:\s*'([^']+)'/g;
        let sm;
        while ((sm = pairRe.exec(m[0])) !== null) {
          checkId(`${fileName}.${label}`, sm[1]);
        }
      } else {
        const strRe = /'([^']+)'/g;
        let sm;
        while ((sm = strRe.exec(m[0])) !== null) {
          const val = sm[1];
          if (val.startsWith('shinkansen-') || val === 'tokaido-shinkansen') continue;
          checkId(`${fileName}.${label}`, val);
        }
      }
    }
  };

  extractStringsFromBlocks('route-engine.js', [
    { label: 'SHARED_SHINKANSEN_EXCLUDE_STATIONS', regex: /const SHARED_SHINKANSEN_EXCLUDE_STATIONS\s*=\s*\{[\s\S]*?\n\s*\};/ }
  ]);
  extractStringsFromBlocks('data/rules/rules-network.js', [
    { label: 'TOKAIDO_SHINKANSEN_SEPARATE_STATIONS', regex: /const TOKAIDO_SHINKANSEN_SEPARATE_STATIONS\s*=\s*new Set\(\[[\s\S]*?\]\);/ }
  ]);
  extractStringsFromBlocks('data/rules/rules-mars-ui.js', [
    { label: 'SUBURBAN_BYPASS_SHINKANSEN_PAIRS', mode: 'pairs', regex: /const SUBURBAN_BYPASS_SHINKANSEN_PAIRS\s*=\s*\[[\s\S]*?\n\s*\];/ }
  ]);
  extractStringsFromBlocks('app.js', [
    { label: 'TOKAIDO_SANYO_ORDER', regex: /const TOKAIDO_SANYO_ORDER\s*=\s*\[[\s\S]*?\];/ },
    { label: 'TOHOKU_ORDER', regex: /const TOHOKU_ORDER\s*=\s*\[[\s\S]*?\];/ },
    { label: 'JOETSU_ORDER', regex: /const JOETSU_ORDER\s*=\s*\[[\s\S]*?\];/ },
    { label: 'HOKURIKU_ORDER', regex: /const HOKURIKU_ORDER\s*=\s*\[[\s\S]*?\];/ }
  ]);

  if (!OptimizerEngine.isSeparateShinkansenBypassPair('kokura', 'hakata')) {
    errors.push('optimizer-engine: isSeparateShinkansenBypassPair("kokura", "hakata") returned false (FareRulesData initialization failure)');
  }

  return errors;
}

function validateBorderToCenterKilos() {
  const errors = [];
  if (!RouteEngine || !RouteEngine.buildGraph || !FareEngine || !FareEngine.BORDER_TO_CENTER_KILOS || !FareRulesData || !FareRulesData.SPECIFIC_CITY_ZONES) {
    return errors;
  }
  const graph = RouteEngine.buildGraph(LINES, STATIONS);
  const zones = FareRulesData.SPECIFIC_CITY_ZONES;
  for (const [key, tableVal] of Object.entries(FareEngine.BORDER_TO_CENTER_KILOS)) {
    const [zId, stId] = key.split('::');
    const zone = zones[zId];
    if (!zone) {
      errors.push(`BORDER_TO_CENTER_KILOS:${key}: unknown zone "${zId}"`);
      continue;
    }
    if (key === 'kobe::shin-kobe' || stId === zone.centerId) {
      if (tableVal !== 0) {
        errors.push(`BORDER_TO_CENTER_KILOS:${key}: expected 0, got ${tableVal}`);
      }
      continue;
    }
    const leg = RouteEngine.findLeg(graph, stId, zone.centerId, { useShinkansen: false });
    const actual = leg ? Math.round(leg.reduce((s, x) => s + x.dist, 0) * 10) / 10 : null;
    if (actual !== tableVal) {
      const stName = STATIONS[stId] ? STATIONS[stId].name : stId;
      errors.push(`BORDER_TO_CENTER_KILOS:${key} (${stName}): table=${tableVal}, graph=${actual}`);
    }
  }
  return errors;
}

function validateExemptionOneWayKms() {
  const errors = [];
  if (!RouteEngine || !RouteEngine.buildGraph || !FareRulesData) return errors;
  const graph = RouteEngine.buildGraph(LINES, STATIONS);

  const bfsShortest = (startId, targetId, allowedLines) => {
    const dist = new Map();
    dist.set(startId, 0);
    const q = [startId];
    while (q.length > 0) {
      q.sort((a, b) => dist.get(a) - dist.get(b));
      const u = q.shift();
      if (u === targetId) break;
      const edges = (graph.get ? graph.get(u) : graph[u]) || [];
      for (const e of edges) {
        if (e.lineId && e.lineId.startsWith('shinkansen-')) continue;
        if (allowedLines && allowedLines.length > 0 && !allowedLines.includes(e.lineId)) continue;
        const d = dist.get(u) + (e.dist !== undefined ? e.dist : (e.km || 0));
        if (!dist.has(e.to) || d < dist.get(e.to)) {
          dist.set(e.to, d);
          q.push(e.to);
        }
      }
    }
    return dist.has(targetId) ? Math.round(dist.get(targetId) * 10) / 10 : null;
  };

  const lists = [
    ['BRANCH_PASS_EXEMPTIONS', FareRulesData.BRANCH_PASS_EXEMPTIONS || []],
    ['SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS', FareRulesData.SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS || []],
    ['ARTICLE_160_2_EXEMPTIONS', FareRulesData.ARTICLE_160_2_EXEMPTIONS || []],
    ['ARTICLE_160_5_EXEMPTIONS', FareRulesData.ARTICLE_160_5_EXEMPTIONS || []]
  ];
  for (const [listName, list] of lists) {
    for (const item of list) {
      const dAll = bfsShortest(item.branchStationId, item.turnaroundStationId, null);
      const dLine = bfsShortest(item.branchStationId, item.turnaroundStationId, item.lineIds);
      if (dAll !== item.oneWayKm || (dLine !== null && dLine !== item.oneWayKm)) {
        errors.push(`${listName}:${item.id} (${item.branchStationName}->${item.turnaroundStationName}): oneWayKm=${item.oneWayKm}, graphAll=${dAll}, graphLine=${dLine}`);
      }
    }
  }
  return errors;
}

/**
 * 一次ソース（docs/sources/jr-ryokaku-*.json）がローカルに存在する場合のみ自動全件照合を実行
 * ※CI等のソース非同梱環境では警告のみ出力しスキップ
 */
function validateAgainstOfficialSources() {
  const errors = [];
  const appendicesPath = path.join(ROOT_DIR, 'docs', 'sources', 'jr-ryokaku-appendices-2026.json');
  const zonesPath = path.join(ROOT_DIR, 'docs', 'sources', 'jr-ryokaku-zones-and-art70-2026.json');

  if (!fs.existsSync(appendicesPath) || !fs.existsSync(zonesPath)) {
    console.warn('[info] docs/sources/ が存在しないため一次ソース全件監査をスキップしました。');
    return errors;
  }

  const appendices = JSON.parse(fs.readFileSync(appendicesPath, 'utf8'));
  const zonesDoc = JSON.parse(fs.readFileSync(zonesPath, 'utf8'));
  const normLineName = (s) => String(s || '').replace(/本線$/, '線').replace(/高山本線.*/, '高山線');
  const normZoneSt = (s) => String(s || '').replace(/ヶ/g, 'ケ').replace(/祗/g, '祇');
  const normSpecSt = (s) => String(s || '').replace(/ヶ/g, 'ケ').replace(/三宮/g, '三ノ宮').replace(/ＪＲ/g, 'JR');

  // 1. 別表第1号 (87路線) と LOCAL_LINE_IDS の完全一致検証
  if (Array.isArray(appendices.beppyou1_localLines) && FareRulesData && FareRulesData.LOCAL_LINE_IDS) {
    const expectedLineIds = new Set();
    for (const item of appendices.beppyou1_localLines) {
      const matched = LINES.filter(l => l && (normLineName(l.name) === item.lineName || l.name === item.lineName));
      if (matched.length === 0) {
        errors.push(`Appendix1: 路線「${item.lineName}」が build-data.js に見つかりません`);
      } else {
        matched.forEach(m => expectedLineIds.add(m.id));
      }
    }
    for (const eid of expectedLineIds) {
      if (!FareRulesData.LOCAL_LINE_IDS.has(eid)) {
        errors.push(`Appendix1: LOCAL_LINE_IDS に公式地方交通線 "${eid}" が不足しています`);
      }
    }
    for (const aid of FareRulesData.LOCAL_LINE_IDS) {
      if (!expectedLineIds.has(aid)) {
        errors.push(`Appendix1: LOCAL_LINE_IDS に別表第1号外の路線 "${aid}" が含まれています`);
      }
    }
    if (typeof FareRulesData.isLocalLineSegment === 'function') {
      if (!FareRulesData.isLocalLineSegment('hokkaido-soya', 'st-huog', 'st-d8zat2', STATIONS)) {
        errors.push('Appendix1: hokkaido-soya 全線が地方交通線扱いになっていません');
      }
      if (!FareRulesData.isLocalLineSegment('kyushu-chikuho', 'st-kshx', 'st-qhxn', STATIONS)) {
        errors.push('Appendix1: kyushu-chikuho 全線が地方交通線扱いになっていません');
      }
    }
  }

  // 2. 別表第2号イ・イの2・イの3・イの4・イの5・イの6 全区分・特定額検証
  const checkSpecialTable = (label, rows, calcFn) => {
    if (!Array.isArray(rows)) return;
    for (const r of rows) {
      const actualLow = calcFn(r.minKm);
      const actualHigh = calcFn(r.maxKm);
      if (actualLow !== r.fare || actualHigh !== r.fare) {
        errors.push(`${label} (${r.minKm}-${r.maxKm}km): expected=${r.fare}, got low=${actualLow}, high=${actualHigh}`);
      }
    }
  };
  checkSpecialTable('Appendix2-I(HokkaidoMain)', appendices.beppyou2_i_hokkaidoMainSpecial,
    (km) => FareEngine.calculateBaseFare(km, { company: 'hokkaido' }));
  checkSpecialTable('Appendix2-I2(EastMain)', appendices.beppyou2_i2_eastMainSpecial,
    (km) => FareEngine.calculateBaseFare(km, { company: 'east' }));
  checkSpecialTable('Appendix2-I3(KyushuMain)', appendices.beppyou2_i3_kyushuMainSpecial,
    (km) => FareEngine.calculateBaseFare(km, { company: 'kyushu' }));
  checkSpecialTable('Appendix2-I5(HokkaidoLocal)', appendices.beppyou2_i5_hokkaidoLocalSpecial,
    (km) => FareEngine.calculateBaseFare(km, { company: 'hokkaido', isLocalOnly: true }));
  checkSpecialTable('Appendix2-I6(EastLocal)', appendices.beppyou2_i6_eastLocalSpecial,
    (km) => FareEngine.calculateBaseFare(km, { company: 'east', isLocalOnly: true }));

  if (Array.isArray(appendices.beppyou2_i4_localBrackets) && FareRulesData && Array.isArray(FareRulesData.LOCAL_OVER_10_BASE_BRACKETS)) {
    const src = appendices.beppyou2_i4_localBrackets;
    const dst = FareRulesData.LOCAL_OVER_10_BASE_BRACKETS;
    for (let i = 0; i < src.length; i++) {
      const s = src[i];
      const d = dst[i];
      if (!d || d.low !== s.minKm || d.high !== s.maxKm || d.mid !== s.midKm) {
        errors.push(`Appendix2-I4[${i}]: expected=${s.minKm}-${s.maxKm}(mid ${s.midKm}), got=${d ? `${d.low}-${d.high}(mid ${d.mid})` : 'missing'}`);
      }
    }
  }

  // 3. 別表第2号イの7 (全233区間) 収録件数・運賃額検証
  if (appendices.beppyou2_i7_specialSectionFares && FareRulesData && Array.isArray(FareRulesData.SPECIAL_SECTION_FARES)) {
    const groupComp = { east_tokyo: 'east', central_nagoya: 'central', west_osaka: 'west' };
    const srcEntries = [];
    for (const [grp, list] of Object.entries(appendices.beppyou2_i7_specialSectionFares)) {
      const comp = groupComp[grp];
      for (const [a, b, fare] of list) {
        const na = normSpecSt(a);
        const nb = normSpecSt(b);
        const k = na < nb ? `${comp}::${na}::${nb}` : `${comp}::${nb}::${na}`;
        srcEntries.push({ key: k, a: na, b: nb, fare });
      }
    }
    if (FareRulesData.SPECIAL_SECTION_FARES.length !== srcEntries.length) {
      errors.push(`Appendix2-I7: count expected=${srcEntries.length}, got=${FareRulesData.SPECIAL_SECTION_FARES.length}`);
    }
    const actualMap = new Map();
    for (const e of FareRulesData.SPECIAL_SECTION_FARES) {
      const ea = normSpecSt(e.a);
      const eb = normSpecSt(e.b);
      const k = ea < eb ? `${e.company}::${ea}::${eb}` : `${e.company}::${eb}::${ea}`;
      actualMap.set(k, e.adultFare);
    }
    for (const s of srcEntries) {
      const got = actualMap.get(s.key);
      if (got !== s.fare) {
        errors.push(`Appendix2-I7(${s.key}): expected=${s.fare}, got=${got}`);
      }
    }
  }

  // 4. 第70条 (49駅) および 第86/87条全12ゾーン 駅過不足ゼロ検証
  if (zonesDoc.article70_tokyoThickLines && FareRulesData && FareRulesData.RULE_70_STATION_NAMES) {
    const srcSet = new Set((zonesDoc.article70_tokyoThickLines.stations || []).map(normZoneSt));
    const dstSet = new Set(Array.from(FareRulesData.RULE_70_STATION_NAMES, normZoneSt));
    for (const s of srcSet) {
      if (!dstSet.has(s)) errors.push(`Art70: RULE_70_STATION_NAMES に「${s}」が不足しています`);
    }
    for (const d of dstSet) {
      if (!srcSet.has(d)) errors.push(`Art70: RULE_70_STATION_NAMES に想定外駅「${d}」が含まれています`);
    }
  }
  if (zonesDoc.zones && FareRulesData && FareRulesData.SPECIFIC_CITY_ZONES) {
    for (const [zid, srcZone] of Object.entries(zonesDoc.zones)) {
      const dstZone = FareRulesData.SPECIFIC_CITY_ZONES[zid];
      if (!dstZone) {
        errors.push(`Zones: SPECIFIC_CITY_ZONES.${zid} が欠落しています`);
        continue;
      }
      if (dstZone.centerName !== srcZone.centerStation) {
        errors.push(`Zones.${zid}: centerName expected="${srcZone.centerStation}", got="${dstZone.centerName}"`);
      }
      const srcSet = new Set((srcZone.stations || []).map(normZoneSt));
      const dstSet = new Set(Array.from(dstZone.stationNames || [], normZoneSt));
      for (const s of srcSet) {
        if (!dstSet.has(s)) errors.push(`Zones.${zid}: "${s}" が不足しています`);
      }
      for (const d of dstSet) {
        if (!srcSet.has(d)) errors.push(`Zones.${zid}: 想定外駅 "${d}" が含まれています`);
      }
    }
  }

  return errors;
}

function validateReachabilityEngine() {
  const errors = [];
  if (!RouteEngine || typeof RouteEngine.computeStationReachability !== 'function') {
    errors.push('RouteEngine.computeStationReachability がエクスポートされていません');
    return errors;
  }
  const graph = RouteEngine.buildGraph(LINES, STATIONS);

  const tokyoSt = resolveStationId('東京');
  const kandaSt = resolveStationId('神田', tokyoSt);
  const yurakuchoSt = resolveStationId('有楽町', tokyoSt);
  const shinAomoriSt = resolveStationId('新青森');
  const mitakaSt = resolveStationId('三鷹');
  const kichijojiSt = resolveStationId('吉祥寺', mitakaSt);
  const musashisakaiSt = resolveStationId('武蔵境', mitakaSt);

  const resTokyoOff = RouteEngine.computeStationReachability(graph, tokyoSt.id, { useShinkansen: false });
  const resTokyoOn = RouteEngine.computeStationReachability(graph, tokyoSt.id, { useShinkansen: true });

  // 1. 基準駅は 0km / 0円
  const selfInfo = resTokyoOff.stations.get(tokyoSt.id);
  if (!selfInfo || selfInfo.km !== 0 || selfInfo.fare !== 0) {
    errors.push(`Reachability(${tokyoSt.id}): 基準駅は 0km/0円 のはずが ${JSON.stringify(selfInfo)}`);
  }

  // 2. 隣接駅の距離が公式営業キロと一致
  const expectedAdj = [
    [resTokyoOff, kandaSt, 1.3, '東京->神田'],
    [resTokyoOff, yurakuchoSt, 0.8, '東京->有楽町']
  ];
  const resMitakaOff = RouteEngine.computeStationReachability(graph, mitakaSt.id, { useShinkansen: false });
  const mitakaSelf = resMitakaOff.stations.get(mitakaSt.id);
  if (!mitakaSelf || mitakaSelf.km !== 0 || mitakaSelf.fare !== 0) {
    errors.push(`Reachability(${mitakaSt.id}): 基準駅は 0km/0円 のはずが ${JSON.stringify(mitakaSelf)}`);
  }
  expectedAdj.push([resMitakaOff, kichijojiSt, 1.6, '三鷹->吉祥寺']);
  expectedAdj.push([resMitakaOff, musashisakaiSt, 1.6, '三鷹->武蔵境']);

  for (const [res, targetSt, expectedKm, label] of expectedAdj) {
    const info = res.stations.get(targetSt.id);
    if (!info || info.km !== expectedKm) {
      errors.push(`Reachability(${label}): expected km=${expectedKm}, got=${info ? info.km : 'missing'}`);
    }
    if (!info || typeof info.fare !== 'number' || info.fare <= 0) {
      errors.push(`Reachability(${label}): expected positive fare, got=${info ? info.fare : 'missing'}`);
    }
  }

  // 3. 新幹線OFF/ONで到達距離・到達駅数が変わること
  const aomoriOff = resTokyoOff.stations.get(shinAomoriSt.id);
  const aomoriOn = resTokyoOn.stations.get(shinAomoriSt.id);
  if (!aomoriOff || !aomoriOn || !(aomoriOn.km < aomoriOff.km)) {
    errors.push(`Reachability(東京->新青森): 新幹線ONで営業キロが短縮されるはず (OFF=${aomoriOff ? aomoriOff.km : 'none'}, ON=${aomoriOn ? aomoriOn.km : 'none'})`);
  }
  if (!(resTokyoOn.reachableCount > resTokyoOff.reachableCount)) {
    errors.push(`Reachability(東京): 新幹線ONの方が到達駅数が多いはず (OFF=${resTokyoOff.reachableCount}, ON=${resTokyoOn.reachableCount})`);
  }

  // 4. 全到達駅で会社別キロ・幹地別キロの整合性が保たれること
  for (const [stId, info] of resTokyoOn.stations.entries()) {
    const compSum = Math.round(Object.values(info.companyKms).reduce((s, v) => s + v, 0) * 10) / 10;
    const splitSum = Math.round((info.trunkKm + info.localKm) * 10) / 10;
    if (Math.abs(compSum - info.km) > 0.11 || Math.abs(splitSum - info.km) > 0.11) {
      errors.push(`Reachability(${stId}): キロ整合性エラー km=${info.km}, compSum=${compSum}, splitSum=${splitSum}`);
      break;
    }
  }

  // 5. 不正な駅IDでも例外を投げないこと
  const resInvalid = RouteEngine.computeStationReachability(graph, '__nonexistent__', { useShinkansen: false });
  if (!resInvalid || !(resInvalid.stations instanceof Map) || resInvalid.reachableCount !== 0) {
    errors.push(`Reachability(invalid): 不正ID時の安全な空返却に失敗`);
  }

  return errors;
}

function validateArt85AddOnRules() {
  const errors = [];
  const cases = [
    // JR四国 第85条第1項第3号ロ: 第81条の4(gisei) - 第81条(gisei)
    { comp: 'shikoku', trunkKm: 1.0, localKm: 2.0, desc: '四国幹1.0+地2.0(sales=3,gisei=4)', expectedAddOn: FareEngine.calculateShikokuBaseFare(4) - FareEngine.calculateCentralWestBaseFare(4) },
    { comp: 'shikoku', trunkKm: 3.0, localKm: 4.0, desc: '四国幹3.0+地4.0(sales=7,gisei=8)', expectedAddOn: FareEngine.calculateShikokuBaseFare(8) - FareEngine.calculateCentralWestBaseFare(8) },
    { comp: 'shikoku', trunkKm: 4.0, localKm: 5.0, desc: '四国幹4.0+地5.0(sales=9,gisei=10)', expectedAddOn: FareEngine.calculateShikokuBaseFare(10) - FareEngine.calculateCentralWestBaseFare(10) },
    { comp: 'shikoku', trunkKm: 3.0, localKm: 6.7, desc: '四国幹3.0+地6.7(sales=10,gisei=11)', expectedAddOn: FareEngine.calculateShikokuBaseFare(11) - FareEngine.calculateCentralWestBaseFare(11) },
    { comp: 'shikoku', trunkKm: 5.0, localKm: 5.0, desc: '四国幹5.0+地5.0(sales=10,gisei=11)', expectedAddOn: FareEngine.calculateShikokuBaseFare(11) - FareEngine.calculateCentralWestBaseFare(11) },
    { comp: 'shikoku', trunkKm: 3.0, localKm: 8.0, desc: '四国幹3.0+地8.0(sales=11,gisei=12)', expectedAddOn: FareEngine.calculateShikokuBaseFare(12) - FareEngine.calculateCentralWestBaseFare(12) },
    // JR北海道 第85条第1項第1号ハ: 第81条の2(gisei) - 第81条(gisei)
    { comp: 'hokkaido', trunkKm: 1.0, localKm: 2.0, desc: '北海道幹1.0+地2.0(sales=3,gisei=4)', expectedAddOn: FareEngine.calculateHokkaidoBaseFare(4) - FareEngine.calculateCentralWestBaseFare(4) },
    { comp: 'hokkaido', trunkKm: 3.0, localKm: 4.0, desc: '北海道幹3.0+地4.0(sales=7,gisei=8)', expectedAddOn: FareEngine.calculateHokkaidoBaseFare(8) - FareEngine.calculateCentralWestBaseFare(8) },
    { comp: 'hokkaido', trunkKm: 3.0, localKm: 6.7, desc: '北海道幹3.0+地6.7(sales=10,gisei=11)', expectedAddOn: FareEngine.calculateHokkaidoBaseFare(11) - FareEngine.calculateCentralWestBaseFare(11) },
    // JR東日本 第85条第1項第2号ハ(ロ): 営業キロ10km以下は第84条の3第2号 - 第84条第3号
    { comp: 'east', trunkKm: 3.0, localKm: 4.0, desc: '東日本幹3.0+地4.0(sales=7<=10)', expectedAddOn: 10 },
    { comp: 'east', trunkKm: 3.0, localKm: 6.7, desc: '東日本幹3.0+地6.7(sales=10<=10)', expectedAddOn: 10 },
    // JR九州 第85条第1項第4号ロ / ハただし書
    { comp: 'kyushu', trunkKm: 1.0, localKm: 2.0, desc: '九州幹1.0+地2.0(sales=3,gisei=4)', expectedAddOn: FareEngine.calculateKyushuBaseFare(4) - FareEngine.calculateCentralWestBaseFare(4) },
    { comp: 'kyushu', trunkKm: 3.0, localKm: 6.7, desc: '九州幹3.0+地6.7(sales=10,gisei=11)', expectedAddOn: FareEngine.calculateKyushuBaseFare(11) - FareEngine.calculateCentralWestBaseFare(11) }
  ];

  const westKm = 100.0;
  for (const tc of cases) {
    const tT = Math.round(tc.trunkKm * 10);
    const lT = Math.round(tc.localKm * 10);
    const convLocalT = Math.round((lT * 11) / 10);
    const totalFareKm = Math.ceil((Math.round(westKm * 10) + tT + convLocalT) / 10);
    const baseCW = FareEngine.calculateCentralWestBaseFare(totalFareKm);
    const opts = {
      company: 'west',
      isInterCompany: true,
      isLocalOnly: false,
      isMixedUnder10km: false
    };
    opts[`${tc.comp}Km`] = Math.round((tc.trunkKm + tc.localKm) * 10) / 10;
    opts[`${tc.comp}TrunkKm`] = tc.trunkKm;
    opts[`${tc.comp}LocalKm`] = tc.localKm;
    const actualAddOn = FareEngine.calculateBaseFare(totalFareKm, opts) - baseCW;
    if (actualAddOn !== tc.expectedAddOn) {
      errors.push(`Art85AddOn(${tc.desc}): expected addOn=${tc.expectedAddOn}, got=${actualAddOn}`);
    }
  }

  return errors;
}

// -------------------------------------------------------
// メイン実行
// -------------------------------------------------------
function main() {
  const t0 = Date.now();
  const filters = parseCliArgs(process.argv.slice(2));
  const idAuditErrors = [
    ...validateHardcodedStationIds(),
    ...validateExemptionOneWayKms(),
    ...validateBorderToCenterKilos(),
    ...validateAgainstOfficialSources(),
    ...validateReachabilityEngine(),
    ...validateArt85AddOnRules()
  ];

  if (!fs.existsSync(CASES_PATH)) {
    console.error(`テストケースファイルが見つかりません: ${CASES_PATH}`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(CASES_PATH, 'utf8'));
  const allCases = Array.isArray(raw) ? raw : (raw.cases || []);

  const targetCases = allCases.filter(tc => {
    if (filters.rules.length > 0 && !filters.rules.includes(tc.ruleId)) return false;
    if (filters.ids.length > 0 && !filters.ids.includes(tc.id)) return false;
    return true;
  });

  if (targetCases.length === 0) {
    console.error('条件に一致するテストケースがありません。');
    process.exit(1);
  }

  const stats = {
    activeTotal: 0,
    activePass: 0,
    activeFail: 0,
    expectedFailTotal: 0,
    xfail: 0,
    xpass: 0
  };

  const activeFailures = [];
  const xpassList = [];
  const xfailList = [];

  for (const tc of targetCases) {
    const status = tc.status || 'active';
    let mismatches = [];
    let execError = null;

    try {
      const out = executeCase(tc);
      mismatches = assertCase(tc, out);
    } catch (err) {
      execError = err.message || String(err);
      mismatches = [`Exception: ${execError}`];
    }

    const passed = (mismatches.length === 0);

    if (status === 'expected_fail') {
      stats.expectedFailTotal++;
      if (passed) {
        stats.xpass++;
        xpassList.push({ tc });
        console.log(`[XPASS] ${tc.id} (${tc.ruleId}) - expected_fail passed unexpectedly!`);
      } else {
        stats.xfail++;
        xfailList.push({ tc, mismatches });
        if (filters.verbose) {
          console.log(`[XFAIL] ${tc.id} (${tc.ruleId}): ${mismatches.join('; ')}`);
        }
      }
    } else {
      stats.activeTotal++;
      if (passed) {
        stats.activePass++;
        if (filters.verbose) {
          console.log(`[PASS]  ${tc.id} (${tc.ruleId})`);
        }
      } else {
        stats.activeFail++;
        activeFailures.push({ tc, mismatches });
        console.log(`[FAIL]  ${tc.id} (${tc.ruleId}): ${mismatches.join(' | ')}`);
      }
    }
  }

  const elapsedMs = Date.now() - t0;

  console.log('\n============================================================');
  console.log('JR Golden Test Summary');
  console.log('============================================================');
  console.log(`Active Regression : ${stats.activePass} / ${stats.activeTotal} PASS` + (stats.activeFail > 0 ? ` (${stats.activeFail} FAIL)` : ''));
  console.log(`Known Bug / Unimpl: ${stats.xfail} / ${stats.expectedFailTotal} XFAIL` + (stats.xpass > 0 ? ` (${stats.xpass} XPASS)` : ''));
  console.log(`Elapsed           : ${elapsedMs} ms`);

  if (xpassList.length > 0) {
    console.log('\n--- XPASS (昇格候補: expected_fail -> active) ---');
    xpassList.forEach(({ tc }) => {
      console.log(`  * ${tc.id} [${tc.ruleId}]`);
    });
  }

  if (idAuditErrors.length > 0) {
    console.log('\n--- Hardcoded Station ID Integrity Errors ---');
    idAuditErrors.forEach(msg => console.log(`  * ${msg}`));
  }

  if (activeFailures.length > 0 || idAuditErrors.length > 0) {
    console.log('\n--- Active Failures ---');
    activeFailures.forEach(({ tc, mismatches }) => {
      console.log(`  * ${tc.id} [${tc.ruleId}]: ${mismatches.join(' | ')}`);
    });
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
}

main();
