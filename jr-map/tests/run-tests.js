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

  if (cmd === 'route' || cmd === 'split') {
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

    const splitRes = OptimizerEngine.findOptimalSplitTickets(routeRes, {
      fareType: inp.fareType || 'adult',
      skipGeometry: true,
      tracks: {}
    });
    return { type: 'split', result: splitRes, routeResult: routeRes };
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
      'trunkKm', 'localKm', 'marsRouteCount', 'isMarsIssuable', 'isAvailable'
    ];
    for (const k of fareRulesFields) {
      if (exp[k] !== undefined) compareValue(k, fr[k], exp[k], mismatches);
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
    const fields = ['throughFare', 'hasCheaperSplit', 'cheapestSplitFare', 'maxSavings'];
    for (const k of fields) {
      if (exp[k] !== undefined) compareValue(k, res[k], exp[k], mismatches);
    }
    const cheapestSplit = (res.splits && res.splits.length > 0) ? res.splits[res.splits.length - 1] : null;
    if (exp.splitCount !== undefined) {
      compareValue('splitCount', cheapestSplit ? cheapestSplit.splitCount : 0, exp.splitCount, mismatches);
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
  } else if (execOut.type === 'stopover-check') {
    if (res.missingFn) {
      mismatches.push('OptimizerEngine.canStopoverAndDrop is not defined');
    } else if (exp.allowed !== undefined) {
      compareValue('allowed', res.allowed, exp.allowed, mismatches);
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
    { label: 'SHARED_SHINKANSEN_EXCLUDE_STATIONS', regex: /const SHARED_SHINKANSEN_EXCLUDE_STATIONS\s*=\s*\{[\s\S]*?\n\s*\};/ },
    { label: 'TOKAIDO_SHINKANSEN_SEPARATE_STATIONS', regex: /const TOKAIDO_SHINKANSEN_SEPARATE_STATIONS\s*=\s*new Set\(\[[\s\S]*?\]\);/ }
  ]);
  extractStringsFromBlocks('optimizer-engine.js', [
    { label: 'SUBURBAN_BYPASS_SHINKANSEN_PAIRS', mode: 'pairs', regex: /const SUBURBAN_BYPASS_SHINKANSEN_PAIRS\s*=\s*\[[\s\S]*?\n\s*\];/ },
    { label: 'TOKAIDO_SHINKANSEN_SEPARATE_SET', regex: /const TOKAIDO_SHINKANSEN_SEPARATE_SET\s*=\s*new Set\(\[[\s\S]*?\]\);/ }
  ]);
  extractStringsFromBlocks('app.js', [
    { label: 'TOKAIDO_SANYO_ORDER', regex: /const TOKAIDO_SANYO_ORDER\s*=\s*\[[\s\S]*?\];/ },
    { label: 'TOHOKU_ORDER', regex: /const TOHOKU_ORDER\s*=\s*\[[\s\S]*?\];/ },
    { label: 'JOETSU_ORDER', regex: /const JOETSU_ORDER\s*=\s*\[[\s\S]*?\];/ },
    { label: 'HOKURIKU_ORDER', regex: /const HOKURIKU_ORDER\s*=\s*\[[\s\S]*?\];/ }
  ]);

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

// -------------------------------------------------------
// メイン実行
// -------------------------------------------------------
function main() {
  const t0 = Date.now();
  const filters = parseCliArgs(process.argv.slice(2));
  const idAuditErrors = [
    ...validateHardcodedStationIds(),
    ...validateExemptionOneWayKms(),
    ...validateBorderToCenterKilos()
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
