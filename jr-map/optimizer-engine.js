/**
 * JR Cheapest Ticket Optimizer Engine
 * 最安乗車券プラン最適化エンジン
 * 途中下車・一筆書き・分岐駅別途往復・101km超え/近郊区間脱出の先買い・最適分割購入を組み合わせた最安買い方の自動提案
 */
(function() {
  let RouteEngine = null;
  let FareEngine = null;
  let FareRulesData = null;
  let CachedTracks = null;

  function initDependencies() {
    if (typeof window !== 'undefined') {
      RouteEngine = window.JR_ROUTE_ENGINE;
      FareEngine = window.JR_FARE_ENGINE;
      FareRulesData = window.JR_FARE_RULES_DATA;
      CachedTracks = window.JR_TRACKS || null;
    }
    if (!RouteEngine && typeof require !== 'undefined') {
      try {
        RouteEngine = require('./route-engine.js');
      } catch (e) {}
    }
    if (!FareEngine && typeof require !== 'undefined') {
      try {
        FareEngine = require('./fare-engine.js');
      } catch (e) {}
    }
    if (!FareRulesData && typeof require !== 'undefined') {
      try {
        FareRulesData = require('./data/fare-rules-data.js');
      } catch (e) {}
    }
    if (!CachedTracks && typeof require !== 'undefined') {
      try {
        CachedTracks = require('./data/tracks.js');
      } catch (e) {}
    }
    if (FareRulesData) {
      if (FareRulesData.COMPANY_BORDER_STATION_NAMES) {
        COMPANY_BORDER_STATION_NAMES = FareRulesData.COMPANY_BORDER_STATION_NAMES;
      }
      if (Array.isArray(FareRulesData.SUBURBAN_BYPASS_SHINKANSEN_PAIRS)) {
        SUBURBAN_BYPASS_SHINKANSEN_PAIRS = FareRulesData.SUBURBAN_BYPASS_SHINKANSEN_PAIRS;
      }
      if (FareRulesData.TOKAIDO_SHINKANSEN_SEPARATE_STATIONS) {
        TOKAIDO_SHINKANSEN_SEPARATE_SET = FareRulesData.TOKAIDO_SHINKANSEN_SEPARATE_STATIONS;
      }
      if (FareRulesData.SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS) {
        SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS = FareRulesData.SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS;
      }
    }
  }

  // 主要会社境界駅・新幹線バイパス定義 (data/rules/ + data/fare-rules-data.js 参照)
  let COMPANY_BORDER_STATION_NAMES = (FareRulesData && FareRulesData.COMPANY_BORDER_STATION_NAMES) || new Set();
  let SUBURBAN_BYPASS_SHINKANSEN_PAIRS = (FareRulesData && FareRulesData.SUBURBAN_BYPASS_SHINKANSEN_PAIRS) || [];

  // 完全別線新幹線バイパス比較用の自由席特急料金参考加算額（G-02: 固定参考値）
  const SEPARATE_SHINKANSEN_EXPRESS_FEE = 870;

  // 規則上の新幹線判定（山形・秋田ミニ新幹線は在来線扱い）
  function isRuleShinkansenSeg(seg) {
    if (!seg) return false;
    if (FareRulesData && FareRulesData.isRuleShinkansenSegment) {
      return FareRulesData.isRuleShinkansenSegment(seg);
    }
    const isShink = !!(seg.isShinkansen || (seg.lineId && seg.lineId.startsWith('shinkansen-')));
    return isShink && seg.lineId !== 'shinkansen-yamagata' && seg.lineId !== 'shinkansen-akita';
  }

  // 加算運賃セクション定義（rules-fare-tables.js 単一真実源）をID別に引く
  function getAddonSectionMap() {
    const map = {};
    const list = (FareRulesData && Array.isArray(FareRulesData.ADDON_FARE_SECTIONS))
      ? FareRulesData.ADDON_FARE_SECTIONS
      : [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].id) map[list[i].id] = list[i];
    }
    return map;
  }

  function isSegBetween(sFrom, sTo, def) {
    if (!def) return false;
    return (sFrom === def.fromId && sTo === def.toId) || (sFrom === def.toId && sTo === def.fromId);
  }

  // 2駅間の直線距離（km）計算
  function calcDistKm(st1, st2) {
    if (!st1 || !st2 || typeof st1.lat !== 'number' || typeof st2.lat !== 'number') return 9999;
    const dLat = (st1.lat - st2.lat) * 111.13;
    const dLng = (st1.lng - st2.lng) * 91.0;
    return Math.sqrt(dLat * dLat + dLng * dLng);
  }

  let TOKAIDO_SHINKANSEN_SEPARATE_SET = (FareRulesData && FareRulesData.TOKAIDO_SHINKANSEN_SEPARATE_STATIONS) || new Set(['tokyo', 'shinagawa', 'shin-yokohama', 'odawara', 'atami']);
  let SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS = (FareRulesData && FareRulesData.SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS) || new Set();
  initDependencies();

  /**
   * 新幹線バイパス区間が完全別線（並行在来線代用不可・要特急券）か判定
   * - 東海道新幹線（東京〜熱海間）
   * - 第16条の3（小倉〜博多間）・新幹線単独駅（新神戸・白石蔵王・燕三条等）連絡
   */
  function isSeparateShinkansenBypassPair(fromId, toId) {
    if (!FareRulesData) initDependencies();
    if (!fromId || !toId) return false;
    if (TOKAIDO_SHINKANSEN_SEPARATE_SET.has(fromId) && TOKAIDO_SHINKANSEN_SEPARATE_SET.has(toId)) {
      return true;
    }
    const pairKey = fromId < toId ? `${fromId}::${toId}` : `${toId}::${fromId}`;
    return SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS.has(pairKey);
  }

  /**
   * 新幹線バイパス区間の解説文・タグ・チケット注記を生成
   */
  function getShinkansenBypassDetails(fromId, toId, pairName, validDays, stations) {
    const isSeparate = isSeparateShinkansenBypassPair(fromId, toId);
    const fromName = (stations && stations[fromId] && stations[fromId].name) || fromId;
    const toName = (stations && stations[toId] && stations[toId].name) || toId;
    const pName = pairName || `${fromName}〜${toName}`;

    if (isSeparate) {
      return {
        isSeparate: true,
        tag: `新幹線経由で近郊区間解除（${pName}・要特急券）`,
        description: `${pName} 新幹線経由（要特急券）`,
        summaryNote: `${pName} 新幹線経由（要特急券）`
      };
    } else {
      return {
        isSeparate: false,
        tag: `新幹線経由で近郊区間解除（${pName}・在来線乗車可）`,
        description: `${pName} 新幹線経由（在来線乗車可）`,
        summaryNote: `${pName} 新幹線経由（在来線乗車可）`
      };
    }
  }

  /**
   * 運賃種別に応じた適用金額の取得
   */
  function getTicketPrice(fareRules, fareType = 'adult') {
    if (!fareRules || fareRules.isAvailable === false) return Infinity;
    if (fareType === 'child') {
      return (typeof fareRules.childFare === 'number') ? fareRules.childFare : Infinity;
    }
    if (fareType === 'student') {
      if (fareRules.isStudentEligible && typeof fareRules.studentFare === 'number') {
        return fareRules.studentFare;
      }
      return (typeof fareRules.adultFare === 'number') ? fareRules.adultFare : Infinity;
    }
    return (typeof fareRules.adultFare === 'number') ? fareRules.adultFare : Infinity;
  }

  function collectBranchNonStopoverSet(routeResult) {
    const nonStopoverSet = new Set();
    if (!routeResult) return nonStopoverSet;
    const fareRules = routeResult.fareRules;
    const branchExemptions = (fareRules && Array.isArray(fareRules.branchExemptions))
      ? fareRules.branchExemptions
      : (Array.isArray(routeResult.branchExemptions) ? routeResult.branchExemptions : []);
    branchExemptions.forEach(ex => {
      if (Array.isArray(ex.nonStopoverStationIds)) {
        ex.nonStopoverStationIds.forEach(id => nonStopoverSet.add(id));
      } else if (ex.turnaroundStationId) {
        nonStopoverSet.add(ex.turnaroundStationId);
      }
    });
    return nonStopoverSet;
  }

  /**
   * ある乗車券で stopIds 全駅に途中下車できるかの厳密判定
   */
  function canStopoverAll(routeResult, stopIds, stations) {
    if (!routeResult || !routeResult.success || !routeResult.fareRules) return false;
    if (routeResult.fareRules.stopoverAllowed !== true) return false;
    if (!stopIds || stopIds.length === 0) return true;

    const fareRules = routeResult.fareRules;
    const deptZoneApplied = fareRules.deptZoneApplied;
    const destZoneApplied = fareRules.destZoneApplied;
    const deptZone = fareRules.deptZone;
    const destZone = fareRules.destZone;

    // 分岐駅通過・折り返し特例適用時、折り返し区間内の駅は途中下車不可
    const nonStopoverSet = collectBranchNonStopoverSet(routeResult);
    if (nonStopoverSet.size > 0) {
      for (const stId of stopIds) {
        if (stId === routeResult.deptId || stId === routeResult.destId) continue;
        if (nonStopoverSet.has(stId)) return false;
      }
    }

    if (!deptZoneApplied && !destZoneApplied) return true;

    for (const stId of stopIds) {
      if (stId === routeResult.deptId || stId === routeResult.destId) continue;
      const st = stations[stId];
      const stName = st ? st.name : stId;

      if (deptZoneApplied && deptZone && FareEngine && FareEngine.isStationInZone) {
        if (FareEngine.isStationInZone(stId, stName, deptZone, stations)) {
          return false;
        }
      }
      if (destZoneApplied && destZone && FareEngine && FareEngine.isStationInZone) {
        if (FareEngine.isStationInZone(stId, stName, destZone, stations)) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * 延長先買いにおける「途中訪問駅（再乗車あり）の途中下車可否」と「最終目的地（前途放棄）の下車可否」の分離判定
   * - 途中訪問駅 (midStops): 通常通り発側/着側ゾーン内・分岐折り返し区間内での途中下車を禁止
   * - 最終目的地 (dropId): 発側ゾーン内および分岐折り返し区間内は不可だが、着側特定都区市内ゾーン内は最終下車（前途放棄・回収）として適法許容
   */
  function canStopoverAndDrop(routeResult, midStops, dropId, stations) {
    if (!canStopoverAll(routeResult, midStops || [], stations)) return false;
    if (!dropId) return true;
    if (dropId === routeResult.destId) return true;

    const fareRules = routeResult.fareRules;
    if (dropId === routeResult.deptId) return false;

    const nonStopoverSet = collectBranchNonStopoverSet(routeResult);
    if (nonStopoverSet.has(dropId)) {
      return false;
    }

    if (fareRules.deptZoneApplied && fareRules.deptZone && FareEngine && FareEngine.isStationInZone) {
      const dropSt = stations && stations[dropId];
      const dropName = dropSt ? dropSt.name : dropId;
      if (FareEngine.isStationInZone(dropId, dropName, fareRules.deptZone, stations)) {
        return false;
      }
    }

    return true;
  }

  /**
   * チケット種別（通常 / 延長購入）に応じた途中下車ターゲットの充足判定
   */
  function canTicketSatisfyStopoverTargets(routeResult, ticket, fallbackTargets, stations) {
    const rawTargets = (ticket && Array.isArray(ticket.stopoverTargetIds))
      ? ticket.stopoverTargetIds
      : (Array.isArray(fallbackTargets) ? fallbackTargets : []);
    if (ticket && ticket.role === 'extension') {
      const dropId = ticket.extensionDropId || null;
      const midTargetIds = dropId ? rawTargets.filter(id => id !== dropId) : rawTargets;
      return canStopoverAndDrop(routeResult, midTargetIds, dropId, stations);
    }
    return canStopoverAll(routeResult, rawTargets, stations);
  }

  function resolveMasterData(options = {}) {
    initDependencies();
    let stations = options.stations || (typeof window !== 'undefined' ? (window.JR_STATIONS || window.STATIONS) : null);
    let lines = options.lines || (typeof window !== 'undefined' ? window.JR_LINES : null);
    let tracks = options.tracks || CachedTracks || (typeof window !== 'undefined' ? window.JR_TRACKS : null);

    if ((!stations || !lines) && typeof require !== 'undefined') {
      try {
        const bd = require('./data/build-data.js');
        if (!stations) stations = bd.JR_STATIONS;
        if (!lines) lines = bd.JR_LINES;
      } catch (e) {
        try {
          const bd = require('./jr-map/data/build-data.js');
          if (!stations) stations = bd.JR_STATIONS;
          if (!lines) lines = bd.JR_LINES;
        } catch (e2) {}
      }
    }
    if (!tracks && typeof require !== 'undefined') {
      try {
        tracks = require('./data/tracks.js');
        CachedTracks = tracks;
      } catch (e) {
        try {
          tracks = require('./jr-map/data/tracks.js');
          CachedTracks = tracks;
        } catch (e2) {}
      }
    }

    stations = stations || {};
    lines = lines || [];
    let graph = options.graph || null;
    if (!graph && RouteEngine) {
      if (RouteEngine.getGraph) graph = RouteEngine.getGraph(stations, lines);
      else if (RouteEngine.buildGraph) graph = RouteEngine.buildGraph(stations, lines);
    }

    return { stations, lines, tracks, graph };
  }

  /**
   * セグメント列から連続座標ポリライン群・sections[].coords を再構築（経路不変・再探索禁止）
   */
  function attachSliceGeometry(subRouteResult, stations, lines, tracks) {
    if (!subRouteResult || !Array.isArray(subRouteResult.fullSegments)) return subRouteResult;
    const segs = subRouteResult.fullSegments;
    const geometryLatlngs = [];
    const normalPolylines = [];
    const shinkansenPolylines = [];
    const duplicatePolylines = [];

    function pushChain(type, chain) {
      if (!chain || chain.length === 0) return;
      if (type === 'shinkansen') shinkansenPolylines.push(chain);
      else normalPolylines.push(chain);
    }

    let currentChain = [];
    let currentType = null;

    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      let coords = (Array.isArray(seg.coords) && seg.coords.length > 0) ? seg.coords : null;
      if (!coords && tracks && RouteEngine && RouteEngine.getSegmentCoords) {
        coords = RouteEngine.getSegmentCoords(tracks, stations, seg.lineId, seg.from, seg.to, lines);
      }
      if (!coords || coords.length === 0) {
        const st1 = stations[seg.from];
        const st2 = stations[seg.to];
        if (st1 && st2) {
          coords = [[st1.lat, st1.lng], [st2.lat, st2.lng]];
        } else {
          coords = [];
        }
      }
      seg.coords = coords;
      if (coords.length === 0) continue;

      if (geometryLatlngs.length > 0) {
        geometryLatlngs.push(...coords.slice(1));
      } else {
        geometryLatlngs.push(...coords);
      }

      const segType = seg.isShinkansen ? 'shinkansen' : 'normal';
      if (currentType === null) {
        currentType = segType;
        currentChain = [...coords];
      } else if (currentType === segType) {
        if (coords.length > 1) currentChain.push(...coords.slice(1));
        else currentChain.push(...coords);
      } else {
        pushChain(currentType, currentChain);
        currentType = segType;
        currentChain = [...coords];
      }
    }
    pushChain(currentType, currentChain);

    if (Array.isArray(subRouteResult.sections)) {
      let segCursor = 0;
      subRouteResult.sections.forEach(sec => {
        const secSegCount = Math.max(1, (sec.stations ? sec.stations.length - 1 : 1));
        const secCoords = [];
        for (let k = 0; k < secSegCount && segCursor + k < segs.length; k++) {
          const c = segs[segCursor + k].coords;
          if (c && c.length > 0) {
            if (secCoords.length > 0) secCoords.push(...c.slice(1));
            else secCoords.push(...c);
          }
        }
        segCursor += secSegCount;
        sec.coords = secCoords;
      });
    }

    subRouteResult.geometryLatlngs = geometryLatlngs;
    subRouteResult.normalPolylines = normalPolylines;
    subRouteResult.shinkansenPolylines = shinkansenPolylines;
    subRouteResult.duplicatePolylines = duplicatePolylines;
    return subRouteResult;
  }

  function populateSliceMarsString(subRouteResult, subLineRuns, fareRules, subDeptName, subDestName, stations, subSegments, options) {
    if (!subRouteResult) return;
    let marsString = '';
    let marsNamesList = [];
    let viaRes = null;
    if (RouteEngine && RouteEngine.buildMarsTicketViaString) {
      try {
        viaRes = RouteEngine.buildMarsTicketViaString(subLineRuns, fareRules, subDeptName, subDestName, stations, subSegments, {
          ...(options || {}),
          branchExemptions: (options && options.branchExemptions) || subRouteResult.branchExemptions || (fareRules && fareRules.branchExemptions),
          deptId: (options && options.deptId) || subRouteResult.deptId,
          destId: (options && options.destId) || subRouteResult.destId,
          graph: (options && options.graph) || subRouteResult.graph
        });
        if (viaRes && viaRes.marsFormatString) {
          marsString = viaRes.marsFormatString;
          marsNamesList = viaRes.marsNamesList || [];
        }
      } catch (e) {}
    }
    if (!marsString) {
      marsNamesList = subLineRuns.map(r => r.marsName || r.lineName).filter(Boolean);
      marsString = marsNamesList.join('・');
    }
    subRouteResult.marsString = marsString;
    subRouteResult.marsFormat = marsString;
    subRouteResult.marsNamesList = marsNamesList;

    if (fareRules && viaRes) {
      const count = viaRes.marsRouteCount || (Array.isArray(marsNamesList) && marsNamesList.length > 0 ? marsNamesList.length : 1);
      fareRules.marsRouteCount = count;
      fareRules.isMarsIssuable = viaRes.isMarsIssuable !== undefined ? viaRes.isMarsIssuable : (count <= 16);
      fareRules.marsIssuableStatus = fareRules.isMarsIssuable
        ? `マルス発券可能（経由線数: ${count} / 16経路以内）`
        : `マルス発券不可・出札補充券対応（経由線数: ${count} / 16経路超過）`;
      fareRules.marsConnectionCodeCount = viaRes.marsConnectionCodeCount !== undefined ? viaRes.marsConnectionCodeCount : 0;
      fareRules.marsTicketSize = viaRes.marsTicketSize || (!fareRules.isMarsIssuable ? 'supplementary' : (fareRules.marsConnectionCodeCount >= 11 ? '120mm' : '85mm'));
      fareRules.marsViaBytes = viaRes.marsViaBytes !== undefined ? viaRes.marsViaBytes : 0;
      fareRules.marsPrintedBytes = viaRes.marsPrintedBytes !== undefined ? viaRes.marsPrintedBytes : fareRules.marsViaBytes;
      fareRules.marsPrintOverflow = !!viaRes.marsPrintOverflow;
      fareRules.marsPrintedString = viaRes.marsPrintedString || marsString;
      fareRules.marsPrintedTokens = Array.isArray(viaRes.marsPrintedTokens) ? viaRes.marsPrintedTokens : [];
      fareRules.marsOverflowTokens = Array.isArray(viaRes.marsOverflowTokens) ? viaRes.marsOverflowTokens : [];
      fareRules.marsUsedShortNames = !!viaRes.marsUsedShortNames;
      fareRules.marsNamesList = marsNamesList;
    } else if (fareRules && Array.isArray(marsNamesList) && marsNamesList.length > 0) {
      const postOmissionCount = marsNamesList.length;
      fareRules.marsRouteCount = postOmissionCount;
      fareRules.isMarsIssuable = (postOmissionCount <= 16);
      fareRules.marsIssuableStatus = fareRules.isMarsIssuable
        ? `マルス発券可能（経由線数: ${postOmissionCount} / 16経路以内）`
        : `マルス発券不可・出札補充券対応（経由線数: ${postOmissionCount} / 16経路超過）`;
      fareRules.marsNamesList = marsNamesList;
    }
  }

  /**
   * メモ化付き厳密サブ区間評価ヘルパー
   * 親 routeResult の fullSegments[i .. j-1] をそのまま切り出し、厳密運賃・マルス経由・ジオメトリを構築する
   */
  function buildExactSubTicket(routeResult, i, j, options = {}) {
    if (!routeResult || !Array.isArray(routeResult.fullSegments)) return null;
    const segs = routeResult.fullSegments;
    if (i < 0 || j > segs.length || i >= j) return null;

    const fareType = options.fareType || 'adult';
    const buildGeometry = !!options.buildGeometry;
    const skipMarsString = !!options.skipMarsString;
    const cache = options.cache || null;
    const cacheKey = `${i}:${j}:${fareType}`;

    if (cache && cache.has(cacheKey)) {
      const cached = cache.get(cacheKey);
      if (cached && cached.routeResult) {
        if (!skipMarsString && !cached.routeResult.marsString) {
          const md = options._masterData || resolveMasterData(options);
          const rr = cached.routeResult;
          populateSliceMarsString(rr, rr.lineRuns || [], rr.fareRules, rr.deptName, rr.destName, md.stations, rr.fullSegments || [], options);
        }
        if (buildGeometry && (!cached.routeResult.geometryLatlngs || cached.routeResult.geometryLatlngs.length === 0)) {
          const md = options._masterData || resolveMasterData(options);
          attachSliceGeometry(cached.routeResult, md.stations, md.lines, md.tracks);
        }
      }
      return cached;
    }

    const md = options._masterData || resolveMasterData(options);
    const { stations, lines, tracks, graph } = md;

    const subSegments = segs.slice(i, j).map(seg => ({
      ...seg,
      isDuplicate: false,
      coords: Array.isArray(seg.coords) ? seg.coords.slice() : []
    }));

    const subAllStationIds = [subSegments[0].from, ...subSegments.map(s => s.to)];
    const subDeptId = subAllStationIds[0];
    const subDestId = subAllStationIds[subAllStationIds.length - 1];
    const subDeptName = (stations[subDeptId] && stations[subDeptId].name) || subDeptId;
    const subDestName = (stations[subDestId] && stations[subDestId].name) || subDestId;

    const subLineRuns = [];
    let subTotalTenths = 0;
    let subHasShinkansen = false;
    let subHasEstimated = false;
    const unregisteredSet = new Set();

    // 親ルートに適用された分岐駅通過・折り返し特例のうち、このスライス [i..j] に完全に含まれるものを引き継ぐ
    const parentBranchExemptions = Array.isArray(routeResult.branchExemptions) ? routeResult.branchExemptions : [];
    const subBranchExemptions = [];
    let subBranchShortenTenths = 0;
    if (parentBranchExemptions.length > 0) {
      for (const ex of parentBranchExemptions) {
        if (typeof ex.startSegIdx === 'number' && typeof ex.endSegIdx === 'number' &&
            ex.startSegIdx >= i && ex.endSegIdx <= j - 1) {
          const forbiddenSet = new Set(ex.forbiddenEndpointIds || []);
          if (!forbiddenSet.has(subDeptId) && !forbiddenSet.has(subDestId)) {
            subBranchExemptions.push({
              ...ex,
              startSegIdx: ex.startSegIdx - i,
              endSegIdx: ex.endSegIdx - i
            });
            subBranchShortenTenths += Math.round((ex.shortenKm || 0) * 10);
          }
        }
      }
    }

    for (const seg of subSegments) {
      const segTenths = Math.round((seg.dist || 0) * 10);
      subTotalTenths += segTenths;
      const isSegRuleShink = isRuleShinkansenSeg(seg);
      if (isSegRuleShink) {
        subHasShinkansen = true;
      }
      if (seg.isEstimated) {
        subHasEstimated = true;
        if (seg.lineName) unregisteredSet.add(seg.lineName);
      }
      if (subLineRuns.length === 0 || subLineRuns[subLineRuns.length - 1].lineId !== seg.lineId) {
        subLineRuns.push({
          lineId: seg.lineId,
          lineName: seg.lineName,
          marsName: seg.marsName,
          color: seg.color,
          isShinkansen: !!seg.isShinkansen,
          from: seg.from,
          to: seg.to,
          stationIds: [seg.from, seg.to],
          segments: [seg],
          distTenths: segTenths,
          dist: segTenths / 10,
          hasDuplicate: false,
          isEstimated: !!seg.isEstimated
        });
      } else {
        const last = subLineRuns[subLineRuns.length - 1];
        last.to = seg.to;
        last.stationIds.push(seg.to);
        last.segments.push(seg);
        last.distTenths += segTenths;
        last.dist = last.distTenths / 10;
        if (seg.isEstimated) last.isEstimated = true;
      }
    }

    const subRawKm = subTotalTenths / 10;
    const subBranchShortenKm = subBranchShortenTenths / 10;
    const subTotalKm = Math.max(0, Math.round((subRawKm - subBranchShortenKm) * 10) / 10);
    const subSections = subLineRuns.map(r => ({
      lineId: r.lineId,
      lineName: r.lineName,
      marsName: r.marsName,
      lineColor: r.color,
      isShinkansen: r.isShinkansen,
      from: r.from,
      to: r.to,
      deptName: (stations[r.from] && stations[r.from].name) || r.from,
      destName: (stations[r.to] && stations[r.to].name) || r.to,
      km: Math.round(r.dist * 10) / 10,
      stationCount: r.stationIds.length,
      stations: r.stationIds,
      coords: [],
      isDuplicate: false,
      isEstimated: !!r.isEstimated
    }));

    // 近郊区間完結の可能性がある場合のみ directShortestKm / directShortestSegments を厳密算出
    let directShortestKm = subTotalKm;
    let directShortestSegments = null;
    if (subDeptId === subDestId) {
      directShortestKm = 0.0;
      directShortestSegments = [];
    } else if (graph && RouteEngine && RouteEngine.findLeg) {
      const hasDetourHint = subLineRuns.length >= 2 || (Array.isArray(routeResult.viaIds) && routeResult.viaIds.length > 0);
      const mayIncludeOsakaShink = subSections.some(s => s.lineId === 'shinkansen-tokaido' || s.lineId === 'shinkansen-sanyo');
      if (hasDetourHint && (!subHasShinkansen || mayIncludeOsakaShink)) {
        const subInfo = (FareEngine && FareEngine.evaluateSuburbanArea)
          ? FareEngine.evaluateSuburbanArea(subSections, subAllStationIds, stations, lines, subSegments)
          : null;
        if (!subInfo || subInfo.isSuburbanOnly) {
          try {
            const directCache = options.directShortestCache || null;
            const dKey = `${subDeptId}::${subDestId}`;
            if (directCache && directCache.has(dKey)) {
              const cachedDirect = directCache.get(dKey);
              directShortestKm = (cachedDirect && typeof cachedDirect === 'object') ? cachedDirect.km : cachedDirect;
              directShortestSegments = (cachedDirect && typeof cachedDirect === 'object') ? cachedDirect.segments : null;
            } else {
              const directLeg = RouteEngine.findLeg(graph, subDeptId, subDestId, {
                allowShinkansen: false,
                useShinkansen: false
              });
              if (directLeg && directLeg.length > 0) {
                const directTenths = directLeg.reduce((sum, s) => sum + Math.round((s.dist || 0) * 10), 0);
                directShortestKm = directTenths / 10;
                directShortestSegments = directLeg;
              }
              if (directCache) directCache.set(dKey, { km: directShortestKm, segments: directShortestSegments });
            }
          } catch (e) {}
        }
      }
    }

    const subRouteResult = {
      success: true,
      deptId: subDeptId,
      destId: subDestId,
      deptName: subDeptName,
      destName: subDestName,
      viaIds: [],
      marsString: '',
      totalKm: subTotalKm,
      directShortestKm: directShortestKm,
      directShortestSegments: directShortestSegments,
      actualKm: subRawKm,
      hasEstimatedDistance: subHasEstimated,
      unregisteredLines: Array.from(unregisteredSet),
      isOneWayTrip: true,
      isLoopRoute: (subDeptId === subDestId),
      article70Applied: false,
      article70ShortenKm: 0,
      hasBranchShortening: subBranchExemptions.length > 0,
      branchShortenKm: subBranchShortenKm,
      branchExemptions: subBranchExemptions,
      fareRules: null,
      parallelRuleBadges: [],
      sections: subSections,
      fullSegments: subSegments,
      geometryLatlngs: [],
      normalPolylines: [],
      shinkansenPolylines: [],
      duplicatePolylines: [],
      passedLineIds: Array.from(new Set(subSegments.map(s => s.lineId))),
      isOneWay: true,
      stops: [subDeptId, subDestId],
      marsFormat: '',
      marsNamesList: [],
      totalDist: subTotalKm,
      lineRuns: subLineRuns,
      allStationIds: subAllStationIds,
      duplicateStationIds: [],
      graph: graph
    };

    const fareRules = (FareEngine && FareEngine.evaluateRouteFareAndRules)
      ? FareEngine.evaluateRouteFareAndRules(subRouteResult, stations, lines, options)
      : null;
    subRouteResult.fareRules = fareRules;

    if (!skipMarsString) {
      populateSliceMarsString(subRouteResult, subLineRuns, fareRules, subDeptName, subDestName, stations, subSegments, options);
    }

    if (buildGeometry) {
      attachSliceGeometry(subRouteResult, stations, lines, tracks);
    }

    const exactFare = fareRules ? getTicketPrice(fareRules, fareType) : Infinity;
    const validDays = (fareRules && fareRules.validityDays) ? fareRules.validityDays : 1;
    const stopoverAllowed = !!(fareRules && fareRules.stopoverAllowed);

    const ticketObj = {
      role: 'split',
      isSplitSlice: true,
      sliceStart: i,
      sliceEnd: j,
      label: `乗車券（${subDeptName} → ${subDestName}）`,
      typeName: '普通乗車券',
      quantity: 1,
      unitFare: exactFare,
      subtotalFare: exactFare,
      fare: exactFare,
      deptId: subDeptId,
      destId: subDestId,
      deptName: subDeptName,
      destName: subDestName,
      totalKm: subTotalKm,
      validDays: validDays,
      stopoverAllowed: stopoverAllowed,
      stopoverStations: [],
      stopoverTargetIds: [],
      extensionDropStation: null,
      description: '',
      routeResult: subRouteResult
    };

    if (cache) {
      cache.set(cacheKey, ticketObj);
    }
    return ticketObj;
  }

  /**
   * 途中下車し放題区間（stopoverRanges）をルート上の駅インデックスへ解決・正規化
   */
  function resolveStopoverRanges(routeResult, stopoverRanges, stations) {
    if (!Array.isArray(stopoverRanges) || stopoverRanges.length === 0) {
      return { active: false, valid: true, ranges: [] };
    }
    const segs = (routeResult && Array.isArray(routeResult.fullSegments)) ? routeResult.fullSegments : [];
    const N = segs.length;
    if (N === 0) {
      return {
        active: true,
        valid: false,
        ranges: [],
        errorReason: {
          code: 'INVALID_STOPOVER_RANGE',
          message: '途中下車し放題区間を適用できる経路がありません。',
          canBypassWithShinkansen: false,
          shinkansenBypassSuggestions: []
        }
      };
    }

    const nodeIds = [segs[0].from, ...segs.map(s => s.to)];
    const resolved = [];

    for (const raw of stopoverRanges) {
      if (!raw) continue;
      let startIdx = -1;
      let endIdx = -1;

      if (Number.isInteger(raw.startIdx) && Number.isInteger(raw.endIdx)) {
        startIdx = raw.startIdx;
        endIdx = raw.endIdx;
      } else if (raw.fromId && raw.toId) {
        startIdx = nodeIds.indexOf(raw.fromId);
        if (startIdx >= 0 && startIdx < N) {
          for (let idx = startIdx + 1; idx <= N; idx++) {
            if (nodeIds[idx] === raw.toId) {
              endIdx = idx;
              break;
            }
          }
        }
      }

      if (startIdx < 0 || endIdx > N || startIdx >= endIdx) {
        const fromLabel = raw.fromId && stations && stations[raw.fromId] ? stations[raw.fromId].name : (raw.fromId || String(raw.startIdx));
        const toLabel = raw.toId && stations && stations[raw.toId] ? stations[raw.toId].name : (raw.toId || String(raw.endIdx));
        return {
          active: true,
          valid: false,
          ranges: [],
          errorReason: {
            code: 'INVALID_STOPOVER_RANGE',
            message: `指定された途中下車し放題区間（${fromLabel}〜${toLabel}）を経路上で特定できませんでした。`,
            canBypassWithShinkansen: false,
            shinkansenBypassSuggestions: []
          }
        };
      }

      const fromId = nodeIds[startIdx];
      const toId = nodeIds[endIdx];
      const fromName = (stations && stations[fromId] && stations[fromId].name) || fromId;
      const toName = (stations && stations[toId] && stations[toId].name) || toId;
      resolved.push({ startIdx, endIdx, fromId, toId, fromName, toName });
    }

    if (resolved.length === 0) {
      return { active: false, valid: true, ranges: [] };
    }

    return { active: true, valid: true, ranges: resolved };
  }

  /**
   * 5大都市近郊区間の O(1) 完結判定用累積和テーブル構築
   */
  function buildSuburbanAreaContext(segs, nodeIds, stations, lines) {
    if (!FareEngine || !FareEngine.SUBURBAN_DEFINITION || !FareEngine.buildSuburbanStationSets) {
      return { isSuburbanOnlyFast: () => false };
    }
    const N = segs.length;
    const stationSets = FareEngine.buildSuburbanStationSets(lines, stations);
    if (!stationSets) {
      return { isSuburbanOnlyFast: () => false };
    }

    const areaPrefixList = [];
    for (const [areaKey, def] of Object.entries(FareEngine.SUBURBAN_DEFINITION)) {
      const areaSet = stationSets[areaKey];
      if (!areaSet) continue;

      const cumSt = new Int32Array(N + 2);
      for (let idx = 0; idx <= N; idx++) {
        cumSt[idx + 1] = cumSt[idx] + (areaSet.has(nodeIds[idx]) ? 1 : 0);
      }

      const cumEd = new Int32Array(N + 1);
      for (let s = 0; s < N; s++) {
        const seg = segs[s];
        let ok = false;
        if (seg && seg.lineId) {
          const isRuleShink = isRuleShinkansenSeg(seg);
          if (isRuleShink) {
            if (areaKey === 'osaka' && FareEngine.evaluateSuburbanArea) {
              ok = !!FareEngine.evaluateSuburbanArea([seg], [seg.from, seg.to], stations, lines, [seg]).isSuburbanOnly;
            }
          } else if (seg.lineId !== 'shinkansen-yamagata') {
            const effLineId = (seg.lineId === 'shinkansen-akita') ? 'tazawako-line' : seg.lineId;
            ok = !!(def.fullLines.has(effLineId) || def.boundedLines[effLineId]);
          }
        }
        cumEd[s + 1] = cumEd[s] + (ok ? 1 : 0);
      }

      areaPrefixList.push({ areaKey, cumSt, cumEd });
    }

    return {
      isSuburbanOnlyFast(i, j) {
        const nodeCount = j - i + 1;
        const edgeCount = j - i;
        for (let a = 0; a < areaPrefixList.length; a++) {
          const entry = areaPrefixList[a];
          if ((entry.cumSt[j + 1] - entry.cumSt[i]) === nodeCount &&
              (entry.cumEd[j] - entry.cumEd[i]) === edgeCount) {
            return true;
          }
        }
        return false;
      }
    };
  }

  function buildStopoverConstraintState(routeResult, options, md, nodeIds, segs, zoneMembershipByNode, cumTotal) {
    const { stations, lines } = md;
    const N = segs.length;
    const resolution = resolveStopoverRanges(routeResult, options.stopoverRanges, stations);
    if (!resolution.active) {
      return { active: false, valid: true, ranges: [] };
    }
    if (!resolution.valid) {
      return {
        active: true,
        valid: false,
        ranges: [],
        errorReason: resolution.errorReason
      };
    }

    const allowSplitInsideRange = !!options.allowSplitInsideStopoverRange;
    const inStopoverRange = new Uint8Array(N + 1);
    const forbiddenSplitNode = new Uint8Array(N + 1);

    for (const r of resolution.ranges) {
      for (let k = r.startIdx; k <= r.endIdx; k++) {
        inStopoverRange[k] = 1;
      }
      if (!allowSplitInsideRange) {
        for (let k = r.startIdx + 1; k < r.endIdx; k++) {
          forbiddenSplitNode[k] = 1;
        }
      }
    }

    const cumStopoverTarget = new Int32Array(N + 1);
    for (let k = 0; k < N; k++) {
      cumStopoverTarget[k + 1] = cumStopoverTarget[k] + inStopoverRange[k];
    }

    const suburbanCtx = buildSuburbanAreaContext(segs, nodeIds, stations, lines);

    // 親ルートの branchExemptions における途中下車不可駅インデックスを事前解決
    const parentBranchEx = Array.isArray(routeResult.branchExemptions) ? routeResult.branchExemptions : [];

    function hasStopoverTarget(i, j) {
      return (j - i >= 2) && ((cumStopoverTarget[j] - cumStopoverTarget[i + 1]) > 0);
    }

    function getTargetIndicesInInterval(i, j) {
      const out = [];
      for (let k = i + 1; k < j; k++) {
        if (inStopoverRange[k]) out.push(k);
      }
      return out;
    }

    function getTargetIdsInInterval(i, j) {
      const out = [];
      for (let k = i + 1; k < j; k++) {
        if (inStopoverRange[k]) out.push(nodeIds[k]);
      }
      return out;
    }

    function hasStaticBranchConflict(i, j) {
      if (parentBranchEx.length > 0) {
        const subDeptId = nodeIds[i];
        const subDestId = nodeIds[j];
        for (const ex of parentBranchEx) {
          if (typeof ex.startSegIdx === 'number' && typeof ex.endSegIdx === 'number' &&
              ex.startSegIdx >= i && ex.endSegIdx <= j - 1) {
            const forbiddenIds = ex.forbiddenEndpointIds || [];
            if (!forbiddenIds.includes(subDeptId) && !forbiddenIds.includes(subDestId)) {
              const nonSet = new Set(Array.isArray(ex.nonStopoverStationIds) ? ex.nonStopoverStationIds : (ex.turnaroundStationId ? [ex.turnaroundStationId] : []));
              for (let k = i + 1; k < j; k++) {
                if (inStopoverRange[k] && nonSet.has(nodeIds[k])) return true;
              }
            }
          }
        }
      }
      return false;
    }

    function hasPotentialZoneOverlap(i, j) {
      const zDept = zoneMembershipByNode[i];
      const zDest = zoneMembershipByNode[j];
      if ((!zDept || zDept.size === 0) && (!zDest || zDest.size === 0)) return false;
      for (let k = i + 1; k < j; k++) {
        if (!inStopoverRange[k]) continue;
        const zK = zoneMembershipByNode[k];
        if (!zK || zK.size === 0) continue;
        for (const zId of zK) {
          if ((zDept && zDept.has(zId)) || (zDest && zDest.has(zId))) {
            return true;
          }
        }
      }
      return false;
    }

    function getApproxKmAfterBranch(i, j) {
      let km = (cumTotal[j] - cumTotal[i]) / 10;
      if (parentBranchEx.length > 0) {
        const subDeptId = nodeIds[i];
        const subDestId = nodeIds[j];
        for (const ex of parentBranchEx) {
          if (typeof ex.startSegIdx === 'number' && typeof ex.endSegIdx === 'number' &&
              ex.startSegIdx >= i && ex.endSegIdx <= j - 1) {
            const forbiddenIds = ex.forbiddenEndpointIds || [];
            if (!forbiddenIds.includes(subDeptId) && !forbiddenIds.includes(subDestId)) {
              km = Math.max(0, km - (ex.shortenKm || 0));
            }
          }
        }
      }
      return km;
    }

    return {
      active: true,
      valid: true,
      allowSplitInsideRange,
      ranges: resolution.ranges,
      inStopoverRange,
      forbiddenSplitNode,
      isSuburbanOnlyFast: suburbanCtx.isSuburbanOnlyFast,
      hasStopoverTarget,
      getTargetIndicesInInterval,
      getTargetIdsInInterval,
      hasStaticBranchConflict,
      hasPotentialZoneOverlap,
      getApproxKmAfterBranch
    };
  }

  function isTicketValidForStopover(ticketOrRouteResult, i, j, constraintState, nodeIds, stations) {
    if (!constraintState || !constraintState.active) return true;
    const rr = (ticketOrRouteResult && ticketOrRouteResult.routeResult) ? ticketOrRouteResult.routeResult : ticketOrRouteResult;
    if (!rr || !rr.success || !rr.fareRules || rr.fareRules.isAvailable === false) return false;
    if (!constraintState.hasStopoverTarget(i, j)) return true;
    if (rr.fareRules.stopoverAllowed !== true) return false;
    const targetIds = constraintState.getTargetIdsInInterval(i, j);
    return canStopoverAll(rr, targetIds, stations);
  }

  function annotateTicketStopoverCoverage(ticket, i, j, constraintState, nodeIds, stations) {
    if (!ticket) return ticket;
    if (!constraintState || !constraintState.active) {
      return {
        ...ticket,
        coversStopoverRange: false,
        coveredStopoverRanges: [],
        stopoverStations: [],
        stopoverTargetIds: []
      };
    }

    const coveredRanges = [];
    for (const r of constraintState.ranges) {
      const covered = constraintState.allowSplitInsideRange
        ? (i < r.endIdx && j > r.startIdx)
        : (i <= r.startIdx && r.endIdx <= j);
      if (covered) {
        coveredRanges.push({
          startIdx: r.startIdx,
          endIdx: r.endIdx,
          fromId: r.fromId,
          toId: r.toId,
          fromName: r.fromName,
          toName: r.toName
        });
      }
    }

    const targetIds = constraintState.getTargetIdsInInterval(i, j);
    const targetNames = targetIds.map(id => (stations && stations[id] && stations[id].name) || id);
    const coversStopoverRange = coveredRanges.length > 0 && (targetIds.length > 0 || coveredRanges.some(r => i <= r.startIdx && r.endIdx <= j));

    return {
      ...ticket,
      coversStopoverRange,
      coveredStopoverRanges: coveredRanges,
      stopoverTargetIds: targetIds,
      stopoverStations: targetNames
    };
  }

  function suggestShinkansenBypassesForStopover(routeResult, constraintState, options, md) {
    if (!RouteEngine || !RouteEngine.searchMarsRoute) return [];
    const { stations, lines, graph } = md;
    const segs = routeResult.fullSegments || [];
    const N = segs.length;
    const nodeIds = [segs[0].from, ...segs.map(s => s.to)];
    const deptId = routeResult.deptId;
    const destId = routeResult.destId;

    // 経由駅 + 指定途中下車し放題区間の端点を通過順に維持
    const keyIdxSet = new Set();
    const viaSet = new Set(Array.isArray(routeResult.viaIds) ? routeResult.viaIds : []);
    for (let idx = 1; idx < N; idx++) {
      if (viaSet.has(nodeIds[idx])) keyIdxSet.add(idx);
    }
    for (const r of constraintState.ranges) {
      if (r.startIdx > 0 && r.startIdx < N) keyIdxSet.add(r.startIdx);
      if (r.endIdx > 0 && r.endIdx < N) keyIdxSet.add(r.endIdx);
    }
    const midStops = [];
    const seenMid = new Set();
    Array.from(keyIdxSet).sort((a, b) => a - b).forEach(idx => {
      const id = nodeIds[idx];
      if (id !== deptId && id !== destId && !seenMid.has(id)) {
        seenMid.add(id);
        midStops.push(id);
      }
    });

    const searchCache = new Map();
    const cachedSearchFn = (dId, mids, aId, opts = {}) => {
      const key = `${dId}|${(mids || []).join(',')}|${aId}|${JSON.stringify(opts.shinkansenSegments || [])}|${opts.searchMode || ''}`;
      if (searchCache.has(key)) return searchCache.get(key);
      const r = RouteEngine.searchMarsRoute(dId, mids, aId, {
        ...opts,
        stations,
        lines,
        graph,
        tracks: {},
        skipGeometry: true
      });
      searchCache.set(key, r);
      return r;
    };

    const bypasses = findSuburbanBypassesWithShinkansen(deptId, midStops, destId, routeResult, stations, cachedSearchFn, {
      fareType: options.fareType || 'adult'
    });
    if (!bypasses || bypasses.length === 0) return [];

    const suggestions = [];
    for (const bp of bypasses) {
      const bpRoute = bp.routeResult;
      if (!bpRoute || !bpRoute.success) continue;
      const bpSplit = findOptimalSplitTickets(bpRoute, {
        fareType: options.fareType || 'adult',
        stopoverRanges: options.stopoverRanges,
        allowSplitInsideStopoverRange: options.allowSplitInsideStopoverRange,
        allowOverlapAcrossSplits: !!options.allowOverlapAcrossSplits,
        suggestShinkansenBypass: false,
        skipGeometry: true,
        _masterData: md
      });
      if (!bpSplit || !bpSplit.hasValidSolution) continue;
      suggestions.push({
        pair: bp.pair,
        viaIds: bpRoute.viaIds || midStops,
        shinkansenSegments: bpRoute.shinkansenSegments || [],
        throughFare: bp.fare,
        effectiveThroughFare: bp.effectiveFare,
        cheapestValidFare: bpSplit.cheapestSplitFare,
        isSeparate: !!bp.isSeparate,
        totalKm: bpRoute.totalKm,
        marsString: bpRoute.marsString || ''
      });
    }
    return suggestions;
  }

  function diagnoseStopoverInfeasibility(routeResult, constraintState, options, md) {
    const fr = routeResult && routeResult.fareRules;
    const totalKm = (routeResult && typeof routeResult.totalKm === 'number') ? routeResult.totalKm : 0;
    const basisKm = (fr && typeof fr.effectiveBasisKm === 'number') ? fr.effectiveBasisKm : totalKm;

    if (totalKm <= 100.0) {
      return {
        code: 'DISTANCE_UNDER_100KM',
        message: `経路全体の営業キロが100km以下（${totalKm.toFixed(1)}km）のため、前後の区間をまとめても途中下車可能な乗車券（100km超）を構成できません。`,
        totalKm,
        canBypassWithShinkansen: false,
        shinkansenBypassSuggestions: []
      };
    }

    if (fr && fr.isSuburbanOnly === true) {
      const suburbanAreaName = fr.suburbanAreaName || '大都市近郊区間';
      const suggestions = (options.suggestShinkansenBypass !== false)
        ? suggestShinkansenBypassesForStopover(routeResult, constraintState, options, md)
        : [];
      const top = suggestions[0];
      const message = top
        ? `${suburbanAreaName}内完結のため、100kmを超えても下車前途無効となります。新幹線1区間（例：${top.pair.name}）を組み込むと近郊区間特例が解除され、途中下車し放題にできます。`
        : `${suburbanAreaName}内完結のため、100kmを超えても下車前途無効となります。一部区間に新幹線を含めると近郊区間特例が解除され、途中下車可能になります。`;
      return {
        code: 'SUBURBAN_ONLY',
        suburbanAreaName,
        message,
        canBypassWithShinkansen: suggestions.length > 0,
        shinkansenBypassSuggestions: suggestions
      };
    }

    if (basisKm <= 100.0) {
      return {
        code: 'DISTANCE_UNDER_100KM',
        message: `運賃計算上の営業キロが100km以下（${basisKm.toFixed(1)}km）のため、途中下車可能な乗車券（100km超）を構成できません。`,
        totalKm,
        canBypassWithShinkansen: false,
        shinkansenBypassSuggestions: []
      };
    }

    return {
      code: 'ZONE_OR_EXEMPTION_CONFLICT',
      message: '指定区間内の駅が特定都区市内・山手線内または区間外乗車特例（折り返し・分岐駅通過等）の途中下車不可駅に該当するため、条件を満たす乗車券を構成できません。',
      canBypassWithShinkansen: false,
      shinkansenBypassSuggestions: []
    };
  }

  /**
   * 尺取り法 O(N) で各始点 i から「切符内に重複駅・重複辺を含まない最大終点 maxValidEnd[i]」を算出
   * ただし始点 i と終点 j のみが一致する単純環状ルート（途中駅・辺の重複なし、j - i >= 2）は許可する
   */
  function computeMaxValidEnd(segs, nodeIds, stations, lines) {
    const N = segs.length;
    const maxValidEnd = new Int32Array(N + 1);
    const edgeKeys = new Array(N);
    for (let s = 0; s < N; s++) {
      const seg = segs[s];
      const u = seg.from;
      const v = seg.to;
      const line = seg.lineId || '';
      edgeKeys[s] = u < v ? `${line}::${u}::${v}` : `${line}::${v}::${u}`;
    }

    const sameLineCorridors = (RouteEngine && typeof RouteEngine.getSameLineParallelCorridors === 'function')
      ? RouteEngine.getSameLineParallelCorridors(stations, lines).filter(c => !c.isParagraph2)
      : [];

    const segCorridorHits = new Array(N);
    const nodeConvMidHits = new Array(N + 1);
    const nodeShinkMidHits = new Array(N + 1);

    if (sameLineCorridors.length > 0) {
      for (let s = 0; s < N; s++) {
        const seg = segs[s];
        const n1 = (stations && stations[seg.from] && stations[seg.from].name) || seg.from;
        const n2 = (stations && stations[seg.to] && stations[seg.to].name) || seg.to;
        const hits = [];
        for (let cIdx = 0; cIdx < sameLineCorridors.length; cIdx++) {
          const c = sameLineCorridors[cIdx];
          const isMatchS = c.shinkansenLines ? c.shinkansenLines.has(seg.lineId) : (seg.lineId === c.shinkansenLine);
          if (isMatchS && c.shinkansenStations.has(n1) && c.shinkansenStations.has(n2)) {
            hits.push({ cIdx, side: 1 });
          } else if (c.conventionalLines.has(seg.lineId) && c.conventionalStations.has(n1) && c.conventionalStations.has(n2)) {
            hits.push({ cIdx, side: 2 });
          }
        }
        segCorridorHits[s] = hits;
      }
      for (let k = 0; k <= N; k++) {
        const stId = nodeIds[k];
        const cMids = [];
        const sMids = [];
        for (let cIdx = 0; cIdx < sameLineCorridors.length; cIdx++) {
          const c = sameLineCorridors[cIdx];
          if (c.conventionalIntermediateStationIds && c.conventionalIntermediateStationIds.has(stId)) cMids.push(cIdx);
          if (c.shinkansenIntermediateStationIds && c.shinkansenIntermediateStationIds.has(stId)) sMids.push(cIdx);
        }
        nodeConvMidHits[k] = cMids;
        nodeShinkMidHits[k] = sMids;
      }
    }

    for (let i = 0; i < N; i++) {
      const stSeen = new Set([nodeIds[i]]);
      const edgeSeen = new Set();
      const usedS = new Set();
      const usedC = new Set();
      const seenConvMid = new Set(nodeConvMidHits[i] || []);
      const seenShinkMid = new Set(nodeShinkMidHits[i] || []);

      let validEnd = i;
      for (let r = i; r < N; r++) {
        const nextNode = nodeIds[r + 1];
        const nextEdge = edgeKeys[r];
        if (edgeSeen.has(nextEdge)) break;

        let corridorConflict = false;
        const hits = segCorridorHits[r] || [];
        for (let h = 0; h < hits.length; h++) {
          const { cIdx, side } = hits[h];
          if (side === 1 && (usedC.has(cIdx) || seenConvMid.has(cIdx))) { corridorConflict = true; break; }
          if (side === 2 && (usedS.has(cIdx) || seenShinkMid.has(cIdx))) { corridorConflict = true; break; }
        }
        if (corridorConflict) break;

        const nextCMids = nodeConvMidHits[r + 1] || [];
        const nextSMids = nodeShinkMidHits[r + 1] || [];
        for (let h = 0; h < nextCMids.length; h++) {
          const cIdx = nextCMids[h];
          if (usedS.has(cIdx) || hits.some(x => x.cIdx === cIdx && x.side === 1)) { corridorConflict = true; break; }
        }
        if (corridorConflict) break;
        for (let h = 0; h < nextSMids.length; h++) {
          const cIdx = nextSMids[h];
          if (usedC.has(cIdx) || hits.some(x => x.cIdx === cIdx && x.side === 2)) { corridorConflict = true; break; }
        }
        if (corridorConflict) break;

        const isClosingLoop = (nextNode === nodeIds[i] && (r + 1 - i) >= 2);
        if (stSeen.has(nextNode) && !isClosingLoop) break;

        edgeSeen.add(nextEdge);
        stSeen.add(nextNode);
        for (let h = 0; h < hits.length; h++) {
          if (hits[h].side === 1) usedS.add(hits[h].cIdx);
          else usedC.add(hits[h].cIdx);
        }
        for (let h = 0; h < nextCMids.length; h++) seenConvMid.add(nextCMids[h]);
        for (let h = 0; h < nextSMids.length; h++) seenShinkMid.add(nextSMids[h]);

        validEnd = r + 1;
        if (isClosingLoop) break;
      }
      maxValidEnd[i] = validEnd;
    }
    maxValidEnd[N] = N;
    return maxValidEnd;
  }

  function areRoutesSegmentIdentical(r1, r2) {
    if (!r1 || !r2 || !Array.isArray(r1.fullSegments) || !Array.isArray(r2.fullSegments)) return false;
    const s1 = r1.fullSegments;
    const s2 = r2.fullSegments;
    if (s1.length !== s2.length) return false;
    for (let i = 0; i < s1.length; i++) {
      if (s1[i].from !== s2[i].from || s1[i].to !== s2[i].to || s1[i].lineId !== s2[i].lineId) {
        return false;
      }
    }
    return true;
  }

  function buildDualSplitRoutes(routeResult, options, md) {
    const { stations, lines, tracks } = md;
    const deptId = routeResult && routeResult.deptId;
    const destId = routeResult && routeResult.destId;
    const viaIds = (routeResult && Array.isArray(routeResult.viaIds)) ? routeResult.viaIds : [];
    const shSegs = (options.shinkansenSegments && options.shinkansenSegments.length > 0)
      ? options.shinkansenSegments
      : (routeResult && Array.isArray(routeResult.shinkansenSegments) ? routeResult.shinkansenSegments : []);
    const useShinkansen = (options.useShinkansen !== undefined)
      ? !!options.useShinkansen
      : !!(routeResult && routeResult.useShinkansen);
    const fareType = options.fareType || 'adult';

    let oneWayRoute = (routeResult && routeResult.success && routeResult.isOneWayTrip !== false) ? routeResult : null;
    if (!oneWayRoute && deptId && destId && RouteEngine && RouteEngine.searchMarsRoute) {
      try {
        const candOneWay = RouteEngine.searchMarsRoute(deptId, viaIds, destId, {
          searchMode: 'oneway',
          useShinkansen,
          shinkansenSegments: shSegs,
          forceShinkansenOnlyInSegments: shSegs.length > 0,
          fareType,
          skipGeometry: !!options.skipGeometry,
          stations,
          lines,
          tracks
        });
        if (candOneWay && candOneWay.success && candOneWay.isOneWayTrip !== false) {
          oneWayRoute = candOneWay;
        }
      } catch (e) {}
    }

    let legwiseRoute = (routeResult && routeResult.success && routeResult.isLegwiseShortestRoute) ? routeResult : null;
    if (!legwiseRoute && deptId && destId && RouteEngine && RouteEngine.buildLegwiseShortestRoute) {
      try {
        const candLegwise = RouteEngine.buildLegwiseShortestRoute(deptId, viaIds, destId, {
          useShinkansen,
          shinkansenSegments: shSegs,
          forceShinkansenOnlyInSegments: shSegs.length > 0,
          fareType,
          skipGeometry: !!options.skipGeometry,
          stations,
          lines,
          tracks
        });
        if (candLegwise && candLegwise.success) {
          legwiseRoute = candLegwise;
        }
      } catch (e) {}
    }

    if (oneWayRoute && legwiseRoute && areRoutesSegmentIdentical(oneWayRoute, legwiseRoute)) {
      legwiseRoute = null;
    }

    return { oneWayRoute, legwiseRoute };
  }

  /**
   * 分割探索共通コンテキスト（累積和・概算運賃テーブル・2次元区間DP・厳密評価メモ）構築
   */
  function prepareSplitSearchContext(routeResult, options = {}) {
    const fareType = options.fareType || 'adult';
    const maxSplitsOpt = (typeof options.maxSplits === 'number' && options.maxSplits >= 1) ? Math.floor(options.maxSplits) : 8;

    const md = resolveMasterData(options);
    const { stations, lines, graph } = md;
    const segs = routeResult.fullSegments;
    const N = segs.length;
    const maxSplits = Math.min(maxSplitsOpt, N);

    const nodeIds = [segs[0].from, ...segs.map(s => s.to)];

    // 1. 長さ N+1 の累積和配列を構築 (O(N)) - 0.1km 整数 (tenths) ベース
    const cumTotal = new Int32Array(N + 1);
    const cumTrunk = new Int32Array(N + 1);
    const cumLocal = new Int32Array(N + 1);
    const cumEast = new Int32Array(N + 1);
    const cumEastTrunk = new Int32Array(N + 1);
    const cumEastLocal = new Int32Array(N + 1);
    const cumCentral = new Int32Array(N + 1);
    const cumWest = new Int32Array(N + 1);
    const cumHokkaido = new Int32Array(N + 1);
    const cumHokkaidoTrunk = new Int32Array(N + 1);
    const cumHokkaidoLocal = new Int32Array(N + 1);
    const cumShikoku = new Int32Array(N + 1);
    const cumShikokuTrunk = new Int32Array(N + 1);
    const cumShikokuLocal = new Int32Array(N + 1);
    const cumKyushu = new Int32Array(N + 1);
    const cumKyushuTrunk = new Int32Array(N + 1);
    const cumKyushuLocal = new Int32Array(N + 1);
    const cumCentralBF = new Int32Array(N + 1);
    const cumWestDenshaConv = new Int32Array(N + 1);
    const cumWestArt80Shink = new Int32Array(N + 1);
    const cumAddonChitose = new Int32Array(N + 1);
    const cumAddonHinenoRinku = new Int32Array(N + 1);
    const cumAddonRinkuKanku = new Int32Array(N + 1);
    const cumAddonSeto = new Int32Array(N + 1);
    const cumAddonMiyazaki = new Int32Array(N + 1);
    const cumRuleShinkansen = new Int32Array(N + 1);
    const cumBrtHitahikosan = new Int32Array(N + 1);
    const cumJobanCount = new Int32Array(N + 1);
    const addonMap = getAddonSectionMap();
    const addonChitoseDef = addonMap['addon::chitose-airport'] || null;
    const addonHinenoRinkuDef = addonMap['addon::hineno-rinku'] || null;
    const addonHinenoKankuDef = addonMap['addon::hineno-kanku'] || null;
    const addonRinkuKankuDef = addonMap['addon::rinku-kanku'] || null;
    const addonSetoDef = addonMap['addon::kojima-utazu'] || null;
    const addonMiyazakiDef = addonMap['addon::tayoshi-miyazaki-airport'] || null;
    const shinkIwakuniTokuyamaSegs = [];
    const normNodeNames = new Array(N + 1);

    const BRT_SOEDA_YOAKE_NAMES = (FareRulesData && FareRulesData.BRT_SOEDA_YOAKE_STATION_NAMES) || new Set();

    const westDenshaSet = (FareRulesData && FareRulesData.WEST_DENSHA_TOKUTEI_STATIONS) ? FareRulesData.WEST_DENSHA_TOKUTEI_STATIONS : null;
    const normSpecFn = (FareRulesData && FareRulesData.normSpecName)
      ? FareRulesData.normSpecName
      : (s) => String(s || '').replace(/ヶ/g, 'ケ').replace(/三宮/g, '三ノ宮').replace(/ＪＲ/g, 'JR');
    for (let idx = 0; idx <= N; idx++) {
      const stId = nodeIds[idx];
      const stName = (stations[stId] && stations[stId].name) ? stations[stId].name : stId;
      normNodeNames[idx] = normSpecFn(stName);
    }

    const segCompanies = new Array(N);
    for (let s = 0; s < N; s++) {
      const seg = segs[s];
      const tenths = Math.round((seg.dist !== undefined ? seg.dist : (seg.km || 0)) * 10);
      const comp = (FareEngine && FareEngine.getLineCompany)
        ? FareEngine.getLineCompany(seg.lineId, seg.lineName, seg.from, seg.to, stations)
        : 'east';
      segCompanies[s] = comp;
      const isLocal = (FareRulesData && FareRulesData.isLocalLineSegment)
        ? FareRulesData.isLocalLineSegment(seg.lineId, seg.from, seg.to, stations)
        : false;
      const isSegRuleShink = isRuleShinkansenSeg(seg);
      const inWestConv = (FareRulesData && FareRulesData.isWestDenshaConvSegment)
        ? FareRulesData.isWestDenshaConvSegment(seg, stations)
        : false;
      const inWestArt80Shink = (FareRulesData && FareRulesData.isArticle80ShinkSegment)
        ? FareRulesData.isArticle80ShinkSegment(seg, stations)
        : false;
      const inCentralBF = (FareRulesData && FareRulesData.isCentralBarrierFreeSegment)
        ? FareRulesData.isCentralBarrierFreeSegment(seg, stations)
        : false;

      const sFrom = seg.from || seg.fromId;
      const sTo = seg.to || seg.toId;

      cumTotal[s + 1] = cumTotal[s] + tenths;
      cumTrunk[s + 1] = cumTrunk[s] + (isLocal ? 0 : tenths);
      cumLocal[s + 1] = cumLocal[s] + (isLocal ? tenths : 0);
      cumEast[s + 1] = cumEast[s] + (comp === 'east' ? tenths : 0);
      cumEastTrunk[s + 1] = cumEastTrunk[s] + ((comp === 'east' && !isLocal) ? tenths : 0);
      cumEastLocal[s + 1] = cumEastLocal[s] + ((comp === 'east' && isLocal) ? tenths : 0);
      cumCentral[s + 1] = cumCentral[s] + (comp === 'central' ? tenths : 0);
      cumWest[s + 1] = cumWest[s] + (comp === 'west' ? tenths : 0);
      cumHokkaido[s + 1] = cumHokkaido[s] + (comp === 'hokkaido' ? tenths : 0);
      cumHokkaidoTrunk[s + 1] = cumHokkaidoTrunk[s] + ((comp === 'hokkaido' && !isLocal) ? tenths : 0);
      cumHokkaidoLocal[s + 1] = cumHokkaidoLocal[s] + ((comp === 'hokkaido' && isLocal) ? tenths : 0);
      cumShikoku[s + 1] = cumShikoku[s] + (comp === 'shikoku' ? tenths : 0);
      cumShikokuTrunk[s + 1] = cumShikokuTrunk[s] + ((comp === 'shikoku' && !isLocal) ? tenths : 0);
      cumShikokuLocal[s + 1] = cumShikokuLocal[s] + ((comp === 'shikoku' && isLocal) ? tenths : 0);
      cumKyushu[s + 1] = cumKyushu[s] + (comp === 'kyushu' ? tenths : 0);
      cumKyushuTrunk[s + 1] = cumKyushuTrunk[s] + ((comp === 'kyushu' && !isLocal) ? tenths : 0);
      cumKyushuLocal[s + 1] = cumKyushuLocal[s] + ((comp === 'kyushu' && isLocal) ? tenths : 0);
      cumCentralBF[s + 1] = cumCentralBF[s] + (inCentralBF ? 1 : 0);
      cumWestDenshaConv[s + 1] = cumWestDenshaConv[s] + (inWestConv ? 1 : 0);
      cumWestArt80Shink[s + 1] = cumWestArt80Shink[s] + (inWestArt80Shink ? 1 : 0);
      cumAddonChitose[s + 1] = cumAddonChitose[s] + (isSegBetween(sFrom, sTo, addonChitoseDef) ? 1 : 0);
      cumAddonHinenoRinku[s + 1] = cumAddonHinenoRinku[s] + (isSegBetween(sFrom, sTo, addonHinenoRinkuDef) ? 1 : 0);
      cumAddonRinkuKanku[s + 1] = cumAddonRinkuKanku[s] + (isSegBetween(sFrom, sTo, addonRinkuKankuDef) ? 1 : 0);
      cumAddonSeto[s + 1] = cumAddonSeto[s] + (isSegBetween(sFrom, sTo, addonSetoDef) ? 1 : 0);
      cumAddonMiyazaki[s + 1] = cumAddonMiyazaki[s] + (isSegBetween(sFrom, sTo, addonMiyazakiDef) ? 1 : 0);
      cumRuleShinkansen[s + 1] = cumRuleShinkansen[s] + (isSegRuleShink ? 1 : 0);
      cumJobanCount[s + 1] = cumJobanCount[s] + (seg.lineId === 'joban' ? 1 : 0);
      const isBrtSeg = (seg.lineId === 'kyushu-hitahikosan' && BRT_SOEDA_YOAKE_NAMES.has(normNodeNames[s]) && BRT_SOEDA_YOAKE_NAMES.has(normNodeNames[s + 1]));
      cumBrtHitahikosan[s + 1] = cumBrtHitahikosan[s] + (isBrtSeg ? 1 : 0);
      if (seg.lineId === 'shinkansen-sanyo' &&
          ((normNodeNames[s] === '新岩国' && normNodeNames[s + 1] === '徳山') ||
           (normNodeNames[s] === '徳山' && normNodeNames[s + 1] === '新岩国'))) {
        shinkIwakuniTokuyamaSegs.push({ idx: s, actualKm: tenths / 10 });
      }
    }

    // 特定区間運賃インデックス (O(1) 判定用: FareRulesData 参照) & 重要候補分割ノード (keySplitIndices) 構築
    const specialEndpointSet = (FareRulesData && FareRulesData.SPECIAL_ENDPOINT_SET) || new Set();
    const specialByPairKey = (FareRulesData && FareRulesData.SPECIAL_SECTION_INDEX) || new Map();

    const art69Endpoints = new Set();
    if (FareRulesData && Array.isArray(FareRulesData.ARTICLE_69_CORRIDORS)) {
      FareRulesData.ARTICLE_69_CORRIDORS.forEach(c => {
        (c.endStationNames || []).forEach(n => art69Endpoints.add(String(n).replace(/ヶ/g, 'ケ')));
      });
    }
    const rule70Names = (FareRulesData && FareRulesData.RULE_70_STATION_NAMES) ? FareRulesData.RULE_70_STATION_NAMES : null;
    const allZonesList = (FareRulesData && FareRulesData.SPECIFIC_CITY_ZONES) ? Object.values(FareRulesData.SPECIFIC_CITY_ZONES) : [];
    const zoneMembershipByNode = new Array(N + 1);
    for (let idx = 0; idx <= N; idx++) {
      const zSet = new Set();
      const stId = nodeIds[idx];
      const stName = (stations[stId] && stations[stId].name) ? stations[stId].name : stId;
      for (const z of allZonesList) {
        if (FareEngine && FareEngine.isStationInZone && FareEngine.isStationInZone(stId, stName, z, stations)) {
          zSet.add(z.id);
        }
      }
      zoneMembershipByNode[idx] = zSet;
    }

    const keySplitIndexSet = new Set();
    for (let idx = 1; idx < N; idx++) {
      const stId = nodeIds[idx];
      const stName = (stations[stId] && stations[stId].name) ? stations[stId].name : stId;
      const nName = normNodeNames[idx];

      if (specialEndpointSet.has(nName)) keySplitIndexSet.add(idx);
      if (COMPANY_BORDER_STATION_NAMES.has(stName) || segCompanies[idx - 1] !== segCompanies[idx]) {
        keySplitIndexSet.add(idx);
      }
      if (art69Endpoints.has(nName)) keySplitIndexSet.add(idx);
      if (rule70Names) {
        const prevName = (stations[nodeIds[idx - 1]] && stations[nodeIds[idx - 1]].name) || nodeIds[idx - 1];
        const nextName = (stations[nodeIds[idx + 1]] && stations[nodeIds[idx + 1]].name) || nodeIds[idx + 1];
        if (rule70Names.has(stName) && (!rule70Names.has(prevName) || !rule70Names.has(nextName))) {
          keySplitIndexSet.add(idx);
        }
      }
      const curZ = zoneMembershipByNode[idx];
      const prevZ = zoneMembershipByNode[idx - 1];
      const nextZ = zoneMembershipByNode[idx + 1];
      for (const zId of curZ) {
        if (!prevZ.has(zId) || !nextZ.has(zId)) {
          keySplitIndexSet.add(idx);
          break;
        }
      }
    }
    const keySplitIndices = Array.from(keySplitIndexSet).sort((a, b) => a - b);

    // ノードの接続路線数・境界駅ボーナス (タイブレーク用)
    const nodeJunctionScore = new Int32Array(N + 1);
    for (let idx = 0; idx <= N; idx++) {
      const stId = nodeIds[idx];
      const st = stations[stId];
      const stName = st ? st.name : stId;
      let lineCount = (st && Array.isArray(st.lines)) ? st.lines.length : 1;
      if (graph && graph.has(stId)) {
        const edges = graph.get(stId) || [];
        const distinctLines = new Set(edges.map(e => e.lineId));
        if (distinctLines.size > lineCount) lineCount = distinctLines.size;
      }
      const borderBonus = COMPANY_BORDER_STATION_NAMES.has(stName) ? 20 : 0;
      nodeJunctionScore[idx] = lineCount + borderBonus;
    }

    // 2. O(1) 概算運賃関数 estimateSubFare(i, j) と 全ペア事前計算テーブル (O(N^2))
    const fareOptsScratch = {
      company: 'east',
      isInterCompany: false,
      eastKm: 0,
      centralKm: 0,
      hokkaidoKm: 0,
      shikokuKm: 0,
      kyushuKm: 0,
      eastTrunkKm: 0,
      eastLocalKm: 0,
      hokkaidoTrunkKm: 0,
      hokkaidoLocalKm: 0,
      shikokuTrunkKm: 0,
      shikokuLocalKm: 0,
      kyushuTrunkKm: 0,
      kyushuLocalKm: 0,
      isLocalOnly: false,
      isMixedUnder10km: false,
      isOsakaLoopOnly: false,
      isDenshaTokuteiOnly: false
    };

    function estimateSubFare(i, j) {
      if ((cumBrtHitahikosan[j] - cumBrtHitahikosan[i]) > 0) return Infinity;
      const isKitasenjuAyasePair = (normNodeNames[i] === '北千住' && normNodeNames[j] === '綾瀬') || (normNodeNames[i] === '綾瀬' && normNodeNames[j] === '北千住');
      if (isKitasenjuAyasePair && (j - i) > 0 && (cumJobanCount[j] - cumJobanCount[i]) === (j - i)) return Infinity;

      let totalKm = (cumTotal[j] - cumTotal[i]) / 10;
      if (totalKm <= 0) return 0;

      let trunkKm = (cumTrunk[j] - cumTrunk[i]) / 10;
      let localKm = (cumLocal[j] - cumLocal[i]) / 10;
      let eastKm = (cumEast[j] - cumEast[i]) / 10;
      let eastTrunkKm = (cumEastTrunk[j] - cumEastTrunk[i]) / 10;
      let eastLocalKm = (cumEastLocal[j] - cumEastLocal[i]) / 10;
      let centralKm = (cumCentral[j] - cumCentral[i]) / 10;
      let westKm = (cumWest[j] - cumWest[i]) / 10;
      let hokkaidoKm = (cumHokkaido[j] - cumHokkaido[i]) / 10;
      let hokkaidoTrunkKm = (cumHokkaidoTrunk[j] - cumHokkaidoTrunk[i]) / 10;
      let hokkaidoLocalKm = (cumHokkaidoLocal[j] - cumHokkaidoLocal[i]) / 10;
      let shikokuKm = (cumShikoku[j] - cumShikoku[i]) / 10;
      let shikokuTrunkKm = (cumShikokuTrunk[j] - cumShikokuTrunk[i]) / 10;
      let shikokuLocalKm = (cumShikokuLocal[j] - cumShikokuLocal[i]) / 10;
      let kyushuKm = (cumKyushu[j] - cumKyushu[i]) / 10;
      let kyushuTrunkKm = (cumKyushuTrunk[j] - cumKyushuTrunk[i]) / 10;
      let kyushuLocalKm = (cumKyushuLocal[j] - cumKyushuLocal[i]) / 10;

      for (const shItem of shinkIwakuniTokuyamaSegs) {
        if (shItem.idx >= i && shItem.idx < j) {
          const shorten = Math.max(0, Math.round((shItem.actualKm - 47.1) * 10) / 10);
          totalKm = Math.max(0, Math.round((totalKm - shorten) * 10) / 10);
          trunkKm = Math.max(0, Math.round((trunkKm - (shItem.actualKm - 3.4)) * 10) / 10);
          localKm = Math.round((localKm + 43.7) * 10) / 10;
          westKm = Math.max(0, Math.round((westKm - shorten) * 10) / 10);
        }
      }

      const parentBranchEx = Array.isArray(routeResult.branchExemptions) ? routeResult.branchExemptions : [];
      if (parentBranchEx.length > 0) {
        const sliceDeptId = nodeIds[i];
        const sliceDestId = nodeIds[j];
        for (const ex of parentBranchEx) {
          if (typeof ex.startSegIdx === 'number' && typeof ex.endSegIdx === 'number' &&
              ex.startSegIdx >= i && ex.endSegIdx <= j - 1) {
            const forbiddenIds = ex.forbiddenEndpointIds || [];
            if (!forbiddenIds.includes(sliceDeptId) && !forbiddenIds.includes(sliceDestId)) {
              const sKm = ex.shortenKm || 0;
              totalKm = Math.max(0, Math.round((totalKm - sKm) * 10) / 10);
              if (ex.isLocal) localKm = Math.max(0, Math.round((localKm - sKm) * 10) / 10);
              else trunkKm = Math.max(0, Math.round((trunkKm - sKm) * 10) / 10);
              const deds = ex.companyDeductions || (ex.company ? { [ex.company]: sKm } : {});
              if (deds.east) {
                eastKm = Math.max(0, Math.round((eastKm - deds.east) * 10) / 10);
                if (ex.isLocal) eastLocalKm = Math.max(0, Math.round((eastLocalKm - deds.east) * 10) / 10);
                else eastTrunkKm = Math.max(0, Math.round((eastTrunkKm - deds.east) * 10) / 10);
              }
              if (deds.central) centralKm = Math.max(0, Math.round((centralKm - deds.central) * 10) / 10);
              if (deds.west) westKm = Math.max(0, Math.round((westKm - deds.west) * 10) / 10);
              if (deds.hokkaido) {
                hokkaidoKm = Math.max(0, Math.round((hokkaidoKm - deds.hokkaido) * 10) / 10);
                if (ex.isLocal) hokkaidoLocalKm = Math.max(0, Math.round((hokkaidoLocalKm - deds.hokkaido) * 10) / 10);
                else hokkaidoTrunkKm = Math.max(0, Math.round((hokkaidoTrunkKm - deds.hokkaido) * 10) / 10);
              }
              if (deds.shikoku) {
                shikokuKm = Math.max(0, Math.round((shikokuKm - deds.shikoku) * 10) / 10);
                if (ex.isLocal) shikokuLocalKm = Math.max(0, Math.round((shikokuLocalKm - deds.shikoku) * 10) / 10);
                else shikokuTrunkKm = Math.max(0, Math.round((shikokuTrunkKm - deds.shikoku) * 10) / 10);
              }
              if (deds.kyushu) {
                kyushuKm = Math.max(0, Math.round((kyushuKm - deds.kyushu) * 10) / 10);
                if (ex.isLocal) kyushuLocalKm = Math.max(0, Math.round((kyushuLocalKm - deds.kyushu) * 10) / 10);
                else kyushuTrunkKm = Math.max(0, Math.round((kyushuTrunkKm - deds.kyushu) * 10) / 10);
              }
            }
          }
        }
        if (totalKm <= 0) return 0;
      }

      let activeCount = 0;
      let primaryCompany = 'east';
      let maxCompKm = -1;
      if (eastKm > 0) { activeCount++; if (eastKm > maxCompKm) { maxCompKm = eastKm; primaryCompany = 'east'; } }
      if (centralKm > 0) { activeCount++; if (centralKm > maxCompKm) { maxCompKm = centralKm; primaryCompany = 'central'; } }
      if (westKm > 0) { activeCount++; if (westKm > maxCompKm) { maxCompKm = westKm; primaryCompany = 'west'; } }
      if (hokkaidoKm > 0) { activeCount++; if (hokkaidoKm > maxCompKm) { maxCompKm = hokkaidoKm; primaryCompany = 'hokkaido'; } }
      if (shikokuKm > 0) { activeCount++; if (shikokuKm > maxCompKm) { maxCompKm = shikokuKm; primaryCompany = 'shikoku'; } }
      if (kyushuKm > 0) { activeCount++; if (kyushuKm > maxCompKm) { maxCompKm = kyushuKm; primaryCompany = 'kyushu'; } }
      const isInterCompany = activeCount > 1;

      const rawStage4Km = Math.round((trunkKm + localKm) * 10) / 10;
      const segCount = j - i;
      const isLoopSub = (nodeIds[i] === nodeIds[j]);
      const subHasRuleShinkansen = (cumRuleShinkansen[j] - cumRuleShinkansen[i]) > 0;
      const isLocalOnly = (trunkKm === 0 && localKm > 0);
      const isShikokuOrKyushuSingle = (!isInterCompany && (primaryCompany === 'shikoku' || primaryCompany === 'kyushu'));
      const isMixedUnder10km = (trunkKm > 0 && localKm > 0 && rawStage4Km <= 10.0 && !isShikokuOrKyushuSingle);
      const isMixedGisei = (trunkKm > 0 && localKm > 0 && isShikokuOrKyushuSingle);

      const westConvCnt = cumWestDenshaConv[j] - cumWestDenshaConv[i];
      const westArt80ShinkCnt = cumWestArt80Shink[j] - cumWestArt80Shink[i];
      let isDenshaTokuteiOnly = false;
      let isArt80Sub = false;
      if (!isLoopSub && segCount > 0 && (westConvCnt + westArt80ShinkCnt) === segCount) {
        if (westArt80ShinkCnt === 0) {
          isDenshaTokuteiOnly = true;
        } else if (westDenshaSet) {
          const dN = normNodeNames[i];
          const aN = normNodeNames[j];
          if ((dN === '新神戸' || westDenshaSet.has(dN)) && (aN === '新神戸' || westDenshaSet.has(aN))) {
            isDenshaTokuteiOnly = true;
            isArt80Sub = true;
          }
        }
      }

      const convertedLocalKm = Math.round((Math.round(localKm * 10) * 11) / 10) / 10;
      let fareKm = rawStage4Km;
      if (isDenshaTokuteiOnly) {
        fareKm = rawStage4Km;
      } else if (trunkKm > 0 && localKm > 0) {
        fareKm = isMixedUnder10km
          ? rawStage4Km
          : Math.ceil((Math.round(trunkKm * 10) + Math.round(convertedLocalKm * 10)) / 10);
      } else if (trunkKm === 0 && localKm > 0) {
        fareKm = (!isShikokuOrKyushuSingle) ? localKm : Math.ceil(convertedLocalKm);
      } else {
        fareKm = trunkKm;
      }

      fareOptsScratch.company = isDenshaTokuteiOnly ? 'west' : primaryCompany;
      fareOptsScratch.isInterCompany = isDenshaTokuteiOnly ? false : isInterCompany;
      fareOptsScratch.eastKm = eastKm;
      fareOptsScratch.centralKm = centralKm;
      fareOptsScratch.hokkaidoKm = hokkaidoKm;
      fareOptsScratch.shikokuKm = shikokuKm;
      fareOptsScratch.kyushuKm = kyushuKm;
      fareOptsScratch.eastTrunkKm = eastTrunkKm;
      fareOptsScratch.eastLocalKm = eastLocalKm;
      fareOptsScratch.hokkaidoTrunkKm = hokkaidoTrunkKm;
      fareOptsScratch.hokkaidoLocalKm = hokkaidoLocalKm;
      fareOptsScratch.shikokuTrunkKm = shikokuTrunkKm;
      fareOptsScratch.shikokuLocalKm = shikokuLocalKm;
      fareOptsScratch.kyushuTrunkKm = kyushuTrunkKm;
      fareOptsScratch.kyushuLocalKm = kyushuLocalKm;
      fareOptsScratch.isLocalOnly = isLocalOnly;
      fareOptsScratch.isMixedUnder10km = isMixedUnder10km;
      fareOptsScratch.isMixedGisei = isMixedGisei;
      fareOptsScratch.salesKmRounded = Math.ceil(rawStage4Km);
      fareOptsScratch.isDenshaTokuteiOnly = isDenshaTokuteiOnly;

      let adultFare = (FareEngine && FareEngine.calculateBaseFare)
        ? FareEngine.calculateBaseFare(fareKm, fareOptsScratch)
        : 0;

      // D-04 / 第79条の2 / 第80条: 特定区間運賃反映
      if (!isLoopSub && ((nodeIds[i] === 'tokyo' && nodeIds[j] === 'shinagawa') || (nodeIds[i] === 'shinagawa' && nodeIds[j] === 'tokyo')) &&
          FareRulesData && FareRulesData.isTokyoShinagawaShinkansenSegments &&
          FareRulesData.isTokyoShinagawaShinkansenSegments(segs.slice(i, j))) {
        if (170 < adultFare) adultFare = 170;
      } else if (isArt80Sub && FareRulesData && FareRulesData.findArticle80SpecialFare) {
        const sp80 = FareRulesData.findArticle80SpecialFare(normNodeNames[i], normNodeNames[j], segs.slice(i, j), stations);
        if (sp80 && sp80.fare < adultFare) adultFare = sp80.fare;
      } else if (!isInterCompany && !subHasRuleShinkansen && !isLoopSub && FareRulesData && FareRulesData.matchesSpecialSectionDistance) {
        const dNorm = normNodeNames[i];
        const aNorm = normNodeNames[j];
        if (specialEndpointSet.has(dNorm) && specialEndpointSet.has(aNorm)) {
          const pairKey = dNorm < aNorm ? `${dNorm}::${aNorm}` : `${aNorm}::${dNorm}`;
          const candidates = specialByPairKey.get(pairKey);
          if (candidates && candidates.some(e => e.company === primaryCompany)) {
            if (FareRulesData.matchesSpecialSectionDistance(graph, nodeIds[i], nodeIds[j], rawStage4Km)) {
              for (const entry of candidates) {
                if (entry.company === primaryCompany && entry.adultFare < adultFare) {
                  adultFare = entry.adultFare;
                  break;
                }
              }
            }
          }
        }
      }

      // D-05: 加算普通旅客運賃反映（rules-fare-tables.js 単一真実源参照）
      if (addonChitoseDef && cumAddonChitose[j] - cumAddonChitose[i] > 0) adultFare += addonChitoseDef.addOn;
      const hasHR = (cumAddonHinenoRinku[j] - cumAddonHinenoRinku[i]) > 0;
      const hasRK = (cumAddonRinkuKanku[j] - cumAddonRinkuKanku[i]) > 0;
      if (hasHR && hasRK && addonHinenoKankuDef) adultFare += addonHinenoKankuDef.addOn;
      else if (hasHR && addonHinenoRinkuDef) adultFare += addonHinenoRinkuDef.addOn;
      else if (hasRK && addonRinkuKankuDef) adultFare += addonRinkuKankuDef.addOn;
      if (addonSetoDef && cumAddonSeto[j] - cumAddonSeto[i] > 0) adultFare += addonSetoDef.addOn;
      if (addonMiyazakiDef && cumAddonMiyazaki[j] - cumAddonMiyazaki[i] > 0) adultFare += addonMiyazakiDef.addOn;

      // 第140条: 鉄道駅バリアフリー料金 (+10円)
      const isCentralBFSub = (!isLoopSub && !isInterCompany && primaryCompany === 'central' && segCount > 0 && (cumCentralBF[j] - cumCentralBF[i]) === segCount);
      if (isDenshaTokuteiOnly || isCentralBFSub) {
        adultFare += 10;
      }

      if (fareType === 'child') {
        return Math.floor(adultFare / 2 / 10) * 10;
      }
      if (fareType === 'student') {
        return (totalKm > 100.0) ? (Math.floor((adultFare * 0.8) / 10) * 10) : adultFare;
      }
      return adultFare;
    }

    const exactCache = new Map();
    const directShortestCache = new Map();
    const evalOptsBase = {
      fareType,
      buildGeometry: false,
      skipMarsString: true,
      cache: exactCache,
      directShortestCache,
      _masterData: md
    };

    const constraintState = buildStopoverConstraintState(routeResult, options, md, nodeIds, segs, zoneMembershipByNode, cumTotal);
    if (constraintState.active && !constraintState.valid) {
      return {
        md,
        stations,
        segs,
        N,
        maxSplits,
        nodeIds,
        keySplitIndices: [],
        nodeJunctionScore,
        constraintState,
        throughSatisfiesStopover: false
      };
    }

    const activeKeySplitIndices = constraintState.active
      ? keySplitIndices.filter(idx => !constraintState.forbiddenSplitNode[idx])
      : keySplitIndices;

    const enforceNoInternalOverlap = !!options.enforceNoInternalOverlap;
    const maxValidEnd = enforceNoInternalOverlap ? computeMaxValidEnd(segs, nodeIds, stations, lines) : null;

    const stride = N + 1;
    const subFareTable = new Float64Array(stride * stride);
    for (let i = 0; i < N; i++) {
      const rowOffset = i * stride;
      const maxJ = maxValidEnd ? maxValidEnd[i] : N;
      for (let j = i + 1; j <= N; j++) {
        if (j > maxJ) {
          subFareTable[rowOffset + j] = Infinity;
          continue;
        }
        if (constraintState.active) {
          if ((i > 0 && constraintState.forbiddenSplitNode[i]) || (j < N && constraintState.forbiddenSplitNode[j])) {
            subFareTable[rowOffset + j] = Infinity;
            continue;
          }
          if (constraintState.hasStopoverTarget(i, j)) {
            if (constraintState.isSuburbanOnlyFast(i, j) ||
                constraintState.getApproxKmAfterBranch(i, j) <= 85.0 ||
                constraintState.hasStaticBranchConflict(i, j)) {
              subFareTable[rowOffset + j] = Infinity;
              continue;
            }
            const est = estimateSubFare(i, j);
            if (Number.isFinite(est) &&
                (constraintState.getApproxKmAfterBranch(i, j) <= 155.0 || constraintState.hasPotentialZoneOverlap(i, j))) {
              const t = buildExactSubTicket(routeResult, i, j, evalOptsBase);
              if (!isTicketValidForStopover(t, i, j, constraintState, nodeIds, stations)) {
                subFareTable[rowOffset + j] = Infinity;
                continue;
              }
            }
            subFareTable[rowOffset + j] = est;
            continue;
          }
        }
        subFareTable[rowOffset + j] = estimateSubFare(i, j);
      }
    }

    // 3. 2次元区間DP (k = 1 .. maxSplits)
    const INF = 1e15;
    const dp = Array.from({ length: maxSplits + 1 }, () => new Float64Array(N + 1).fill(INF));
    const tie = Array.from({ length: maxSplits + 1 }, () => new Float64Array(N + 1).fill(INF));
    const prevIdx = Array.from({ length: maxSplits + 1 }, () => new Int32Array(N + 1).fill(-1));

    for (let j = 1; j <= N; j++) {
      dp[1][j] = subFareTable[j];
      tie[1][j] = j * j;
      prevIdx[1][j] = subFareTable[j] < INF ? 0 : -1;
    }

    for (let k = 2; k <= maxSplits; k++) {
      const dpPrev = dp[k - 1];
      const tiePrev = tie[k - 1];
      const dpCur = dp[k];
      const tieCur = tie[k];
      const prevCur = prevIdx[k];
      for (let j = k; j <= N; j++) {
        if (constraintState.active && j < N && constraintState.forbiddenSplitNode[j]) continue;
        let bestCost = INF;
        let bestTie = INF;
        let bestI = -1;
        for (let i = k - 1; i < j; i++) {
          if (constraintState.active && constraintState.forbiddenSplitNode[i]) continue;
          const prevCost = dpPrev[i];
          if (prevCost >= INF) continue;
          const edgeCost = subFareTable[i * stride + j];
          if (edgeCost >= INF) continue;
          const candCost = prevCost + edgeCost;
          const len = j - i;
          // 同額時: 区間長二乗和(バランス)を小さく、主要接続駅(junctionScore)を大きく優先
          const candTie = tiePrev[i] + len * len - nodeJunctionScore[i] * 2.0;
          if (candCost < bestCost || (candCost === bestCost && candTie < bestTie)) {
            bestCost = candCost;
            bestTie = candTie;
            bestI = i;
          }
        }
        dpCur[j] = bestCost;
        tieCur[j] = bestTie;
        prevCur[j] = bestI;
      }
    }

    function getExactSubFare(i, j) {
      if (maxValidEnd && j > maxValidEnd[i]) {
        return Infinity;
      }
      if (constraintState.active) {
        if ((i > 0 && constraintState.forbiddenSplitNode[i]) || (j < N && constraintState.forbiddenSplitNode[j])) {
          return Infinity;
        }
      }
      const t = buildExactSubTicket(routeResult, i, j, evalOptsBase);
      if (!t || !Number.isFinite(t.fare) || (t.routeResult && t.routeResult.fareRules && t.routeResult.fareRules.isAvailable === false)) {
        return Infinity;
      }
      if (constraintState.active && !isTicketValidForStopover(t, i, j, constraintState, nodeIds, stations)) {
        return Infinity;
      }
      return t.fare;
    }

    const throughAllowed = routeResult.isOneWayTrip !== false && (!maxValidEnd || maxValidEnd[0] >= N);
    const throughSatisfiesStopover = throughAllowed && (
      constraintState.active
        ? isTicketValidForStopover(routeResult, 0, N, constraintState, nodeIds, stations)
        : true
    );

    return {
      md,
      stations,
      segs,
      N,
      maxSplits,
      nodeIds,
      keySplitIndices: activeKeySplitIndices,
      nodeJunctionScore,
      stride,
      subFareTable,
      INF,
      dp,
      tie,
      prevIdx,
      exactCache,
      directShortestCache,
      getExactSubFare,
      constraintState,
      maxValidEnd,
      throughSatisfiesStopover
    };
  }

  /**
   * 特定都区市内（旅規第86条）および東京山手線内（旅規第87条）の適用範囲を加味し、
   * 分割境界駅をゾーンの最も外側の連続境界駅へ自動調整する共通ヘルパー
   */
  function snapSplitBoundariesToZones(routeResult, boundaries, options = {}) {
    if (!routeResult || !Array.isArray(routeResult.fullSegments) || !Array.isArray(boundaries) || boundaries.length < 3) {
      return { boundaries: Array.isArray(boundaries) ? boundaries.slice() : [], adjustments: [] };
    }
    if (!FareEngine || !FareEngine.isStationInZone) {
      initDependencies();
    }
    if (!FareEngine || !FareEngine.isStationInZone) {
      return { boundaries: boundaries.slice(), adjustments: [] };
    }

    const segs = routeResult.fullSegments;
    const N = segs.length;
    if (N < 2) {
      return { boundaries: boundaries.slice(), adjustments: [] };
    }

    const md = options._masterData || resolveMasterData(options);
    const { stations } = md;
    const nodeIds = [segs[0].from, ...segs.map(s => s.to)];
    const out = boundaries.slice();
    const k = out.length - 1;
    const fareType = options.fareType || 'adult';
    const constraintState = options.constraintState || null;
    const maxValidEnd = options.maxValidEnd || null;
    const evalOpts = {
      fareType,
      buildGeometry: false,
      skipMarsString: options.skipMarsString !== false,
      cache: options.cache || null,
      directShortestCache: options.directShortestCache || null,
      _masterData: md
    };

    const adjustments = [];

    for (let pass = 0; pass < 2; pass++) {
      let changed = false;
      for (let m = 1; m < k; m++) {
        const left = out[m - 1];
        const curP = out[m];
        const right = out[m + 1];
        if (curP <= left || curP >= right) continue;

        const tLeft = buildExactSubTicket(routeResult, left, curP, evalOpts);
        const tRight = buildExactSubTicket(routeResult, curP, right, evalOpts);
        if (!tLeft || !tRight || !tLeft.routeResult || !tRight.routeResult) continue;

        const leftFr = tLeft.routeResult.fareRules;
        const rightFr = tRight.routeResult.fareRules;
        if (!leftFr || !rightFr || leftFr.isAvailable === false || rightFr.isAvailable === false) continue;
        if (!Number.isFinite(tLeft.fare) || !Number.isFinite(tRight.fare)) continue;

        const curPairFare = tLeft.fare + tRight.fare;
        const candidates = [];

        // 1. 前切符の着側ゾーン適用: curP から前方へゾーン内連続区間の最遠駅へ進める
        if (leftFr.destZoneApplied && leftFr.destZone) {
          const destZone = leftFr.destZone;
          let farthestInZone = curP;
          for (let idx = curP + 1; idx < right; idx++) {
            const stId = nodeIds[idx];
            const stName = (stations[stId] && stations[stId].name) || stId;
            if (FareEngine.isStationInZone(stId, stName, destZone, stations)) {
              farthestInZone = idx;
            } else {
              break;
            }
          }
          if (farthestInZone > curP) {
            candidates.push({ candP: farthestInZone, side: 'dest', zone: destZone });
          }
        }

        // 2. 後切符の発側ゾーン適用: curP から後方へゾーン内連続区間の最遠（最初）駅へ戻す
        if (rightFr.deptZoneApplied && rightFr.deptZone) {
          const deptZone = rightFr.deptZone;
          let earliestInZone = curP;
          for (let idx = curP - 1; idx > left; idx--) {
            const stId = nodeIds[idx];
            const stName = (stations[stId] && stations[stId].name) || stId;
            if (FareEngine.isStationInZone(stId, stName, deptZone, stations)) {
              earliestInZone = idx;
            } else {
              break;
            }
          }
          if (earliestInZone < curP) {
            candidates.push({ candP: earliestInZone, side: 'dept', zone: deptZone });
          }
        }

        if (candidates.length === 0) continue;

        let bestCand = null;
        let bestPairFare = curPairFare;

        for (const cand of candidates) {
          const candP = cand.candP;
          if (maxValidEnd && (candP > maxValidEnd[left] || right > maxValidEnd[candP])) continue;
          if (constraintState && constraintState.active && constraintState.forbiddenSplitNode[candP]) continue;

          const newLeft = buildExactSubTicket(routeResult, left, candP, evalOpts);
          const newRight = buildExactSubTicket(routeResult, candP, right, evalOpts);
          if (!newLeft || !newRight || !Number.isFinite(newLeft.fare) || !Number.isFinite(newRight.fare)) continue;
          if (newLeft.routeResult && newLeft.routeResult.fareRules && newLeft.routeResult.fareRules.isAvailable === false) continue;
          if (newRight.routeResult && newRight.routeResult.fareRules && newRight.routeResult.fareRules.isAvailable === false) continue;

          if (constraintState && constraintState.active) {
            if (!isTicketValidForStopover(newLeft, left, candP, constraintState, nodeIds, stations)) continue;
            if (!isTicketValidForStopover(newRight, candP, right, constraintState, nodeIds, stations)) continue;
          }

          const newPairFare = newLeft.fare + newRight.fare;
          if (newPairFare < bestPairFare) {
            bestPairFare = newPairFare;
            bestCand = cand;
          }
        }

        if (bestCand) {
          const fromStationId = nodeIds[curP];
          const toStationId = nodeIds[bestCand.candP];
          const fromStationName = (stations[fromStationId] && stations[fromStationId].name) || fromStationId;
          const toStationName = (stations[toStationId] && stations[toStationId].name) || toStationId;
          out[m] = bestCand.candP;
          adjustments.push({
            splitPosition: m,
            fromIdx: curP,
            toIdx: bestCand.candP,
            fromStationId,
            toStationId,
            fromStationName,
            toStationName,
            zoneId: bestCand.zone.id || '',
            zoneDisplayName: bestCand.zone.displayName || bestCand.zone.id || '',
            side: bestCand.side,
            savedFare: curPairFare - bestPairFare
          });
          changed = true;
        }
      }
      if (!changed) break;
    }

    return { boundaries: out, adjustments };
  }

  /**
   * 境界配列 [0, p_1, ..., p_{k-1}, N] に対して境界前後 ±2駅・keySplitIndices で局所最適化を行う
   */
  function refineSplitBoundariesLocally(boundaries, k, N, keySplitIndices, nodeJunctionScore, getExactSubFare, zoneSnapCtx = null) {
    const out = boundaries.slice();
    if (k === 2 && keySplitIndices.length > 0) {
      let best2Fare = getExactSubFare(0, out[1]) + getExactSubFare(out[1], N);
      let best2Junc = nodeJunctionScore[out[1]];
      for (const candP of keySplitIndices) {
        const candFare = getExactSubFare(0, candP) + getExactSubFare(candP, N);
        const candJunc = nodeJunctionScore[candP];
        if (candFare < best2Fare || (candFare === best2Fare && candJunc > best2Junc)) {
          best2Fare = candFare;
          best2Junc = candJunc;
          out[1] = candP;
        }
      }
    } else if (k === 3 && keySplitIndices.length >= 2 && keySplitIndices.length <= 16) {
      let best3Fare = getExactSubFare(0, out[1]) + getExactSubFare(out[1], out[2]) + getExactSubFare(out[2], N);
      for (let aIdx = 0; aIdx < keySplitIndices.length; aIdx++) {
        const p1 = keySplitIndices[aIdx];
        const f1 = getExactSubFare(0, p1);
        if (f1 >= best3Fare) continue;
        for (let bIdx = aIdx + 1; bIdx < keySplitIndices.length; bIdx++) {
          const p2 = keySplitIndices[bIdx];
          const f123 = f1 + getExactSubFare(p1, p2) + getExactSubFare(p2, N);
          if (f123 < best3Fare) {
            best3Fare = f123;
            out[1] = p1;
            out[2] = p2;
          }
        }
      }
    }

    for (let pass = 0; pass < 2; pass++) {
      let changed = false;
      for (let m = 1; m < k; m++) {
        const left = out[m - 1];
        const right = out[m + 1];
        const curP = out[m];
        const minP = Math.max(left + 1, curP - 2);
        const maxP = Math.min(right - 1, curP + 2);

        const candSet = new Set();
        for (let candP = minP; candP <= maxP; candP++) {
          if (candP !== curP) candSet.add(candP);
        }
        for (const candP of keySplitIndices) {
          if (candP > left && candP < right && candP !== curP) {
            candSet.add(candP);
          }
        }

        let bestP = curP;
        let bestPairFare = getExactSubFare(left, curP) + getExactSubFare(curP, right);
        let bestPairJunc = nodeJunctionScore[curP];

        for (const candP of candSet) {
          const candPairFare = getExactSubFare(left, candP) + getExactSubFare(candP, right);
          const candJunc = nodeJunctionScore[candP];
          if (candPairFare < bestPairFare || (candPairFare === bestPairFare && candJunc > bestPairJunc)) {
            bestPairFare = candPairFare;
            bestPairJunc = candJunc;
            bestP = candP;
          }
        }

        if (bestP !== curP) {
          out[m] = bestP;
          changed = true;
        }
      }
      if (!changed) break;
    }
    if (zoneSnapCtx && zoneSnapCtx.routeResult) {
      return snapSplitBoundariesToZones(zoneSnapCtx.routeResult, out, zoneSnapCtx.options).boundaries;
    }
    return out;
  }

  /**
   * 全通過駅を対象とした最適分割乗車券探索（2・3・4…分割、パレート最適のみ返却）
   */
  function findOptimalSplitTickets(routeResult, options = {}) {
    const fareType = options.fareType || 'adult';
    const maxSplitsOpt = (typeof options.maxSplits === 'number' && options.maxSplits >= 2) ? options.maxSplits : 8;
    const skipGeometry = !!options.skipGeometry;
    const hasStopoverOpt = Array.isArray(options.stopoverRanges) && options.stopoverRanges.length > 0;

    if (options.allowOverlapAcrossSplits && !options._overlapResolved && routeResult && routeResult.success) {
      const mdDual = options._masterData || resolveMasterData(options);
      const { oneWayRoute, legwiseRoute } = buildDualSplitRoutes(routeResult, options, mdDual);

      const resOneWay = oneWayRoute
        ? findOptimalSplitTickets(oneWayRoute, {
            ...options,
            allowOverlapAcrossSplits: false,
            _overlapResolved: true,
            suggestShinkansenBypass: false,
            _masterData: mdDual
          })
        : null;
      const resOverlap = legwiseRoute
        ? findOptimalSplitTickets(legwiseRoute, {
            ...options,
            allowOverlapAcrossSplits: false,
            _overlapResolved: true,
            enforceNoInternalOverlap: true,
            suggestShinkansenBypass: false,
            _masterData: mdDual
          })
        : null;

      const oneWayBest = (resOneWay && resOneWay.hasValidSolution && Number.isFinite(resOneWay.cheapestSplitFare))
        ? resOneWay.cheapestSplitFare
        : Infinity;
      const overlapBest = (resOverlap && resOverlap.hasValidSolution && Number.isFinite(resOverlap.cheapestSplitFare))
        ? resOverlap.cheapestSplitFare
        : Infinity;

      if (!Number.isFinite(oneWayBest) && !Number.isFinite(overlapBest)) {
        if (hasStopoverOpt) {
          const diagRoute = oneWayRoute || legwiseRoute || routeResult;
          const segsD = diagRoute.fullSegments || [];
          const diagResolution = resolveStopoverRanges(diagRoute, options.stopoverRanges, mdDual.stations);
          const infeasibleReason = (diagResolution.valid && diagRoute.fareRules)
            ? diagnoseStopoverInfeasibility(diagRoute, { active: true, valid: true, ranges: diagResolution.ranges }, options, mdDual)
            : (resOneWay && resOneWay.infeasibleReason) || (resOverlap && resOverlap.infeasibleReason) || {
                code: 'NO_VALID_SPLIT',
                message: '条件を満たす分割案を構成できませんでした。',
                canBypassWithShinkansen: false,
                shinkansenBypassSuggestions: []
              };
          return {
            success: true,
            throughFare: (resOneWay && Number.isFinite(resOneWay.throughFare)) ? resOneWay.throughFare : 0,
            hasCheaperSplit: false,
            cheapestSplitFare: null,
            maxSavings: 0,
            hasStopoverConstraint: true,
            hasValidSolution: false,
            throughSatisfiesStopover: false,
            resolvedStopoverRanges: diagResolution.ranges || [],
            infeasibleReason,
            usesOverlapRoute: false,
            oneWayBestFare: null,
            overlapBestFare: null,
            splits: []
          };
        }
        return resOneWay || resOverlap || {
          success: true,
          throughFare: 0,
          hasCheaperSplit: false,
          cheapestSplitFare: 0,
          maxSavings: 0,
          hasStopoverConstraint: false,
          hasValidSolution: true,
          throughSatisfiesStopover: true,
          resolvedStopoverRanges: [],
          infeasibleReason: null,
          usesOverlapRoute: false,
          splits: []
        };
      }

      if (overlapBest < oneWayBest && resOverlap) {
        const refThrough = (resOneWay && Number.isFinite(resOneWay.throughFare) && resOneWay.throughFare > 0)
          ? resOneWay.throughFare
          : null;
        const taggedSplits = (resOverlap.splits || []).map(sp => ({
          ...sp,
          usesOverlapRoute: true,
          route: legwiseRoute,
          savings: refThrough !== null ? (refThrough - sp.totalFare) : 0,
          diffFromThrough: refThrough !== null ? (sp.totalFare - refThrough) : 0
        }));
        const cheapestSp = taggedSplits.length > 0 ? taggedSplits[taggedSplits.length - 1] : null;
        return {
          ...resOverlap,
          throughFare: refThrough !== null ? refThrough : 0,
          hasCheaperSplit: !!(cheapestSp && refThrough !== null && cheapestSp.totalFare < refThrough),
          maxSavings: (cheapestSp && refThrough !== null && cheapestSp.totalFare < refThrough) ? (refThrough - cheapestSp.totalFare) : 0,
          usesOverlapRoute: true,
          overlapRouteResult: legwiseRoute,
          oneWayBestFare: Number.isFinite(oneWayBest) ? oneWayBest : null,
          overlapBestFare: overlapBest,
          savingsVsOneWay: Number.isFinite(oneWayBest) ? (oneWayBest - overlapBest) : null,
          splits: taggedSplits
        };
      }

      return {
        ...resOneWay,
        usesOverlapRoute: false,
        oneWayBestFare: Number.isFinite(oneWayBest) ? oneWayBest : null,
        overlapBestFare: Number.isFinite(overlapBest) ? overlapBest : null,
        savingsVsOneWay: 0,
        splits: (resOneWay.splits || []).map(sp => ({ ...sp, usesOverlapRoute: false, route: oneWayRoute }))
      };
    }

    const enforceNoInternalOverlap = !!options.enforceNoInternalOverlap;
    const throughAvailable = routeResult && routeResult.isOneWayTrip !== false && routeResult.fareRules && routeResult.fareRules.isAvailable !== false;
    const throughFareRaw = (throughAvailable && routeResult.fareRules) ? getTicketPrice(routeResult.fareRules, fareType) : Infinity;
    const throughFare = Number.isFinite(throughFareRaw) ? throughFareRaw : 0;

    if (!routeResult || !routeResult.success || !Array.isArray(routeResult.fullSegments) || routeResult.fullSegments.length < 2) {
      const infeasibleReason = hasStopoverOpt ? {
        code: 'INVALID_STOPOVER_RANGE',
        message: '分割可能な経路がないため途中下車し放題区間を適用できません。',
        canBypassWithShinkansen: false,
        shinkansenBypassSuggestions: []
      } : null;
      return {
        success: true,
        throughFare,
        hasCheaperSplit: false,
        cheapestSplitFare: throughFare,
        maxSavings: 0,
        hasStopoverConstraint: hasStopoverOpt,
        hasValidSolution: !hasStopoverOpt,
        throughSatisfiesStopover: !hasStopoverOpt,
        resolvedStopoverRanges: [],
        infeasibleReason,
        splits: []
      };
    }

    const canSearchOverlapSplits = enforceNoInternalOverlap && routeResult.isOneWayTrip === false;
    if ((!canSearchOverlapSplits && routeResult.isOneWayTrip === false) ||
        !routeResult.fareRules ||
        (!canSearchOverlapSplits && (routeResult.fareRules.isAvailable === false || !Number.isFinite(throughFareRaw)))) {
      let infeasibleReason = null;
      if (hasStopoverOpt) {
        const mdEarly = resolveMasterData(options);
        const earlyResolution = resolveStopoverRanges(routeResult, options.stopoverRanges, mdEarly.stations);
        if (routeResult.isOneWayTrip !== false && earlyResolution.valid && routeResult.fareRules && routeResult.fareRules.isSuburbanOnly === true) {
          infeasibleReason = diagnoseStopoverInfeasibility(routeResult, { active: true, valid: true, ranges: earlyResolution.ranges }, options, mdEarly);
        } else {
          infeasibleReason = {
            code: routeResult.isOneWayTrip === false ? 'NOT_ONE_WAY_TRIP' : 'UNAVAILABLE_ROUTE',
            message: routeResult.isOneWayTrip === false
              ? '重複区間を含む経路のため、途中下車し放題制約付きの分割探索を行えません。'
              : '発売不可区間を含む経路のため、途中下車し放題制約付きの分割探索を行えません。',
            canBypassWithShinkansen: false,
            shinkansenBypassSuggestions: []
          };
        }
      }
      return {
        success: true,
        throughFare,
        hasCheaperSplit: false,
        cheapestSplitFare: hasStopoverOpt ? null : throughFare,
        maxSavings: 0,
        hasStopoverConstraint: hasStopoverOpt,
        hasValidSolution: !hasStopoverOpt,
        throughSatisfiesStopover: !hasStopoverOpt,
        resolvedStopoverRanges: [],
        infeasibleReason,
        splits: []
      };
    }

    const ctx = prepareSplitSearchContext(routeResult, { ...options, fareType, maxSplits: maxSplitsOpt });
    const {
      md, stations, N, maxSplits, nodeIds, keySplitIndices, nodeJunctionScore,
      stride, subFareTable, INF, dp, tie, prevIdx, exactCache, directShortestCache, getExactSubFare,
      constraintState, maxValidEnd, throughSatisfiesStopover
    } = ctx;

    const zoneSnapCtx = {
      routeResult,
      options: {
        fareType,
        cache: exactCache,
        directShortestCache,
        _masterData: md,
        constraintState,
        maxValidEnd,
        skipMarsString: true
      }
    };

    const hasStopoverConstraint = !!(constraintState && constraintState.active);

    if (hasStopoverConstraint && !constraintState.valid) {
      return {
        success: true,
        throughFare: throughFareRaw,
        hasCheaperSplit: false,
        cheapestSplitFare: null,
        maxSavings: 0,
        hasStopoverConstraint: true,
        hasValidSolution: false,
        throughSatisfiesStopover: false,
        resolvedStopoverRanges: [],
        infeasibleReason: constraintState.errorReason,
        splits: []
      };
    }

    const splits = [];
    const hasFiniteThrough = Number.isFinite(throughFareRaw);
    let bestFareSoFar = (hasFiniteThrough && (!hasStopoverConstraint || throughSatisfiesStopover)) ? throughFareRaw : Infinity;

    for (let k = 2; k <= maxSplits; k++) {
      if (prevIdx[k][N] === -1) continue;

      const tryEvaluatePath = (rawPath) => {
        if (!Array.isArray(rawPath) || rawPath.length !== k + 1 || rawPath[0] !== 0 || rawPath[k] !== N) return null;
        const refined = refineSplitBoundariesLocally(rawPath, k, N, keySplitIndices, nodeJunctionScore, getExactSubFare, zoneSnapCtx);
        let total = 0;
        for (let m = 0; m < k; m++) {
          const subF = getExactSubFare(refined[m], refined[m + 1]);
          if (!Number.isFinite(subF)) return null;
          total += subF;
        }
        return { boundaries: refined, exactTotalFare: total };
      };

      // DPパスの復元: [0, p_1, ..., p_{k-1}, N]
      let boundaries = new Array(k + 1);
      boundaries[k] = N;
      let cur = N;
      let valid = true;
      for (let m = k; m >= 1; m--) {
        const p = prevIdx[m][cur];
        if (p < 0) {
          valid = false;
          break;
        }
        boundaries[m - 1] = p;
        cur = p;
      }

      let evaluated = valid ? tryEvaluatePath(boundaries) : null;
      if (k === 2) {
        const dpBest2 = dp[2][N];
        const scanSet = new Set(keySplitIndices);
        if (N <= 60) {
          for (let p = 1; p < N; p++) scanSet.add(p);
        } else {
          for (let p = 1; p < N; p++) {
            const est = subFareTable[p] + subFareTable[p * stride + N];
            if (est <= dpBest2 + 500) scanSet.add(p);
          }
        }
        for (const p of scanSet) {
          if (constraintState && constraintState.active && constraintState.forbiddenSplitNode[p]) continue;
          const f2 = getExactSubFare(0, p) + getExactSubFare(p, N);
          if (!Number.isFinite(f2)) continue;
          if (!evaluated || f2 < evaluated.exactTotalFare ||
              (f2 === evaluated.exactTotalFare && nodeJunctionScore[p] > nodeJunctionScore[evaluated.boundaries[1]])) {
            evaluated = { boundaries: [0, p, N], exactTotalFare: f2 };
          }
        }
        if (evaluated) {
          const snapped2 = snapSplitBoundariesToZones(routeResult, evaluated.boundaries, zoneSnapCtx.options);
          if (snapped2.adjustments.length > 0) {
            const sTotal = getExactSubFare(0, snapped2.boundaries[1]) + getExactSubFare(snapped2.boundaries[1], N);
            if (Number.isFinite(sTotal) && sTotal < evaluated.exactTotalFare) {
              evaluated = { boundaries: snapped2.boundaries, exactTotalFare: sTotal };
            }
          }
        }
      } else if (!evaluated && hasStopoverConstraint) {
        const altPaths = collectEqualBestDpPaths(k, N, dp, tie, subFareTable, stride, nodeJunctionScore, INF, 16);
        for (const alt of altPaths) {
          const candEval = tryEvaluatePath(alt);
          if (candEval && (!evaluated || candEval.exactTotalFare < evaluated.exactTotalFare)) {
            evaluated = candEval;
          }
        }
      }
      if (!evaluated) continue;

      boundaries = evaluated.boundaries;
      const exactTotalFare = evaluated.exactTotalFare;

      // パレート最適フィルタ: 直前までの最安（通し含む）より厳密に安い場合のみ採用
      if (exactTotalFare < bestFareSoFar) {
        bestFareSoFar = exactTotalFare;

        const splitTickets = [];
        for (let m = 0; m < k; m++) {
          const subT = buildExactSubTicket(routeResult, boundaries[m], boundaries[m + 1], {
            fareType,
            buildGeometry: !skipGeometry,
            cache: exactCache,
            directShortestCache,
            _masterData: md
          });
          // 同じ境界でも他段と共有されないよう、必要なラベル等を複製したオブジェクトにする
          splitTickets.push(annotateTicketStopoverCoverage(
            { ...subT },
            boundaries[m],
            boundaries[m + 1],
            constraintState,
            nodeIds,
            stations
          ));
        }

        const splitStationIds = boundaries.slice(1, -1).map(idx => nodeIds[idx]);
        const splitStationNames = splitStationIds.map(id => (stations[id] && stations[id].name) || id);

        splits.push({
          splitCount: k,
          totalFare: exactTotalFare,
          savings: hasFiniteThrough ? (throughFareRaw - exactTotalFare) : 0,
          diffFromThrough: hasFiniteThrough ? (exactTotalFare - throughFareRaw) : 0,
          isCheapest: false,
          boundaries: boundaries.slice(),
          splitStationIds,
          splitStationNames,
          tickets: splitTickets
        });
      }
    }

    if (splits.length > 0) {
      splits[splits.length - 1].isCheapest = true;
    }

    const hasValidSolution = (!hasStopoverConstraint && (hasFiniteThrough || splits.length > 0)) ||
      (hasFiniteThrough && throughSatisfiesStopover) ||
      splits.length > 0;
    const infeasibleReason = (hasStopoverConstraint && !hasValidSolution)
      ? diagnoseStopoverInfeasibility(routeResult, constraintState, options, md)
      : null;

    const cheapestSplitFare = splits.length > 0
      ? splits[splits.length - 1].totalFare
      : ((hasValidSolution && hasFiniteThrough) ? throughFareRaw : null);
    const hasCheaperSplit = splits.length > 0 && hasFiniteThrough && splits[splits.length - 1].totalFare < throughFareRaw;
    const maxSavings = (hasCheaperSplit && splits[splits.length - 1].savings > 0)
      ? splits[splits.length - 1].savings
      : 0;

    return {
      success: true,
      throughFare: hasFiniteThrough ? throughFareRaw : 0,
      hasCheaperSplit,
      cheapestSplitFare,
      maxSavings,
      hasStopoverConstraint,
      hasValidSolution,
      throughSatisfiesStopover: hasStopoverConstraint ? (hasFiniteThrough && throughSatisfiesStopover) : hasFiniteThrough,
      resolvedStopoverRanges: hasStopoverConstraint ? constraintState.ranges : [],
      infeasibleReason,
      splits
    };
  }

  /**
   * DPテーブル上の同額最安経路をタイブレーカー順に最大 maxPaths 件列挙する
   */
  function collectEqualBestDpPaths(k, N, dp, tie, subFareTable, stride, nodeJunctionScore, INF, maxPaths = 64) {
    const targetCost = dp[k][N];
    if (!Number.isFinite(targetCost) || targetCost >= INF) return [];

    const results = [];
    const queue = [{
      m: k,
      node: N,
      suffix: [N],
      suffixTie: 0,
      estTotalTie: tie[k][N]
    }];

    const MAX_QUEUE = 500;
    while (queue.length > 0 && results.length < maxPaths) {
      // estTotalTie 最小の要素を取り出す
      let minIdx = 0;
      for (let q = 1; q < queue.length; q++) {
        if (queue[q].estTotalTie < queue[minIdx].estTotalTie) minIdx = q;
      }
      const cur = queue.splice(minIdx, 1)[0];

      if (cur.m === 1) {
        results.push([0, ...cur.suffix]);
        continue;
      }

      const dpPrev = dp[cur.m - 1];
      const tiePrev = tie[cur.m - 1];
      const targetSubCost = dp[cur.m][cur.node];
      const nextItems = [];

      for (let i = cur.m - 1; i < cur.node; i++) {
        const prevCost = dpPrev[i];
        if (prevCost >= INF) continue;
        if (prevCost + subFareTable[i * stride + cur.node] === targetSubCost) {
          const len = cur.node - i;
          const edgeTie = len * len - nodeJunctionScore[i] * 2.0;
          const nextSuffixTie = cur.suffixTie + edgeTie;
          nextItems.push({
            m: cur.m - 1,
            node: i,
            suffix: [i, ...cur.suffix],
            suffixTie: nextSuffixTie,
            estTotalTie: tiePrev[i] + nextSuffixTie
          });
        }
      }

      nextItems.sort((a, b) => a.estTotalTie - b.estTotalTie);
      for (let n = 0; n < nextItems.length; n++) {
        if (queue.length < MAX_QUEUE) {
          queue.push(nextItems[n]);
        } else {
          // キュー上限時は最良の候補だけを置換判定
          let worstIdx = 0;
          for (let q = 1; q < queue.length; q++) {
            if (queue[q].estTotalTie > queue[worstIdx].estTotalTie) worstIdx = q;
          }
          if (nextItems[n].estTotalTie < queue[worstIdx].estTotalTie) {
            queue[worstIdx] = nextItems[n];
          }
        }
      }
    }

    return results;
  }

  /**
   * 0分割（通し1枚）〜最大分割（min(maxSplits, N)）までの全分割数と、
   * 各分割数における同額最安の複数分割パターン（最大 maxPatternsPerSplit 件）を厳密評価して返却する
   */
  function findAllSplitPatterns(routeResult, options = {}) {
    const fareType = options.fareType || 'adult';
    const maxSplitsOpt = (typeof options.maxSplits === 'number' && options.maxSplits >= 1) ? Math.floor(options.maxSplits) : 8;
    const maxPatternsPerSplit = (typeof options.maxPatternsPerSplit === 'number' && options.maxPatternsPerSplit >= 1)
      ? Math.floor(options.maxPatternsPerSplit)
      : 20;
    const skipGeometry = !!options.skipGeometry;
    const hasStopoverOpt = Array.isArray(options.stopoverRanges) && options.stopoverRanges.length > 0;

    if (options.allowOverlapAcrossSplits && !options._overlapResolved && routeResult && routeResult.success) {
      const mdDual = options._masterData || resolveMasterData(options);
      const { oneWayRoute, legwiseRoute } = buildDualSplitRoutes(routeResult, options, mdDual);

      const resOneWay = oneWayRoute
        ? findAllSplitPatterns(oneWayRoute, {
            ...options,
            allowOverlapAcrossSplits: false,
            _overlapResolved: true,
            suggestShinkansenBypass: false,
            _masterData: mdDual
          })
        : null;
      const resOverlap = legwiseRoute
        ? findAllSplitPatterns(legwiseRoute, {
            ...options,
            allowOverlapAcrossSplits: false,
            _overlapResolved: true,
            enforceNoInternalOverlap: true,
            suggestShinkansenBypass: false,
            _masterData: mdDual
          })
        : null;

      const refThrough = (resOneWay && resOneWay.success && Number.isFinite(resOneWay.throughFare) && resOneWay.throughFare > 0)
        ? resOneWay.throughFare
        : 0;
      const hasRefThrough = refThrough > 0;

      const oneWayLevelMap = new Map();
      if (resOneWay && resOneWay.success && Array.isArray(resOneWay.levels)) {
        for (const lv of resOneWay.levels) {
          oneWayLevelMap.set(lv.splitCount, lv);
        }
      }
      const overlapLevelMap = new Map();
      if (resOverlap && resOverlap.success && Array.isArray(resOverlap.levels)) {
        for (const lv of resOverlap.levels) {
          if (lv.splitCount >= 2) overlapLevelMap.set(lv.splitCount, lv);
        }
      }

      const allCounts = Array.from(new Set([...oneWayLevelMap.keys(), ...overlapLevelMap.keys()])).sort((a, b) => a - b);
      const mergedLevels = [];
      let bestFareSoFar = Infinity;

      for (const sc of allCounts) {
        const owLv = oneWayLevelMap.get(sc);
        const ovLv = overlapLevelMap.get(sc);
        let chosen = null;
        let usesOverlap = false;
        let chosenRoute = oneWayRoute;

        if (owLv && ovLv) {
          if (ovLv.bestFare < owLv.bestFare) {
            chosen = ovLv;
            usesOverlap = true;
            chosenRoute = legwiseRoute;
          } else {
            chosen = owLv;
          }
        } else if (owLv) {
          chosen = owLv;
        } else if (ovLv) {
          chosen = ovLv;
          usesOverlap = true;
          chosenRoute = legwiseRoute;
        }

        if (!chosen || !Number.isFinite(chosen.bestFare)) continue;
        // 通し(splitCount===1)以外は直前までの最安より厳密に安い場合のみ採用
        if (mergedLevels.length > 0 && chosen.bestFare >= bestFareSoFar) continue;

        const prevBest = bestFareSoFar;
        bestFareSoFar = chosen.bestFare;
        const hasPrev = mergedLevels.length > 0 && Number.isFinite(prevBest);

        const taggedPatterns = (chosen.patterns || []).map(pat => ({
          ...pat,
          usesOverlapRoute: usesOverlap,
          route: chosenRoute,
          diffFromThrough: hasRefThrough ? (pat.totalFare - refThrough) : 0,
          savings: hasRefThrough ? (refThrough - pat.totalFare) : 0
        }));

        mergedLevels.push({
          ...chosen,
          usesOverlapRoute: usesOverlap,
          route: chosenRoute,
          diffFromThrough: hasRefThrough ? (chosen.bestFare - refThrough) : 0,
          savings: hasRefThrough ? (refThrough - chosen.bestFare) : 0,
          diffFromPrev: hasPrev ? (chosen.bestFare - prevBest) : 0,
          savingsFromPrev: hasPrev ? (prevBest - chosen.bestFare) : 0,
          isCheapestOverall: false,
          patterns: taggedPatterns
        });
      }

      const lastMerged = mergedLevels[mergedLevels.length - 1];
      if (lastMerged) {
        lastMerged.isCheapestOverall = true;
      }

      const oneWayCheapest = (resOneWay && resOneWay.hasValidSolution && Number.isFinite(resOneWay.cheapestSplitFare))
        ? resOneWay.cheapestSplitFare
        : null;
      const overlapCheapest = (resOverlap && resOverlap.hasValidSolution && Number.isFinite(resOverlap.cheapestSplitFare))
        ? resOverlap.cheapestSplitFare
        : null;

      const hasValidMerged = !hasStopoverOpt || mergedLevels.length > 0;
      if (mergedLevels.length === 0 && hasStopoverOpt) {
        const diagRoute = oneWayRoute || legwiseRoute || routeResult;
        const diagResolution = resolveStopoverRanges(diagRoute, options.stopoverRanges, mdDual.stations);
        const infeasibleReason = (diagResolution.valid && diagRoute.fareRules)
          ? diagnoseStopoverInfeasibility(diagRoute, { active: true, valid: true, ranges: diagResolution.ranges }, options, mdDual)
          : (resOneWay && resOneWay.infeasibleReason) || (resOverlap && resOverlap.infeasibleReason) || {
              code: 'NO_VALID_SPLIT',
              message: '条件を満たす分割案を構成できませんでした。',
              canBypassWithShinkansen: false,
              shinkansenBypassSuggestions: []
            };
        return {
          success: true,
          fareType,
          throughFare: refThrough,
          hasCheaperSplit: false,
          cheapestSplitFare: null,
          maxSavings: 0,
          hasStopoverConstraint: true,
          hasValidSolution: false,
          throughSatisfiesStopover: false,
          resolvedStopoverRanges: diagResolution.ranges || [],
          infeasibleReason,
          usesOverlapRoute: false,
          oneWayCheapestFare: oneWayCheapest,
          overlapCheapestFare: overlapCheapest,
          savingsVsOneWay: 0,
          overlapRouteResult: legwiseRoute || null,
          levels: []
        };
      }

      const cheapestFinal = lastMerged ? lastMerged.bestFare : (hasStopoverOpt ? null : refThrough);
      const usesOverlapFinal = !!(lastMerged && lastMerged.usesOverlapRoute);
      const savingsVsOneWay = (usesOverlapFinal && oneWayCheapest !== null && cheapestFinal !== null)
        ? Math.max(0, oneWayCheapest - cheapestFinal)
        : 0;

      return {
        success: mergedLevels.length > 0 || !hasStopoverOpt,
        fareType,
        throughFare: refThrough,
        hasCheaperSplit: !!(hasValidMerged && hasRefThrough && cheapestFinal !== null && cheapestFinal < refThrough),
        cheapestSplitFare: cheapestFinal,
        maxSavings: (hasValidMerged && hasRefThrough && cheapestFinal !== null && cheapestFinal < refThrough) ? (refThrough - cheapestFinal) : 0,
        hasStopoverConstraint: hasStopoverOpt,
        hasValidSolution: hasValidMerged && mergedLevels.length > 0,
        throughSatisfiesStopover: !!(resOneWay && resOneWay.throughSatisfiesStopover),
        resolvedStopoverRanges: (resOneWay && resOneWay.resolvedStopoverRanges && resOneWay.resolvedStopoverRanges.length > 0)
          ? resOneWay.resolvedStopoverRanges
          : ((resOverlap && resOverlap.resolvedStopoverRanges) || []),
        infeasibleReason: null,
        usesOverlapRoute: usesOverlapFinal,
        oneWayCheapestFare: oneWayCheapest,
        overlapCheapestFare: overlapCheapest,
        savingsVsOneWay,
        overlapRouteResult: legwiseRoute || null,
        levels: mergedLevels
      };
    }

    const enforceNoInternalOverlap = !!options.enforceNoInternalOverlap;
    const throughAvailable = routeResult && routeResult.isOneWayTrip !== false && routeResult.fareRules && routeResult.fareRules.isAvailable !== false;
    const throughFareRaw = (throughAvailable && routeResult.fareRules) ? getTicketPrice(routeResult.fareRules, fareType) : Infinity;
    const throughFare = Number.isFinite(throughFareRaw) ? throughFareRaw : 0;
    const canSearchOverlapSplits = enforceNoInternalOverlap && routeResult && routeResult.isOneWayTrip === false;

    if (!routeResult || !routeResult.success || !Array.isArray(routeResult.fullSegments) || routeResult.fullSegments.length < 1 ||
        (!canSearchOverlapSplits && (routeResult.isOneWayTrip === false || !routeResult.fareRules || routeResult.fareRules.isAvailable === false || !Number.isFinite(throughFareRaw))) ||
        (canSearchOverlapSplits && routeResult.fullSegments.length < 2)) {
      let infeasibleReason = null;
      if (hasStopoverOpt) {
        const mdEarly = resolveMasterData(options);
        const earlyResolution = resolveStopoverRanges(routeResult, options.stopoverRanges, mdEarly.stations);
        if (routeResult && routeResult.isOneWayTrip !== false && earlyResolution.valid && routeResult.fareRules && routeResult.fareRules.isSuburbanOnly === true) {
          infeasibleReason = diagnoseStopoverInfeasibility(routeResult, { active: true, valid: true, ranges: earlyResolution.ranges }, options, mdEarly);
        } else {
          infeasibleReason = {
            code: (routeResult && routeResult.isOneWayTrip === false) ? 'NOT_ONE_WAY_TRIP' : 'UNAVAILABLE_ROUTE',
            message: 'この経路は途中下車し放題制約付きの分割比較を行えません。',
            canBypassWithShinkansen: false,
            shinkansenBypassSuggestions: []
          };
        }
      }
      return {
        success: false,
        fareType,
        throughFare,
        hasCheaperSplit: false,
        cheapestSplitFare: hasStopoverOpt ? null : throughFare,
        maxSavings: 0,
        hasStopoverConstraint: hasStopoverOpt,
        hasValidSolution: false,
        throughSatisfiesStopover: false,
        resolvedStopoverRanges: [],
        infeasibleReason,
        levels: []
      };
    }

    const ctx = prepareSplitSearchContext(routeResult, { ...options, fareType, maxSplits: maxSplitsOpt });
    const {
      md, stations, N, maxSplits, nodeIds, keySplitIndices, nodeJunctionScore,
      stride, subFareTable, INF, dp, tie, prevIdx, exactCache, directShortestCache, getExactSubFare,
      constraintState, maxValidEnd, throughSatisfiesStopover
    } = ctx;

    const zoneSnapCtx = {
      routeResult,
      options: {
        fareType,
        cache: exactCache,
        directShortestCache,
        _masterData: md,
        constraintState,
        maxValidEnd,
        skipMarsString: true
      }
    };

    const hasStopoverConstraint = !!(constraintState && constraintState.active);
    if (hasStopoverConstraint && !constraintState.valid) {
      return {
        success: true,
        fareType,
        throughFare: throughFareRaw,
        hasCheaperSplit: false,
        cheapestSplitFare: null,
        maxSavings: 0,
        hasStopoverConstraint: true,
        hasValidSolution: false,
        throughSatisfiesStopover: false,
        resolvedStopoverRanges: [],
        infeasibleReason: constraintState.errorReason,
        levels: []
      };
    }

    const hasFiniteThrough = Number.isFinite(throughFareRaw);
    const throughValidDays = (routeResult.fareRules && routeResult.fareRules.validityDays) ? routeResult.fareRules.validityDays : 1;
    const throughStopover = !!(routeResult.fareRules && routeResult.fareRules.stopoverAllowed);
    if (!skipGeometry && (!routeResult.geometryLatlngs || routeResult.geometryLatlngs.length === 0)) {
      attachSliceGeometry(routeResult, md.stations, md.lines, md.tracks);
    }

    const levels = [];
    if (hasFiniteThrough && (!hasStopoverConstraint || throughSatisfiesStopover)) {
      const throughTicket = annotateTicketStopoverCoverage({
        role: 'single',
        isSplitSlice: false,
        sliceStart: 0,
        sliceEnd: N,
        label: `乗車券（${routeResult.deptName || ''} → ${routeResult.destName || ''}）`,
        typeName: '普通乗車券',
        quantity: 1,
        unitFare: throughFareRaw,
        subtotalFare: throughFareRaw,
        fare: throughFareRaw,
        deptId: routeResult.deptId,
        destId: routeResult.destId,
        deptName: routeResult.deptName,
        destName: routeResult.destName,
        totalKm: routeResult.totalKm,
        validDays: throughValidDays,
        stopoverAllowed: throughStopover,
        stopoverStations: [],
        stopoverTargetIds: [],
        extensionDropStation: null,
        description: '',
        routeResult
      }, 0, N, constraintState, nodeIds, stations);

      levels.push({
        splitCount: 1,
        splitBreaks: 0,
        bestFare: throughFareRaw,
        totalFare: throughFareRaw,
        diffFromThrough: 0,
        savings: 0,
        diffFromPrev: 0,
        savingsFromPrev: 0,
        isCheapestOverall: false,
        patterns: [{
          boundaries: [0, N],
          patternKey: `0,${N}`,
          splitStationIds: [],
          splitStationNames: [],
          totalFare: throughFareRaw,
          diffFromThrough: 0,
          savings: 0,
          tickets: [throughTicket]
        }]
      });
    }

    // パレート最適（厳密単調減少）フィルタ: 直前までの最安より厳密に安い場合のみ採用
    let bestFareSoFar = (hasFiniteThrough && (!hasStopoverConstraint || throughSatisfiesStopover)) ? throughFareRaw : Infinity;

    for (let k = 2; k <= maxSplits; k++) {
      if (prevIdx[k][N] === -1) continue;

      const candidateMap = new Map();
      const seenRawKeys = new Set();
      const registerCandidate = (boundaries) => {
        if (!Array.isArray(boundaries) || boundaries.length !== k + 1) return;
        const rawKey = boundaries.join(',');
        if (seenRawKeys.has(rawKey)) return;
        seenRawKeys.add(rawKey);
        const snapped = snapSplitBoundariesToZones(routeResult, boundaries, zoneSnapCtx.options).boundaries;
        const key = snapped.join(',');
        if (candidateMap.has(key)) return;
        let exactTotalFare = 0;
        for (let m = 0; m < k; m++) {
          const subF = getExactSubFare(snapped[m], snapped[m + 1]);
          if (!Number.isFinite(subF)) return;
          exactTotalFare += subF;
        }
        candidateMap.set(key, { boundaries: snapped.slice(), key, exactTotalFare });
      };

      // 1. DP同額経路をタイブレーカー順に列挙
      const dpPaths = collectEqualBestDpPaths(k, N, dp, tie, subFareTable, stride, nodeJunctionScore, INF, 64);
      for (const path of dpPaths) {
        registerCandidate(path);
      }

      // 2. 先頭DPパスに対する座標降下局所最適化
      if (dpPaths.length > 0) {
        const refined = refineSplitBoundariesLocally(dpPaths[0], k, N, keySplitIndices, nodeJunctionScore, getExactSubFare, zoneSnapCtx);
        registerCandidate(refined);
      }

      // 3. k === 2（1分割）時は全重要境界・近傍候補・短経路全駅を厳密評価（特定都区市内等による概算との差を吸収）
      if (k === 2) {
        const dpBest2 = dp[2][N];
        if (N <= 60) {
          for (let p = 1; p < N; p++) {
            registerCandidate([0, p, N]);
          }
        } else {
          for (const p of keySplitIndices) {
            registerCandidate([0, p, N]);
          }
          for (let p = 1; p < N; p++) {
            const est = subFareTable[p] + subFareTable[p * stride + N];
            if (est <= dpBest2 + 500) {
              registerCandidate([0, p, N]);
            }
          }
        }
      }

      // 4. 暫定厳密最安パターン群から境界±2駅・keySplitIndicesの同額近傍を拡張探索
      let minExactFare = Infinity;
      for (const c of candidateMap.values()) {
        if (c.exactTotalFare < minExactFare) minExactFare = c.exactTotalFare;
      }
      if (Number.isFinite(minExactFare) && k >= 3) {
        const seeds = Array.from(candidateMap.values())
          .filter(c => c.exactTotalFare === minExactFare)
          .slice(0, 8);
        for (const seed of seeds) {
          for (let m = 1; m < k; m++) {
            const left = seed.boundaries[m - 1];
            const right = seed.boundaries[m + 1];
            const curP = seed.boundaries[m];
            const candPs = new Set();
            for (let p = Math.max(left + 1, curP - 2); p <= Math.min(right - 1, curP + 2); p++) {
              if (p !== curP) candPs.add(p);
            }
            for (const kp of keySplitIndices) {
              if (kp > left && kp < right && kp !== curP) candPs.add(kp);
            }
            for (const candP of candPs) {
              const nextB = seed.boundaries.slice();
              nextB[m] = candP;
              registerCandidate(nextB);
            }
          }
        }
        // もし拡張中にさらに安いパターンが見つかったら minExactFare を更新
        for (const c of candidateMap.values()) {
          if (c.exactTotalFare < minExactFare) minExactFare = c.exactTotalFare;
        }
      }

      if (!Number.isFinite(minExactFare) || minExactFare >= bestFareSoFar) continue;

      const winners = Array.from(candidateMap.values()).filter(c => c.exactTotalFare === minExactFare);
      if (winners.length === 0) continue;

      const prevBestFare = bestFareSoFar;
      bestFareSoFar = minExactFare;

      // 決定論的ソート: 1) 分割駅の接続/境界スコア合計(降順), 2) 区間長バランス(昇順), 3) インデックス辞書順
      winners.sort((a, b) => {
        let juncA = 0;
        let juncB = 0;
        let balA = 0;
        let balB = 0;
        for (let m = 1; m < k; m++) {
          juncA += nodeJunctionScore[a.boundaries[m]];
          juncB += nodeJunctionScore[b.boundaries[m]];
        }
        if (juncA !== juncB) return juncB - juncA;
        for (let m = 0; m < k; m++) {
          const la = a.boundaries[m + 1] - a.boundaries[m];
          const lb = b.boundaries[m + 1] - b.boundaries[m];
          balA += la * la;
          balB += lb * lb;
        }
        if (balA !== balB) return balA - balB;
        for (let m = 1; m < k; m++) {
          if (a.boundaries[m] !== b.boundaries[m]) return a.boundaries[m] - b.boundaries[m];
        }
        return 0;
      });

      const cappedWinners = winners.slice(0, maxPatternsPerSplit);
      const patterns = cappedWinners.map(w => {
        const splitTickets = [];
        for (let m = 0; m < k; m++) {
          const subT = buildExactSubTicket(routeResult, w.boundaries[m], w.boundaries[m + 1], {
            fareType,
            buildGeometry: !skipGeometry,
            cache: exactCache,
            directShortestCache,
            _masterData: md
          });
          splitTickets.push(annotateTicketStopoverCoverage(
            { ...subT },
            w.boundaries[m],
            w.boundaries[m + 1],
            constraintState,
            nodeIds,
            stations
          ));
        }
        const splitStationIds = w.boundaries.slice(1, -1).map(idx => nodeIds[idx]);
        const splitStationNames = splitStationIds.map(id => (stations[id] && stations[id].name) || id);
        return {
          boundaries: w.boundaries.slice(),
          patternKey: w.key,
          splitStationIds,
          splitStationNames,
          totalFare: minExactFare,
          diffFromThrough: hasFiniteThrough ? (minExactFare - throughFareRaw) : 0,
          savings: hasFiniteThrough ? (throughFareRaw - minExactFare) : 0,
          tickets: splitTickets
        };
      });

      const hasPrevLevel = levels.length > 0 && Number.isFinite(prevBestFare);
      levels.push({
        splitCount: k,
        splitBreaks: k - 1,
        bestFare: minExactFare,
        totalFare: minExactFare,
        diffFromThrough: hasFiniteThrough ? (minExactFare - throughFareRaw) : 0,
        savings: hasFiniteThrough ? (throughFareRaw - minExactFare) : 0,
        diffFromPrev: hasPrevLevel ? (minExactFare - prevBestFare) : 0,
        savingsFromPrev: hasPrevLevel ? (prevBestFare - minExactFare) : 0,
        isCheapestOverall: false,
        patterns
      });
    }

    const lastLevel = levels[levels.length - 1];
    if (lastLevel) {
      lastLevel.isCheapestOverall = true;
    }

    const hasValidSolution = !hasStopoverConstraint || levels.length > 0;
    const infeasibleReason = (hasStopoverConstraint && !hasValidSolution)
      ? diagnoseStopoverInfeasibility(routeResult, constraintState, options, md)
      : null;

    return {
      success: true,
      fareType,
      throughFare: hasFiniteThrough ? throughFareRaw : 0,
      hasCheaperSplit: hasValidSolution && hasFiniteThrough && bestFareSoFar < throughFareRaw,
      cheapestSplitFare: (hasValidSolution && Number.isFinite(bestFareSoFar)) ? bestFareSoFar : null,
      maxSavings: (hasValidSolution && hasFiniteThrough && bestFareSoFar < throughFareRaw) ? (throughFareRaw - bestFareSoFar) : 0,
      hasStopoverConstraint,
      hasValidSolution,
      throughSatisfiesStopover: hasStopoverConstraint ? throughSatisfiesStopover : true,
      resolvedStopoverRanges: hasStopoverConstraint ? constraintState.ranges : [],
      infeasibleReason,
      levels
    };
  }

  /**
   * 複数の任意途中駅インデックス（splitIndices）で区間分割した場合の運賃・有効日数・途中下車可否を厳密計算
   */
  function evaluateManualSplitAtStations(routeResult, splitIndices, options = {}) {
    const fareType = options.fareType || 'adult';
    const skipGeometry = !!options.skipGeometry;

    if (!routeResult || !routeResult.success || !Array.isArray(routeResult.fullSegments) || routeResult.fullSegments.length < 2) {
      return { success: false, error: '分割可能な経路がありません。' };
    }
    if (routeResult.isOneWayTrip === false || !routeResult.fareRules || routeResult.fareRules.isAvailable === false) {
      return { success: false, error: '重複区間または発売不可区間を含む経路は分割できません。' };
    }

    const segs = routeResult.fullSegments;
    const N = segs.length;
    const rawList = Array.isArray(splitIndices) ? splitIndices : [splitIndices];
    if (rawList.length === 0) {
      return { success: false, error: '有効な途中駅が選択されていません。' };
    }
    for (const idx of rawList) {
      if (!Number.isInteger(idx) || idx < 1 || idx >= N) {
        return { success: false, error: '有効な途中駅が選択されていません。' };
      }
    }

    const sortedIndices = Array.from(new Set(rawList)).sort((a, b) => a - b);
    const md = options._masterData || resolveMasterData(options);
    const { stations } = md;
    const nodeIds = [segs[0].from, ...segs.map(s => s.to)];
    const requestedSplitIndices = sortedIndices.slice();
    const requestedSplitStationIds = requestedSplitIndices.map(idx => nodeIds[idx]);
    const requestedSplitStationNames = requestedSplitStationIds.map(id => (stations[id] && stations[id].name) || id);

    const throughFareRaw = getTicketPrice(routeResult.fareRules, fareType);
    if (!Number.isFinite(throughFareRaw)) {
      return { success: false, error: '通し運賃を取得できませんでした。' };
    }

    const localCache = options.cache || new Map();
    const localDirectCache = options.directShortestCache || new Map();
    const adjustForCityZones = options.adjustForCityZones !== false;

    const rawBoundaries = [0, ...sortedIndices, N];
    let boundaries = rawBoundaries;
    let zoneAdjustments = [];
    if (adjustForCityZones) {
      const snapped = snapSplitBoundariesToZones(routeResult, rawBoundaries, {
        fareType,
        cache: localCache,
        directShortestCache: localDirectCache,
        _masterData: md,
        skipMarsString: true
      });
      boundaries = snapped.boundaries;
      zoneAdjustments = snapped.adjustments;
    }

    const adjustedSplitIndices = boundaries.slice(1, -1);
    const splitStationIds = adjustedSplitIndices.map(idx => nodeIds[idx]);
    const splitStationNames = splitStationIds.map(id => (stations[id] && stations[id].name) || id);
    const hasZoneAdjustment = zoneAdjustments.length > 0;

    const evalOpts = {
      fareType,
      buildGeometry: !skipGeometry,
      cache: localCache,
      directShortestCache: localDirectCache,
      _masterData: md
    };

    const tickets = [];
    let totalFare = 0;

    for (let m = 0; m < boundaries.length - 1; m++) {
      const rawT = buildExactSubTicket(routeResult, boundaries[m], boundaries[m + 1], evalOpts);
      if (!rawT || !Number.isFinite(rawT.fare) ||
          (rawT.routeResult && rawT.routeResult.fareRules && rawT.routeResult.fareRules.isAvailable === false)) {
        return {
          success: false,
          isUnavailable: true,
          requestedSplitIndices,
          requestedSplitStationIds,
          requestedSplitStationNames,
          splitIdx: adjustedSplitIndices[0],
          splitStationId: splitStationIds[0],
          splitStationName: splitStationNames[0],
          splitIndices: adjustedSplitIndices,
          splitStationIds,
          splitStationNames,
          zoneAdjustments,
          hasZoneAdjustment,
          throughFare: throughFareRaw,
          error: '選択した駅で区切ると発売不可区間を含むため計算できません。'
        };
      }
      totalFare += rawT.fare;
      tickets.push({ ...rawT, stopoverStations: [], stopoverTargetIds: [] });
    }

    return {
      success: true,
      requestedSplitIndices,
      requestedSplitStationIds,
      requestedSplitStationNames,
      splitIdx: adjustedSplitIndices[0],
      splitStationId: splitStationIds[0],
      splitStationName: splitStationNames[0],
      splitIndices: adjustedSplitIndices,
      splitStationIds,
      splitStationNames,
      boundaries,
      zoneAdjustments,
      hasZoneAdjustment,
      fareType,
      throughFare: throughFareRaw,
      totalFare,
      diffFromThrough: totalFare - throughFareRaw,
      savings: throughFareRaw - totalFare,
      firstTicket: tickets[0],
      secondTicket: tickets.length === 2 ? tickets[1] : null,
      tickets
    };
  }

  /**
   * 任意途中駅（splitIdx）で前半・後半に2分割した場合の運賃・有効日数・途中下車可否を厳密計算（後方互換ラッパー）
   */
  function evaluateManualSplitAtStation(routeResult, splitIdx, options = {}) {
    if (!Number.isInteger(splitIdx)) {
      return { success: false, error: '有効な途中駅が選択されていません。' };
    }
    return evaluateManualSplitAtStations(routeResult, [splitIdx], options);
  }

  /**
   * 訪問駅の近隣ジャンクション（接続・分岐駅）探索
   * 次数3以上または複数路線所属で、maxKm(45km)・maxHops(12)以内の駅を近い順に最大3駅返す
   */
  function findNearbyJunctions(graph, startId, stations, lines, maxHops = 12, maxKm = 45) {
    if (!graph || !stations || !stations[startId]) return [];
    const junctions = [];
    const visited = new Map();
    const queue = [{ id: startId, km: 0, hops: 0 }];
    visited.set(startId, 0);

    while (queue.length > 0) {
      queue.sort((a, b) => a.km - b.km);
      const curr = queue.shift();

      if (curr.id !== startId) {
        const st = stations[curr.id];
        if (st) {
          const neighbors = graph.get(curr.id) || [];
          const distinctLines = new Set(neighbors.map(e => e.lineId));
          // 次数3以上、または複数路線（新幹線以外を含む）
          if (neighbors.length >= 3 || distinctLines.size >= 2) {
            junctions.push({
              id: curr.id,
              name: st.name,
              km: Math.round(curr.km * 10) / 10,
              hops: curr.hops
            });
            if (junctions.length >= 3) break;
          }
        }
      }

      if (curr.hops >= maxHops || curr.km >= maxKm) continue;

      const edges = graph.get(curr.id) || [];
      for (const edge of edges) {
        const nextId = edge.to;
        const nextKm = curr.km + edge.dist;
        if (nextKm > maxKm) continue;
        if (!visited.has(nextId) || visited.get(nextId) > nextKm) {
          visited.set(nextId, nextKm);
          queue.push({ id: nextId, km: nextKm, hops: curr.hops + 1 });
        }
      }
    }

    return junctions;
  }

  /**
   * 101km超え・大都市近郊区間脱出の延長先探索
   */
  function findExtensionTargets(graph, deptId, midStops, endId, stations, lines, options, cachedSearchFn, baseRoute) {
    if (!graph || !stations || !stations[endId]) return [];
    const extTargets = [];
    const maxHops = 28;
    const maxKm = 150;
    const baseKm = (baseRoute && typeof baseRoute.totalKm === 'number') ? baseRoute.totalKm : 0;

    // 元の最短経路の最終区間路線（同一方向・直通路線上の延長を優先）
    const lastSection = (baseRoute && Array.isArray(baseRoute.sections) && baseRoute.sections.length > 0)
      ? baseRoute.sections[baseRoute.sections.length - 1]
      : null;
    const lastLineId = lastSection ? lastSection.lineId : null;
    const lastMarsName = lastSection ? lastSection.marsName : null;

    // 近郊区間完結ルートかどうかを判定（脱出前の不要なsearchMarsRoute呼び出しを抑制）
    const baseSuburbanArea = (baseRoute && baseRoute.fareRules && baseRoute.fareRules.isSuburbanOnly === true && !options.useShinkansen)
      ? baseRoute.fareRules.suburbanAreaName
      : null;

    const visited = new Map();
    const queue = [{
      id: endId,
      km: 0,
      priority: 0,
      hops: 0,
      sameLine: true,
      exitedSuburban: !baseSuburbanArea
    }];
    visited.set(endId, 0);

    // 既に通過した全駅は探索しない（後戻り防止）
    const basePassed = new Set((baseRoute && baseRoute.allStationIds) ? baseRoute.allStationIds : [deptId, ...midStops, endId]);
    const stopoverCheckIds = [...midStops, endId];

    while (queue.length > 0 && extTargets.length < 3) {
      if (options && options.checkTimeBudget && options.checkTimeBudget()) break;
      queue.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.km - b.km;
      });
      const curr = queue.shift();
      if (visited.has(curr.id) && visited.get(curr.id) < curr.priority - 1e-6) continue;

      if (curr.id !== endId) {
        const candId = curr.id;
        const candSt = stations[candId];
        // 近郊区間脱出済み かつ 総キロ101km超になり得る候補のみ経路探索を実行
        if (candSt && curr.exitedSuburban && (baseKm + curr.km > 99.0)) {
          const testRes = cachedSearchFn(deptId, stopoverCheckIds, candId, {
            searchMode: 'oneway',
            useShinkansen: options.useShinkansen
          });

          if (testRes && testRes.success && testRes.isOneWayTrip && testRes.fareRules) {
            if (testRes.fareRules.stopoverAllowed === true) {
              if (canStopoverAndDrop(testRes, midStops, endId, stations)) {
                extTargets.push({
                  id: candId,
                  name: candSt.name,
                  routeResult: testRes,
                  km: testRes.totalKm
                });
                // 最初に途中下車可能が成立した境界直後の駅を候補として確定（無駄な遠買い防止）
                break;
              }
            }
          }
        }
      }

      if (curr.hops >= maxHops || curr.km >= maxKm) continue;

      const edges = graph.get(curr.id) || [];
      for (const edge of edges) {
        if (!options.useShinkansen && (edge.isShinkansen || (edge.lineId && edge.lineId.startsWith('shinkansen-')))) continue;
        if (basePassed.has(edge.to) && edge.to !== endId) continue;

        const nextKm = curr.km + edge.dist;
        if (nextKm > maxKm) continue;

        const isSameSectionLine = !lastLineId || edge.lineId === lastLineId || (lastMarsName && edge.marsName === lastMarsName);
        const nextSameLine = curr.sameLine && isSameSectionLine;
        const nextPriority = nextKm + (nextSameLine ? 0 : 3.0);

        if (!visited.has(edge.to) || visited.get(edge.to) > nextPriority + 1e-6) {
          let nextExited = curr.exitedSuburban;
          if (!nextExited && FareEngine && FareEngine.evaluateSuburbanArea) {
            const subRes = FareEngine.evaluateSuburbanArea(
              [{ lineId: edge.lineId, lineName: edge.lineName, isShinkansen: edge.isShinkansen, from: curr.id, to: edge.to }],
              [curr.id, edge.to],
              stations,
              lines,
              [{ lineId: edge.lineId, lineName: edge.lineName, isShinkansen: edge.isShinkansen, from: curr.id, to: edge.to }]
            );
            if (!subRes.isSuburbanOnly || (baseSuburbanArea && subRes.areaName !== baseSuburbanArea)) {
              nextExited = true;
            }
          } else if (!nextExited && (!FareEngine || !FareEngine.evaluateSuburbanArea)) {
            nextExited = true;
          }

          visited.set(edge.to, nextPriority);
          queue.push({
            id: edge.to,
            km: nextKm,
            priority: nextPriority,
            hops: curr.hops + 1,
            sameLine: nextSameLine,
            exitedSuburban: nextExited
          });
        }
      }
    }

    return extTargets;
  }

  /**
   * 新幹線1区間組み込みによる大都市近郊区間解除の候補探索（上位最大2件を返却）
   */
  function findSuburbanBypassesWithShinkansen(deptId, midStops, destId, baseRoute, stations, cachedSearchFn, options = {}) {
    if (!FareRulesData) initDependencies();
    if (!baseRoute || !baseRoute.success || !baseRoute.fareRules) return [];
    if (baseRoute.fareRules.isSuburbanOnly !== true) return [];
    if (baseRoute.totalKm < 90) return []; // 100km超えまたはその境界付近のみ対象

    // タイムアウト安全チェック
    if (options.checkTimeBudget && options.checkTimeBudget()) return [];

    const allNodes = baseRoute.allStationIds || [];
    const nodeIndexMap = new Map();
    allNodes.forEach((id, idx) => {
      if (!nodeIndexMap.has(id)) nodeIndexMap.set(id, idx);
    });

    // 1. エリア自動判定: baseRoute 上の駅の緯度経度・駅IDから関係エリアを判定
    const hasTokyoArea = allNodes.some(id => {
      const st = stations[id];
      if (!st) return false;
      return (st.lat >= 34.8 && st.lat <= 36.8 && st.lng >= 138.5 && st.lng <= 141.2);
    }) || allNodes.some(id => ['tokyo', 'shinagawa', 'ueno', 'omiya', 'chiba', 'mitaka', 'narita', 'choshi', 'yokohama', 'odawara', 'atami'].includes(id));

    const hasKansaiArea = allNodes.some(id => {
      const st = stations[id];
      if (!st) return false;
      return (st.lat >= 34.0 && st.lat <= 35.6 && st.lng >= 134.5 && st.lng <= 136.5);
    }) || allNodes.some(id => ['shin-osaka', 'osaka', 'kyoto', 'shin-kobe', 'sannomiya', 'tennoji'].includes(id));

    const hasKyushuArea = allNodes.some(id => {
      const st = stations[id];
      if (!st) return false;
      return (st.lat >= 31.0 && st.lat <= 34.2 && st.lng >= 129.5 && st.lng <= 132.0);
    }) || allNodes.some(id => ['kokura', 'hakata', 'tosu', 'kurume'].includes(id));

    const hasSendaiArea = allNodes.some(id => {
      const st = stations[id];
      if (!st) return false;
      return (st.lat >= 37.5 && st.lat <= 39.0 && st.lng >= 140.0 && st.lng <= 141.5);
    }) || allNodes.some(id => ['sendai', 'st-fg858s', 'fukushima', 'koriyama'].includes(id));

    const hasNiigataArea = allNodes.some(id => {
      const st = stations[id];
      if (!st) return false;
      return (st.lat >= 37.0 && st.lat <= 38.5 && st.lng >= 138.5 && st.lng <= 139.5);
    }) || allNodes.some(id => ['niigata', 'st-h22od', 'nagaoka'].includes(id));

    const maxLegCost = Math.min(Math.max(baseRoute.totalKm * 1.8, 220), baseRoute.totalKm > 350 ? 280 : 400);
    const baseFare = getTicketPrice(baseRoute.fareRules, options.fareType || 'adult');
    const isLoop = (deptId === destId);
    const isIdealBypass = (b) => {
      if (b.isSeparate || !b.isSingleCompany) return false;
      if (!isLoop && Number.isFinite(baseFare) && baseFare > 0) {
        return b.fare <= baseFare && b.routeResult.totalKm <= baseRoute.totalKm * 1.05;
      }
      // ループ経路（directShortestKm=0でbaseFare=0）は過大迂回でなくキロ増分が5%以内なら理想バイパス
      return baseRoute.totalKm <= 380 && b.routeResult.totalKm <= baseRoute.totalKm * 1.05;
    };

    const bypassCandidates = [];

    // パターン1: 既存ルートの通過駅に新幹線ペアが含まれている場合
    for (const pair of SUBURBAN_BYPASS_SHINKANSEN_PAIRS) {
      if (options.checkTimeBudget && options.checkTimeBudget()) break;

      // エリア外スキップ
      if (['kokura', 'hakata'].includes(pair.fromId) && !hasKyushuArea) continue;
      if (['shin-osaka', 'kyoto', 'shin-kobe'].includes(pair.fromId) && !hasKansaiArea) continue;
      if (['sendai', 'st-fg858s'].includes(pair.fromId) && !hasSendaiArea) continue;
      if (['niigata', 'st-h22od'].includes(pair.fromId) && !hasNiigataArea) continue;
      if (['tokyo', 'ueno', 'shinagawa', 'omiya', 'shin-yokohama'].includes(pair.fromId) && !hasTokyoArea) continue;

      if (nodeIndexMap.has(pair.fromId) && nodeIndexMap.has(pair.toId)) {
        const idxFrom = nodeIndexMap.get(pair.fromId);
        const idxTo = nodeIndexMap.get(pair.toId);
        if (idxFrom < idxTo) {
          const bypassRes = cachedSearchFn(deptId, midStops, destId, {
            searchMode: 'oneway',
            useShinkansen: true,
            shinkansenSegments: [{ fromId: pair.fromId, toId: pair.toId }],
            forceShinkansenOnlyInSegments: true,
            maxBacktrackAttempts: 2,
            maxLegCost: maxLegCost
          });

          if (bypassRes && bypassRes.success && bypassRes.isOneWayTrip && bypassRes.fareRules) {
            // 大迂回除外ガード: baseRoute.totalKm の 2.2倍を超える極端な大回りルートは除外
            if (bypassRes.totalKm > baseRoute.totalKm * 2.2) continue;

            if (bypassRes.fareRules.isSuburbanOnly === false && bypassRes.fareRules.stopoverAllowed === true) {
              if (canStopoverAll(bypassRes, midStops, stations)) {
                const fare = getTicketPrice(bypassRes.fareRules, options.fareType || 'adult');
                const isSep = isSeparateShinkansenBypassPair(pair.fromId, pair.toId);
                const isSingleCo = !bypassRes.fareRules.isInterCompany;
                bypassRes.shinkansenSegments = [{ fromId: pair.fromId, toId: pair.toId }];
                bypassRes.forceShinkansenOnlyInSegments = true;
                bypassRes.viaIds = midStops;
                const candidateObj = {
                  pair,
                  routeResult: bypassRes,
                  fare: fare,
                  effectiveFare: fare + (isSep ? SEPARATE_SHINKANSEN_EXPRESS_FEE : 0),
                  isSingleCompany: isSingleCo,
                  isSeparate: isSep
                };
                bypassCandidates.push(candidateObj);

                // 早期リターン（理想的なバイパス）
                if (isIdealBypass(candidateObj)) {
                  break;
                }
              }
            }
          }
        }
      }
    }

    // パターン2: 理想的なバイパスが見つからなかった場合、主要新幹線ペアを迂回増分が小さい順に試行
    if (!bypassCandidates.some(isIdealBypass)) {
      const insertCandidatePatterns = [];

      if (hasTokyoArea) {
        insertCandidatePatterns.push(
          { fromId: 'tokyo', toId: 'ueno', name: '東京〜上野', insertVias: ['tokyo', 'ueno'] },
          { fromId: 'ueno', toId: 'tokyo', name: '上野〜東京', insertVias: ['ueno', 'tokyo'] },
          { fromId: 'ueno', toId: 'omiya', name: '上野〜大宮', insertVias: ['ueno', 'omiya'] },
          { fromId: 'omiya', toId: 'ueno', name: '大宮〜上野', insertVias: ['omiya', 'ueno'] },
          { fromId: 'shinagawa', toId: 'tokyo', name: '品川〜東京', insertVias: ['shinagawa', 'tokyo'] },
          { fromId: 'tokyo', toId: 'shinagawa', name: '東京〜品川', insertVias: ['tokyo', 'shinagawa'] },
          { fromId: 'shinagawa', toId: 'shin-yokohama', name: '品川〜新横浜', insertVias: ['shinagawa', 'shin-yokohama'] },
          { fromId: 'shin-yokohama', toId: 'shinagawa', name: '新横浜〜品川', insertVias: ['shin-yokohama', 'shinagawa'] },
          { fromId: 'tokyo', toId: 'shin-yokohama', name: '東京〜新横浜', insertVias: ['tokyo', 'shin-yokohama'] },
          { fromId: 'shin-yokohama', toId: 'tokyo', name: '新横浜〜東京', insertVias: ['shin-yokohama', 'tokyo'] },
          { fromId: 'ueno', toId: 'tokyo', name: '上野〜東京（東北新幹線）', insertVias: ['nippori', 'ueno', 'tokyo'] },
          { fromId: 'tokyo', toId: 'ueno', name: '東京〜上野（東北新幹線）', insertVias: ['shinagawa', 'tokyo', 'ueno'] }
        );
      }
      if (hasKansaiArea) {
        insertCandidatePatterns.push(
          { fromId: 'shin-osaka', toId: 'shin-kobe', name: '新大阪〜新神戸', insertVias: ['shin-osaka', 'shin-kobe'] },
          { fromId: 'shin-kobe', toId: 'shin-osaka', name: '新神戸〜新大阪', insertVias: ['shin-kobe', 'shin-osaka'] }
        );
      }
      if (hasKyushuArea) {
        insertCandidatePatterns.push(
          { fromId: 'kokura', toId: 'hakata', name: '小倉〜博多', insertVias: ['kokura', 'hakata'] },
          { fromId: 'hakata', toId: 'kokura', name: '博多〜小倉', insertVias: ['hakata', 'kokura'] }
        );
      }
      if (hasSendaiArea) {
        insertCandidatePatterns.push(
          { fromId: 'sendai', toId: 'st-fg858s', name: '仙台〜白石蔵王', insertVias: ['sendai', 'st-fg858s'] },
          { fromId: 'st-fg858s', toId: 'sendai', name: '白石蔵王〜仙台', insertVias: ['st-fg858s', 'sendai'] }
        );
      }
      if (hasNiigataArea) {
        insertCandidatePatterns.push(
          { fromId: 'niigata', toId: 'st-h22od', name: '新潟〜燕三条', insertVias: ['niigata', 'st-h22od'] },
          { fromId: 'st-h22od', toId: 'niigata', name: '燕三条〜新潟', insertVias: ['st-h22od', 'niigata'] }
        );
      }

      // 全 (pat, pos) 候補を地理的迂回増分（detour）が小さい順に並べてから探索する
      const patternTasks = [];
      const fullSequence = [deptId, ...midStops, destId];

      for (const pat of insertCandidatePatterns) {
        if (deptId === pat.fromId || deptId === pat.toId || destId === pat.fromId || destId === pat.toId) continue;
        const isSepPat = isSeparateShinkansenBypassPair(pat.fromId, pat.toId);
        const helperPenalty = pat.insertVias.length > 2 ? 2.0 : 0;

        for (let k = 0; k <= midStops.length; k++) {
          const rawMid = [...midStops.slice(0, k), ...pat.insertVias, ...midStops.slice(k)];
          // 隣接重複の統合（例: midStopsに既にomiyaがある場合のueno->omiya）
          const candMid = rawMid.filter((id, idx) => idx === 0 || id !== rawMid[idx - 1]);
          // 発着駅との重複や非隣接重複（一筆書き不可）を事前除外
          if (candMid.some(id => id === deptId || id === destId)) continue;
          if (new Set(candMid).size !== candMid.length) continue;

          const u = fullSequence[k];
          const v = fullSequence[k + 1];
          const stU = stations[u];
          const stV = stations[v];
          let rawDetour = 9999;
          if (stU && stV) {
            const chain = [stU, ...pat.insertVias.map(id => stations[id]), stV];
            if (chain.every(Boolean)) {
              let chainDist = 0;
              for (let c = 0; c < chain.length - 1; c++) {
                chainDist += calcDistKm(chain[c], chain[c + 1]);
              }
              rawDetour = chainDist - calcDistKm(stU, stV);
            }
          }

          patternTasks.push({
            pat,
            candMid,
            detour: rawDetour,
            score: rawDetour + helperPenalty + (isSepPat ? 3.0 : 0)
          });
        }
      }

      // 地理的逸脱が小さい順にソート
      patternTasks.sort((a, b) => a.score - b.score);

      const seenCandMidKeys = new Set();
      let evalCount = 0;
      const MAX_PATTERN2_EVALS = baseRoute.totalKm > 250 ? 4 : 6;

      for (const task of patternTasks) {
        if (options.checkTimeBudget && options.checkTimeBudget()) break;
        if (evalCount >= MAX_PATTERN2_EVALS) break;

        const pat = task.pat;
        const candMid = task.candMid;
        const seg = { fromId: pat.fromId, toId: pat.toId };
        const taskKey = `${pat.fromId}-${pat.toId}::${candMid.join(',')}`;
        if (seenCandMidKeys.has(taskKey)) continue;
        seenCandMidKeys.add(taskKey);
        evalCount++;

        const bypassRes = cachedSearchFn(deptId, candMid, destId, {
          searchMode: 'oneway',
          useShinkansen: true,
          shinkansenSegments: [seg],
          forceShinkansenOnlyInSegments: true,
          maxBacktrackAttempts: 2,
          maxLegCost: maxLegCost
        });

        if (bypassRes && bypassRes.success && bypassRes.isOneWayTrip && bypassRes.fareRules) {
          // 大迂回除外ガード: baseRoute.totalKm の 2.2倍を超える極端な大回りルートは除外
          if (bypassRes.totalKm > baseRoute.totalKm * 2.2) continue;

          if (bypassRes.fareRules.isSuburbanOnly === false && bypassRes.fareRules.stopoverAllowed === true) {
            if (canStopoverAll(bypassRes, midStops, stations)) {
              const fare = getTicketPrice(bypassRes.fareRules, options.fareType || 'adult');
              const isSep = isSeparateShinkansenBypassPair(pat.fromId, pat.toId);
              const isSingleCo = !bypassRes.fareRules.isInterCompany;
              bypassRes.shinkansenSegments = [seg];
              bypassRes.forceShinkansenOnlyInSegments = true;
              bypassRes.viaIds = candMid;
              const candidateObj = {
                pair: { fromId: pat.fromId, toId: pat.toId, name: pat.name },
                routeResult: bypassRes,
                fare: fare,
                effectiveFare: fare + (isSep ? SEPARATE_SHINKANSEN_EXPRESS_FEE : 0),
                isSingleCompany: isSingleCo,
                isSeparate: isSep
              };
              bypassCandidates.push(candidateObj);

              // 早期リターン（理想的なバイパスが見つかったら即終了）
              if (isIdealBypass(candidateObj)) {
                break;
              }
            }
          }
        }
      }
    }

    if (bypassCandidates.length === 0) return [];

    // 重複排除（同じマルス経由・同じ運賃のものは1つにまとめる）
    const uniqueBypasses = new Map();
    for (const b of bypassCandidates) {
      const key = `${b.fare}::${b.routeResult.marsString || b.routeResult.totalKm}`;
      if (!uniqueBypasses.has(key)) {
        uniqueBypasses.set(key, b);
      }
    }

    // 各候補の実質コスト（特急券込み）を付与
    for (const b of uniqueBypasses.values()) {
      b.effectiveFare = b.fare + (b.isSeparate ? SEPARATE_SHINKANSEN_EXPRESS_FEE : 0);
    }

    // ソート: 実質コスト昇順 -> 運賃昇順 -> 元のルートからの営業キロ増分（totalKm - baseRoute.totalKm）昇順 -> 同一線扱い優先
    const sorted = Array.from(uniqueBypasses.values()).sort((a, b) => {
      if (a.effectiveFare !== b.effectiveFare) return a.effectiveFare - b.effectiveFare;
      if (a.fare !== b.fare) return a.fare - b.fare;
      const aExtraKm = a.routeResult.totalKm - baseRoute.totalKm;
      const bExtraKm = b.routeResult.totalKm - baseRoute.totalKm;
      if (Math.abs(aExtraKm - bExtraKm) > 0.05) return aExtraKm - bExtraKm;
      if (a.isSeparate !== b.isSeparate) return a.isSeparate ? 1 : -1;
      if (a.isSingleCompany !== b.isSingleCompany) return a.isSingleCompany ? -1 : 1;
      return a.routeResult.totalKm - b.routeResult.totalKm;
    });

    return sorted.slice(0, 2);
  }

  /**
   * 新幹線1区間組み込みによる大都市近郊区間解除の試行共通ヘルパー（最良1件を返却）
   */
  function trySuburbanBypassWithShinkansen(deptId, midStops, destId, baseRoute, stations, cachedSearchFn, options = {}) {
    const list = findSuburbanBypassesWithShinkansen(deptId, midStops, destId, baseRoute, stations, cachedSearchFn, options);
    return list.length > 0 ? list[0] : null;
  }

  /**
   * 訪問順序の候補生成
   */
  function generateVisitOrders(deptId, visitIds, destId, returnToStart, keepOrder, distMatrix) {
    if (!visitIds || visitIds.length === 0) {
      return [[]];
    }
    if (keepOrder || visitIds.length <= 1) {
      return [visitIds];
    }

    const n = visitIds.length;
    const finalDestId = returnToStart ? deptId : destId;

    function calcOrderDist(order) {
      if (!distMatrix) return 0;
      let total = 0;
      let prev = deptId;
      for (let i = 0; i < order.length; i++) {
        const curr = order[i];
        const key = prev + '::' + curr;
        total += distMatrix.get(key) || 9999;
        prev = curr;
      }
      if (finalDestId) {
        total += distMatrix.get(prev + '::' + finalDestId) || 9999;
      }
      return total;
    }

    if (n <= 5) {
      const results = [];
      function permute(arr, m = []) {
        if (arr.length === 0) {
          results.push(m);
        } else {
          for (let i = 0; i < arr.length; i++) {
            const curr = arr.slice();
            const next = curr.splice(i, 1);
            permute(curr.slice(), m.concat(next));
          }
        }
      }
      permute(visitIds);
      results.sort((a, b) => calcOrderDist(a) - calcOrderDist(b));
      return results.slice(0, 3);
    }

    const candidateOrders = [];
    for (let startIdx = 0; startIdx < n; startIdx++) {
      const remaining = [...visitIds];
      const currentOrder = [remaining.splice(startIdx, 1)[0]];
      let curr = currentOrder[0];

      while (remaining.length > 0) {
        let bestDist = Infinity;
        let bestIdx = 0;
        for (let j = 0; j < remaining.length; j++) {
          const cand = remaining[j];
          const d = distMatrix ? (distMatrix.get(curr + '::' + cand) || 9999) : 0;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = j;
          }
        }
        curr = remaining.splice(bestIdx, 1)[0];
        currentOrder.push(curr);
      }

      let improved = true;
      let iter = 0;
      while (improved && iter < 20) {
        iter++;
        improved = false;
        for (let i = 0; i < n - 1; i++) {
          for (let k = i + 1; k < n; k++) {
            const newOrder = [...currentOrder.slice(0, i), ...currentOrder.slice(i, k + 1).reverse(), ...currentOrder.slice(k + 1)];
            if (calcOrderDist(newOrder) < calcOrderDist(currentOrder) - 0.1) {
              currentOrder.splice(0, n, ...newOrder);
              improved = true;
            }
          }
        }
      }

      const key = currentOrder.join(',');
      if (!candidateOrders.some(o => o.join(',') === key)) {
        candidateOrders.push(currentOrder);
      }
      if (candidateOrders.length >= 2) break;
    }

    candidateOrders.sort((a, b) => calcOrderDist(a) - calcOrderDist(b));
    return candidateOrders.slice(0, 2);
  }

  /**
   * メインAPI: findCheapestTicketPlan
   */
  function findCheapestTicketPlan(deptId, visitIds, options = {}) {
    initDependencies();
    if (!RouteEngine) {
      return { success: false, error: 'RouteEngine is not available' };
    }

    // パラメータ正規化
    const returnToStart = (options.returnToStart !== undefined) ? !!options.returnToStart : true;
    let destId = options.destId || null;
    const keepOrder = !!options.keepOrder;
    const preferStopover = !!options.preferStopover;
    const fareType = options.fareType || 'adult';
    const maxPlans = options.maxPlans || 3;
    const requestedShinkansen = !!options.useShinkansen;
    let useShinkansen = requestedShinkansen;

    // visitIdsのサニタイズ（重複除去・deptId除外）
    let cleanVisitIds = [];
    if (Array.isArray(visitIds)) {
      const seen = new Set([deptId]);
      for (const id of visitIds) {
        if (id && !seen.has(id)) {
          seen.add(id);
          cleanVisitIds.push(id);
        }
      }
    }

    // 単純片道（returnToStart === false && destId指定）の場合は visitIds が空でも探索可能
    if (returnToStart) {
      destId = deptId;
      if (cleanVisitIds.length === 0) {
        return { success: false, error: '行きたい駅を1駅以上指定してください。' };
      }
    } else {
      if (cleanVisitIds.length === 0 && !destId) {
        return { success: false, error: '到着駅または行きたい駅を1駅以上指定してください。' };
      }
      if (!destId) {
        destId = cleanVisitIds[cleanVisitIds.length - 1];
        cleanVisitIds = cleanVisitIds.slice(0, -1);
      }
    }

    // データ参照（Node.js環境でも自動解決）
    const masterData = resolveMasterData(options);
    const stations = masterData.stations;
    const lines = masterData.lines;
    
    // 計算時間の安全ガード（絶対フリーズ防止）
    const startTime = Date.now();
    const TIME_BUDGET_MS = 1500;
    const checkTimeBudget = () => (Date.now() - startTime) > TIME_BUDGET_MS;
    const checkPhaseBudget = () => (Date.now() - startTime) > 1050;

    // 実キロ程を反映した内部グラフの構築（キャッシュ再利用）
    let internalGraph = masterData.graph;
    if (!internalGraph) {
      internalGraph = new Map();
      lines.forEach(line => {
        if (!line.stations || line.stations.length < 2) return;
        const isShinkansen = !!line.isShinkansen || (typeof line.id === 'string' && line.id.startsWith('shinkansen-'));
        for (let i = 0; i < line.stations.length - 1; i++) {
          const s1 = typeof line.stations[i] === 'object' ? line.stations[i].id : line.stations[i];
          const s2 = typeof line.stations[i + 1] === 'object' ? line.stations[i + 1].id : line.stations[i + 1];
          if (!s1 || !s2) continue;
          const dist = 5.0;
          if (!internalGraph.has(s1)) internalGraph.set(s1, []);
          if (!internalGraph.has(s2)) internalGraph.set(s2, []);
          internalGraph.get(s1).push({ to: s2, dist, lineId: line.id, isShinkansen });
          internalGraph.get(s2).push({ to: s1, dist, lineId: line.id, isShinkansen });
        }
      });
    }

    // 新幹線単独駅が指定駅に含まれているかを事前判定
    const allKeyNodes = Array.from(new Set([deptId, ...cleanVisitIds, ...(destId ? [destId] : [])]));
    const hasShinkansenOnlyStation = allKeyNodes.some(stId => {
      const st = stations[stId];
      if (!st || !st.lines || st.lines.length === 0) return false;
      return st.lines.every(lid => typeof lid === 'string' && lid.startsWith('shinkansen-'));
    });
    if (hasShinkansenOnlyStation) {
      useShinkansen = true;
    }

    // 終端（隣接駅が1つ以下）駅判定（一筆書きの中継駅に指定された場合は必ず失敗するため即時スキップ）
    function isDeadEndStation(stId) {
      const edges = internalGraph.get(stId);
      if (!edges || edges.length === 0) return true;
      const distinctNeighbors = new Set();
      for (const e of edges) {
        if (e.to !== stId) distinctNeighbors.add(e.to);
        if (distinctNeighbors.size >= 2) return false;
      }
      return distinctNeighbors.size <= 1;
    }

    // メモ化キャッシュ
    const searchCache = new Map();

    function cachedSearch(fromId, vias, toId, opt = {}) {
      const sMode = opt.searchMode || 'shortest';
      const sShinkansen = (opt.useShinkansen !== undefined) ? opt.useShinkansen : useShinkansen;
      const shSegsKey = (opt.shinkansenSegments || []).map(s => `${s.fromId}-${s.toId}`).join(';');
      const forceSh = opt.forceShinkansenOnlyInSegments ? '1' : '0';
      const maxBacktrack = (opt.maxBacktrackAttempts !== undefined) ? opt.maxBacktrackAttempts : (sMode === 'oneway' ? 2 : 8);
      const key = `${fromId}::${vias.join(',')}::${toId}::${sMode}::${sShinkansen}::${shSegsKey}::${forceSh}`;

      if (searchCache.has(key)) {
        return searchCache.get(key);
      }

      // 一筆書きで終端盲腸駅を経由駅（発着以外）に含む場合は確実に重複が発生するため早期失敗
      if (sMode === 'oneway' && Array.isArray(vias) && vias.length > 0) {
        const hasDeadEndMid = vias.some(vId => vId !== fromId && vId !== toId && isDeadEndStation(vId));
        if (hasDeadEndMid) {
          const failRes = { success: false, isOneWayTrip: false };
          searchCache.set(key, failRes);
          return failRes;
        }
      }

      let res = RouteEngine.searchMarsRoute(fromId, vias, toId, {
        ...opt,
        searchMode: sMode,
        useShinkansen: sShinkansen,
        maxBacktrackAttempts: maxBacktrack,
        skipGeometry: true
      });

      // 失敗時の新幹線フォールバック再探索（第三セクター分断等によりJR在来線単独で到達不能な場合のみ自動救済）
      if ((!res || !res.success) && sShinkansen === false && !opt.shinkansenSegments) {
        res = RouteEngine.searchMarsRoute(fromId, vias, toId, {
          ...opt,
          searchMode: sMode,
          useShinkansen: true,
          maxBacktrackAttempts: maxBacktrack,
          skipGeometry: true
        });
        if (res && res.success) {
          res.autoShinkansenFallback = true;
        }
      }

      searchCache.set(key, res);
      return res;
    }

    // 駅間直線距離行列の事前計算（ダイクストラ不要・高速）
    const distMatrix = new Map();
    for (let i = 0; i < allKeyNodes.length; i++) {
      for (let j = 0; j < allKeyNodes.length; j++) {
        if (i === j) continue;
        const u = allKeyNodes[i];
        const v = allKeyNodes[j];
        const stU = stations[u];
        const stV = stations[v];
        if (stU && stV) {
          distMatrix.set(u + '::' + v, calcDistKm(stU, stV));
        }
      }
    }

    // 戦略0: 訪問順序候補の生成
    const visitOrders = generateVisitOrders(deptId, cleanVisitIds, destId, returnToStart, keepOrder, distMatrix);

    // 戦略1: 通常都度買い（ベースライン）の計算
    let baselineFare = Infinity;
    let baselineTickets = [];
    let baselineLegs = [];
    let baselineOrderNames = [];

    visitOrders.forEach(order => {
      const fullStops = [deptId, ...order, ...(destId ? [destId] : [])];
      let orderFare = 0;
      const tickets = [];
      const legs = [];
      let ok = true;

      for (let i = 0; i < fullStops.length - 1; i++) {
        const from = fullStops[i];
        const to = fullStops[i + 1];
        const res = cachedSearch(from, [], to, { searchMode: 'shortest' });
        if (!res || !res.success || !res.fareRules) {
          ok = false;
          break;
        }
        const fare = getTicketPrice(res.fareRules, fareType);
        if (fare === Infinity) {
          ok = false;
          break;
        }
        orderFare += fare;
        const fromName = (stations[from] && stations[from].name) || from;
        const toName = (stations[to] && stations[to].name) || to;
        legs.push({
          fromId: from,
          toId: to,
          fromName,
          toName,
          fare,
          km: res.totalKm || 0
        });
        tickets.push({
          role: 'split',
          label: `乗車券（${fromName} → ${toName}）`,
          quantity: 1,
          unitFare: fare,
          subtotalFare: fare,
          stopoverStations: [],
          stopoverTargetIds: [],
          extensionDropStation: null,
          routeResult: res
        });
      }

      if (ok && orderFare < baselineFare) {
        baselineFare = orderFare;
        baselineTickets = tickets;
        baselineLegs = legs;
        baselineOrderNames = fullStops.map(id => (stations[id] && stations[id].name) || id);
      }
    });

    if (baselineFare === Infinity) {
      baselineFare = 0;
    }

    // 基準経路の総営業キロおよび全通過駅集合（routeDeviationKm算出用）
    const baseTotalKm = baselineTickets.reduce((sum, t) => sum + (t.routeResult ? t.routeResult.totalKm : 0), 0);
    const baseStationSet = new Set();
    baselineTickets.forEach(t => {
      if (t.routeResult && Array.isArray(t.routeResult.allStationIds)) {
        t.routeResult.allStationIds.forEach(id => baseStationSet.add(id));
      }
    });
    if (baseStationSet.size === 0) {
      allKeyNodes.forEach(id => baseStationSet.add(id));
    }

    const candidatePlans = [];

    // ベースラインプラン（通常購入・都度買い）を候補に追加
    if (baselineTickets.length > 0) {
      const totalKm = baselineTickets.reduce((sum, t) => sum + (t.routeResult ? t.routeResult.totalKm : 0), 0);
      const isSingleLeg = (baselineTickets.length === 1);
      candidatePlans.push({
        title: isSingleLeg ? '通常購入（片道乗車券）' : `区間ごと通常購入（${baselineTickets.length}枚構成）`,
        strategyTags: isSingleLeg ? ['通常購入'] : ['区間ごと都度買い'],
        totalFare: baselineFare,
        totalKm: Math.round(totalKm * 10) / 10,
        ticketCount: baselineTickets.length,
        summaryNote: isSingleLeg ? '途中下車をしない通常の片道乗車券です。' : '各区間を個別に通常購入する標準的な買い方です。',
        tickets: baselineTickets,
        isBaseline: true
      });
    }

    // 戦略2: 1枚通し一筆書き＋途中下車 ＆ 新幹線1駅組み込み解除
    const oneWayOrders = (cleanVisitIds.length >= 4) ? visitOrders.slice(0, 2) : visitOrders;
    oneWayOrders.forEach(order => {
      if (checkTimeBudget()) return;
      const res = cachedSearch(deptId, order, destId, { searchMode: 'oneway' });
      if (res && res.success && res.isOneWayTrip && res.fareRules) {
        if (canStopoverAll(res, order, stations)) {
          const fare = getTicketPrice(res.fareRules, fareType);
          if (fare < Infinity) {
            const stopNames = order.map(id => (stations[id] && stations[id].name) || id);
            candidatePlans.push({
              title: returnToStart ? '1枚通し一周乗車券＋途中下車' : '1枚通し片道乗車券＋途中下車',
              strategyTags: ['一筆書き＋途中下車'],
              totalFare: fare,
              totalKm: res.totalKm,
              ticketCount: 1,
              summaryNote: (stopNames.length > 0)
                ? `${stopNames.join('・')}駅で途中下車しながら1枚の乗車券で周遊・旅行できます。`
                : '1枚の通し乗車券で旅行できます。',
              tickets: [{
                role: 'main',
                label: returnToStart ? '乗車券①（一周一筆書き乗車券）' : '乗車券①（片道一筆書き乗車券）',
                quantity: 1,
                unitFare: fare,
                subtotalFare: fare,
                stopoverStations: stopNames,
                stopoverTargetIds: order.slice(),
                extensionDropStation: null,
                routeResult: res
              }]
            });
          }
        } else if (res.fareRules.isSuburbanOnly === true && res.totalKm >= 95) {
          // 大都市近郊区間特例で途中下車不可になっている場合：新幹線1区間組み込みバイパスを試行（上位最大2件を登録）
          const bypasses = findSuburbanBypassesWithShinkansen(deptId, order, destId, res, stations, cachedSearch, { fareType, checkTimeBudget });
          for (const bypass of bypasses) {
            const stopNames = order.map(id => (stations[id] && stations[id].name) || id);
            const pairName = bypass.pair.name;
            const validDays = bypass.routeResult.fareRules.validityDays;
            const bypassDetails = getShinkansenBypassDetails(bypass.pair.fromId, bypass.pair.toId, pairName, validDays, stations);
            candidatePlans.push({
              title: `新幹線1区間経由で途中下車可能化（1枚構成）`,
              strategyTags: [bypassDetails.tag, '一筆書き＋途中下車'],
              totalFare: bypass.fare,
              totalKm: bypass.routeResult.totalKm,
              ticketCount: 1,
              summaryNote: bypassDetails.summaryNote,
              tickets: [{
                role: 'main',
                label: returnToStart ? '乗車券①（新幹線1区間経由・一周一筆書き）' : '乗車券①（新幹線1区間経由・片道一筆書き）',
                quantity: 1,
                unitFare: bypass.fare,
                subtotalFare: bypass.fare,
                stopoverStations: stopNames,
                stopoverTargetIds: order.slice(),
                extensionDropStation: null,
                shinkansenSegments: bypass.routeResult.shinkansenSegments || [],
                forceShinkansenOnlyInSegments: !!bypass.routeResult.forceShinkansenOnlyInSegments,
                viaIds: bypass.routeResult.viaIds || order,
                routeResult: bypass.routeResult,
                description: bypassDetails.description
              }]
            });
          }
        }
      }
    });

    // 戦略4: 101km超え ＆ 大都市近郊区間脱出の「先買い（延長購入）」戦略
    // ※単純片道（cleanVisitIdsが空でdestIdあり）でも動作するように拡張
    if (!returnToStart && destId && !checkTimeBudget()) {
      const ordersToExtend = (cleanVisitIds.length > 0) ? visitOrders.slice(0, 2) : [[]];
      ordersToExtend.forEach(order => {
        if (checkTimeBudget()) return;
        const finalTarget = destId;
        const resBase = cachedSearch(deptId, order, finalTarget, { searchMode: 'oneway' });
        const needsExtension = (resBase && resBase.success && resBase.fareRules && (
          resBase.fareRules.stopoverAllowed === false || 
          resBase.fareRules.isSuburbanOnly === true || 
          (fareType === 'student' && resBase.totalKm <= 100)
        ));

        if (needsExtension) {
          const extTargets = findExtensionTargets(internalGraph, deptId, order, finalTarget, stations, lines, { useShinkansen, checkTimeBudget }, cachedSearch, resBase);
          for (const ext of extTargets) {
            if (checkTimeBudget()) break;
            const extFare = getTicketPrice(ext.routeResult.fareRules, fareType);
            const dropName = (stations[finalTarget] && stations[finalTarget].name) || finalTarget;
            const extName = ext.name;

            const isSuburbanExit = (resBase.totalKm > 100 && resBase.fareRules.isSuburbanOnly === true);
            const dropInDestZone = !!(
              ext.routeResult.fareRules &&
              ext.routeResult.fareRules.destZoneApplied &&
              ext.routeResult.fareRules.destZone &&
              FareEngine &&
              FareEngine.isStationInZone &&
              FareEngine.isStationInZone(finalTarget, dropName, ext.routeResult.fareRules.destZone, stations)
            );
            const dropClause = dropInDestZone
              ? `${dropName}駅（着側${ext.routeResult.fareRules.displayDestName}・最終下車）で前途放棄・回収`
              : `${dropName}駅で前途放棄して下車`;
            const tag = isSuburbanExit
              ? `大都市近郊区間脱出（${extName}駅まで購入し${dropName}駅で下車・前途放棄）`
              : `101km超え延長買い（${extName}駅まで購入し${dropName}駅で下車・前途放棄）`;
            const note = isSuburbanExit
              ? `${dropName}の先の${extName}駅まで通しで購入することで大都市近郊区間特例を脱出し、途中下車が可能になります（有効期間${ext.routeResult.fareRules.validityDays}日間、${dropClause}できます）。`
              : `${dropName}の先の${extName}駅まで通しで購入することで営業キロ101kmを超えて途中下車が可能となり、学割等の割引も適用されます（有効期間${ext.routeResult.fareRules.validityDays}日間、${dropClause}できます）。`;

            candidatePlans.push({
              title: isSuburbanExit ? `近郊区間脱出・延長購入（${extName}まで先買い）` : `101km超え延長購入（${extName}まで先買い）`,
              strategyTags: ['一筆書き＋途中下車', tag],
              totalFare: extFare,
              totalKm: ext.routeResult.totalKm,
              ticketCount: 1,
              summaryNote: note,
              tickets: [
                {
                  role: 'extension',
                  label: `乗車券①（${(stations[deptId] && stations[deptId].name) || deptId} → ${extName}・延長購入）`,
                  quantity: 1,
                  unitFare: extFare,
                  subtotalFare: extFare,
                  stopoverStations: order.map(id => (stations[id] && stations[id].name) || id),
                  stopoverTargetIds: [...order, finalTarget],
                  extensionDropStation: dropName,
                  extensionDropId: finalTarget,
                  routeResult: ext.routeResult,
                  description: `${extName}駅まで購入し、${dropName}駅で下車（前途放棄）`
                }
              ]
            });
          }
        }
      });
    }

    // 切符リストの実乗区間逸脱統計を算出するヘルパー
    function calcTicketsDeviationStats(tickets) {
      let actualCount = 0;
      let unmatchedCount = 0;
      let sumKm = 0;
      for (const t of tickets) {
        const r = t.routeResult;
        if (r && typeof r.totalKm === 'number') {
          sumKm += r.totalKm;
        }
        const allIds = (r && Array.isArray(r.allStationIds)) ? r.allStationIds : [];
        let actualIds = allIds;
        if (t.role === 'extension' && allIds.length > 0) {
          const dropId = t.extensionDropId || Object.keys(stations).find(id => stations[id] && stations[id].name === t.extensionDropStation);
          if (dropId) {
            const dropIdx = allIds.indexOf(dropId);
            if (dropIdx >= 0) {
              actualIds = allIds.slice(0, dropIdx + 1);
            }
          }
        }
        actualCount += actualIds.length;
        for (const stId of actualIds) {
          if (!baseStationSet.has(stId)) {
            unmatchedCount++;
          }
        }
      }
      return { actualCount, unmatchedCount, sumKm };
    }

    // 戦略5: 最適分割購入（区間DP・達成度3トラック最適探索）
    if (cleanVisitIds.length >= 1 && !checkTimeBudget()) {
      const dpOrders = visitOrders.slice(0, 2);
      dpOrders.forEach(order => {
        if (checkTimeBudget()) return;
        const fullStops = [deptId, ...order, ...(destId ? [destId] : [])];
        const m = fullStops.length - 1;

        // dp[k][tier]: tier 0=全て途中下車不可, 1=一部途中下車可, 2=全本線切符が途中下車可
        const createEmptyState = () => ({
          cost: Infinity,
          effectiveCost: Infinity,
          totalKm: 0,
          unmatchedCount: 0,
          actualCount: 0,
          devScore: Infinity,
          stopoverCount: 0,
          tickets: []
        });
        const dp = Array.from({ length: m + 1 }, () => [createEmptyState(), createEmptyState(), createEmptyState()]);
        dp[0][2] = {
          cost: 0,
          effectiveCost: 0,
          totalKm: 0,
          unmatchedCount: 0,
          actualCount: 0,
          devScore: 0,
          stopoverCount: 0,
          tickets: []
        };

        function isBetterState(newEffCost, newCost, newDevScore, newStopover, newTicketCount, curState) {
          if (curState.effectiveCost === Infinity) return true;
          if (newEffCost !== curState.effectiveCost) return newEffCost < curState.effectiveCost;
          if (newCost !== curState.cost) return newCost < curState.cost;
          if (Math.abs(newDevScore - curState.devScore) > 0.05) return newDevScore < curState.devScore;
          if (newStopover !== curState.stopoverCount) return newStopover > curState.stopoverCount;
          if (newTicketCount !== curState.tickets.length) return newTicketCount < curState.tickets.length;
          return false;
        }

        for (let j = 1; j <= m; j++) {
          if (checkTimeBudget()) break;
          for (let i = 0; i < j; i++) {
            const hasPrev = dp[i].some(s => s.effectiveCost < Infinity);
            if (!hasPrev) continue;

            const s_i = fullStops[i];
            const s_j = fullStops[j];
            const mid = fullStops.slice(i + 1, j);
            const s_i_name = (stations[s_i] && stations[s_i].name) || s_i;
            const s_j_name = (stations[s_j] && stations[s_j].name) || s_j;

            // この区間 (i -> j) の切符候補リスト
            const legCandidates = [];

            if (j === i + 1) {
              // 単一区間 (j === i + 1)
              const res = cachedSearch(s_i, [], s_j, { searchMode: 'shortest' });
              if (res && res.success && res.fareRules) {
                const fare = getTicketPrice(res.fareRules, fareType);
                const isStopover = !!res.fareRules.stopoverAllowed;
                const isSuburban = (res.fareRules.isSuburbanOnly === true);

                legCandidates.push({
                  tickets: [{
                    role: 'split',
                    label: `乗車券（${s_i_name} → ${s_j_name}）`,
                    quantity: 1,
                    unitFare: fare,
                    subtotalFare: fare,
                    stopoverStations: [],
                    stopoverTargetIds: [],
                    extensionDropStation: null,
                    routeResult: res
                  }],
                  cost: fare,
                  effectiveCost: fare,
                  stopoverCount: isStopover ? 1 : 0,
                  nonStopoverCount: isStopover ? 0 : 1
                });

                // 途中下車不可区間のアップグレード（新幹線1区間組み込み & 延長先買い）
                if (!isStopover) {
                  // 1. 新幹線1区間組み込み（totalKm >= 95 && isSuburbanOnly）
                  if (isSuburban && res.totalKm >= 95 && !checkTimeBudget()) {
                    const bypasses = findSuburbanBypassesWithShinkansen(s_i, [], s_j, res, stations, cachedSearch, { fareType, checkTimeBudget });
                    for (const bypass of bypasses) {
                      const bpRes = bypass.routeResult;
                      if (!bpRes || !bpRes.fareRules) continue;
                      const bpFare = getTicketPrice(bpRes.fareRules, fareType);
                      const isSep = bypass.isSeparate || isSeparateShinkansenBypassPair(bypass.pair.fromId, bypass.pair.toId);
                      const effBpFare = isSep ? (bpFare + SEPARATE_SHINKANSEN_EXPRESS_FEE) : bpFare;
                      const bpDetails = getShinkansenBypassDetails(bypass.pair.fromId, bypass.pair.toId, bypass.pair.name, bpRes.fareRules.validityDays, stations);

                      const bpTicket = {
                        role: 'main',
                        label: `乗車券（${s_i_name} → ${s_j_name}・新幹線経由途中下車）`,
                        quantity: 1,
                        unitFare: bpFare,
                        subtotalFare: bpFare,
                        stopoverStations: [],
                        stopoverTargetIds: [],
                        extensionDropStation: null,
                        shinkansenSegments: bpRes.shinkansenSegments || [],
                        forceShinkansenOnlyInSegments: !!bpRes.forceShinkansenOnlyInSegments,
                        viaIds: bpRes.viaIds || [],
                        routeResult: bpRes,
                        bypassDetails: bpDetails,
                        description: bpDetails ? bpDetails.description : ''
                      };

                      const isIdealUpgrade = (!isSep && bpFare <= fare);
                      if (isIdealUpgrade || preferStopover) {
                        legCandidates.push({
                          tickets: [bpTicket],
                          cost: bpFare,
                          effectiveCost: effBpFare,
                          stopoverCount: 1,
                          nonStopoverCount: 0
                        });
                      }
                    }
                  }

                  // 2. 最寄り境界外／101km超え駅までの延長先買い（preferStopover時）
                  if (preferStopover && !checkTimeBudget()) {
                    const extTargets = findExtensionTargets(internalGraph, s_i, [], s_j, stations, lines, { useShinkansen, checkTimeBudget }, cachedSearch, res);
                    for (const ext of extTargets) {
                      const extFare = getTicketPrice(ext.routeResult.fareRules, fareType);
                      if (extFare === Infinity) continue;
                      const extTicket = {
                        role: 'extension',
                        label: `乗車券（${s_i_name} → ${ext.name}・延長購入）`,
                        quantity: 1,
                        unitFare: extFare,
                        subtotalFare: extFare,
                        stopoverStations: [],
                        stopoverTargetIds: [s_j],
                        extensionDropStation: s_j_name,
                        extensionDropId: s_j,
                        routeResult: ext.routeResult,
                        description: `${ext.name}駅まで購入し、${s_j_name}駅で下車（前途放棄）`
                      };
                      legCandidates.push({
                        tickets: [extTicket],
                        cost: extFare,
                        effectiveCost: extFare,
                        stopoverCount: 1,
                        nonStopoverCount: 0
                      });
                    }
                  }
                }
              }

              // 会社境界駅での2分割チェック
              if (res && res.success && res.totalKm >= 80 && res.allStationIds && res.allStationIds.length > 2) {
                const origFare = getTicketPrice(res.fareRules, fareType);
                const intermediateIds = res.allStationIds.slice(1, -1);
                for (const midId of intermediateIds) {
                  const midSt = stations[midId];
                  if (midSt && COMPANY_BORDER_STATION_NAMES.has(midSt.name)) {
                    const r1 = cachedSearch(s_i, [], midId, { searchMode: 'shortest' });
                    const r2 = cachedSearch(midId, [], s_j, { searchMode: 'shortest' });
                    if (r1 && r1.success && r2 && r2.success) {
                      const f1 = getTicketPrice(r1.fareRules, fareType);
                      const f2 = getTicketPrice(r2.fareRules, fareType);
                      const splitTotal = f1 + f2;
                      if (splitTotal <= origFare) {
                        const s1Ok = !!r1.fareRules.stopoverAllowed;
                        const s2Ok = !!r2.fareRules.stopoverAllowed;
                        const stCount = (s1Ok ? 1 : 0) + (s2Ok ? 1 : 0);
                        legCandidates.push({
                          tickets: [
                            {
                              role: 'split',
                              label: `乗車券（${s_i_name} → ${midSt.name}）`,
                              quantity: 1,
                              unitFare: f1,
                              subtotalFare: f1,
                              stopoverStations: [],
                              stopoverTargetIds: [],
                              extensionDropStation: null,
                              routeResult: r1
                            },
                            {
                              role: 'split',
                              label: `乗車券（${midSt.name} → ${s_j_name}）`,
                              quantity: 1,
                              unitFare: f2,
                              subtotalFare: f2,
                              stopoverStations: [],
                              stopoverTargetIds: [],
                              extensionDropStation: null,
                              routeResult: r2
                            }
                          ],
                          cost: splitTotal,
                          effectiveCost: splitTotal,
                          stopoverCount: stCount,
                          nonStopoverCount: 2 - stCount
                        });
                      }
                    }
                  }
                }
              }
            } else if (j - i === 2 || j - i === 3) {
              // 複数駅まとめ区間 (j - i === 2 || j - i === 3)
              const baseRes = cachedSearch(s_i, mid, s_j, { searchMode: 'oneway' });
              if (baseRes && baseRes.success && baseRes.isOneWayTrip && baseRes.fareRules) {
                const stopNames = mid.map(id => (stations[id] && stations[id].name) || id);
                const baseIsStopover = !!baseRes.fareRules.stopoverAllowed;

                if (canStopoverAll(baseRes, mid, stations)) {
                  const fare = getTicketPrice(baseRes.fareRules, fareType);
                  const multiTicket = {
                    role: 'main',
                    label: `乗車券（${s_i_name} → ${s_j_name}・途中下車）`,
                    quantity: 1,
                    unitFare: fare,
                    subtotalFare: fare,
                    stopoverStations: stopNames,
                    stopoverTargetIds: mid.slice(),
                    extensionDropStation: null,
                    shinkansenSegments: baseRes.shinkansenSegments || [],
                    forceShinkansenOnlyInSegments: !!baseRes.forceShinkansenOnlyInSegments,
                    viaIds: baseRes.viaIds || mid,
                    routeResult: baseRes,
                    bypassDetails: null,
                    description: ''
                  };
                  legCandidates.push({
                    tickets: [multiTicket],
                    cost: fare,
                    effectiveCost: fare,
                    stopoverCount: baseIsStopover ? 1 : 0,
                    nonStopoverCount: baseIsStopover ? 0 : 1
                  });
                }

                // 通常ルートが途中下車不可の場合のアップグレード（新幹線バイパス & 延長先買い）
                if (!baseIsStopover) {
                  // 1. 新幹線1区間組み込み（totalKm >= 95 && isSuburbanOnly）
                  if (baseRes.fareRules.isSuburbanOnly === true && baseRes.totalKm >= 95 && !checkTimeBudget()) {
                    const bypasses = findSuburbanBypassesWithShinkansen(s_i, mid, s_j, baseRes, stations, cachedSearch, { fareType, checkTimeBudget });
                    for (const bypass of bypasses) {
                      const bpRes = bypass.routeResult;
                      if (!bpRes || !bpRes.fareRules || !canStopoverAll(bpRes, mid, stations)) continue;
                      const bpFare = getTicketPrice(bpRes.fareRules, fareType);
                      const isSep = bypass.isSeparate || isSeparateShinkansenBypassPair(bypass.pair.fromId, bypass.pair.toId);
                      const effBpFare = isSep ? (bpFare + SEPARATE_SHINKANSEN_EXPRESS_FEE) : bpFare;
                      const bpDetails = getShinkansenBypassDetails(bypass.pair.fromId, bypass.pair.toId, bypass.pair.name, bpRes.fareRules.validityDays, stations);

                      const multiTicket = {
                        role: 'main',
                        label: `乗車券（${s_i_name} → ${s_j_name}・新幹線経由途中下車）`,
                        quantity: 1,
                        unitFare: bpFare,
                        subtotalFare: bpFare,
                        stopoverStations: stopNames,
                        stopoverTargetIds: mid.slice(),
                        extensionDropStation: null,
                        shinkansenSegments: bpRes.shinkansenSegments || [],
                        forceShinkansenOnlyInSegments: !!bpRes.forceShinkansenOnlyInSegments,
                        viaIds: bpRes.viaIds || mid,
                        routeResult: bpRes,
                        bypassDetails: bpDetails,
                        description: bpDetails ? bpDetails.description : ''
                      };

                      legCandidates.push({
                        tickets: [multiTicket],
                        cost: bpFare,
                        effectiveCost: effBpFare,
                        stopoverCount: 1,
                        nonStopoverCount: 0
                      });
                    }
                  }

                  // 2. 最寄り境界外／101km超え駅までの延長先買い（preferStopover時）
                  if (preferStopover && !checkTimeBudget()) {
                    const extTargets = findExtensionTargets(internalGraph, s_i, mid, s_j, stations, lines, { useShinkansen, checkTimeBudget }, cachedSearch, baseRes);
                    for (const ext of extTargets) {
                      const extFare = getTicketPrice(ext.routeResult.fareRules, fareType);
                      if (extFare === Infinity) continue;
                      const extTicket = {
                        role: 'extension',
                        label: `乗車券（${s_i_name} → ${ext.name}・延長購入）`,
                        quantity: 1,
                        unitFare: extFare,
                        subtotalFare: extFare,
                        stopoverStations: stopNames,
                        stopoverTargetIds: [...mid, s_j],
                        extensionDropStation: s_j_name,
                        extensionDropId: s_j,
                        routeResult: ext.routeResult,
                        description: `${ext.name}駅まで購入し、${s_j_name}駅で下車（前途放棄）`
                      };
                      legCandidates.push({
                        tickets: [extTicket],
                        cost: extFare,
                        effectiveCost: extFare,
                        stopoverCount: 1,
                        nonStopoverCount: 0
                      });
                    }
                  }
                }
              }
            }

            // 遷移候補で dp[j][newTier] を更新
            for (const cand of legCandidates) {
              const candTier = (cand.nonStopoverCount === 0 && cand.tickets.length > 0)
                ? 2
                : (cand.stopoverCount > 0 ? 1 : 0);
              const candStats = calcTicketsDeviationStats(cand.tickets);

              for (let prevTier = 0; prevTier <= 2; prevTier++) {
                const prevState = dp[i][prevTier];
                if (prevState.effectiveCost === Infinity) continue;

                let newTier = 1;
                if (i === 0) {
                  newTier = candTier;
                } else if (prevTier === 2 && candTier === 2) {
                  newTier = 2;
                } else if (prevTier === 0 && candTier === 0) {
                  newTier = 0;
                }

                const newCost = prevState.cost + cand.cost;
                const newEffCost = prevState.effectiveCost + cand.effectiveCost;
                const newTotalKm = prevState.totalKm + candStats.sumKm;
                const newUnmatched = prevState.unmatchedCount + candStats.unmatchedCount;
                const newActual = prevState.actualCount + candStats.actualCount;
                const newRatio = newActual > 0 ? (newUnmatched / newActual) : 0;
                const newDevScore = Math.max(0, newTotalKm - baseTotalKm) + newRatio * 50;
                const newStopover = prevState.stopoverCount + cand.stopoverCount;
                const newTicketCount = prevState.tickets.length + cand.tickets.length;

                if (isBetterState(newEffCost, newCost, newDevScore, newStopover, newTicketCount, dp[j][newTier])) {
                  dp[j][newTier] = {
                    cost: newCost,
                    effectiveCost: newEffCost,
                    totalKm: newTotalKm,
                    unmatchedCount: newUnmatched,
                    actualCount: newActual,
                    devScore: newDevScore,
                    stopoverCount: newStopover,
                    tickets: [...prevState.tickets, ...cand.tickets]
                  };
                }
              }
            }
          }
        }

        // 各達成度トラック（2, 1, 0）の最適解を候補プランに追加
        const tiersToEmit = preferStopover ? [2, 1, 0] : [0, 1, 2];
        for (const tier of tiersToEmit) {
          const finalState = dp[m][tier];
          if (finalState.cost < Infinity && finalState.tickets.length > 0) {
            const totalKm = finalState.tickets.reduce((sum, t) => sum + (t.routeResult ? t.routeResult.totalKm : 0), 0);
            const hasStopover = finalState.tickets.some(t => t.stopoverStations && t.stopoverStations.length > 0) || tier >= 1;
            const bypassTicket = finalState.tickets.find(t => t.bypassDetails);
            const tags = finalState.tickets.length === 1
              ? ['一筆書き＋途中下車']
              : (hasStopover ? ['一筆書き＋途中下車', '分割購入'] : ['最適分割購入']);
            if (bypassTicket && bypassTicket.bypassDetails) {
              tags.unshift(bypassTicket.bypassDetails.tag);
            } else if (finalState.tickets.some(t => t.shinkansenSegments && t.shinkansenSegments.length > 0)) {
              tags.unshift('新幹線1区間組み込み（近郊区間脱出）');
            }

            candidatePlans.push({
              title: `最適分割購入（${finalState.tickets.length}枚構成）`,
              strategyTags: tags,
              totalFare: finalState.cost,
              totalKm: Math.round(totalKm * 10) / 10,
              ticketCount: finalState.tickets.length,
              summaryNote: '',
              tickets: finalState.tickets
            });
          }
        }
      });
    }

    // 戦略3: 本線一筆書き ＋ 分岐駅からの「別途往復（ヒゲ分離）」戦略
    if (cleanVisitIds.length >= 1 && !checkPhaseBudget()) {
      const junctionMap = new Map();
      cleanVisitIds.forEach(vId => {
        const vSt = stations[vId];
        const isStubStation = vSt && vSt.lines && vSt.lines.length <= 1;
        if (cleanVisitIds.length <= 3 || isStubStation) {
          const juncs = findNearbyJunctions(internalGraph, vId, stations, lines).slice(0, 2);
          junctionMap.set(vId, juncs);
        }
      });

      const evaluatedBranchSets = new Set();
      const branchOrders = visitOrders.slice(0, 2);
      branchOrders.forEach(order => {
        if (checkPhaseBudget()) return;
        // 1駅のみの往復（例: 東京発・行きたい駅 ['京都']・returnToStart: true）の場合のジャンクション大回り
        if (order.length === 1 && returnToStart) {
          const vId = order[0];
          const juncs = junctionMap.get(vId) || [];
          for (const j of juncs) {
            if (checkTimeBudget()) break;
            if (j.id === deptId || j.id === destId) continue;
            const branchKey = `${deptId}::${j.id}::${destId}::${vId}`;
            if (evaluatedBranchSets.has(branchKey)) continue;
            evaluatedBranchSets.add(branchKey);

            let resMain = cachedSearch(deptId, [j.id], destId, { searchMode: 'oneway' });
            let isBypassed = false;
            let bypassDetails = null;

            // 近郊区間解除バイパス
            if (resMain && resMain.success && resMain.fareRules && resMain.fareRules.isSuburbanOnly === true && resMain.totalKm >= 95) {
              const bypass = trySuburbanBypassWithShinkansen(deptId, [j.id], destId, resMain, stations, cachedSearch, { fareType, checkTimeBudget });
              if (bypass) {
                resMain = bypass.routeResult;
                isBypassed = true;
                bypassDetails = getShinkansenBypassDetails(bypass.pair.fromId, bypass.pair.toId, bypass.pair.name, resMain.fareRules.validityDays, stations);
              }
            }

            if (resMain && resMain.success && resMain.isOneWayTrip && resMain.fareRules) {
              if (canStopoverAll(resMain, [j.id], stations)) {
                const mainFare = getTicketPrice(resMain.fareRules, fareType);
                const resBranch = cachedSearch(j.id, [], vId, { searchMode: 'shortest' });
                if (resBranch && resBranch.success && resBranch.fareRules) {
                  // 本線との重複チェック: 分岐往復の経由駅（j.id以外）が本線に含まれていればスキップ
                  const mainStationSet = new Set(resMain.allStationIds || []);
                  const branchIds = resBranch.allStationIds || [];
                  const hasRedundantOverlap = branchIds.some(stId => stId !== j.id && mainStationSet.has(stId));
                  if (hasRedundantOverlap) continue;

                  const branchOneWayFare = getTicketPrice(resBranch.fareRules, fareType);
                  const branchRoundFare = branchOneWayFare * 2;
                  const total = mainFare + branchRoundFare;
                  const vName = (stations[vId] && stations[vId].name) || vId;
                  const jName = j.name;

                  const tags = ['一筆書き＋途中下車', `分岐駅往復分離（${jName}⇄${vName}）`];
                  if (isBypassed && bypassDetails) {
                    tags.unshift(bypassDetails.tag);
                  } else if (isBypassed) {
                    tags.unshift('新幹線1区間組み込み（近郊区間脱出）');
                  }

                  let note = `${jName}駅で途中下車し、${jName}⇄${vName}は別途片道乗車券（2枚）（${branchRoundFare}円）を購入するとお得になります。`;
                  if (isBypassed && bypassDetails) {
                    note += ` ${bypassDetails.summaryNote}`;
                  }

                  candidatePlans.push({
                    title: `大回り一筆書き＋分岐往復（2枚構成）`,
                    strategyTags: tags,
                    totalFare: total,
                    totalKm: Math.round((resMain.totalKm + resBranch.totalKm * 2) * 10) / 10,
                    ticketCount: 2,
                    summaryNote: note,
                    tickets: [
                      {
                        role: 'main',
                        label: '乗車券①（本線・一周一筆書き）',
                        quantity: 1,
                        unitFare: mainFare,
                        subtotalFare: mainFare,
                        stopoverStations: [jName],
                        stopoverTargetIds: [j.id],
                        extensionDropStation: null,
                        shinkansenSegments: resMain.shinkansenSegments || [],
                        forceShinkansenOnlyInSegments: !!resMain.forceShinkansenOnlyInSegments,
                        viaIds: resMain.viaIds || [j.id],
                        routeResult: resMain,
                        description: (isBypassed && bypassDetails) ? bypassDetails.description : ''
                      },
                      {
                        role: 'branch-roundtrip',
                        label: `乗車券②（別途片道×2：${jName} ⇄ ${vName}）`,
                        quantity: 2,
                        unitFare: branchOneWayFare,
                        subtotalFare: branchRoundFare,
                        stopoverStations: [vName],
                        extensionDropStation: null,
                        routeResult: resBranch
                      }
                    ]
                  });
                }
              }
            }
          }
        }

        // 複数駅でのヒゲ分離探索
        const directOneWayRes = cachedSearch(deptId, order, destId, { searchMode: 'oneway' });
        const hasDirectOneWay = (directOneWayRes && directOneWayRes.success && directOneWayRes.isOneWayTrip);

        for (let i = 0; i < order.length; i++) {
          if (checkPhaseBudget()) break;
          const vId = order[i];
          const vSt = stations[vId];
          const isStubStation = vSt && vSt.lines && vSt.lines.length <= 1;
          if (hasDirectOneWay && !isStubStation) continue;

          let bypassFoundForStation = false;
          const juncs = junctionMap.get(vId) || [];
          for (const j of juncs) {
            if (checkPhaseBudget()) break;
            const mainStops = [...order];
            mainStops[i] = j.id;

            const branchKey = `${deptId}::${mainStops.join(',')}::${destId}::${vId}::${j.id}`;
            if (evaluatedBranchSets.has(branchKey)) continue;
            evaluatedBranchSets.add(branchKey);

            let resMain = cachedSearch(deptId, mainStops, destId, { searchMode: 'oneway' });

            const mainVariants = [];
            if (resMain && resMain.success && resMain.fareRules) {
              if (resMain.fareRules.isSuburbanOnly === true && resMain.totalKm >= 95) {
                const bypasses = findSuburbanBypassesWithShinkansen(deptId, mainStops, destId, resMain, stations, cachedSearch, { fareType, checkTimeBudget });
                for (const bypass of bypasses) {
                  const bDetails = getShinkansenBypassDetails(bypass.pair.fromId, bypass.pair.toId, bypass.pair.name, bypass.routeResult.fareRules.validityDays, stations);
                  mainVariants.push({
                    res: bypass.routeResult,
                    isBypassed: true,
                    bypassDetails: bDetails
                  });
                }
              }
              if (mainVariants.length === 0 || resMain.fareRules.isSuburbanOnly === false) {
                mainVariants.push({
                  res: resMain,
                  isBypassed: false,
                  bypassDetails: null
                });
              }
            }

            for (const variant of mainVariants) {
              const curMain = variant.res;
              const isBypassed = variant.isBypassed;
              const bypassDetails = variant.bypassDetails;

              if (curMain && curMain.success && curMain.isOneWayTrip && curMain.fareRules) {
                if (canStopoverAll(curMain, mainStops, stations)) {
                  const mainFare = getTicketPrice(curMain.fareRules, fareType);
                  const resBranch = cachedSearch(j.id, [], vId, { searchMode: 'shortest' });
                  if (resBranch && resBranch.success && resBranch.fareRules) {
                    // 本線との重複チェック: 分岐往復の経由駅（j.id以外）が本線に含まれていればスキップ
                    const mainStationSet = new Set(curMain.allStationIds || []);
                    const branchIds = resBranch.allStationIds || [];
                    const hasRedundantOverlap = branchIds.some(stId => stId !== j.id && mainStationSet.has(stId));
                    if (hasRedundantOverlap) continue;

                    const branchOneWayFare = getTicketPrice(resBranch.fareRules, fareType);
                    const branchRoundFare = branchOneWayFare * 2;
                    const total = mainFare + branchRoundFare;
                    const vName = (stations[vId] && stations[vId].name) || vId;
                    const jName = j.name;

                    const stopoverNames = mainStops.map(id => (stations[id] && stations[id].name) || id);
                    const tags = ['一筆書き＋途中下車', `分岐駅往復分離（${jName}⇄${vName}）`];
                    if (isBypassed && bypassDetails) {
                      tags.unshift(bypassDetails.tag);
                    } else if (isBypassed) {
                      tags.unshift('新幹線1区間組み込み（近郊区間脱出）');
                    }

                    let note = `${jName}で途中下車し、${jName}⇄${vName}は別途片道乗車券（2枚）（${branchRoundFare}円）を購入すると最安になります。`;
                    if (isBypassed && bypassDetails) {
                      note += ` ${bypassDetails.summaryNote}`;
                    }

                    candidatePlans.push({
                      title: `一筆書き＋分岐駅往復（2枚構成）`,
                      strategyTags: tags,
                      totalFare: total,
                      totalKm: Math.round((curMain.totalKm + resBranch.totalKm * 2) * 10) / 10,
                      ticketCount: 2,
                      summaryNote: note,
                      tickets: [
                        {
                          role: 'main',
                          label: returnToStart ? '乗車券①（本線・一周一筆書き）' : '乗車券①（本線・片道一筆書き）',
                          quantity: 1,
                          unitFare: mainFare,
                          subtotalFare: mainFare,
                          stopoverStations: stopoverNames,
                          stopoverTargetIds: mainStops.slice(),
                          extensionDropStation: null,
                          shinkansenSegments: curMain.shinkansenSegments || [],
                          forceShinkansenOnlyInSegments: !!curMain.forceShinkansenOnlyInSegments,
                          viaIds: curMain.viaIds || mainStops,
                          routeResult: curMain,
                          description: (isBypassed && bypassDetails) ? bypassDetails.description : ''
                        },
                        {
                          role: 'branch-roundtrip',
                          label: `乗車券②（別途片道×2：${jName} ⇄ ${vName}）`,
                          quantity: 2,
                          unitFare: branchOneWayFare,
                          subtotalFare: branchRoundFare,
                          stopoverStations: [vName],
                          extensionDropStation: null,
                          routeResult: resBranch
                        }
                      ]
                    });
                  }
                }
              }
            }
          }
        }
      });
    }

    // 戦略6: 全通過駅・区間内最適分割（2・3・4…分割）
    if (baselineTickets.length > 0 && !checkTimeBudget()) {
      if (baselineTickets.length === 1) {
        const baseT = baselineTickets[0];
        const baseRes = baseT && baseT.routeResult;
        if (baseRes && baseRes.success && baseRes.isOneWayTrip !== false) {
          const splitRes = findOptimalSplitTickets(baseRes, {
            fareType,
            skipGeometry: true,
            stations,
            lines,
            graph: internalGraph
          });
          if (splitRes && splitRes.hasCheaperSplit && splitRes.splits.length > 0) {
            const toCandidatePlan = (sp) => {
              const splitNamesText = sp.splitStationNames.join('・');
              const stopoverCnt = sp.tickets.filter(t => t.stopoverAllowed !== undefined ? !!t.stopoverAllowed : !!(t.routeResult && t.routeResult.fareRules && t.routeResult.fareRules.stopoverAllowed)).length;
              const stopoverTag = (stopoverCnt === sp.tickets.length)
                ? '途中下車可能'
                : (stopoverCnt > 0 ? '一部区間途中下車可' : '途中下車不可（分割駅のみ下車可）');
              const stopoverNote = (stopoverCnt === sp.tickets.length)
                ? '各区間で途中下車可'
                : (stopoverCnt > 0 ? '100km超区間は途中下車可・その他は分割駅のみ下車可' : '分割駅のみ下車可');
              return {
                title: `最適分割購入（${sp.splitCount}分割）`,
                strategyTags: [`最適分割（${sp.splitCount}分割）`, stopoverTag],
                totalFare: sp.totalFare,
                totalKm: Math.round(sp.tickets.reduce((sum, t) => sum + (t.totalKm || 0), 0) * 10) / 10,
                ticketCount: sp.tickets.length,
                summaryNote: `${splitNamesText}駅で${sp.splitCount}枚に分割購入すると、通しより${sp.savings.toLocaleString()}円お得になります（${stopoverNote}）。`,
                tickets: sp.tickets.map(t => ({ ...t }))
              };
            };

            const bestSplit = splitRes.splits[splitRes.splits.length - 1];
            candidatePlans.push(toCandidatePlan(bestSplit));

            if (splitRes.splits.length >= 2) {
              const midIdx = Math.floor((splitRes.splits.length - 1) / 2);
              const midSplit = splitRes.splits[midIdx];
              if (midSplit && midSplit.splitCount !== bestSplit.splitCount) {
                candidatePlans.push(toCandidatePlan(midSplit));
              }
            }
          }
        }
      } else {
        // 複数区間の旅行: 各通常レグをそれぞれ最適分割し、合計がベースラインより安くなれば統合案を追加
        const combinedTickets = [];
        let combinedFare = 0;
        let combinedKm = 0;
        let anySplitApplied = false;
        let totalSplitStations = [];

        for (const baseT of baselineTickets) {
          const baseRes = baseT && baseT.routeResult;
          const origFare = baseT ? (baseT.subtotalFare || baseT.unitFare || 0) : 0;
          if (baseRes && baseRes.success && baseRes.isOneWayTrip !== false && !checkTimeBudget()) {
            const splitRes = findOptimalSplitTickets(baseRes, {
              fareType,
              skipGeometry: true,
              stations,
              lines,
              graph: internalGraph
            });
            if (splitRes && splitRes.hasCheaperSplit && splitRes.splits.length > 0) {
              const bestSplit = splitRes.splits[splitRes.splits.length - 1];
              bestSplit.tickets.forEach(t => {
                combinedTickets.push({ ...t });
                combinedKm += (t.totalKm || 0);
              });
              combinedFare += bestSplit.totalFare;
              anySplitApplied = true;
              totalSplitStations.push(...bestSplit.splitStationNames);
              continue;
            }
          }
          combinedTickets.push({ ...baseT });
          combinedFare += origFare;
          combinedKm += (baseRes && typeof baseRes.totalKm === 'number') ? baseRes.totalKm : 0;
        }

        if (anySplitApplied && combinedFare < baselineFare) {
          const splitCount = combinedTickets.length;
          const savings = baselineFare - combinedFare;
          const stopoverCnt = combinedTickets.filter(t => t.stopoverAllowed !== undefined ? !!t.stopoverAllowed : !!(t.routeResult && t.routeResult.fareRules && t.routeResult.fareRules.stopoverAllowed)).length;
          const stopoverTag = (stopoverCnt === combinedTickets.length)
            ? '途中下車可能'
            : (stopoverCnt > 0 ? '一部区間途中下車可' : '途中下車不可（分割駅のみ下車可）');
          const stopoverNote = (stopoverCnt === combinedTickets.length)
            ? '各区間で途中下車可'
            : (stopoverCnt > 0 ? '100km超区間は途中下車可・その他は分割駅のみ下車可' : '分割駅のみ下車可');
          candidatePlans.push({
            title: `全区間・最適分割購入（${splitCount}枚構成）`,
            strategyTags: [`最適分割（${splitCount}分割）`, stopoverTag],
            totalFare: combinedFare,
            totalKm: Math.round(combinedKm * 10) / 10,
            ticketCount: splitCount,
            summaryNote: `${totalSplitStations.join('・')}駅等で分割購入すると、通常購入より${savings.toLocaleString()}円お得になります（${stopoverNote}）。`,
            tickets: combinedTickets
          });
        }
      }
    }

    // プラン属性（effectiveFare, stopoverTier, routeDeviationKm 等）の算出共通ヘルパー
    function evaluatePlanMetrics(p) {
      let requiresExpressTicket = false;
      if (p.tickets && p.tickets.length > 0) {
        for (const t of p.tickets) {
          const segs = t.shinkansenSegments || (t.routeResult && t.routeResult.shinkansenSegments) || [];
          if (segs.some(s => isSeparateShinkansenBypassPair(s.fromId, s.toId))) {
            requiresExpressTicket = true;
            break;
          }
        }
      }
      p.requiresExpressTicket = requiresExpressTicket;
      p.effectiveFare = requiresExpressTicket ? (p.totalFare + SEPARATE_SHINKANSEN_EXPRESS_FEE) : p.totalFare;

      const isTicketStopoverAllowed = (t) => {
        if (t.stopoverAllowed !== undefined) return !!t.stopoverAllowed;
        if (t.routeResult && t.routeResult.fareRules) return !!t.routeResult.fareRules.stopoverAllowed;
        return false;
      };

      p.stopoverTicketCount = p.tickets.filter(isTicketStopoverAllowed).length;
      const mainTickets = p.tickets.filter(t => t.role !== 'branch-roundtrip');
      p.mainTicketCount = mainTickets.length;
      p.allMainTicketsStopover = (p.mainTicketCount > 0 && mainTickets.every(isTicketStopoverAllowed));

      const allMainCanStopover = p.allMainTicketsStopover && mainTickets.every(t => {
        if (!t.routeResult) return false;
        return canTicketSatisfyStopoverTargets(t.routeResult, t, [], stations);
      });

      if (p.allMainTicketsStopover && allMainCanStopover) {
        p.stopoverTier = 2;
      } else if (p.stopoverTicketCount >= 1) {
        p.stopoverTier = 1;
      } else {
        p.stopoverTier = 0;
      }
      p.isStopoverFriendly = (p.stopoverTier >= 1);

      const devStats = calcTicketsDeviationStats(p.tickets);
      const actualUnmatchedRatio = devStats.actualCount > 0 ? (devStats.unmatchedCount / devStats.actualCount) : 0;
      const extraKm = Math.max(0, p.totalKm - baseTotalKm);
      p.routeDeviationKm = Math.round((extraKm + actualUnmatchedRatio * 50) * 10) / 10;
      p.diffFromBaseline = p.totalFare - baselineFare;
    }

    // プランの属性評価・正規化シグネチャによる重複排除
    const uniquePlansMap = new Map();
    candidatePlans.forEach(p => {
      if (p.totalFare === Infinity) return;
      evaluatePlanMetrics(p);

      // 正規化シグネチャ
      const ticketSig = p.tickets.map(t => {
        const r = t.routeResult;
        const lineChain = r && r.sections ? r.sections.map(s => s.lineId).join('-') : '';
        const mars = r ? (r.marsString || '') : '';
        const stopover = (r && r.fareRules) ? r.fareRules.stopoverAllowed : false;
        const from = t.deptId || (r ? r.deptId : '');
        const to = t.destId || (r ? r.destId : '');
        return `${from}_${to}_${t.unitFare}_${t.quantity}_${stopover}_${mars || lineChain}`;
      }).join('|');
      const sigKey = `${p.totalFare}::${p.effectiveFare}::${ticketSig}`;

      if (!uniquePlansMap.has(sigKey)) {
        uniquePlansMap.set(sigKey, p);
      }
    });

    const allUniquePlans = Array.from(uniquePlansMap.values());

    const cheapestFare = allUniquePlans.length > 0 ? Math.min(...allUniquePlans.map(p => p.totalFare)) : baselineFare;
    const cheapestEffectiveFare = allUniquePlans.length > 0 ? Math.min(...allUniquePlans.map(p => p.effectiveFare)) : baselineFare;

    allUniquePlans.forEach(p => {
      p.diffFromBaseline = p.totalFare - baselineFare;
      p.isCheapest = (p.totalFare === cheapestFare);
      p.isEffectiveCheapest = (p.effectiveFare === cheapestEffectiveFare);
      p.isBaseline = !!p.isBaseline;
    });

    // ソート順の制御
    let sortedPlans = [];
    if (preferStopover) {
      // 途中下車優先モード（金額足切り廃止・stopoverTier降順最優先）
      sortedPlans = allUniquePlans.slice().sort((a, b) => {
        if (b.stopoverTier !== a.stopoverTier) {
          return b.stopoverTier - a.stopoverTier;
        }
        if (a.effectiveFare !== b.effectiveFare) {
          return a.effectiveFare - b.effectiveFare;
        }
        if (a.totalFare !== b.totalFare) {
          return a.totalFare - b.totalFare;
        }
        if (a.routeDeviationKm !== b.routeDeviationKm) {
          return a.routeDeviationKm - b.routeDeviationKm;
        }
        if (b.stopoverTicketCount !== a.stopoverTicketCount) {
          return b.stopoverTicketCount - a.stopoverTicketCount;
        }
        if (a.ticketCount !== b.ticketCount) {
          return a.ticketCount - b.ticketCount;
        }
        return a.totalKm - b.totalKm;
      });

      // ユーザー比較のため、通常最安プラン（isEffectiveCheapest / isBaseline）が上位3案に含まれない場合は最終枠に保持
      const absoluteCheapestPlan = allUniquePlans.slice().sort((a, b) => {
        if (a.effectiveFare !== b.effectiveFare) return a.effectiveFare - b.effectiveFare;
        if (a.totalFare !== b.totalFare) return a.totalFare - b.totalFare;
        if (a.isBaseline !== b.isBaseline) return a.isBaseline ? -1 : 1;
        return a.routeDeviationKm - b.routeDeviationKm;
      })[0];
      if (absoluteCheapestPlan && sortedPlans.length >= maxPlans && maxPlans >= 2) {
        const top3 = sortedPlans.slice(0, maxPlans);
        if (!top3.some(p => p.isEffectiveCheapest || p.isBaseline || (p.totalFare === absoluteCheapestPlan.totalFare && p.effectiveFare === absoluteCheapestPlan.effectiveFare))) {
          sortedPlans[maxPlans - 1] = absoluteCheapestPlan;
        }
      }
    } else {
      // 最安最優先モード
      sortedPlans = allUniquePlans.slice().sort((a, b) => {
        if (a.effectiveFare !== b.effectiveFare) {
          return a.effectiveFare - b.effectiveFare;
        }
        if (a.totalFare !== b.totalFare) {
          return a.totalFare - b.totalFare;
        }
        if (a.allMainTicketsStopover !== b.allMainTicketsStopover) {
          return a.allMainTicketsStopover ? -1 : 1;
        }
        if (a.stopoverTicketCount !== b.stopoverTicketCount) {
          return b.stopoverTicketCount - a.stopoverTicketCount;
        }
        if (a.ticketCount !== b.ticketCount) return a.ticketCount - b.ticketCount;
        return a.totalKm - b.totalKm;
      });

      // 絶対最安プランが確実に含まれることを保証
      const absoluteCheapestPlan = allUniquePlans.slice().sort((a, b) => a.totalFare - b.totalFare)[0];
      if (absoluteCheapestPlan && sortedPlans.length > 0) {
        const top3 = sortedPlans.slice(0, maxPlans);
        if (!top3.some(p => p.totalFare === absoluteCheapestPlan.totalFare)) {
          if (sortedPlans.length >= maxPlans) {
            sortedPlans[maxPlans - 1] = absoluteCheapestPlan;
          }
        }
      }
    }

    const topPlans = sortedPlans.slice(0, maxPlans);

    // 上位プランの確定と完全ジオメトリ（skipGeometry: false）の再生成
    const fullResultCache = new Map();
    const mdForGeo = resolveMasterData({ stations, lines, graph: internalGraph });
    topPlans.forEach((plan, idx) => {
      plan.rank = idx + 1;
      plan.planId = `plan-${idx + 1}`;
      plan.name = plan.title;
      plan.savings = Math.max(0, baselineFare - plan.totalFare);
      plan.tags = plan.strategyTags || [];
      plan.summary = plan.summaryNote || '';
      plan.explanation = plan.summaryNote || '';

      // 各チケットの完全な routeResult を生成 & プロパティの正規化
      plan.tickets.forEach((ticket, tIdx) => {
        if (ticket.isSplitSlice && ticket.routeResult && Array.isArray(ticket.routeResult.fullSegments)) {
          // 最適分割切符: 再探索せず親 fullSegments のジオメトリをそのまま復元（経路不変）
          attachSliceGeometry(ticket.routeResult, mdForGeo.stations, mdForGeo.lines, mdForGeo.tracks);
        } else if (ticket.routeResult) {
          const r = ticket.routeResult;
          const ticketHasSh = !!(r.sections && r.sections.some(s => s.isShinkansen)) || useShinkansen || !!(r.shinkansenSegments && r.shinkansenSegments.length > 0) || !!(ticket.shinkansenSegments && ticket.shinkansenSegments.length > 0);
          const shSegs = (r.options && r.options.shinkansenSegments) ? r.options.shinkansenSegments : (r.shinkansenSegments || (ticket.shinkansenSegments || []));
          const forceSh = !!(r.options && r.options.forceShinkansenOnlyInSegments) || !!r.forceShinkansenOnlyInSegments || !!ticket.forceShinkansenOnlyInSegments;
          const shSegKey = shSegs.map(s => `${s.fromId}-${s.toId}`).join(';');
          const vias = (r.viaIds && r.viaIds.length > 0) ? r.viaIds : (ticket.viaIds || []);

          const fullKey = `${r.deptId}::${vias.join(',')}::${r.destId}::${r.isOneWayTrip ? 'oneway' : 'shortest'}::${ticketHasSh}::${shSegKey}::${forceSh}`;
          if (fullResultCache.has(fullKey)) {
            ticket.routeResult = fullResultCache.get(fullKey);
          } else {
            let fullRes = RouteEngine.searchMarsRoute(r.deptId, vias, r.destId, {
              searchMode: r.isOneWayTrip ? 'oneway' : 'shortest',
              useShinkansen: ticketHasSh,
              shinkansenSegments: shSegs,
              forceShinkansenOnlyInSegments: forceSh,
              skipGeometry: false
            });

            // 不自然な多乗換大回りの整理（乗換ペナルティ 2.5km相当 で同額以下・乗換数減少なら置き換え）
            if (fullRes && fullRes.success && fullRes.sections && fullRes.sections.length >= 3 && (Date.now() - startTime) < 800) {
              const cleanRes = RouteEngine.searchMarsRoute(r.deptId, vias, r.destId, {
                searchMode: r.isOneWayTrip ? 'oneway' : 'shortest',
                useShinkansen: ticketHasSh,
                shinkansenSegments: shSegs,
                forceShinkansenOnlyInSegments: forceSh,
                skipGeometry: false,
                convTransferPenalty: 2.5
              });
              if (cleanRes && cleanRes.success && cleanRes.sections) {
                const isOneWayOk = !r.isOneWayTrip || cleanRes.isOneWayTrip;
                const origStopover = (r.fareRules && r.fareRules.stopoverAllowed === true);
                const cleanStopover = (cleanRes.fareRules && cleanRes.fareRules.stopoverAllowed === true);
                const stopoverOk = !origStopover || (cleanStopover && canTicketSatisfyStopoverTargets(cleanRes, ticket, vias, stations));
                const cleanFare = getTicketPrice(cleanRes.fareRules, fareType);
                const fareOk = cleanFare <= ticket.unitFare;
                const transferReduced = cleanRes.sections.length < fullRes.sections.length;

                if (isOneWayOk && stopoverOk && fareOk && transferReduced) {
                  fullRes = cleanRes;
                  ticket.unitFare = cleanFare;
                  ticket.subtotalFare = cleanFare * (ticket.quantity || 1);
                }
              }
            }

            fullResultCache.set(fullKey, fullRes);
            ticket.routeResult = fullRes;
          }
        }

        const res = ticket.routeResult;
        ticket.ticketId = `ticket-${idx + 1}-${tIdx + 1}`;
        ticket.fare = ticket.subtotalFare || ticket.unitFare || 0;
        ticket.typeName = ticket.label || (ticket.role === 'round_trip' || ticket.role === 'branch-roundtrip' ? '片道乗車券（2枚）' : '普通乗車券');
        ticket.deptId = res ? res.deptId : '';
        ticket.destId = res ? res.destId : '';
        ticket.deptName = res ? res.deptName : (stations[ticket.deptId] ? stations[ticket.deptId].name : '');
        ticket.destName = res ? res.destName : (stations[ticket.destId] ? stations[ticket.destId].name : '');
        ticket.totalKm = res ? res.totalKm : 0;
        ticket.validDays = (res && res.fareRules && res.fareRules.validityDays) ? res.fareRules.validityDays : 1;
        ticket.stopoverAllowed = (res && res.fareRules) ? res.fareRules.stopoverAllowed : false;
        ticket.description = ticket.description || ticket.note || '';
        ticket.role = ticket.role || 'single';
        ticket.extensionDropStation = ticket.extensionDropStation || null;
        ticket.stopoverStations = ticket.stopoverStations || [];
      });

      // 再集計
      plan.totalKm = Math.round(plan.tickets.reduce((sum, t) => sum + (t.routeResult ? t.routeResult.totalKm : 0), 0) * 10) / 10;
      plan.totalFare = plan.tickets.reduce((sum, t) => sum + (t.subtotalFare || t.unitFare || 0), 0);
      evaluatePlanMetrics(plan);

      // 最安きっぷ新幹線自動化: ユーザー指定なしで新幹線区間を通る場合（JR在来線分断・新幹線単独駅）はその旨をタグ明示
      if (!requestedShinkansen) {
        const hasBypassInfo = plan.tickets.some(t => !!t.bypassDetails || (t.shinkansenSegments && t.shinkansenSegments.length > 0));
        const usesAutoShinkansen = plan.tickets.some(t =>
          t.routeResult && Array.isArray(t.routeResult.sections) && t.routeResult.sections.some(s => s.isShinkansen)
        );
        if (usesAutoShinkansen && !hasBypassInfo) {
          const autoTag = hasShinkansenOnlyStation
            ? '新幹線駅発着（要特急券）'
            : 'JR在来線分断のため新幹線経由（要特急券）';
          if (!plan.tags.includes(autoTag)) {
            plan.tags.push(autoTag);
          }
        }
      }
    });

    const cheapestIsBaseline = (cheapestFare === baselineFare);

    return {
      success: true,
      deptId: deptId,
      visitIds: cleanVisitIds,
      destId: destId,
      returnToStart: returnToStart,
      preferStopover: preferStopover,
      fareType: fareType,
      baselineFare: baselineFare,
      baselineLegs: baselineLegs,
      baselineOrderNames: baselineOrderNames,
      cheapestFare: cheapestFare,
      cheapestEffectiveFare: cheapestEffectiveFare,
      cheapestIsBaseline: cheapestIsBaseline,
      plans: topPlans
    };
  }

  /**
   * 決定済み経路と同一運賃で到達可能な前後区間（着駅の先・発駅の手前）を厳密運賃で探索する
   */
  function findSameFareReachableEndpoints(routeResult, options = {}) {
    const emptySide = () => ({ frontierStations: [], edges: [], reachableCount: 0 });
    const unsupported = () => ({
      success: true,
      supported: false,
      baseFare: 0,
      forward: emptySide(),
      backward: emptySide()
    });

    if (!routeResult || !routeResult.success ||
        routeResult.isOneWayTrip === false ||
        routeResult.isLoopRoute ||
        !routeResult.fareRules ||
        routeResult.fareRules.isAvailable === false) {
      return unsupported();
    }

    const baseSegs = Array.isArray(routeResult.fullSegments) ? routeResult.fullSegments : [];
    if (baseSegs.length === 0) return unsupported();

    const fareType = options.fareType || 'adult';
    const baseFare = getTicketPrice(routeResult.fareRules, fareType);
    if (!Number.isFinite(baseFare)) return unsupported();

    const maxExtraKm = (typeof options.maxExtraKm === 'number' && options.maxExtraKm > 0) ? options.maxExtraKm : 50;
    const maxHops = (typeof options.maxHops === 'number' && options.maxHops > 0) ? options.maxHops : 25;
    const maxEvaluations = (typeof options.maxEvaluations === 'number' && options.maxEvaluations > 0) ? options.maxEvaluations : 120;

    const md = options._masterData || resolveMasterData(options);
    const { stations, lines, graph } = md;
    if (!graph || !FareEngine || !FareEngine.evaluateRouteFareAndRules) {
      return unsupported();
    }

    const baseNodeIds = (Array.isArray(routeResult.allStationIds) && routeResult.allStationIds.length > 0)
      ? routeResult.allStationIds
      : [baseSegs[0].from, ...baseSegs.map(s => s.to)];
    const basePassedSet = new Set(baseNodeIds);
    const baseDeptId = baseNodeIds[0];
    const baseDestId = baseNodeIds[baseNodeIds.length - 1];
    const parentBranchExemptions = Array.isArray(routeResult.branchExemptions) ? routeResult.branchExemptions : [];
    const directShortestCache = new Map();

    function getAdjEdges(stId) {
      if (!graph) return [];
      if (typeof graph.get === 'function') return graph.get(stId) || [];
      return graph[stId] || [];
    }

    function reverseExtSegments(extSegs) {
      const out = new Array(extSegs.length);
      for (let i = 0; i < extSegs.length; i++) {
        const s = extSegs[extSegs.length - 1 - i];
        out[i] = {
          from: s.to,
          to: s.from,
          lineId: s.lineId,
          lineName: s.lineName,
          marsName: s.marsName,
          color: s.color,
          isShinkansen: !!s.isShinkansen,
          dist: s.dist,
          isDuplicate: false,
          isEstimated: !!s.isEstimated,
          coords: []
        };
      }
      return out;
    }

    function evaluateExtendedRoute(combinedSegs, branchOffset) {
      const allStationIds = [combinedSegs[0].from, ...combinedSegs.map(s => s.to)];
      const deptId = allStationIds[0];
      const destId = allStationIds[allStationIds.length - 1];
      const deptName = (stations[deptId] && stations[deptId].name) || deptId;
      const destName = (stations[destId] && stations[destId].name) || destId;

      const lineRuns = [];
      let totalTenths = 0;
      let hasShinkansen = false;
      let hasEstimated = false;
      const unregisteredSet = new Set();

      for (let i = 0; i < combinedSegs.length; i++) {
        const seg = combinedSegs[i];
        const segTenths = Math.round((seg.dist || 0) * 10);
        totalTenths += segTenths;
        const isSegRuleShink = isRuleShinkansenSeg(seg);
        if (isSegRuleShink) hasShinkansen = true;
        if (seg.isEstimated) {
          hasEstimated = true;
          if (seg.lineName) unregisteredSet.add(seg.lineName);
        }
        if (lineRuns.length === 0 || lineRuns[lineRuns.length - 1].lineId !== seg.lineId) {
          lineRuns.push({
            lineId: seg.lineId,
            lineName: seg.lineName,
            marsName: seg.marsName,
            color: seg.color,
            isShinkansen: !!seg.isShinkansen,
            from: seg.from,
            to: seg.to,
            stationIds: [seg.from, seg.to],
            segments: [seg],
            distTenths: segTenths,
            dist: segTenths / 10,
            hasDuplicate: false,
            isEstimated: !!seg.isEstimated
          });
        } else {
          const last = lineRuns[lineRuns.length - 1];
          last.to = seg.to;
          last.stationIds.push(seg.to);
          last.segments.push(seg);
          last.distTenths += segTenths;
          last.dist = last.distTenths / 10;
          if (seg.isEstimated) last.isEstimated = true;
        }
      }

      const branchExemptions = [];
      let branchShortenTenths = 0;
      if (parentBranchExemptions.length > 0) {
        for (const ex of parentBranchExemptions) {
          const forbiddenSet = new Set(ex.forbiddenEndpointIds || []);
          if (!forbiddenSet.has(deptId) && !forbiddenSet.has(destId)) {
            branchExemptions.push({
              ...ex,
              startSegIdx: typeof ex.startSegIdx === 'number' ? ex.startSegIdx + branchOffset : ex.startSegIdx,
              endSegIdx: typeof ex.endSegIdx === 'number' ? ex.endSegIdx + branchOffset : ex.endSegIdx
            });
            branchShortenTenths += Math.round((ex.shortenKm || 0) * 10);
          }
        }
      }

      const rawKm = totalTenths / 10;
      const branchShortenKm = branchShortenTenths / 10;
      const totalKm = Math.max(0, Math.round((rawKm - branchShortenKm) * 10) / 10);
      const sections = lineRuns.map(r => ({
        lineId: r.lineId,
        lineName: r.lineName,
        marsName: r.marsName,
        lineColor: r.color,
        isShinkansen: r.isShinkansen,
        from: r.from,
        to: r.to,
        deptName: (stations[r.from] && stations[r.from].name) || r.from,
        destName: (stations[r.to] && stations[r.to].name) || r.to,
        km: Math.round(r.dist * 10) / 10,
        stationCount: r.stationIds.length,
        stations: r.stationIds,
        coords: [],
        isDuplicate: false,
        isEstimated: !!r.isEstimated
      }));

      let directShortestKm = totalKm;
      let directShortestSegments = null;
      if (deptId === destId) {
        directShortestKm = 0.0;
        directShortestSegments = [];
      } else if (RouteEngine && RouteEngine.findLeg) {
        const mayIncludeOsakaShink = sections.some(s => s.lineId === 'shinkansen-tokaido' || s.lineId === 'shinkansen-sanyo');
        if (!hasShinkansen || mayIncludeOsakaShink) {
          const subInfo = FareEngine.evaluateSuburbanArea
            ? FareEngine.evaluateSuburbanArea(sections, allStationIds, stations, lines, combinedSegs)
            : null;
          if (!subInfo || subInfo.isSuburbanOnly) {
            const dKey = `${deptId}::${destId}`;
            if (directShortestCache.has(dKey)) {
              const cached = directShortestCache.get(dKey);
              directShortestKm = cached.km;
              directShortestSegments = cached.segments;
            } else {
              try {
                const directLeg = RouteEngine.findLeg(graph, deptId, destId, {
                  allowShinkansen: false,
                  useShinkansen: false
                });
                if (directLeg && directLeg.length > 0) {
                  const directTenths = directLeg.reduce((sum, s) => sum + Math.round((s.dist || 0) * 10), 0);
                  directShortestKm = directTenths / 10;
                  directShortestSegments = directLeg;
                }
              } catch (e) {}
              directShortestCache.set(dKey, { km: directShortestKm, segments: directShortestSegments });
            }
          }
        }
      }

      const extRouteResult = {
        success: true,
        deptId,
        destId,
        deptName,
        destName,
        viaIds: [],
        marsString: '',
        totalKm,
        directShortestKm,
        directShortestSegments,
        actualKm: rawKm,
        hasEstimatedDistance: hasEstimated,
        unregisteredLines: Array.from(unregisteredSet),
        isOneWayTrip: true,
        isLoopRoute: (deptId === destId),
        article70Applied: false,
        article70ShortenKm: 0,
        hasBranchShortening: branchExemptions.length > 0,
        branchShortenKm,
        branchExemptions,
        fareRules: null,
        parallelRuleBadges: [],
        sections,
        fullSegments: combinedSegs,
        geometryLatlngs: [],
        normalPolylines: [],
        shinkansenPolylines: [],
        duplicatePolylines: [],
        passedLineIds: Array.from(new Set(combinedSegs.map(s => s.lineId))),
        isOneWay: true,
        stops: [deptId, destId],
        marsFormat: '',
        marsNamesList: [],
        totalDist: totalKm,
        lineRuns,
        allStationIds,
        duplicateStationIds: [],
        graph
      };

      const fareRules = FareEngine.evaluateRouteFareAndRules(extRouteResult, stations, lines, {
        fareType,
        skipMarsString: true,
        skipGeometry: true
      });
      return { totalKm, fareRules, fare: fareRules ? getTicketPrice(fareRules, fareType) : Infinity };
    }

    function searchDirection(direction) {
      const startId = direction === 'forward' ? baseDestId : baseDeptId;
      const queue = [];
      const visitedEvaluated = new Set();
      const reachableMap = new Map();
      const edgeMap = new Map();
      let evaluations = 0;

      function enqueueNeighbors(currId, currExtraKm, currHops, currExtSegs, currPathSet) {
        if (currHops >= maxHops) return;
        const adj = getAdjEdges(currId);
        for (let i = 0; i < adj.length; i++) {
          const edge = adj[i];
          if (!edge || edge.isShinkansen) continue;
          const nextId = edge.to;
          if (!nextId || basePassedSet.has(nextId) || currPathSet.has(nextId) || visitedEvaluated.has(nextId)) continue;
          const segDist = Number(edge.dist) || 0;
          const nextExtraKm = Math.round((currExtraKm + segDist) * 10) / 10;
          if (nextExtraKm > maxExtraKm) continue;
          const seg = {
            from: currId,
            to: nextId,
            lineId: edge.lineId,
            lineName: edge.lineName,
            marsName: edge.marsName,
            color: edge.color,
            isShinkansen: false,
            dist: segDist,
            isDuplicate: false,
            isEstimated: !!edge.isEstimated,
            coords: []
          };
          const nextPathSet = new Set(currPathSet);
          nextPathSet.add(nextId);
          queue.push({
            id: nextId,
            parentId: currId,
            extraKm: nextExtraKm,
            hops: currHops + 1,
            extSegs: currExtSegs.concat([seg]),
            lastSeg: seg,
            pathSet: nextPathSet
          });
        }
      }

      enqueueNeighbors(startId, 0, 0, [], new Set([startId]));

      while (queue.length > 0 && evaluations < maxEvaluations) {
        let minIdx = 0;
        for (let i = 1; i < queue.length; i++) {
          if (queue[i].extraKm < queue[minIdx].extraKm ||
              (queue[i].extraKm === queue[minIdx].extraKm && queue[i].hops < queue[minIdx].hops)) {
            minIdx = i;
          }
        }
        const curr = queue.splice(minIdx, 1)[0];
        if (visitedEvaluated.has(curr.id)) continue;
        visitedEvaluated.add(curr.id);
        evaluations++;

        const combinedSegs = direction === 'forward'
          ? baseSegs.concat(curr.extSegs)
          : reverseExtSegments(curr.extSegs).concat(baseSegs);
        const branchOffset = direction === 'forward' ? 0 : curr.extSegs.length;

        const evalRes = evaluateExtendedRoute(combinedSegs, branchOffset);
        if (!evalRes || !evalRes.fareRules || evalRes.fareRules.isAvailable === false || evalRes.fare !== baseFare) {
          continue;
        }

        const st = stations[curr.id];
        reachableMap.set(curr.id, {
          stationId: curr.id,
          stationName: (st && st.name) || curr.id,
          extraKm: curr.extraKm,
          totalKm: evalRes.totalKm,
          lineId: curr.lastSeg.lineId || '',
          lineName: curr.lastSeg.lineName || '',
          isFrontier: true
        });

        if (curr.parentId !== startId && reachableMap.has(curr.parentId)) {
          reachableMap.get(curr.parentId).isFrontier = false;
        }

        const eFrom = direction === 'forward' ? curr.lastSeg.from : curr.lastSeg.to;
        const eTo = direction === 'forward' ? curr.lastSeg.to : curr.lastSeg.from;
        const a = eFrom < eTo ? eFrom : eTo;
        const b = eFrom < eTo ? eTo : eFrom;
        const eKey = `${curr.lastSeg.lineId}::${a}::${b}`;
        if (!edgeMap.has(eKey)) {
          edgeMap.set(eKey, {
            from: eFrom,
            to: eTo,
            lineId: curr.lastSeg.lineId,
            dist: curr.lastSeg.dist
          });
        }

        enqueueNeighbors(curr.id, curr.extraKm, curr.hops, curr.extSegs, curr.pathSet);
      }

      const frontierStations = Array.from(reachableMap.values())
        .filter(item => item.isFrontier)
        .map(({ stationId, stationName, extraKm, totalKm, lineId, lineName }) => ({
          stationId, stationName, extraKm, totalKm, lineId, lineName
        }))
        .sort((x, y) => {
          if (y.extraKm !== x.extraKm) return y.extraKm - x.extraKm;
          return x.stationName.localeCompare(y.stationName, 'ja');
        });

      return {
        frontierStations,
        edges: Array.from(edgeMap.values()),
        reachableCount: reachableMap.size
      };
    }

    return {
      success: true,
      supported: true,
      baseFare,
      forward: searchDirection('forward'),
      backward: searchDirection('backward')
    };
  }

  // エクスポート
  const OptimizerEngine = {
    findCheapestTicketPlan,
    findOptimalSplitTickets,
    findAllSplitPatterns,
    evaluateManualSplitAtStation,
    evaluateManualSplitAtStations,
    snapSplitBoundariesToZones,
    findSameFareReachableEndpoints,
    buildExactSubTicket,
    resolveStopoverRanges,
    findSuburbanBypassesWithShinkansen,
    getTicketPrice,
    canStopoverAll,
    canStopoverAndDrop,
    findNearbyJunctions,
    findExtensionTargets,
    trySuburbanBypassWithShinkansen,
    isSeparateShinkansenBypassPair,
    getShinkansenBypassDetails,
    generateVisitOrders
  };

  if (typeof window !== 'undefined') {
    window.JR_OPTIMIZER_ENGINE = OptimizerEngine;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = OptimizerEngine;
  }
})();
