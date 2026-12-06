#!/usr/bin/env node
/**
 * JR Passenger Rules Deterministic Invariant Fuzzer
 * 全国 4,322 駅から決定論的 PRNG で経路を生成し、運賃計算・距離保存・往復対称性・
 * 最安分割最適化エンジンの4大不変条件を検証する。
 *
 * Usage:
 *   node tests/fuzz-invariants.js
 *   node tests/fuzz-invariants.js --seed 20260314 --count 1500
 *   node tests/fuzz-invariants.js --count 2000 --verbose
 */
'use strict';

const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

// エンジン内の console.warn を退避（テスト出力を汚さないため）
const engineWarnings = [];
console.warn = (...args) => {
  engineWarnings.push(args.map(a => String(a)).join(' '));
};

// ブラウザグローバル互換シム & tracks.js スキップ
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

const GRAPH = RouteEngine.getGraph();

// -------------------------------------------------------
// CLI 引数解析 & 決定論的 PRNG (Mulberry32)
// -------------------------------------------------------
function parseArgs(argv) {
  let seed = 20260314;
  let count = 1500;
  let verbose = false;
  let optLimit = 200;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seed' && i + 1 < argv.length) {
      const v = Number(argv[++i]);
      if (Number.isFinite(v)) seed = Math.floor(v) >>> 0;
    } else if (a.startsWith('--seed=')) {
      const v = Number(a.slice(7));
      if (Number.isFinite(v)) seed = Math.floor(v) >>> 0;
    } else if (a === '--count' && i + 1 < argv.length) {
      const v = Number(argv[++i]);
      if (Number.isFinite(v) && v > 0) count = Math.floor(v);
    } else if (a.startsWith('--count=')) {
      const v = Number(a.slice(8));
      if (Number.isFinite(v) && v > 0) count = Math.floor(v);
    } else if (a === '--opt-limit' && i + 1 < argv.length) {
      const v = Number(argv[++i]);
      if (Number.isFinite(v) && v >= 0) optLimit = Math.floor(v);
    } else if (a === '--verbose' || a === '-v') {
      verbose = true;
    }
  }
  return { seed, count, verbose, optLimit };
}

function createRng(seed) {
  let s = seed >>> 0;
  return {
    next() {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(n) {
      return Math.floor(this.next() * n);
    },
    pick(arr) {
      return arr[this.int(arr.length)];
    },
    bool(p = 0.5) {
      return this.next() < p;
    }
  };
}

// -------------------------------------------------------
// ホットスポット駅プール構築
// -------------------------------------------------------
function buildStationPools() {
  const allStationIds = Object.keys(STATIONS).sort();
  const byName = new Map();
  for (const id of allStationIds) {
    const st = STATIONS[id];
    const name = st && st.name ? st.name : '';
    if (!name) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(id);
  }
  const resolveByNames = (names) => {
    const ids = new Set();
    for (const n of names) {
      const list = byName.get(n);
      if (list) list.forEach(id => ids.add(id));
    }
    return Array.from(ids).sort();
  };

  // 1. 12特定都区市内・山手線内の駅（境界駅・支線・和田岬・下祗園・新横浜・新神戸等）
  const zoneNames = new Set(['和田岬', '下祗園', '下祇園', '新横浜', '新神戸', '舞子', '道場', '羽沢横浜国大']);
  if (FareRulesData.SPECIFIC_CITY_ZONES) {
    for (const z of Object.values(FareRulesData.SPECIFIC_CITY_ZONES)) {
      if (z.centerName) zoneNames.add(z.centerName);
      if (z.stationNames) {
        const arr = Array.from(z.stationNames);
        // 各ゾーン先頭/末尾/サンプル + 中心を追加
        arr.slice(0, 8).forEach(n => zoneNames.add(n));
        arr.slice(-8).forEach(n => zoneNames.add(n));
      }
    }
  }
  if (FareRulesData.BORDER_TO_CENTER_KILOS) {
    for (const k of Object.keys(FareRulesData.BORDER_TO_CENTER_KILOS)) {
      const parts = k.split('::');
      if (parts[1] && STATIONS[parts[1]]) zoneNames.add(STATIONS[parts[1]].name);
    }
  }
  const zoneIds = resolveByNames(Array.from(zoneNames));

  // 2. 第69条9区間・第70条太線外縁
  const art69_70Names = [
    '大沼', '森', '函館', '長万部', '日暮里', '赤羽', '上野', '大宮', '品川', '鶴見', '横浜',
    '東京', '蘇我', '千葉', '鎌取', '浜野', '山科', '京都', '近江塩津', '敦賀', '米原',
    '大阪', '天王寺', '新大阪', '塚本', '三原', '海田市', '広島', '呉', '岩国', '櫛ヶ浜',
    '櫛ケ浜', '柳井', '新岩国', '徳山', '大久保', '北赤羽', '川口', '三河島', '亀戸',
    '錦糸町', '八丁堀', '新木場', '舞浜', '千葉みなと', '稲毛', '新横浜', '大井町', '池袋', '新宿'
  ];
  const art69_70Ids = resolveByNames(art69_70Names);

  // 3. 会社境界またぎ（6社混在・三島・地方混在・10km以下跨線）
  const borderNames = [
    '熱海', '函南', '三島', '米原', '彦根', '醒ケ井', '塩尻', '岡谷', '松本', '辰野', '甲府',
    '新大阪', '下関', '門司', '小倉', '博多', '新青森', '青森', '中小国', '蟹田', '木古内',
    '新函館北斗', '児島', '茶屋町', '宇多津', '坂出', '高松', '多度津', '徳島', '松山',
    '猪谷', '楡原', '杉原', '新宮', '紀伊勝浦', '鵜殿', '亀山', '関', '井田川', '直江津',
    '糸魚川', '大糸', '南小谷', '平岩', '中土', '白馬大池', '名古屋', '豊橋', '京都'
  ];
  const borderIds = resolveByNames(borderNames);

  // 4. JR東海バリアフリー対象境界
  const centralBfNames = [
    '豊橋', '二川', '西小坂井', '蒲郡', '岡崎', '安城', '刈谷', '大府', '武豊', '笠寺',
    '金山', '名古屋', '尾張一宮', '岐阜', '大垣', '垂井', '米原', '岐阜羽島',
    '多治見', '土岐市', '高蔵寺', '勝川', '四日市', '南四日市', '桑名', '蟹江', '東京', '品川'
  ];
  const centralBfIds = resolveByNames(centralBfNames);

  // 5. 分岐駅通過・特定列車折り返し特例（第160条の2/4/5/6）周辺
  const branchSet = new Set();
  const addExList = (list) => {
    for (const item of (list || [])) {
      if (item.branchStationId && STATIONS[item.branchStationId]) branchSet.add(item.branchStationId);
      if (item.turnaroundStationId && STATIONS[item.turnaroundStationId]) branchSet.add(item.turnaroundStationId);
      for (const adjId of (GRAPH.get(item.branchStationId) || []).map(e => e.to)) {
        if (STATIONS[adjId]) branchSet.add(adjId);
      }
    }
  };
  addExList(FareRulesData.BRANCH_PASS_EXEMPTIONS);
  addExList(FareRulesData.SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS);
  addExList(FareRulesData.ARTICLE_160_2_EXEMPTIONS);
  addExList(FareRulesData.ARTICLE_160_5_EXEMPTIONS);
  const branchIds = Array.from(branchSet).sort();

  // 6. 5大都市近郊区間境界・大阪近郊新幹線
  const suburbanNames = [
    '小田原', '熱海', '松本', '塩尻', '篠ノ井', '長野', '水上', '黒磯', '高崎', '宇都宮',
    '水戸', 'いわき', '安房鴨川', '館山', '久里浜', '相生', '姫路', '上郡', '播州赤穂',
    '東岡山', '寺前', '和田山', '園部', '福知山', '米原', '長浜', '近江塩津', '敦賀',
    '和歌山', '和歌山市', '新大阪', '西明石', '京都', '門司港', '門司', '下関', '博多',
    '鳥栖', '久留米', '直方', '城野', '添田', '郡山', '福島', '仙台', '一ノ関', '新庄',
    '山形', '長岡', '小千谷', '宮内', '新潟', '新津', '村上', '鶴岡'
  ];
  const suburbanIds = resolveByNames(suburbanNames);

  // 7. 別表第2号イの7（特定区間運賃 233区間）＆迂回駅
  const specNames = new Set([
    '山崎', '大阪', '向日町', '神戸', '三ノ宮', '北新地', '尼崎', '宝塚', '三田', '福知山',
    '綾部', '名古屋', '岐阜', '多治見', '美濃太田', '亀山', '品川', '渋谷', '新宿', '横浜', '八王子', '高尾'
  ]);
  for (const e of (FareRulesData.SPECIAL_SECTION_FARES || []).slice(0, 60)) {
    specNames.add(e.a);
    specNames.add(e.b);
  }
  const specIds = resolveByNames(Array.from(specNames));

  const hotGroups = [
    { label: 'zone', ids: zoneIds },
    { label: 'art69_70', ids: art69_70Ids },
    { label: 'border', ids: borderIds },
    { label: 'central_bf', ids: centralBfIds },
    { label: 'branch', ids: branchIds },
    { label: 'suburban', ids: suburbanIds },
    { label: 'special_sec', ids: specIds }
  ].filter(g => g.ids.length > 1);

  return { allStationIds, hotGroups };
}

function stLabel(id) {
  const s = STATIONS[id];
  return s ? `${s.name}(${id}/${s.pref || '?'})` : id;
}

// -------------------------------------------------------
// 厳密経路反転（Exact Path Reversal）
// -------------------------------------------------------
function buildReversedRoute(routeRes) {
  const segs = routeRes.fullSegments || [];
  const N = segs.length;
  const revSegs = new Array(N);
  for (let i = 0; i < N; i++) {
    const s = segs[N - 1 - i];
    const origFrom = s.from || s.fromId;
    const origTo = s.to || s.toId;
    revSegs[i] = {
      ...s,
      from: origTo,
      to: origFrom,
      fromId: origTo,
      toId: origFrom
    };
  }

  const secs = Array.isArray(routeRes.sections) ? routeRes.sections : [];
  const revSecs = new Array(secs.length);
  for (let i = 0; i < secs.length; i++) {
    const sc = secs[secs.length - 1 - i];
    const fId = sc.from || sc.fromId;
    const tId = sc.to || sc.toId;
    revSecs[i] = {
      ...sc,
      from: tId,
      to: fId,
      fromId: tId,
      toId: fId,
      deptName: sc.destName,
      destName: sc.deptName,
      stations: Array.isArray(sc.stations) ? [...sc.stations].reverse() : undefined
    };
  }

  const runs = Array.isArray(routeRes.lineRuns) ? routeRes.lineRuns : [];
  const revRuns = new Array(runs.length);
  for (let i = 0; i < runs.length; i++) {
    const r = runs[runs.length - 1 - i];
    revRuns[i] = {
      ...r,
      from: r.to,
      to: r.from,
      stationIds: Array.isArray(r.stationIds) ? [...r.stationIds].reverse() : undefined
    };
  }

  const revAllStations = Array.isArray(routeRes.allStationIds)
    ? [...routeRes.allStationIds].reverse()
    : [revSegs[0].from, ...revSegs.map(s => s.to)];
  const revStops = Array.isArray(routeRes.stops) ? [...routeRes.stops].reverse() : [];

  const revBranchExemptions = (Array.isArray(routeRes.branchExemptions) ? routeRes.branchExemptions : []).map(ex => {
    const nextEx = { ...ex };
    if (typeof ex.startSegIdx === 'number' && typeof ex.endSegIdx === 'number') {
      nextEx.startSegIdx = N - 1 - ex.endSegIdx;
      nextEx.endSegIdx = N - 1 - ex.startSegIdx;
    }
    return nextEx;
  });

  let directShortestSegments = null;
  let directShortestKm = 0.0;
  if (routeRes.destId === routeRes.deptId) {
    directShortestSegments = [];
    directShortestKm = 0.0;
  } else {
    try {
      const directLeg = RouteEngine.findLeg(GRAPH, routeRes.destId, routeRes.deptId, {
        allowShinkansen: false,
        useShinkansen: false
      });
      if (directLeg && directLeg.length > 0) {
        directShortestSegments = directLeg;
        directShortestKm = directLeg.reduce((sum, seg) => sum + Math.round((seg.dist !== undefined ? seg.dist : (seg.km || 0)) * 10), 0) / 10;
      }
    } catch (e) {}
  }

  const preArt70TotalKm = Math.max(0, Math.round((
    revSegs.reduce((s, sg) => s + (sg.dist !== undefined ? sg.dist : (sg.km || 0)), 0) -
    (routeRes.branchShortenKm || 0)
  ) * 10) / 10);

  return {
    success: true,
    totalKm: preArt70TotalKm,
    actualKm: routeRes.actualKm,
    directShortestKm,
    directShortestSegments,
    sections: revSecs,
    fullSegments: revSegs,
    deptId: routeRes.destId,
    destId: routeRes.deptId,
    deptName: routeRes.destName,
    destName: routeRes.deptName,
    allStationIds: revAllStations,
    lineRuns: revRuns,
    stops: revStops,
    graph: GRAPH,
    article70Applied: false,
    article70ShortenKm: 0,
    hasBranchShortening: routeRes.hasBranchShortening,
    branchShortenKm: routeRes.branchShortenKm,
    branchExemptions: revBranchExemptions
  };
}

// -------------------------------------------------------
// 不変条件チェッカ
// -------------------------------------------------------
function checkInvariantsForCase(tc, routeRes, stats, checkOptimizer) {
  const issues = [];
  const fr = routeRes.fareRules;

  // Invariant 1: 異常値・クラッシュゼロ
  if (!fr || typeof fr !== 'object') {
    issues.push({ invariant: 'I1_MISSING_FARE_RULES', detail: 'fareRules is null/missing' });
    return issues;
  }
  const numericFields = ['adultFare', 'childFare', 'studentFare', 'totalKm', 'fareKm', 'fareBasisKm', 'validityDays'];
  for (const k of numericFields) {
    const v = fr[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
      issues.push({ invariant: 'I1_INVALID_NUMBER', detail: `fareRules.${k}=${v}` });
    }
  }
  if (routeRes.hasEstimatedDistance !== false) {
    issues.push({ invariant: 'I1_ESTIMATED_DISTANCE', detail: `hasEstimatedDistance=${routeRes.hasEstimatedDistance}` });
  }
  if (fr.isAvailable === true && fr.totalKm > 0) {
    if (!(fr.adultFare > 0)) {
      issues.push({ invariant: 'I1_ZERO_ADULT_FARE', detail: `totalKm=${fr.totalKm} but adultFare=${fr.adultFare}` });
    }
    const expChild = Math.floor(fr.adultFare / 2 / 10) * 10;
    if (fr.childFare !== expChild) {
      issues.push({ invariant: 'I1_CHILD_FARE_MISMATCH', detail: `expected childFare=${expChild}, got ${fr.childFare} (adult=${fr.adultFare})` });
    }
    const expStudent = fr.isStudentEligible ? Math.floor((fr.adultFare * 0.8) / 10) * 10 : fr.adultFare;
    if (fr.studentFare !== expStudent) {
      issues.push({ invariant: 'I1_STUDENT_FARE_MISMATCH', detail: `expected studentFare=${expStudent}, got ${fr.studentFare} (eligible=${fr.isStudentEligible}, adult=${fr.adultFare})` });
    }
  }

  // Invariant 2: 距離の保存則
  if (fr.isAvailable === true && fr.fareBasisKm > 0) {
    const sumType = (fr.trunkKm || 0) + (fr.localKm || 0);
    if (Math.abs(sumType - fr.fareBasisKm) > 0.15) {
      issues.push({
        invariant: 'I2_TRUNK_LOCAL_CONSERVATION',
        detail: `trunkKm(${fr.trunkKm})+localKm(${fr.localKm})=${sumType.toFixed(1)} != fareBasisKm(${fr.fareBasisKm})`
      });
    }
    const sumComp = (fr.eastKm || 0) + (fr.centralKm || 0) + (fr.westKm || 0) +
      (fr.hokkaidoKm || 0) + (fr.shikokuKm || 0) + (fr.kyushuKm || 0);
    if (Math.abs(sumComp - fr.fareBasisKm) > 0.25) {
      issues.push({
        invariant: 'I2_COMPANY_KM_CONSERVATION',
        detail: `sumCompanyKm=${sumComp.toFixed(1)} != fareBasisKm(${fr.fareBasisKm}) [E:${fr.eastKm},C:${fr.centralKm},W:${fr.westKm},H:${fr.hokkaidoKm},S:${fr.shikokuKm},K:${fr.kyushuKm}]`
      });
    }
    if (fr.fareKm < fr.fareBasisKm - 0.15) {
      issues.push({
        invariant: 'I2_FARE_KM_LT_BASIS',
        detail: `fareKm(${fr.fareKm}) < fareBasisKm(${fr.fareBasisKm})`
      });
    }
  }

  // Invariant 3: 往復対称性（Exact Path Reversal）
  if (Array.isArray(routeRes.fullSegments) && routeRes.fullSegments.length > 0) {
    let revFr = null;
    try {
      const revRoute = buildReversedRoute(routeRes);
      revFr = FareEngine.evaluateRouteFareAndRules(revRoute, STATIONS, LINES, { graph: GRAPH });
    } catch (err) {
      issues.push({ invariant: 'I3_REVERSAL_CRASH', detail: err && err.stack ? err.stack : String(err) });
    }
    if (revFr) {
      const exactKeys = ['isAvailable', 'adultFare', 'childFare', 'studentFare', 'validityDays', 'stopoverAllowed', 'isSuburbanOnly'];
      const asymDiffs = [];
      for (const k of exactKeys) {
        if (fr[k] !== revFr[k]) {
          asymDiffs.push(`${k}: fwd=${fr[k]} vs rev=${revFr[k]}`);
        }
      }
      if (Math.abs((fr.fareKm || 0) - (revFr.fareKm || 0)) > 0.05) {
        asymDiffs.push(`fareKm: fwd=${fr.fareKm} vs rev=${revFr.fareKm}`);
      }
      if (Math.abs((fr.fareBasisKm || 0) - (revFr.fareBasisKm || 0)) > 0.05) {
        asymDiffs.push(`fareBasisKm: fwd=${fr.fareBasisKm} vs rev=${revFr.fareBasisKm}`);
      }
      if (!!fr.deptZoneApplied !== !!revFr.destZoneApplied) {
        asymDiffs.push(`deptZoneApplied(${fr.deptZoneApplied}) !== rev.destZoneApplied(${revFr.destZoneApplied})`);
      }
      if (!!fr.destZoneApplied !== !!revFr.deptZoneApplied) {
        asymDiffs.push(`destZoneApplied(${fr.destZoneApplied}) !== rev.deptZoneApplied(${revFr.deptZoneApplied})`);
      }
      if (asymDiffs.length > 0) {
        issues.push({ invariant: 'I3_REVERSAL_ASYMMETRY', detail: asymDiffs.join(' | ') });
      }
    }
  }

  // Invariant 4: 最適化エンジンとの整合性（サンプル対象）
  if (checkOptimizer && routeRes.isOneWayTrip !== false && fr.isAvailable !== false &&
      Array.isArray(routeRes.fullSegments) && routeRes.fullSegments.length >= 2) {
    stats.optimizerChecked++;
    let optRes = null;
    try {
      optRes = OptimizerEngine.findOptimalSplitTickets(routeRes, {
        fareType: 'adult',
        skipGeometry: true,
        tracks: {}
      });
    } catch (err) {
      issues.push({ invariant: 'I4_OPTIMIZER_CRASH', detail: err && err.stack ? err.stack : String(err) });
      return issues;
    }

    if (!optRes || !optRes.success) {
      issues.push({ invariant: 'I4_OPTIMIZER_FAILED', detail: `optRes=${optRes ? optRes.error : 'null'}` });
      return issues;
    }

    if (optRes.throughFare !== fr.adultFare) {
      issues.push({
        invariant: 'I4_THROUGH_FARE_MISMATCH',
        detail: `throughFare=${optRes.throughFare} !== fareRules.adultFare=${fr.adultFare}`
      });
    }
    if (optRes.cheapestSplitFare > optRes.throughFare) {
      issues.push({
        invariant: 'I4_CHEAPEST_GT_THROUGH',
        detail: `cheapestSplitFare=${optRes.cheapestSplitFare} > throughFare=${optRes.throughFare}`
      });
    }
    if (optRes.maxSavings !== (optRes.throughFare - optRes.cheapestSplitFare)) {
      issues.push({
        invariant: 'I4_MAX_SAVINGS_MISMATCH',
        detail: `maxSavings=${optRes.maxSavings} !== ${optRes.throughFare} - ${optRes.cheapestSplitFare}`
      });
    }

    for (let si = 0; si < (optRes.splits || []).length; si++) {
      const sp = optRes.splits[si];
      const ticketSum = (sp.tickets || []).reduce((s, t) => s + (t.fare || 0), 0);
      if (ticketSum !== sp.totalFare) {
        issues.push({
          invariant: 'I4_SPLIT_SUM_MISMATCH',
          detail: `split[${si}] sum(tickets)=${ticketSum} !== totalFare=${sp.totalFare}`
        });
      }
      for (let ti = 0; ti < (sp.tickets || []).length; ti++) {
        const tk = sp.tickets[ti];
        if (tk && tk.routeResult && tk.routeResult.fareRules && tk.routeResult.fareRules.isAvailable !== false) {
          if (tk.fare !== tk.routeResult.fareRules.adultFare) {
            issues.push({
              invariant: 'I4_TICKET_FARE_MISMATCH',
              detail: `split[${si}].tickets[${ti}] fare=${tk.fare} !== ticket.routeResult.fareRules.adultFare=${tk.routeResult.fareRules.adultFare}`
            });
          }
        }
      }
    }

    // 単一分割点の厳密検査（全 N<=18 経路、それ以上は最大18点を等間隔サンプリングして漏れがないか確認）
    const N = routeRes.fullSegments.length;
    if (N >= 2) {
      const segs = routeRes.fullSegments;
      const nodeIds = [segs[0].from, ...segs.map(s => s.to)];
      const indices = [];
      if (N <= 18) {
        for (let k = 1; k < N; k++) indices.push(k);
      } else {
        const step = Math.max(1, Math.floor(N / 15));
        for (let k = step; k < N; k += step) indices.push(k);
      }

      const evalSubExact = (startIdx, endIdx) => {
        const subSegs = segs.slice(startIdx, endIdx);
        const subDept = nodeIds[startIdx];
        const subDest = nodeIds[endIdx];
        const subRes = RouteEngine.searchMarsRoute(subDept, [], subDest, {
          useShinkansen: subSegs.some(s => s.isShinkansen),
          searchMode: 'shortest',
          skipGeometry: true,
          tracks: {}
        });
        // 経路一致しない特殊経由は除外するため、元経路のセグメント列と一致する最短/一筆書き比較またはslice評価のみ
        const rawSubKm = Math.round(subSegs.reduce((a, s) => a + (s.dist !== undefined ? s.dist : (s.km || 0)), 0) * 10) / 10;
        const sliceObj = {
          success: true,
          deptId: subDept,
          destId: subDest,
          deptName: STATIONS[subDept] ? STATIONS[subDept].name : subDept,
          destName: STATIONS[subDest] ? STATIONS[subDest].name : subDest,
          fullSegments: subSegs,
          sections: subSegs,
          allStationIds: nodeIds.slice(startIdx, endIdx + 1),
          lineRuns: [],
          stops: [subDept, subDest],
          graph: GRAPH,
          totalKm: rawSubKm,
          actualKm: rawSubKm,
          directShortestSegments: (subDept === subDest) ? [] : RouteEngine.findLeg(GRAPH, subDept, subDest, { allowShinkansen: false, useShinkansen: false }),
          branchExemptions: [],
          hasBranchShortening: false,
          branchShortenKm: 0
        };
        const sfr = FareEngine.evaluateRouteFareAndRules(sliceObj, STATIONS, LINES, { graph: GRAPH });
        if (!sfr || sfr.isAvailable === false) return Infinity;
        return sfr.adultFare;
      };

      for (const k of indices) {
        if (nodeIds[k] === nodeIds[0] || nodeIds[k] === nodeIds[N]) continue;
        const f1 = evalSubExact(0, k);
        const f2 = evalSubExact(k, N);
        if (Number.isFinite(f1) && Number.isFinite(f2)) {
          const singleSum = f1 + f2;
          if (singleSum < optRes.cheapestSplitFare - 1e-9) {
            stats.cheaperSingleSplitDetected++;
            issues.push({
              invariant: 'I4_MISSED_CHEAPER_SINGLE_SPLIT',
              detail: `split at ${stLabel(nodeIds[k])} (${k}/${N}) yields ${f1}+${f2}=${singleSum} < cheapestSplitFare=${optRes.cheapestSplitFare} (through=${optRes.throughFare})`
            });
            break;
          }
        }
      }
    }
  }

  return issues;
}

// -------------------------------------------------------
// メイン実行
// -------------------------------------------------------
function main() {
  const t0 = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const rng = createRng(opts.seed);
  const { allStationIds, hotGroups } = buildStationPools();

  const nPure2 = Math.round(opts.count * 0.40);
  const nPure3 = Math.round(opts.count * 0.20);
  const nHot = Math.max(0, opts.count - nPure2 - nPure3);

  const cases = [];

  // 1. 純ランダム 2 駅間 (約 40%)
  for (let i = 0; i < nPure2; i++) {
    const deptId = rng.pick(allStationIds);
    const destId = rng.pick(allStationIds);
    cases.push({
      idx: cases.length + 1,
      category: 'pure2',
      deptId,
      viaIds: [],
      destId,
      useShinkansen: rng.bool(0.5),
      searchMode: 'shortest'
    });
  }

  // 2. 純ランダム 3 駅間 (約 20%)
  for (let i = 0; i < nPure3; i++) {
    const deptId = rng.pick(allStationIds);
    const viaId = rng.pick(allStationIds);
    const destId = rng.pick(allStationIds);
    cases.push({
      idx: cases.length + 1,
      category: 'pure3',
      deptId,
      viaIds: [viaId],
      destId,
      useShinkansen: rng.bool(0.5),
      searchMode: rng.bool(0.5) ? 'oneway' : 'shortest'
    });
  }

  // 3. 重点ホットゾーン境界 (約 40%)
  for (let i = 0; i < nHot; i++) {
    const g = hotGroups[i % hotGroups.length];
    const mode3 = rng.bool(0.38);
    const sameZoneMix = rng.bool(0.65);
    const deptId = rng.pick(g.ids);
    let destId;
    if (sameZoneMix) {
      destId = rng.pick(g.ids);
    } else {
      // 他グループまたは全国ランダムと組み合わせて200km超・跨線を誘発
      destId = rng.bool(0.5) ? rng.pick(hotGroups[rng.int(hotGroups.length)].ids) : rng.pick(allStationIds);
    }
    const viaIds = [];
    if (mode3) {
      viaIds.push(rng.bool(0.75) ? rng.pick(g.ids) : rng.pick(allStationIds));
    }
    cases.push({
      idx: cases.length + 1,
      category: `hotzone:${g.label}`,
      deptId,
      viaIds,
      destId,
      useShinkansen: rng.bool(0.55),
      searchMode: mode3 && rng.bool(0.5) ? 'oneway' : 'shortest'
    });
  }

  const stats = {
    total: cases.length,
    categoryCounts: {},
    routeSucceeded: 0,
    routeFailed: 0,
    crashCount: 0,
    optimizerChecked: 0,
    cheaperSingleSplitDetected: 0,
    violationCount: 0
  };
  const failures = [];

  // 均等な間隔でオプティマイザチェックを走らせる
  const optStride = opts.optLimit > 0 ? Math.max(1, Math.floor(cases.length / opts.optLimit)) : Infinity;

  for (let i = 0; i < cases.length; i++) {
    const tc = cases[i];
    stats.categoryCounts[tc.category] = (stats.categoryCounts[tc.category] || 0) + 1;

    let routeRes = null;
    try {
      routeRes = RouteEngine.searchMarsRoute(tc.deptId, tc.viaIds, tc.destId, {
        useShinkansen: tc.useShinkansen,
        searchMode: tc.searchMode,
        fareType: 'adult',
        skipGeometry: true,
        tracks: {}
      });
    } catch (err) {
      stats.crashCount++;
      stats.violationCount++;
      failures.push({
        tc,
        issues: [{ invariant: 'I1_ROUTE_SEARCH_CRASH', detail: err && err.stack ? err.stack : String(err) }]
      });
      continue;
    }

    if (!routeRes || !routeRes.success) {
      stats.routeFailed++;
      continue;
    }

    stats.routeSucceeded++;
    const shouldCheckOpt = (stats.optimizerChecked < opts.optLimit) && ((i % optStride) === 0 || stats.routeSucceeded <= 10);
    const issues = checkInvariantsForCase(tc, routeRes, stats, shouldCheckOpt);
    if (issues.length > 0) {
      stats.violationCount += issues.length;
      failures.push({ tc, routeRes, issues });
    } else if (opts.verbose && (i < 5 || (i % 200 === 0))) {
      console.log(
        `[OK] #${tc.idx} [${tc.category}] ${stLabel(tc.deptId)} -> ` +
        (tc.viaIds.length ? `${tc.viaIds.map(stLabel).join(',')} -> ` : '') +
        `${stLabel(tc.destId)} (shink=${tc.useShinkansen}, mode=${tc.searchMode}): ` +
        `${routeRes.fareRules.fareBasisKm}km / ${routeRes.fareRules.adultFare}円`
      );
    }
  }

  const elapsed = Date.now() - t0;
  console.log('');
  console.log('============================================================');
  console.log('JR Deterministic Invariant Fuzzer Summary');
  console.log('============================================================');
  console.log(`Seed / Total Cases  : ${opts.seed} / ${stats.total}`);
  console.log(`Route Succeeded     : ${stats.routeSucceeded} (Unroutable skipped: ${stats.routeFailed}, Crashes: ${stats.crashCount})`);
  console.log(`Optimizer Checked   : ${stats.optimizerChecked} routes (Missed cheaper single-split: ${stats.cheaperSingleSplitDetected})`);
  console.log(`Invariant Violations: ${stats.violationCount} (Failed cases: ${failures.length})`);
  console.log(`Elapsed             : ${elapsed} ms`);
  console.log('Category Breakdown  :', JSON.stringify(stats.categoryCounts));

  if (failures.length > 0) {
    console.log('\n--- Violation Details (showing up to 30) ---');
    failures.slice(0, 30).forEach((f, idx) => {
      const tc = f.tc;
      console.log(
        `\n[${idx + 1}] Case #${tc.idx} (${tc.category}) seed=${opts.seed} ` +
        `shink=${tc.useShinkansen} mode=${tc.searchMode}\n` +
        `    Route: ${stLabel(tc.deptId)}` +
        (tc.viaIds.length ? ` -> [via ${tc.viaIds.map(stLabel).join(', ')}]` : '') +
        ` -> ${stLabel(tc.destId)}`
      );
      if (f.routeRes && f.routeRes.fareRules) {
        const fr = f.routeRes.fareRules;
        console.log(
          `    Fwd  : km=${fr.fareBasisKm}, fareKm=${fr.fareKm}, adult=${fr.adultFare}, ` +
          `avail=${fr.isAvailable}, suburban=${fr.isSuburbanOnly}(${fr.suburbanAreaName || '-'}), ` +
          `zones=[${fr.deptZoneApplied}:${fr.displayDeptName} -> ${fr.destZoneApplied}:${fr.displayDestName}], ` +
          `segCount=${(f.routeRes.fullSegments || []).length}`
        );
      }
      f.issues.forEach(is => {
        console.log(`    * ${is.invariant}: ${is.detail}`);
      });
    });
    if (failures.length > 30) {
      console.log(`\n... and ${failures.length - 30} more failing cases.`);
    }
    process.exitCode = 1;
    return;
  }

  process.exitCode = 0;
}

main();
