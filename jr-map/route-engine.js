/**
 * JR Route Engine & MARS Route Generator
 * マルス経由線名算出 & 一筆書き・最短経路探索エンジン
 */
(function() {
  // マルス経由略称・同名駅略号・第16条の3・選択/う回乗車マスタ (data/rules/ + data/fare-rules-data.js 参照)
  const frdTop = (typeof window !== 'undefined' && window.JR_FARE_RULES_DATA)
    ? window.JR_FARE_RULES_DATA
    : ((typeof require !== 'undefined') ? (() => { try { return require('./data/fare-rules-data.js'); } catch (e) { return {}; } })() : {});
  const MARS_LINE_NAMES = frdTop.MARS_LINE_NAMES || {};
  const MARS_DUPLICATE_STATION_MAP = frdTop.MARS_DUPLICATE_STATION_MAP || {};
  const MARS_STATION_DISPLAY_MAP = frdTop.MARS_STATION_DISPLAY_MAP || {};

  function getMarsStationName(stOrId, stations) {
    if (!stOrId) return '';
    const id = typeof stOrId === 'string' ? stOrId : stOrId.id;
    if (id && MARS_DUPLICATE_STATION_MAP[id]) {
      return MARS_DUPLICATE_STATION_MAP[id];
    }
    if (id && MARS_STATION_DISPLAY_MAP[id]) {
      return MARS_STATION_DISPLAY_MAP[id];
    }
    const st = (stations && stations[id]) || (typeof stOrId === 'object' ? stOrId : null);
    const rawName = st ? st.name : id;
    if (rawName === '新函館北斗') return '新函館';
    return rawName;
  }

  function getMarsLineName(line) {
    if (!line) return '';
    if (MARS_LINE_NAMES[line.id]) return MARS_LINE_NAMES[line.id];
    let name = line.name || '';
    name = name.replace('本線', '').replace('線', '');
    if (line.category === 'shinkansen' && !name.endsWith('新')) {
      name += '新';
    }
    return name;
  }

  // 2点間距離 (km)
  function calcDistKm(st1, st2) {
    const dLat = (st1.lat - st2.lat) * 111.13;
    const dLng = (st1.lng - st2.lng) * 91.0;
    return Math.sqrt(dLat * dLat + dLng * dLng);
  }

  // 駅間営業キロ（エッジ距離）の取得
  // official-kilos.js を唯一の参照元 (Single Source of Truth) に一本化
  function getEdgeDistance(line, stU, stV, uId, vId) {
    if (!stU || !stV) return { dist: 0, isEstimated: false };

    // 優先度 1: official-kilos.js により路線データ (JR_LINES) に設定された営業キロプロパティ
    if (line) {
      // 1-a: edgeDistances (隣接駅間の営業キロマップ: { 'st1-st2': 1.3, ... })
      if (line.edgeDistances) {
        const k1 = `${uId}-${vId}`;
        const k2 = `${vId}-${uId}`;
        const kName1 = `${stU.name}-${stV.name}`;
        const kName2 = `${stV.name}-${stU.name}`;
        const d = line.edgeDistances[k1] ?? line.edgeDistances[k2] ??
                  line.edgeDistances[kName1] ?? line.edgeDistances[kName2];
        if (d !== undefined && d !== null) {
          return { dist: Math.round(d * 10) / 10, isEstimated: false };
        }
      }
      // 1-b: stationKilos (駅ごとの累計営業キロテーブル: { 'tokyo': 0.0, 'mitaka': 24.1, ... })
      if (line.stationKilos) {
        const kU = (uId && line.stationKilos[uId] !== undefined) ? line.stationKilos[uId] : line.stationKilos[stU.name];
        const kV = (vId && line.stationKilos[vId] !== undefined) ? line.stationKilos[vId] : line.stationKilos[stV.name];
        if (kU !== undefined && kV !== undefined) {
          const d = Math.abs(kV - kU);
          return { dist: Math.round(d * 10) / 10, isEstimated: false };
        }
      }
    }

    // 優先度 2: 緯度・経度からの直線距離 (概算フォールバック: isEstimated = true)
    const estDist = Math.round(calcDistKm(stU, stV) * 10) / 10;
    return { dist: estDist, isEstimated: true };
  }

  let cachedGraph = null;
  let cachedStations = null;
  let cachedLines = null;

  // キャッシュ済みグラフの取得（存在すればそのまま返し、なければ構築）
  function getGraph(arg1, arg2) {
    if (cachedGraph) {
      return cachedGraph;
    }
    return buildGraph(arg1, arg2);
  }

  // グラフ構築
  function buildGraph(arg1, arg2) {
    let lines, stations;
    if (Array.isArray(arg1)) {
      lines = arg1;
      stations = arg2 || (typeof window !== 'undefined' ? window.JR_STATIONS : {}) || {};
    } else if (Array.isArray(arg2)) {
      lines = arg2;
      stations = arg1 || (typeof window !== 'undefined' ? window.JR_STATIONS : {}) || {};
    } else {
      if (typeof window !== 'undefined') {
        stations = window.JR_STATIONS || window.STATIONS || {};
        lines = window.JR_LINES || [];
      } else if (typeof require !== 'undefined') {
        try {
          const bd = require('./data/build-data.js');
          stations = bd.JR_STATIONS;
          lines = bd.JR_LINES;
        } catch(e) {
          try {
            const bd = require('./jr-map/data/build-data.js');
            stations = bd.JR_STATIONS;
            lines = bd.JR_LINES;
          } catch(e2) {
            stations = {};
            lines = [];
          }
        }
      }
    }

    // 公式キロ程データ (official-kilos.js) の適用
    if (typeof window !== 'undefined' && window.applyOfficialKilos) {
      window.applyOfficialKilos(lines);
    } else if (typeof require !== 'undefined') {
      try {
        const kilosMod = require('./data/official-kilos.js');
        if (kilosMod && kilosMod.applyOfficialKilos) {
          kilosMod.applyOfficialKilos(lines);
        }
      } catch (e) {
        try {
          const kilosMod = require('./jr-map/data/official-kilos.js');
          if (kilosMod && kilosMod.applyOfficialKilos) {
            kilosMod.applyOfficialKilos(lines);
          }
        } catch(e2) {}
      }
    }

    const adj = new Map(); // stationId -> Array of edges

    // 共用新幹線区間（東北・上越新幹線と重複する東京側区間）の除外駅マップ
    // 秋田新幹線: 盛岡以南（東京〜盛岡）を除外（盛岡〜秋田間のみエッジ化）
    // 山形新幹線: 福島以南（東京〜福島）を除外（福島〜新庄間のみエッジ化）
    // 上越新幹線: 大宮以南（東京〜大宮）を除外（大宮〜新潟間のみエッジ化）
    // 北陸新幹線: 高崎以南（東京〜高崎）を除外（高崎〜敦賀間のみエッジ化）
    const SHARED_SHINKANSEN_EXCLUDE_STATIONS = {
      'shinkansen-akita': new Set(['tokyo', 'ueno', 'omiya', 'sendai']),
      'shinkansen-yamagata': new Set(['tokyo', 'ueno', 'omiya', 'utsunomiya', 'koriyama']),
      'shinkansen-joetsu': new Set(['tokyo', 'ueno']),
      'shinkansen-hokuriku': new Set(['tokyo', 'ueno', 'omiya', 'kumagaya', 'honjowaseda'])
    };

    lines.forEach(line => {
      const isShinkansen = line.category === 'shinkansen';
      const marsName = getMarsLineName(line);
      const chains = [line.stations, ...(line.branches || [])];

      chains.forEach((stIds, chainIdx) => {
        if (!stIds || !Array.isArray(stIds)) return;
        const isBranch = (chainIdx > 0);
        for (let i = 0; i < stIds.length - 1; i++) {
          const u = stIds[i];
          const v = stIds[i + 1];
          const stU = stations[u];
          const stV = stations[v];
          if (!stU || !stV) continue;

          // 共用新幹線区間の重複・スキップエッジを除外 (東北・上越新幹線側を使用)
          const excludeSet = SHARED_SHINKANSEN_EXCLUDE_STATIONS[line.id];
          if (excludeSet && (excludeSet.has(u) || excludeSet.has(v))) {
            continue;
          }

          const edgeDistInfo = getEdgeDistance(line, stU, stV, u, v);
          const dist = (typeof edgeDistInfo === 'object') ? edgeDistInfo.dist : edgeDistInfo;
          const isEstimated = (typeof edgeDistInfo === 'object') ? !!edgeDistInfo.isEstimated : false;

          if (!adj.has(u)) adj.set(u, []);
          if (!adj.has(v)) adj.set(v, []);

          adj.get(u).push({
            to: v,
            lineId: line.id,
            lineName: line.name,
            marsName: marsName,
            color: line.color || '#0070c0',
            isShinkansen: isShinkansen,
            dist: dist,
            isEstimated: isEstimated,
            isBranch: isBranch
          });

          adj.get(v).push({
            to: u,
            lineId: line.id,
            lineName: line.name,
            marsName: marsName,
            color: line.color || '#0070c0',
            isShinkansen: isShinkansen,
            dist: dist,
            isEstimated: isEstimated,
            isBranch: isBranch
          });
        }
      });

      // 環状線（isLoop: true）の終端と先頭の接続（物理的近接時）
      if (line.isLoop && line.stations && line.stations.length >= 3) {
        const u = line.stations[line.stations.length - 1];
        const v = line.stations[0];
        const stU = stations[u];
        const stV = stations[v];
        if (stU && stV && calcDistKm(stU, stV) < 5.0) {
          const edgeDistInfo = getEdgeDistance(line, stU, stV, u, v);
          const dist = (typeof edgeDistInfo === 'object') ? edgeDistInfo.dist : edgeDistInfo;
          const isEstimated = (typeof edgeDistInfo === 'object') ? !!edgeDistInfo.isEstimated : false;

          if (!adj.has(u)) adj.set(u, []);
          if (!adj.has(v)) adj.set(v, []);

          adj.get(u).push({
            to: v,
            lineId: line.id,
            lineName: line.name,
            marsName: marsName,
            color: line.color || '#0070c0',
            isShinkansen: isShinkansen,
            dist: dist,
            isEstimated: isEstimated
          });

          adj.get(v).push({
            to: u,
            lineId: line.id,
            lineName: line.name,
            marsName: marsName,
            color: line.color || '#0070c0',
            isShinkansen: isShinkansen,
            dist: dist,
            isEstimated: isEstimated
          });
        }
      }
    });

    cachedGraph = adj;
    cachedStations = stations;
    cachedLines = lines;
    CACHED_PARALLEL_CORRIDORS = null;
    CACHED_PARALLEL_EDGE_MAP = null;

    return adj;
  }

  // 2026年3月14日改定: 東海道新幹線（東京〜熱海間）は並行在来線と完全別線 (rules-network.js 参照)
  const TOKAIDO_SHINKANSEN_SEPARATE_STATIONS = frdTop.TOKAIDO_SHINKANSEN_SEPARATE_STATIONS || new Set(['tokyo', 'shinagawa', 'shin-yokohama', 'odawara', 'atami']);
  const TOKAIDO_CONV_SEPARATE_NAMES = frdTop.TOKAIDO_CONV_SEPARATE_NAMES || new Set();

  function isSeparateShinkansen(seg) {
    if (!seg) return false;
    const f = seg.from || seg.fromId;
    const t = seg.to || seg.toId;
    if (seg.lineId === 'shinkansen-tokaido' &&
      TOKAIDO_SHINKANSEN_SEPARATE_STATIONS.has(f) &&
      TOKAIDO_SHINKANSEN_SEPARATE_STATIONS.has(t)) {
      return true;
    }
    return false;
  }

  function getSeparateShinkansenTrackType(seg) {
    if (!seg) return null;
    const f = seg.from || seg.fromId;
    const t = seg.to || seg.toId;
    if (seg.lineId === 'shinkansen-tokaido' &&
      TOKAIDO_SHINKANSEN_SEPARATE_STATIONS.has(f) &&
      TOKAIDO_SHINKANSEN_SEPARATE_STATIONS.has(t)) {
      return 'tokaido-shinkansen';
    }
    return null;
  }

  function isTokaidoSeparateShinkansen(seg) {
    return isSeparateShinkansen(seg);
  }

  // 優先度キュー (MinHeap: item.d 昇順)
  class MinHeap {
    constructor() { this.heap = []; }
    push(item) {
      this.heap.push(item);
      this._bubbleUp(this.heap.length - 1);
    }
    pop() {
      if (this.heap.length === 0) return null;
      const top = this.heap[0];
      const bottom = this.heap.pop();
      if (this.heap.length > 0) {
        this.heap[0] = bottom;
        this._sinkDown(0);
      }
      return top;
    }
    size() { return this.heap.length; }
    _bubbleUp(i) {
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this.heap[i].d < this.heap[p].d) {
          [this.heap[i], this.heap[p]] = [this.heap[p], this.heap[i]];
          i = p;
        } else break;
      }
    }
    _sinkDown(i) {
      const len = this.heap.length;
      while (true) {
        let left = (i << 1) + 1;
        let right = left + 1;
        let smallest = i;
        if (left < len && this.heap[left].d < this.heap[smallest].d) smallest = left;
        if (right < len && this.heap[right].d < this.heap[smallest].d) smallest = right;
        if (smallest !== i) {
          [this.heap[i], this.heap[smallest]] = [this.heap[smallest], this.heap[i]];
          i = smallest;
        } else break;
      }
    }
  }

  // 単一レグ探索 (状態空間ダイクストラ法: stationId + marsName)
  function findLeg(graph, startId, endId, options = {}) {
    const allowShinkansen = (options.useShinkansen !== undefined) ? options.useShinkansen : (options.allowShinkansen !== false);
    const forbiddenStations = options.forbiddenStations || new Set();
    const maxCost = (options.maxCost !== undefined) ? options.maxCost : options.maxLegCost;

    const dist = new Map();
    const prev = new Map();
    const pq = new MinHeap();
    pq.push({ id: startId, marsName: '', isShinkansen: false, d: 0 });
    dist.set(startId + '::', 0);

    const parallelEdgeMap = options.requireOneWay ? getSameLineParallelEdgeMap(cachedStations, cachedLines) : null;

    let bestEndState = null;

    while (pq.size() > 0) {
      const curr = pq.pop();
      const currKey = curr.id + '::' + curr.marsName;

      // 探索距離上限による打ち切り
      if (typeof maxCost === 'number' && curr.d > maxCost) {
        break;
      }

      if (curr.id === endId) {
        bestEndState = currKey;
        break;
      }

      if (curr.d > dist.get(currKey)) continue;

      const neighbors = graph.get(curr.id) || [];
      for (const edge of neighbors) {
        if (!allowShinkansen && edge.isShinkansen) continue;
        if (options.forceShinkansen && !edge.isShinkansen) continue;
        if (typeof maxCost === 'number' && (curr.d + edge.dist) > maxCost) continue;
        if (forbiddenStations.has(edge.to)) {
          // 新幹線エッジの通過は、在来線側の将来駅制約等でブロックしない（新幹線で途中駅を通過後、在来線で同じ駅に接続した際に8の字交差として正しく重複検知するため）
          if (!edge.isShinkansen) {
            if (edge.to !== endId || options.strictForbiddenEnd) continue;
          }
        }
        if (options.forbiddenLines && options.forbiddenLines.has(edge.lineId)) continue;
        if (typeof options.allowedEdgeFilter === 'function' && !options.allowedEdgeFilter(curr.id, edge)) continue;
        if (options.forbiddenEdges) {
          const eKey1 = curr.id + '::' + edge.to;
          const eKey2 = edge.to + '::' + curr.id;
          if (options.forbiddenEdges.has(eKey1) || options.forbiddenEdges.has(eKey2)) continue;
        }

        // 単一レグ探索における自己交差（ノードループ・8の字）防止
        if (options.requireOneWay) {
          let hasLoop = false;
          let checkKey = currKey;
          while (checkKey) {
            const p = prev.get(checkKey);
            if (!p) break;
            if (p.fromId === edge.to) {
              hasLoop = true;
              break;
            }
            checkKey = p.fromId + '::' + p.fromMars;
          }
          if (hasLoop) continue;
        }

        // 単一レグ探索における原則同一線コリドー（isParagraph2 === false）の同レグ内折り返し禁止
        // （例：米原〜京都の新幹線を利用後に京都〜山科の在来線へ折り返すなどの並行逆走を抑止）
        if (options.requireOneWay && parallelEdgeMap) {
          const stU = (cachedStations && cachedStations[curr.id]) || (typeof window !== 'undefined' && window.JR_STATIONS && window.JR_STATIONS[curr.id]);
          const stV = (cachedStations && cachedStations[edge.to]) || (typeof window !== 'undefined' && window.JR_STATIONS && window.JR_STATIONS[edge.to]);
          const nU = stU ? stU.name : curr.id;
          const nV = stV ? stV.name : edge.to;
          const edgeCorrKey = edge.lineId + '::' + nU + '::' + nV;
          const corrInfo = parallelEdgeMap.get(edgeCorrKey);
          if (corrInfo && !corrInfo.isParagraph2) {
            let checkKey = currKey;
            let hasOppositeSide = false;
            const oppositeEdges = [];
            while (checkKey) {
              const p = prev.get(checkKey);
              if (!p) break;
              const pEdge = p.edge;
              if (pEdge) {
                const pstU = (cachedStations && cachedStations[p.fromId]) || (typeof window !== 'undefined' && window.JR_STATIONS && window.JR_STATIONS[p.fromId]);
                const pstV = (cachedStations && cachedStations[pEdge.to]) || (typeof window !== 'undefined' && window.JR_STATIONS && window.JR_STATIONS[pEdge.to]);
                const pU = pstU ? pstU.name : p.fromId;
                const pV = pstV ? pstV.name : pEdge.to;
                const pKey = pEdge.lineId + '::' + pU + '::' + pV;
                const pCorr = parallelEdgeMap.get(pKey);
                if (pCorr && pCorr.corridorId === corrInfo.corridorId && pCorr.side !== corrInfo.side) {
                  hasOppositeSide = true;
                  oppositeEdges.push({ fromId: p.fromId, toId: pEdge.to, lineId: pEdge.lineId, fromKey: p.fromId + '::' + p.fromMars });
                }
              }
              checkKey = p.fromId + '::' + p.fromMars;
            }
            if (hasOppositeSide && isOppositeSideAllowedByBranchRule(startId, endId, curr.id, edge, oppositeEdges, prev)) {
              hasOppositeSide = false;
            }
            if (hasOppositeSide) continue;
          }
        }

        let transferPenalty = 0;
        if (curr.marsName && (curr.marsName !== edge.marsName)) {
          if (curr.isShinkansen && !edge.isShinkansen) {
            // 新幹線→在来線の乗換ペナルティ (12.0km相当)
            // 小田原〜東神奈川のように在来線直通がある区間で、新幹線で通り越して新横浜から戻るような不自然な迂回を防止しつつ、
            // 新大阪→大阪等の最終接続では新幹線から確実に乗り継ぐ
            transferPenalty = 12.0;
          } else if (!curr.isShinkansen && edge.isShinkansen) {
            // 在来線→新幹線の乗車ペナルティ (5.0km相当)
            // 東京〜品川のような1駅だけの新幹線チョイ乗り（東京〜横浜での無駄な新幹線迂回）を抑止
            transferPenalty = 5.0;
          } else {
            // 同一距離の場合に乗り換えの少ない方を選ぶ微小タイブレーカー (0.01)
            // options.convTransferPenalty が指定されている場合はそれを優先
            transferPenalty = (options.convTransferPenalty !== undefined) ? options.convTransferPenalty : 0.01;
          }
        }

        // 純粋な営業キロベースで探索 (useShinkansen時は同距離・並行在来線に対して新幹線を優遇し、最も長い新幹線区間を選択)
        // 岩徳線（短絡差24.5km）や草津線等の在来線短絡ルートに惑わされず新幹線を通しで利用し、
        // かつ東京〜松本で長野経由大迂回を抑止し中央本線直通（235.4km）を維持するため 0.76 倍
        // 同一距離の場合は本線 (line.stations) を支線 (line.branches) より優先 (0.0001km 微小タイブレーカー)
        const branchPenalty = (!edge.isShinkansen && edge.isBranch) ? 0.0001 : 0;
        const edgeWeight = (allowShinkansen && !options.forceShinkansen && edge.isShinkansen)
          ? edge.dist * 0.76
          : edge.dist + branchPenalty;
        const nextD = curr.d + edgeWeight + transferPenalty;
        const nextKey = edge.to + '::' + edge.marsName;

        if (!dist.has(nextKey) || nextD < dist.get(nextKey)) {
          dist.set(nextKey, nextD);
          prev.set(nextKey, {
            fromId: curr.id,
            fromMars: curr.marsName,
            edge: edge
          });
          pq.push({ id: edge.to, marsName: edge.marsName, isShinkansen: edge.isShinkansen, d: nextD });
        }
      }
    }

    if (!bestEndState) return null;

    const segments = [];
    let currKey = bestEndState;
    while (true) {
      const p = prev.get(currKey);
      if (!p) break;
      segments.unshift({
        from: p.fromId,
        to: p.edge.to,
        lineId: p.edge.lineId,
        lineName: p.edge.lineName,
        marsName: p.edge.marsName,
        color: p.edge.color,
        isShinkansen: p.edge.isShinkansen,
        dist: p.edge.dist,
        isEstimated: !!p.edge.isEstimated
      });
      currKey = p.fromId + '::' + p.fromMars;
    }

    return segments;
  }

  // 最近傍線路インデックス検索
  function findClosestTrackIdx(chain, lat, lng) {
    let minD = Infinity;
    let minIdx = -1;
    for (let i = 0; i < chain.length; i++) {
      const pt = chain[i];
      const dLat = pt[0] - lat;
      const dLng = pt[1] - lng;
      const d = dLat * dLat + dLng * dLng;
      if (d < minD) {
        minD = d;
        minIdx = i;
      }
    }
    return minIdx;
  }

  // 路線別ポリライントポロジーグラフのキャッシュ
  const lineTrackGraphCache = new Map();

  function buildLineTrackGraph(rawChains) {
    if (!rawChains || rawChains.length === 0) return null;

    const nodes = [];
    const nodeChain = [];
    const chainRanges = [];

    for (let c = 0; c < rawChains.length; c++) {
      const rawChain = rawChains[c];
      const startIdx = nodes.length;
      for (let i = 0; i < rawChain.length; i++) {
        const pt = rawChain[i];
        const normPt = pt[0] > 90 ? [pt[1], pt[0]] : [pt[0], pt[1]];
        nodes.push(normPt);
        nodeChain.push(c);
      }
      chainRanges.push({ startIdx, length: rawChain.length });
    }

    const N = nodes.length;
    const adj = Array.from({ length: N }, () => []);

    // 1. チェーン内隣接エッジ
    for (const range of chainRanges) {
      for (let i = 0; i < range.length - 1; i++) {
        const u = range.startIdx + i;
        const v = u + 1;
        const d = calcDistKm({ lat: nodes[u][0], lng: nodes[u][1] }, { lat: nodes[v][0], lng: nodes[v][1] });
        adj[u].push({ to: v, dist: d });
        adj[v].push({ to: u, dist: d });
      }
    }

    // 2. 空間グリッドによる近傍接続 (Junction: 分岐・合流・端点接続)
    const cellSize = 0.002;
    const grid = new Map();

    function gridKey(lat, lng) {
      const gx = Math.floor(lat / cellSize);
      const gy = Math.floor(lng / cellSize);
      return `${gx},${gy}`;
    }

    for (let i = 0; i < N; i++) {
      const k = gridKey(nodes[i][0], nodes[i][1]);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }

    const connectedPairs = new Set();
    function addJunctionEdge(u, v, d) {
      const key = u < v ? `${u}-${v}` : `${v}-${u}`;
      if (connectedPairs.has(key)) return;
      connectedPairs.add(key);
      adj[u].push({ to: v, dist: d });
      adj[v].push({ to: u, dist: d });
    }

    for (let i = 0; i < N; i++) {
      const p1 = nodes[i];
      const gx = Math.floor(p1[0] / cellSize);
      const gy = Math.floor(p1[1] / cellSize);

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const k = `${gx + dx},${gy + dy}`;
          const cell = grid.get(k);
          if (!cell) continue;

          for (const j of cell) {
            if (j <= i) continue;
            // 同一チェーン内の隣接頂点は既にチェーン内隣接エッジとして接続済みなのでスキップ
            if (nodeChain[i] === nodeChain[j] && Math.abs(i - j) === 1) continue;

            const p2 = nodes[j];
            const d = calcDistKm({ lat: p1[0], lng: p1[1] }, { lat: p2[0], lng: p2[1] });
            if (d <= 0.15) {
              addJunctionEdge(i, j, d);
            }
          }
        }
      }
    }

    // 3. 連結成分 (Connected Components) 検出と端点ブリッジ (0.8km 以下)
    // データ上でわずかに途切れている路線（例: hokkaido-kaikyo 等）で安全に架橋
    const ccId = new Int32Array(N).fill(-1);
    let numCC = 0;
    for (let i = 0; i < N; i++) {
      if (ccId[i] !== -1) continue;
      const q = [i];
      ccId[i] = numCC;
      let qHead = 0;
      while (qHead < q.length) {
        const curr = q[qHead++];
        const nbrs = adj[curr];
        for (let k = 0; k < nbrs.length; k++) {
          const v = nbrs[k].to;
          if (ccId[v] === -1) {
            ccId[v] = numCC;
            q.push(v);
          }
        }
      }
      numCC++;
    }

    if (numCC > 1) {
      const endpoints = [];
      for (const range of chainRanges) {
        endpoints.push(range.startIdx);
        if (range.length > 1) {
          endpoints.push(range.startIdx + range.length - 1);
        }
      }

      // 異なる連結成分に属する端点同士の架橋 (<= 0.8km)
      for (let i = 0; i < endpoints.length; i++) {
        const u = endpoints[i];
        const p1 = nodes[u];
        for (let j = i + 1; j < endpoints.length; j++) {
          const v = endpoints[j];
          if (ccId[u] === ccId[v]) continue;
          const p2 = nodes[v];
          const d = calcDistKm({ lat: p1[0], lng: p1[1] }, { lat: p2[0], lng: p2[1] });
          if (d <= 0.8) {
            addJunctionEdge(u, v, d);
            const oldCC = ccId[v];
            const newCC = ccId[u];
            for (let k = 0; k < N; k++) {
              if (ccId[k] === oldCC) ccId[k] = newCC;
            }
          }
        }
      }

      // 端点同士で繋がらなかった残りの成分について、端点と他成分の近接頂点（<= 0.8km）を接続
      for (let i = 0; i < endpoints.length; i++) {
        const u = endpoints[i];
        const p1 = nodes[u];
        let bestV = -1;
        let bestD = 0.8;
        for (let v = 0; v < N; v++) {
          if (ccId[u] === ccId[v]) continue;
          const p2 = nodes[v];
          if (Math.abs(p1[0] - p2[0]) > 0.01 || Math.abs(p1[1] - p2[1]) > 0.01) continue;
          const d = calcDistKm({ lat: p1[0], lng: p1[1] }, { lat: p2[0], lng: p2[1] });
          if (d < bestD) {
            bestD = d;
            bestV = v;
          }
        }
        if (bestV !== -1) {
          addJunctionEdge(u, bestV, bestD);
          const oldCC = ccId[bestV];
          const newCC = ccId[u];
          for (let k = 0; k < N; k++) {
            if (ccId[k] === oldCC) ccId[k] = newCC;
          }
        }
      }
    }

    return { nodes, adj, nodeChain, chainRanges };
  }

  // 線路描画 & 並走オフセット処理 (app.js の offsetLineMeters と完全同期)
  function offsetLineMeters(points, offsetMeters) {
    if (!offsetMeters || points.length < 2) return points;
    const latLen = 111000;
    const result = [];
    const n = points.length;

    for (let i = 0; i < n; i++) {
      const lat = points[i][0];
      const lng = points[i][1];
      const lngLen = 111000 * Math.cos(lat * Math.PI / 180);

      let dx = 0, dy = 0;
      if (i > 0) {
        dx += (lng - points[i - 1][1]) * lngLen;
        dy += (lat - points[i - 1][0]) * latLen;
      }
      if (i < n - 1) {
        dx += (points[i + 1][1] - lng) * lngLen;
        dy += (points[i + 1][0] - lat) * latLen;
      }

      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      const newLat = lat + (ny * offsetMeters) / latLen;
      const newLng = lng + (nx * offsetMeters) / lngLen;
      result.push([newLat, newLng]);
    }
    return result;
  }

  function findLineById(lineId, lines) {
    const targetLines = lines || cachedLines || (typeof window !== 'undefined' ? window.JR_LINES : null);
    if (!targetLines) return null;
    if (Array.isArray(targetLines)) {
      return targetLines.find(l => l.id === lineId) || null;
    }
    return targetLines[lineId] || null;
  }

  function getLineTrackGraph(tracks, lineId, lines) {
    if (!tracks || !lineId) return null;
    const line = findLineById(lineId, lines);
    const offsetMeters = (line && line.trackOffset) || 0;
    const cacheKey = `${lineId}_off_${offsetMeters}`;
    if (lineTrackGraphCache.has(cacheKey)) {
      return lineTrackGraphCache.get(cacheKey);
    }
    const rawChains = tracks[lineId];
    if (!rawChains || rawChains.length === 0) {
      lineTrackGraphCache.set(cacheKey, null);
      return null;
    }
    let processedChains = rawChains;
    if (offsetMeters !== 0) {
      processedChains = rawChains.map(chain => {
        const latlngs = chain.map(pt => (pt[0] > 90 ? [pt[1], pt[0]] : pt));
        return offsetLineMeters(latlngs, offsetMeters);
      });
    }
    const graph = buildLineTrackGraph(processedChains);
    lineTrackGraphCache.set(cacheKey, graph);
    return graph;
  }

  // 優先度キュー (MinHeap: TrackMinHeap 互換エイリアス)
  const TrackMinHeap = MinHeap;

  // 点 P から線分 A-B への最近傍射影点を計算
  function projectPointToSegment(p, a, b) {
    const latLen = 111000;
    const midLat = (a[0] + b[0]) / 2;
    const lngLen = 111000 * Math.cos(midLat * Math.PI / 180);

    const abx = (b[1] - a[1]) * lngLen;
    const aby = (b[0] - a[0]) * latLen;
    const apx = (p.lng - a[1]) * lngLen;
    const apy = (p.lat - a[0]) * latLen;

    const ab2 = abx * abx + aby * aby;
    if (ab2 === 0) return { point: [a[0], a[1]], t: 0, distMeters: Math.hypot(apx, apy) };

    const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / ab2));
    const projLat = a[0] + t * (b[0] - a[0]);
    const projLng = a[1] + t * (b[1] - a[1]);

    const hx = apx - t * abx;
    const hy = apy - t * aby;
    return {
      point: [projLat, projLng],
      t: t,
      distMeters: Math.hypot(hx, hy)
    };
  }

  function findTrackShortestPath(graph, st1, st2) {
    if (!graph) return null;
    const { nodes, adj, chainRanges } = graph;
    const N = nodes.length;
    if (N === 0) return null;
    const straightDist = calcDistKm(st1, st2);

    function findCandidates(st) {
      let minD = Infinity;
      for (let i = 0; i < N; i++) {
        const d = calcDistKm(st, { lat: nodes[i][0], lng: nodes[i][1] });
        if (d < minD) minD = d;
      }
      if (minD === Infinity) return [];

      const candLimit = minD > 0.6 ? (minD + 0.3) : Math.min(0.6, Math.max(minD + 0.12, minD * 1.4));
      const cands = [];
      const ranges = chainRanges || [{ startIdx: 0, length: N }];

      for (let c = 0; c < ranges.length; c++) {
        const range = ranges[c];
        let best1 = { idx: -1, dist: Infinity };
        let best2 = { idx: -1, dist: Infinity };

        for (let i = 0; i < range.length; i++) {
          const u = range.startIdx + i;
          const d = calcDistKm(st, { lat: nodes[u][0], lng: nodes[u][1] });
          if (d < best1.dist) {
            best2 = best1;
            best1 = { idx: u, dist: d };
          } else if (d < best2.dist) {
            best2 = { idx: u, dist: d };
          }
        }

        if (best1.idx !== -1 && best1.dist <= candLimit) {
          cands.push(best1);
          if (best2.idx !== -1 && best2.dist <= candLimit && Math.abs(best2.idx - best1.idx) <= 2) {
            cands.push(best2);
          }
        }
      }

      // 万一どのチェーンも候補に入らなかった場合の安全フォールバック
      if (cands.length === 0) {
        for (let i = 0; i < N; i++) {
          const d = calcDistKm(st, { lat: nodes[i][0], lng: nodes[i][1] });
          if (d <= candLimit) {
            cands.push({ idx: i, dist: d });
          }
        }
      }
      if (cands.length === 0) {
        for (let i = 0; i < N; i++) {
          const d = calcDistKm(st, { lat: nodes[i][0], lng: nodes[i][1] });
          if (d <= minD + 0.3) {
            cands.push({ idx: i, dist: d });
          }
        }
      }

      cands.sort((a, b) => a.dist - b.dist);
      return cands.slice(0, 6);
    }

    const startCands = findCandidates(st1);
    const endCands = findCandidates(st2);

    if (startCands.length === 0 || endCands.length === 0) {
      return null;
    }

    const startIdxSet = new Set(startCands.map(sc => sc.idx));
    const isDistinctStations = (straightDist >= 0.3);
    const endSet = new Map();
    for (const ec of endCands) {
      if (isDistinctStations && startIdxSet.has(ec.idx)) {
        continue;
      }
      endSet.set(ec.idx, ec.dist);
    }
    if (endSet.size === 0) {
      // 別駅なのに同一頂点しか候補になかった場合、隣接頂点や次候補を探す
      if (isDistinctStations) {
        for (const ec of endCands) {
          const neighbors = adj[ec.idx] || [];
          for (const edge of neighbors) {
            if (!startIdxSet.has(edge.to)) {
              const d = calcDistKm(st2, { lat: nodes[edge.to][0], lng: nodes[edge.to][1] });
              endSet.set(edge.to, d);
            }
          }
        }
      }
      if (endSet.size === 0) {
        for (const ec of endCands) {
          endSet.set(ec.idx, ec.dist);
        }
      }
    }

    const SNAP_PENALTY = 15.0;
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);

    const pq = new TrackMinHeap();
    for (const sc of startCands) {
      const snapCost = sc.dist * SNAP_PENALTY;
      dist[sc.idx] = snapCost;
      pq.push({ idx: sc.idx, d: snapCost });
    }

    let bestEndIdx = -1;
    let bestTotalDist = Infinity;

    while (pq.size() > 0) {
      const curr = pq.pop();
      const u = curr.idx;
      if (curr.d > dist[u]) continue;

      if (endSet.has(u)) {
        const total = curr.d + endSet.get(u) * SNAP_PENALTY;
        if (total < bestTotalDist) {
          bestTotalDist = total;
          bestEndIdx = u;
        }
      }
      if (curr.d >= bestTotalDist) {
        break;
      }

      const neighbors = adj[u];
      for (let i = 0; i < neighbors.length; i++) {
        const edge = neighbors[i];
        const v = edge.to;
        const nd = curr.d + edge.dist;
        if (nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          pq.push({ idx: v, d: nd });
        }
      }
    }

    if (bestEndIdx === -1) return null;

    const path = [];
    let curr = bestEndIdx;
    while (curr !== -1) {
      path.push(curr);
      curr = prev[curr];
    }
    path.reverse();

    // 同一頂点0歩終了の防止: 駅間直線距離が 0.3km 以上あるのに path.length <= 1 の場合
    if (isDistinctStations && path.length <= 1) {
      const u0 = path[0];
      const neighbors = adj[u0] || [];
      let bestV = -1;
      let minComboDist = Infinity;
      for (const edge of neighbors) {
        const v = edge.to;
        const dSt2 = calcDistKm(st2, { lat: nodes[v][0], lng: nodes[v][1] });
        if (dSt2 < minComboDist) {
          minComboDist = dSt2;
          bestV = v;
        }
      }
      if (bestV !== -1) {
        path.push(bestV);
      }
    }

    return path.map(i => nodes[i]);
  }

  // 座標列の微小重複および鋭角折り返しトゲ (V字トゲ・スパイク) を除去
  function cleanPolylineSpikes(pts) {
    if (!pts || pts.length < 3) return pts ? pts.slice() : [];
    let result = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const prev = result[result.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.00003) {
        result.push(p);
      }
    }

    let changed = true;
    let passes = 0;
    while (changed && passes < 3 && result.length >= 3) {
      changed = false;
      passes++;
      const filtered = [result[0]];
      for (let i = 1; i < result.length - 1; i++) {
        const p0 = filtered[filtered.length - 1];
        const p1 = result[i];
        const p2 = result[i + 1];

        const latLen = 111000;
        const midLat = p1[0];
        const lngLen = 111000 * Math.cos(midLat * Math.PI / 180);

        const v1x = (p1[1] - p0[1]) * lngLen;
        const v1y = (p1[0] - p0[0]) * latLen;
        const v2x = (p2[1] - p1[1]) * lngLen;
        const v2y = (p2[0] - p1[0]) * latLen;

        const l1 = Math.hypot(v1x, v1y);
        const l2 = Math.hypot(v2x, v2y);

        if (l1 > 0 && l2 > 0) {
          const cosAngle = (v1x * v2x + v1y * v2y) / (l1 * l2);
          // 内積 < -0.3 (約107度以上の鋭角Uターン折り返し) で、かつ局所的なトゲ (片側300m以内) を除去
          if (cosAngle < -0.3 && (l1 < 300 || l2 < 300)) {
            changed = true;
            continue;
          }
        }
        filtered.push(p1);
      }
      filtered.push(result[result.length - 1]);
      result = filtered;
    }
    return result;
  }

  // 線路頂点と駅座標の端点接続において、進行方向と逆向きに一旦進む鋭角スパイク（折り返しヒゲ）を除去
  function smoothPathEndpoints(rawPath, st1, st2) {
    if (!rawPath || rawPath.length <= 2) return rawPath;

    let pts = rawPath.slice();

    // 始点側のスパイク（折り返しヒゲ）除去:
    // 駅 st1 -> pts[0] のベクトルと pts[0] -> pts[1] のベクトルの方向を調べ、
    // 逆向き鋭角（cosAngle < -0.2）かつ pts[1] の方が st1 に近い場合のみ pts[0] を除去
    if (pts.length > 2) {
      const latLen = 111000;
      const midLat = pts[0][0];
      const lngLen = 111000 * Math.cos(midLat * Math.PI / 180);

      const vsx = (pts[0][1] - st1.lng) * lngLen;
      const vsy = (pts[0][0] - st1.lat) * latLen;
      const lenVs = Math.hypot(vsx, vsy) || 1;

      const vtx = (pts[1][1] - pts[0][1]) * lngLen;
      const vty = (pts[1][0] - pts[0][0]) * latLen;
      const lenVt = Math.hypot(vtx, vty) || 1;

      const cosAngle = (vsx * vtx + vsy * vty) / (lenVs * lenVt);
      const d0 = calcDistKm(st1, { lat: pts[0][0], lng: pts[0][1] });
      const d1 = calcDistKm(st1, { lat: pts[1][0], lng: pts[1][1] });

      if (cosAngle < -0.2 && d1 < d0) {
        pts.shift();
      }
    }

    // 終点側のスパイク（折り返しヒゲ）除去:
    // pts[last-1] -> pts[last] のベクトルと pts[last] -> st2 のベクトルの方向を調べ、
    // 逆向き鋭角（cosAngle < -0.2）かつ pts[last-1] の方が st2 に近い場合のみ pts[last] を除去
    if (pts.length > 2) {
      const last = pts.length - 1;
      const latLen = 111000;
      const midLat = pts[last][0];
      const lngLen = 111000 * Math.cos(midLat * Math.PI / 180);

      const vtx = (pts[last][1] - pts[last - 1][1]) * lngLen;
      const vty = (pts[last][0] - pts[last - 1][0]) * latLen;
      const lenVt = Math.hypot(vtx, vty) || 1;

      const vsx = (st2.lng - pts[last][1]) * lngLen;
      const vsy = (st2.lat - pts[last][0]) * latLen;
      const lenVs = Math.hypot(vsx, vsy) || 1;

      const cosAngle = (vtx * vsx + vty * vsy) / (lenVt * lenVs);
      const dLast = calcDistKm(st2, { lat: pts[last][0], lng: pts[last][1] });
      const dPrev = calcDistKm(st2, { lat: pts[last - 1][0], lng: pts[last - 1][1] });

      if (cosAngle < -0.2 && dPrev < dLast) {
        pts.pop();
      }
    }

    return pts;
  }

  // セグメント線路座標の抽出 (トポロジーグラフ最短経路探索 + 幾何サニティチェック + 確実な端点スナップ)
  function getSegmentCoords(tracks, stations, lineId, fromStId, toStId, lines) {
    const st1 = stations[fromStId];
    const st2 = stations[toStId];
    if (!st1 || !st2 || !tracks) return [];

    const straightKm = calcDistKm(st1, st2);

    function tryLineCoords(lid) {
      const graph = getLineTrackGraph(tracks, lid, lines);
      if (!graph) return null;
      const rawPath = findTrackShortestPath(graph, st1, st2);
      if (!rawPath || rawPath.length === 0) return null;

      // 端点スナップを含めた累積実距離の計算
      const startSnapDist = calcDistKm(st1, { lat: rawPath[0][0], lng: rawPath[0][1] });
      const endSnapDist = calcDistKm(st2, { lat: rawPath[rawPath.length - 1][0], lng: rawPath[rawPath.length - 1][1] });

      // 端点スナップ距離の閾値 (新幹線は長大駅間・間引きのため6.0km、在来線は3.5km)
      const maxSnap = lid.startsWith('shinkansen-') ? 6.0 : 3.5;
      if (startSnapDist > maxSnap || endSnapDist > maxSnap) {
        return null;
      }

      let polyKm = startSnapDist + endSnapDist;
      for (let k = 0; k < rawPath.length - 1; k++) {
        polyKm += calcDistKm({ lat: rawPath[k][0], lng: rawPath[k][1] }, { lat: rawPath[k + 1][0], lng: rawPath[k + 1][1] });
      }

      // 幾何サニティチェック (異常な大回り・他方面への寄り道を検知)
      const maxAllowed = Math.max(straightKm * 2.5 + 3.0, 5.0);
      if (polyKm > maxAllowed) {
        return null;
      }

      return rawPath;
    }

    // 1. 指定路線 (lineId) の線路トポロジーグラフから最優先で探索 (新幹線指定時は新幹線軌道を確実に採用)
    let path = null;
    if (lineId) {
      path = tryLineCoords(lineId);
    }

    // 2. 指定路線で線路が見つからない場合のみ、駅共通の他路線をフォールバック探索
    // (新幹線なら新幹線のみ、在来線なら在来線のみを候補とし、軌道の混入を防止)
    if (!path && st1.lines && st2.lines) {
      const isShinkansen = !!(lineId && lineId.startsWith('shinkansen-'));
      const otherLines = st1.lines.filter(lid => {
        if (lid === lineId || !st2.lines.includes(lid)) return false;
        const otherIsShinkansen = lid.startsWith('shinkansen-');
        return isShinkansen ? otherIsShinkansen : !otherIsShinkansen;
      });
      for (const lid of otherLines) {
        path = tryLineCoords(lid);
        if (path) break;
      }
    }

    // 3. 共用・並行区間フォールバック
    // 新幹線セグメントの場合: 東北新幹線など共用親路線をフォールバック
    if (!path && lineId && lineId.startsWith('shinkansen-')) {
      const shinkansenCandidates = [
        'shinkansen-tohoku', 'shinkansen-tokaido', 'shinkansen-sanyo',
        'shinkansen-joetsu', 'shinkansen-hokuriku', 'shinkansen-kyushu'
      ];
      for (const lid of shinkansenCandidates) {
        if (lid === lineId) continue;
        path = tryLineCoords(lid);
        if (path) break;
      }
    } else if (!path && lineId && !lineId.startsWith('shinkansen-')) {
      // 在来線セグメントの場合: 駅の有する他在来線をフォールバック
      const candLines = Array.from(new Set([...(st1.lines || []), ...(st2.lines || [])]))
        .filter(lid => lid !== lineId && !lid.startsWith('shinkansen-'));
      for (const lid of candLines) {
        path = tryLineCoords(lid);
        if (path) break;
      }
    }

    // 4. 線路が見つからなかった、または異常判定された場合は両駅間の直線フォールバック
    if (!path || path.length === 0) {
      return [[st1.lat, st1.lng], [st2.lat, st2.lng]];
    }

    // ヒゲ除去
    let trimmedPath = smoothPathEndpoints(path, st1, st2);

    // 線分射影による「背景線路へのピタッと吸着」端点補正
    if (trimmedPath.length >= 2) {
      // 始点側: st1 から線分 trimmedPath[0]-trimmedPath[1] への射影
      const proj1 = projectPointToSegment(st1, trimmedPath[0], trimmedPath[1]);
      if (proj1.t >= 0 && proj1.t <= 1) {
        trimmedPath[0] = proj1.point;
      }
      // 終点側: st2 から線分 trimmedPath[last-1]-trimmedPath[last] への射影
      const last = trimmedPath.length - 1;
      const proj2 = projectPointToSegment(st2, trimmedPath[last - 1], trimmedPath[last]);
      if (proj2.t >= 0 && proj2.t <= 1) {
        trimmedPath[last] = proj2.point;
      }
    }

    // 生駅座標の強制 push/unshift を廃止し、オフセット実線路上の射影点列をそのまま返す
    // （微小重複頂点および鋭角折り返しトゲをクリーンアップ）
    const resultCoords = [];
    for (let k = 0; k < trimmedPath.length; k++) {
      const p = trimmedPath[k];
      if (resultCoords.length === 0) {
        resultCoords.push(p);
      } else {
        const prev = resultCoords[resultCoords.length - 1];
        if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.00003) {
          resultCoords.push(p);
        }
      }
    }

    return cleanPolylineSpikes(resultCoords);
  }

  /**
   * 駅名または駅IDから正確な駅オブジェクトを解決する
   * 同名異駅（例：大阪環状線「福島」と東北新幹線「福島」）の誤マッチを防止するため、
   * 1. stops に含まれる駅IDを最優先
   * 2. 新幹線路線を有する駅を優先
   * 3. 全体から検索
   */
  function resolveStation(stId, stName, stops, stations) {
    if (stId && stations[stId]) return stations[stId];
    if (stId && !stations[stId]) {
      const byName = Object.values(stations).find(s => s.name === stId);
      if (byName) return byName;
    }
    if (!stName) return null;
    if (stations[stName]) return stations[stName];
    if (stops && Array.isArray(stops)) {
      for (const id of stops) {
        if (stations[id] && stations[id].name === stName) {
          return stations[id];
        }
      }
    }
    const shinkansenMatch = Object.values(stations).find(s => s.name === stName && s.lines && s.lines.some(l => l.startsWith('shinkansen-')));
    if (shinkansenMatch) return shinkansenMatch;
    return Object.values(stations).find(s => s.name === stName);
  }

  /**
   * 新幹線指定区間を経由駅リスト (stops) に自動統合・展開する
   */
  function expandStopsWithShinkansen(stops, shinkansenSegs, stations) {
    if (!shinkansenSegs || shinkansenSegs.length === 0 || !stops || stops.length < 2) return stops;
    let result = [...stops];

    function getDist(stA, stB) {
      if (!stA || !stB || typeof stA.lat !== 'number' || typeof stB.lat !== 'number') return 99999;
      return calcDistKm(stA, stB);
    }

    for (const seg of shinkansenSegs) {
      const fromSt = resolveStation(seg.fromId, seg.from || seg.fromName, stops, stations);
      const toSt = resolveStation(seg.toId, seg.to || seg.toName, stops, stations);
      if (!fromSt || !toSt) continue;

      const id1 = fromSt.id;
      const id2 = toSt.id;

      // 既に id1 と id2 が連続して含まれているかチェック
      let alreadyPaired = false;
      for (let i = 0; i < result.length - 1; i++) {
        if ((result[i] === id1 && result[i + 1] === id2) || (result[i] === id2 && result[i + 1] === id1)) {
          alreadyPaired = true;
          break;
        }
      }
      if (alreadyPaired) continue;

      const idx1 = result.indexOf(id1);
      const idx2 = result.indexOf(id2);

      if (idx1 >= 0 && idx2 === -1) {
        // 発駅 (id1) のみ既存：id2 を既存駅の前か後ろの迂回増分が小さい方へ挿入
        if (idx1 === 0) {
          result.splice(1, 0, id2);
        } else if (idx1 === result.length - 1) {
          result.splice(idx1, 0, id2);
        } else {
          const prevSt = stations[result[idx1 - 1]];
          const nextSt = stations[result[idx1 + 1]];
          const prevDetour = getDist(prevSt, toSt) + getDist(toSt, fromSt) - getDist(prevSt, fromSt);
          const nextDetour = getDist(fromSt, toSt) + getDist(toSt, nextSt) - getDist(fromSt, nextSt);
          if (prevDetour < nextDetour) {
            result.splice(idx1, 0, id2);
          } else {
            result.splice(idx1 + 1, 0, id2);
          }
        }
      } else if (idx2 >= 0 && idx1 === -1) {
        // 着駅 (id2) のみ既存：id1 を既存駅の前か後ろの迂回増分が小さい方へ挿入
        if (idx2 === 0) {
          result.splice(1, 0, id1);
        } else if (idx2 === result.length - 1) {
          result.splice(idx2, 0, id1);
        } else {
          const prevSt = stations[result[idx2 - 1]];
          const nextSt = stations[result[idx2 + 1]];
          const prevDetour = getDist(prevSt, fromSt) + getDist(fromSt, toSt) - getDist(prevSt, toSt);
          const nextDetour = getDist(toSt, fromSt) + getDist(fromSt, nextSt) - getDist(toSt, nextSt);
          if (prevDetour < nextDetour) {
            result.splice(idx2, 0, id1);
          } else {
            result.splice(idx2 + 1, 0, id1);
          }
        }
      } else if (idx1 === -1 && idx2 === -1) {
        // 両方とも未含まれ：各区間 k (0 <= k < result.length - 1) について迂回増分を計算し最小の区間へ挿入
        let bestK = 0;
        let minDetour = Infinity;

        for (let k = 0; k < result.length - 1; k++) {
          const uSt = stations[result[k]];
          const vSt = stations[result[k + 1]];
          const detour = getDist(uSt, fromSt) + getDist(fromSt, toSt) + getDist(toSt, vSt) - getDist(uSt, vSt);
          if (detour < minDetour) {
            minDetour = detour;
            bestK = k;
          }
        }

        result.splice(bestK + 1, 0, id1, id2);
      }
    }

    return result;
  }

  // 旅規第16条の2 同一線扱い新幹線・並行在来線区間 (Corridor) ビルダー
  // ※東海道新幹線 (東京〜新大阪) は2026年3月改定により東海道本線と別線扱いのため含めない
  let CACHED_PARALLEL_CORRIDORS = null;
  function getSameLineParallelCorridors(stations, lines) {
    if (CACHED_PARALLEL_CORRIDORS) return CACHED_PARALLEL_CORRIDORS;

    let targetLines = lines || cachedLines;
    if (!targetLines || targetLines.length === 0) {
      if (typeof window !== 'undefined' && window.JR_LINES) targetLines = window.JR_LINES;
      else if (typeof require !== 'undefined') {
        try { targetLines = require('./data/build-data.js').JR_LINES; } catch(e) {
          try { targetLines = require('./jr-map/data/build-data.js').JR_LINES; } catch(e2) {}
        }
      }
    }

    let targetStations = stations || cachedStations;
    if (!targetStations || Object.keys(targetStations).length === 0) {
      if (typeof window !== 'undefined' && (window.STATIONS || window.JR_STATIONS)) targetStations = window.STATIONS || window.JR_STATIONS;
      else if (typeof require !== 'undefined') {
        try { targetStations = require('./data/build-data.js').JR_STATIONS; } catch(e) {
          try { targetStations = require('./jr-map/data/build-data.js').JR_STATIONS; } catch(e2) {}
        }
      }
    }

    if (!targetLines || !targetStations) return [];

    const lineMap = {};
    targetLines.forEach(l => lineMap[l.id] = l);

    function getStationNames(lineId, fromName, toName) {
      const l = lineMap[lineId];
      if (!l) return [];
      const chains = [l.stations, ...(l.branches || [])];
      for (const chain of chains) {
        const names = chain.map(id => targetStations[id]?.name).filter(Boolean);
        const i1 = names.indexOf(fromName);
        const i2 = names.indexOf(toName);
        if (i1 !== -1 && i2 !== -1) {
          const s = Math.min(i1, i2);
          const e = Math.max(i1, i2);
          return names.slice(s, e + 1);
        }
      }
      return [];
    }

    const corridorDefs = [
      // 1. 東海道新幹線 (熱海〜新大阪: 旅規第16条の2 / ※東京〜熱海は2026年3月改定により完全別線のため含めない)
      { id: 'same-line::tokaido::atami-mishima', endpoints: ['熱海', '三島'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['熱海', '三島'], cLines: ['tokaido', 'tokai-tokaido'], cSts: getStationNames('tokai-tokaido', '熱海', '三島') },
      { id: 'same-line::tokaido::mishima-shizuoka', endpoints: ['三島', '静岡'], isParagraph2: true, sLine: 'shinkansen-tokaido', sSts: ['三島', '新富士', '静岡'], cLines: ['tokai-tokaido'], cSts: getStationNames('tokai-tokaido', '三島', '静岡') },
      { id: 'same-line::tokaido::shizuoka-kakegawa', endpoints: ['静岡', '掛川'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['静岡', '掛川'], cLines: ['tokai-tokaido'], cSts: getStationNames('tokai-tokaido', '静岡', '掛川') },
      { id: 'same-line::tokaido::kakegawa-hamamatsu', endpoints: ['掛川', '浜松'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['掛川', '浜松'], cLines: ['tokai-tokaido'], cSts: getStationNames('tokai-tokaido', '掛川', '浜松') },
      { id: 'same-line::tokaido::hamamatsu-toyohashi', endpoints: ['浜松', '豊橋'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['浜松', '豊橋'], cLines: ['tokai-tokaido'], cSts: getStationNames('tokai-tokaido', '浜松', '豊橋') },
      { id: 'same-line::tokaido::toyohashi-mikawaanjo', endpoints: ['豊橋', '三河安城'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['豊橋', '三河安城'], cLines: ['tokai-tokaido'], cSts: getStationNames('tokai-tokaido', '豊橋', '三河安城') },
      { id: 'same-line::tokaido::mikawaanjo-nagoya', endpoints: ['三河安城', '名古屋'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['三河安城', '名古屋'], cLines: ['tokai-tokaido'], cSts: getStationNames('tokai-tokaido', '三河安城', '名古屋') },
      { id: 'same-line::tokaido::nagoya-maibara', endpoints: ['名古屋', '米原'], isParagraph2: true, sLine: 'shinkansen-tokaido', sSts: ['名古屋', '岐阜羽島', '米原'], cLines: ['tokai-tokaido', 'tokaido-west'], cSts: getStationNames('tokai-tokaido', '名古屋', '米原') },
      { id: 'same-line::tokaido::maibara-kyoto', endpoints: ['米原', '京都'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['米原', '京都'], cLines: ['tokaido-west'], cSts: getStationNames('tokaido-west', '米原', '京都') },
      { id: 'same-line::tokaido::kyoto-shinosaka', endpoints: ['京都', '新大阪'], isParagraph2: false, sLine: 'shinkansen-tokaido', sSts: ['京都', '新大阪'], cLines: ['tokaido-west'], cSts: getStationNames('tokaido-west', '京都', '新大阪') },

      // 2. 山陽新幹線 (新大阪〜博多: 新大阪〜新下関は旅規第16条の2、新下関〜小倉・小倉〜博多は第16条の3・第68条第4項第3号により各区間内の直接乗継・同一線重複を禁止)
      { id: 'same-line::sanyo::shinosaka-nishiakashi', endpoints: ['新大阪', '西明石'], isParagraph2: true, sLine: 'shinkansen-sanyo', sSts: ['新大阪', '新神戸', '西明石'], cLines: ['tokaido-west', 'sanyo-main'], cSts: [...getStationNames('tokaido-west', '新大阪', '神戸'), ...getStationNames('sanyo-main', '神戸', '西明石')] },
      { id: 'same-line::sanyo::nishiakashi-himeji', endpoints: ['西明石', '姫路'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['西明石', '姫路'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '西明石', '姫路') },
      { id: 'same-line::sanyo::himeji-aioi', endpoints: ['姫路', '相生'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['姫路', '相生'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '姫路', '相生') },
      { id: 'same-line::sanyo::aioi-okayama', endpoints: ['相生', '岡山'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['相生', '岡山'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '相生', '岡山') },
      { id: 'same-line::sanyo::okayama-shinkurashiki', endpoints: ['岡山', '新倉敷'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['岡山', '新倉敷'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '岡山', '新倉敷') },
      { id: 'same-line::sanyo::shinkurashiki-fukuyama', endpoints: ['新倉敷', '福山'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['新倉敷', '福山'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '新倉敷', '福山') },
      { id: 'same-line::sanyo::fukuyama-mihara', endpoints: ['福山', '三原'], isParagraph2: true, sLine: 'shinkansen-sanyo', sSts: ['福山', '新尾道', '三原'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '福山', '三原') },
      { id: 'same-line::sanyo::mihara-hiroshima', endpoints: ['三原', '広島'], isParagraph2: true, sLine: 'shinkansen-sanyo', sSts: ['三原', '東広島', '広島'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '三原', '広島') },
      { id: 'same-line::sanyo::hiroshima-tokuyama', endpoints: ['広島', '徳山'], isParagraph2: true, sLine: 'shinkansen-sanyo', sSts: ['広島', '新岩国', '徳山'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '広島', '徳山') },
      { id: 'same-line::sanyo::tokuyama-shinyamaguchi', endpoints: ['徳山', '新山口'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['徳山', '新山口'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '徳山', '新山口') },
      { id: 'same-line::sanyo::shinyamaguchi-asa', endpoints: ['新山口', '厚狭'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['新山口', '厚狭'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '新山口', '厚狭') },
      { id: 'same-line::sanyo::asa-shinshimonoseki', endpoints: ['厚狭', '新下関'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['厚狭', '新下関'], cLines: ['sanyo-main'], cSts: getStationNames('sanyo-main', '厚狭', '新下関') },
      { id: 'same-line::sanyo::shinshimonoseki-kokura', endpoints: ['新下関', '小倉'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['新下関', '小倉'], cLines: ['sanyo-main', 'kyushu-sanyo', 'kyushu-kagoshima'], cSts: ['新下関', '幡生', '下関', '門司', '小倉'] },
      { id: 'same-line::sanyo::kokura-hakata', endpoints: ['小倉', '博多'], isParagraph2: false, sLine: 'shinkansen-sanyo', sSts: ['小倉', '博多'], cLines: ['kyushu-kagoshima'], cSts: getStationNames('kyushu-kagoshima', '小倉', '博多') },

      // 3. 東北新幹線 (東京〜盛岡)
      {
        id: 'same-line::tohoku::tokyo-ueno',
        endpoints: ['東京', '上野'],
        isParagraph2: false,
        sLine: 'shinkansen-tohoku',
        sLines: ['shinkansen-tohoku', 'shinkansen-joetsu', 'shinkansen-hokuriku', 'shinkansen-yamagata', 'shinkansen-akita'],
        sSts: ['東京', '上野'],
        cLines: ['tohoku-main'],
        cSts: getStationNames('tohoku-main', '東京', '上野')
      },
      {
        id: 'same-line::tohoku::ueno-omiya',
        endpoints: ['上野', '大宮'],
        isParagraph2: false,
        sLine: 'shinkansen-tohoku',
        sLines: ['shinkansen-tohoku', 'shinkansen-joetsu', 'shinkansen-hokuriku', 'shinkansen-yamagata', 'shinkansen-akita'],
        sSts: ['上野', '大宮'],
        cLines: ['tohoku-main', 'akabane-line'],
        cSts: [
          '上野', '鶯谷', '日暮里', '西日暮里', '田端', '上中里', '尾久', '王子', '東十条', '赤羽',
          '川口', '西川口', '蕨', '南浦和', '浦和', '北浦和', '与野', 'さいたま新都心', '大宮',
          '北赤羽', '浮間舟渡', '戸田公園', '戸田', '北戸田', '武蔵浦和', '中浦和', '南与野', '与野本町', '北与野'
        ]
      },
      { id: 'same-line::tohoku::omiya-oyama', endpoints: ['大宮', '小山'], isParagraph2: false, sLine: 'shinkansen-tohoku', sSts: ['大宮', '小山'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '大宮', '小山') },
      { id: 'same-line::tohoku::oyama-utsunomiya', endpoints: ['小山', '宇都宮'], isParagraph2: false, sLine: 'shinkansen-tohoku', sSts: ['小山', '宇都宮'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '小山', '宇都宮') },
      { id: 'same-line::tohoku::utsunomiya-nasushiobara', endpoints: ['宇都宮', '那須塩原'], isParagraph2: false, sLine: 'shinkansen-tohoku', sSts: ['宇都宮', '那須塩原'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '宇都宮', '那須塩原') },
      { id: 'same-line::tohoku::nasushiobara-shinshirakawa', endpoints: ['那須塩原', '新白河'], isParagraph2: false, sLine: 'shinkansen-tohoku', sSts: ['那須塩原', '新白河'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '那須塩原', '新白河') },
      { id: 'same-line::tohoku::shinshirakawa-koriyama', endpoints: ['新白河', '郡山'], isParagraph2: false, sLine: 'shinkansen-tohoku', sSts: ['新白河', '郡山'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '新白河', '郡山') },
      { id: 'same-line::tohoku::koriyama-fukushima', endpoints: ['郡山', '福島'], isParagraph2: false, sLine: 'shinkansen-tohoku', sSts: ['郡山', '福島'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '郡山', '福島') },
      { id: 'same-line::tohoku::fukushima-sendai', endpoints: ['福島', '仙台'], isParagraph2: true, sLine: 'shinkansen-tohoku', sSts: ['福島', '白石蔵王', '仙台'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '福島', '仙台') },
      { id: 'same-line::tohoku::sendai-ichinoseki', endpoints: ['仙台', '一ノ関'], isParagraph2: true, sLine: 'shinkansen-tohoku', sSts: ['仙台', '古川', 'くりこま高原', '一ノ関'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '仙台', '一ノ関') },
      { id: 'same-line::tohoku::ichinoseki-kitakami', endpoints: ['一ノ関', '北上'], isParagraph2: true, sLine: 'shinkansen-tohoku', sSts: ['一ノ関', '水沢江刺', '北上'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '一ノ関', '北上') },
      { id: 'same-line::tohoku::kitakami-morioka', endpoints: ['北上', '盛岡'], isParagraph2: true, sLine: 'shinkansen-tohoku', sSts: ['北上', '新花巻', '盛岡'], cLines: ['tohoku-main'], cSts: getStationNames('tohoku-main', '北上', '盛岡') },

      // 4. 上越新幹線 (大宮〜新潟)
      { id: 'same-line::joetsu::omiya-kumagaya', endpoints: ['大宮', '熊谷'], isParagraph2: false, sLine: 'shinkansen-joetsu', sSts: ['大宮', '熊谷'], cLines: ['takasaki-line'], cSts: getStationNames('takasaki-line', '大宮', '熊谷') },
      { id: 'same-line::joetsu::kumagaya-takasaki', endpoints: ['熊谷', '高崎'], isParagraph2: true, sLine: 'shinkansen-joetsu', sSts: ['熊谷', '本庄早稲田', '高崎'], cLines: ['takasaki-line'], cSts: getStationNames('takasaki-line', '熊谷', '高崎') },
      { id: 'same-line::joetsu::takasaki-echigoyuzawa', endpoints: ['高崎', '越後湯沢'], isParagraph2: true, sLine: 'shinkansen-joetsu', sSts: ['高崎', '上毛高原', '越後湯沢'], cLines: ['joetsu-line'], cSts: getStationNames('joetsu-line', '高崎', '越後湯沢') },
      { id: 'same-line::joetsu::echigoyuzawa-urasa', endpoints: ['越後湯沢', '浦佐'], isParagraph2: false, sLine: 'shinkansen-joetsu', sSts: ['越後湯沢', '浦佐'], cLines: ['joetsu-line'], cSts: getStationNames('joetsu-line', '越後湯沢', '浦佐') },
      { id: 'same-line::joetsu::urasa-nagaoka', endpoints: ['浦佐', '長岡'], isParagraph2: false, sLine: 'shinkansen-joetsu', sSts: ['浦佐', '長岡'], cLines: ['joetsu-line', 'shinetsu-line'], cSts: [...getStationNames('joetsu-line', '浦佐', '宮内'), ...getStationNames('shinetsu-line', '宮内', '長岡')] },
      { id: 'same-line::joetsu::nagaoka-niigata', endpoints: ['長岡', '新潟'], isParagraph2: true, sLine: 'shinkansen-joetsu', sSts: ['長岡', '燕三条', '新潟'], cLines: ['shinetsu-line'], cSts: getStationNames('shinetsu-line', '長岡', '新潟') },

      // 5. 九州新幹線 (博多〜新八代、川内〜鹿児島中央)
      { id: 'same-line::kyushu::hakata-kurume', endpoints: ['博多', '久留米'], isParagraph2: true, sLine: 'shinkansen-kyushu', sSts: ['博多', '新鳥栖', '久留米'], cLines: ['kyushu-kagoshima'], cSts: getStationNames('kyushu-kagoshima', '博多', '久留米') },
      { id: 'same-line::kyushu::kurume-chikugofunagoya', endpoints: ['久留米', '筑後船小屋'], isParagraph2: false, sLine: 'shinkansen-kyushu', sSts: ['久留米', '筑後船小屋'], cLines: ['kyushu-kagoshima'], cSts: getStationNames('kyushu-kagoshima', '久留米', '筑後船小屋') },
      { id: 'same-line::kyushu::chikugofunagoya-kumamoto', endpoints: ['筑後船小屋', '熊本'], isParagraph2: true, sLine: 'shinkansen-kyushu', sSts: ['筑後船小屋', '新大牟田', '新玉名', '熊本'], cLines: ['kyushu-kagoshima'], cSts: getStationNames('kyushu-kagoshima', '筑後船小屋', '熊本') },
      { id: 'same-line::kyushu::kumamoto-shinyatsushiro', endpoints: ['熊本', '新八代'], isParagraph2: false, sLine: 'shinkansen-kyushu', sSts: ['熊本', '新八代'], cLines: ['kyushu-kagoshima'], cSts: getStationNames('kyushu-kagoshima', '熊本', '新八代') },
      { id: 'same-line::kyushu::sendai-kagoshimachuo', endpoints: ['川内', '鹿児島中央'], isParagraph2: false, sLine: 'shinkansen-kyushu', sSts: ['川内', '鹿児島中央'], cLines: ['kyushu-kagoshima'], cSts: getStationNames('kyushu-kagoshima', '川内', '鹿児島中央') },

      // 6. 西九州新幹線 (諫早〜長崎)
      { id: 'same-line::nishi-kyushu::isahaya-nagasaki', endpoints: ['諫早', '長崎'], isParagraph2: false, sLine: 'shinkansen-nishi-kyushu', sSts: ['諫早', '長崎'], cLines: ['kyushu-nagasaki'], cSts: getStationNames('kyushu-nagasaki', '諫早', '長崎') },

      // 7. ミニ新幹線 (山形新幹線: 福島〜新庄＝奥羽本線、秋田新幹線: 盛岡〜大曲＝田沢湖線・大曲〜秋田＝奥羽本線)
      { id: 'same-line::yamagata::fukushima-yonezawa', endpoints: ['福島', '米沢'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['福島', '米沢'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '福島', '米沢') },
      { id: 'same-line::yamagata::yonezawa-takahata', endpoints: ['米沢', '高畠'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['米沢', '高畠'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '米沢', '高畠') },
      { id: 'same-line::yamagata::takahata-akayu', endpoints: ['高畠', '赤湯'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['高畠', '赤湯'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '高畠', '赤湯') },
      { id: 'same-line::yamagata::akayu-kaminoyama', endpoints: ['赤湯', 'かみのやま温泉'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['赤湯', 'かみのやま温泉'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '赤湯', 'かみのやま温泉') },
      { id: 'same-line::yamagata::kaminoyama-yamagata', endpoints: ['かみのやま温泉', '山形'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['かみのやま温泉', '山形'], cLines: ['ou-main'], cSts: getStationNames('ou-main', 'かみのやま温泉', '山形') },
      { id: 'same-line::yamagata::yamagata-tendo', endpoints: ['山形', '天童'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['山形', '天童'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '山形', '天童') },
      { id: 'same-line::yamagata::tendo-higashine', endpoints: ['天童', 'さくらんぼ東根'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['天童', 'さくらんぼ東根'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '天童', 'さくらんぼ東根') },
      { id: 'same-line::yamagata::higashine-murayama', endpoints: ['さくらんぼ東根', '村山'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['さくらんぼ東根', '村山'], cLines: ['ou-main'], cSts: getStationNames('ou-main', 'さくらんぼ東根', '村山') },
      { id: 'same-line::yamagata::murayama-oishida', endpoints: ['村山', '大石田'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['村山', '大石田'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '村山', '大石田') },
      { id: 'same-line::yamagata::oishida-shinjo', endpoints: ['大石田', '新庄'], isParagraph2: false, sLine: 'shinkansen-yamagata', sSts: ['大石田', '新庄'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '大石田', '新庄') },

      { id: 'same-line::akita::morioka-shizukuishi', endpoints: ['盛岡', '雫石'], isParagraph2: false, sLine: 'shinkansen-akita', sSts: ['盛岡', '雫石'], cLines: ['tazawako-line'], cSts: getStationNames('tazawako-line', '盛岡', '雫石') },
      { id: 'same-line::akita::shizukuishi-tazawako', endpoints: ['雫石', '田沢湖'], isParagraph2: false, sLine: 'shinkansen-akita', sSts: ['雫石', '田沢湖'], cLines: ['tazawako-line'], cSts: getStationNames('tazawako-line', '雫石', '田沢湖') },
      { id: 'same-line::akita::tazawako-kakunodate', endpoints: ['田沢湖', '角館'], isParagraph2: false, sLine: 'shinkansen-akita', sSts: ['田沢湖', '角館'], cLines: ['tazawako-line'], cSts: getStationNames('tazawako-line', '田沢湖', '角館') },
      { id: 'same-line::akita::kakunodate-omagari', endpoints: ['角館', '大曲'], isParagraph2: false, sLine: 'shinkansen-akita', sSts: ['角館', '大曲'], cLines: ['tazawako-line'], cSts: getStationNames('tazawako-line', '角館', '大曲') },
      { id: 'same-line::akita::omagari-akita', endpoints: ['大曲', '秋田'], isParagraph2: false, sLine: 'shinkansen-akita', sSts: ['大曲', '秋田'], cLines: ['ou-main'], cSts: getStationNames('ou-main', '大曲', '秋田') }
    ];

    CACHED_PARALLEL_CORRIDORS = corridorDefs.map(def => {
      const endpoints = def.endpoints || [def.sSts[0], def.sSts[def.sSts.length - 1]];
      const intermediateNames = new Set(def.cSts.filter(n => !endpoints.includes(n)));
      const intermediateIds = new Set();
      (def.cLines || []).forEach(lid => {
        const l = lineMap[lid];
        if (!l) return;
        [l.stations, ...(l.branches || [])].flat().forEach(stId => {
          if (intermediateNames.has(targetStations[stId]?.name)) {
            intermediateIds.add(stId);
          }
        });
      });

      const sIntermediateNames = new Set(def.sSts.filter(n => !endpoints.includes(n)));
      const sIntermediateIds = new Set();
      (def.sLines || [def.sLine]).forEach(lid => {
        const l = lineMap[lid];
        if (!l) return;
        [l.stations, ...(l.branches || [])].flat().forEach(stId => {
          if (sIntermediateNames.has(targetStations[stId]?.name)) {
            sIntermediateIds.add(stId);
          }
        });
      });

      return {
        id: def.id,
        endpoints: endpoints,
        isParagraph2: !!def.isParagraph2,
        shinkansenLine: def.sLine || (def.sLines && def.sLines[0]),
        shinkansenLines: new Set(def.sLines || [def.sLine]),
        shinkansenStations: new Set(def.sSts),
        conventionalLines: new Set(def.cLines),
        conventionalStations: new Set(def.cSts),
        conventionalIntermediateStationIds: intermediateIds,
        shinkansenIntermediateStationIds: sIntermediateIds
      };
    });

    return CACHED_PARALLEL_CORRIDORS;
  }

  // コリドー内の新幹線・並行在来線エッジキーの取得キャッシュ
  function getCorridorEdges(graph, stations, corridor) {
    if (corridor._cachedEdges) return corridor._cachedEdges;
    const sEdges = new Set();
    const cEdges = new Set();
    graph.forEach((edges, u) => {
      const stU = stations[u];
      const nU = stU ? stU.name : u;
      edges.forEach(e => {
        const v = e.to;
        const stV = stations[v];
        const nV = stV ? stV.name : v;
        const isMatchS = corridor.shinkansenLines ? corridor.shinkansenLines.has(e.lineId) : (e.lineId === corridor.shinkansenLine);
        if (isMatchS && corridor.shinkansenStations.has(nU) && corridor.shinkansenStations.has(nV)) {
          sEdges.add(u + '::' + v);
          sEdges.add(v + '::' + u);
        }
        if (corridor.conventionalLines.has(e.lineId) && corridor.conventionalStations.has(nU) && corridor.conventionalStations.has(nV)) {
          cEdges.add(u + '::' + v);
          cEdges.add(v + '::' + u);
        }
      });
    });
    corridor._cachedEdges = { sEdges, cEdges };
    return corridor._cachedEdges;
  }

  // 原則同一線コリドー (isParagraph2 === false) のエッジマップキャッシュ
  let CACHED_PARALLEL_EDGE_MAP = null;

  function getSameLineParallelEdgeMap(stations, lines) {
    if (CACHED_PARALLEL_EDGE_MAP) return CACHED_PARALLEL_EDGE_MAP;
    const targetStations = stations || cachedStations;
    const targetLines = lines || cachedLines;
    if (!targetStations || !targetLines) return new Map();

    const corridors = getSameLineParallelCorridors(targetStations, targetLines);
    const lineMap = {};
    (Array.isArray(targetLines) ? targetLines : Object.values(targetLines)).forEach(l => {
      if (l && l.id) lineMap[l.id] = l;
    });

    const map = new Map();

    corridors.forEach(c => {
      if (c.isParagraph2) return; // 原則同一線区間 (isParagraph2 === false) のみ対象

      // 1. 新幹線側エッジ
      c.shinkansenLines.forEach(lineId => {
        const l = lineMap[lineId];
        if (!l) return;
        const chains = [l.stations, ...(l.branches || [])];
        chains.forEach(chain => {
          for (let i = 0; i < chain.length - 1; i++) {
            const u = chain[i];
            const v = chain[i + 1];
            const nu = targetStations[u]?.name || u;
            const nv = targetStations[v]?.name || v;
            if (c.shinkansenStations.has(nu) && c.shinkansenStations.has(nv)) {
              const val = { corridorId: c.id, isParagraph2: false, side: 'shinkansen' };
              map.set(lineId + '::' + nu + '::' + nv, val);
              map.set(lineId + '::' + nv + '::' + nu, val);
              map.set(lineId + '::' + u + '::' + v, val);
              map.set(lineId + '::' + v + '::' + u, val);
            }
          }
        });
      });

      // 2. 在来線側エッジ
      c.conventionalLines.forEach(lineId => {
        const l = lineMap[lineId];
        if (!l) return;
        const chains = [l.stations, ...(l.branches || [])];
        chains.forEach(chain => {
          for (let i = 0; i < chain.length - 1; i++) {
            const u = chain[i];
            const v = chain[i + 1];
            const nu = targetStations[u]?.name || u;
            const nv = targetStations[v]?.name || v;
            if (c.conventionalStations.has(nu) && c.conventionalStations.has(nv)) {
              const val = { corridorId: c.id, isParagraph2: false, side: 'conventional' };
              map.set(lineId + '::' + nu + '::' + nv, val);
              map.set(lineId + '::' + nv + '::' + nu, val);
              map.set(lineId + '::' + u + '::' + v, val);
              map.set(lineId + '::' + v + '::' + u, val);
            }
          }
        });
      });
    });

    CACHED_PARALLEL_EDGE_MAP = map;
    return CACHED_PARALLEL_EDGE_MAP;
  }

  function getFareRulesDataLocal() {
    if (typeof window !== 'undefined' && window.JR_FARE_RULES_DATA) {
      return window.JR_FARE_RULES_DATA;
    }
    if (typeof require !== 'undefined') {
      try { return require('./data/fare-rules-data.js'); } catch (e) {
        try { return require('./jr-map/data/fare-rules-data.js'); } catch (e2) {}
      }
    }
    return null;
  }

  let CACHED_BRANCH_EXEMPTION_META = null;
  function getBranchExemptionMeta() {
    if (CACHED_BRANCH_EXEMPTION_META) return CACHED_BRANCH_EXEMPTION_META;
    const frd = getFareRulesDataLocal();
    const rules = (frd && Array.isArray(frd.ALL_BRANCH_TURNAROUND_EXEMPTIONS))
      ? frd.ALL_BRANCH_TURNAROUND_EXEMPTIONS
      : [];
    const byBranchId = new Map();
    const byTurnaroundId = new Map();
    const bypassRules = [];

    rules.forEach(raw => {
      const corridorStationIds = raw.corridorStationIds || [raw.branchStationId, ...(raw.intermediateStationIds || []), raw.turnaroundStationId];
      const corridorStationSet = (raw.corridorStationSet instanceof Set) ? raw.corridorStationSet : new Set(corridorStationIds);
      const nonStopoverStationIds = raw.nonStopoverStationIds || [...(raw.intermediateStationIds || []), raw.turnaroundStationId];
      const rule = {
        ...raw,
        corridorStationIds,
        corridorStationSet,
        nonStopoverStationIds
      };
      if (!byBranchId.has(rule.branchStationId)) byBranchId.set(rule.branchStationId, []);
      byBranchId.get(rule.branchStationId).push(rule);
      if (!byTurnaroundId.has(rule.turnaroundStationId)) byTurnaroundId.set(rule.turnaroundStationId, []);
      byTurnaroundId.get(rule.turnaroundStationId).push(rule);
      if (Array.isArray(rule.shinkansenBypassConfigs) && rule.shinkansenBypassConfigs.length > 0) {
        bypassRules.push(rule);
      }
    });

    CACHED_BRANCH_EXEMPTION_META = { rules, byBranchId, byTurnaroundId, bypassRules };
    return CACHED_BRANCH_EXEMPTION_META;
  }

  function isRuleEndpointsAllowedForRoute(rule, deptId, destId) {
    if (!rule || !rule.corridorStationSet) return true;
    const okSide = (stId) => {
      if (!rule.corridorStationSet.has(stId)) return true;
      return !!(rule.allowedEndpointSet && rule.allowedEndpointSet.has(stId));
    };
    if (!okSide(deptId) || !okSide(destId)) return false;
    if (Array.isArray(rule.requiredEndpointPair) && rule.requiredEndpointPair.length === 2) {
      const [a, b] = rule.requiredEndpointPair;
      return (deptId === a && destId === b) || (deptId === b && destId === a);
    }
    if (rule.requiredEndpointSet && rule.requiredEndpointSet.size > 0) {
      return rule.requiredEndpointSet.has(deptId) || rule.requiredEndpointSet.has(destId);
    }
    return true;
  }

  function checkRuleSideNeighbors(rule, leftName, rightName) {
    const hasSideA = !!(rule.sideANeighborSet && rule.sideANeighborSet.size > 0);
    const hasSideB = !!(rule.sideBNeighborSet && rule.sideBNeighborSet.size > 0);
    if (!hasSideA && !hasSideB) return true;
    if (leftName !== null && rightName !== null) {
      if (hasSideA && hasSideB) {
        return (rule.sideANeighborSet.has(leftName) && rule.sideBNeighborSet.has(rightName)) ||
               (rule.sideANeighborSet.has(rightName) && rule.sideBNeighborSet.has(leftName));
      }
      if (hasSideA) return rule.sideANeighborSet.has(leftName) || rule.sideANeighborSet.has(rightName);
      return rule.sideBNeighborSet.has(leftName) || rule.sideBNeighborSet.has(rightName);
    }
    const outName = leftName || rightName;
    if (!outName) return false;
    if (hasSideA && hasSideB) {
      return rule.sideBNeighborSet.has(outName);
    }
    if (hasSideA) return rule.sideANeighborSet.has(outName);
    return rule.sideBNeighborSet.has(outName);
  }

  function getLineCompanyLocal(lineId, lineName, fromSt, toSt, stations) {
    if (typeof window !== 'undefined' && window.JR_FARE_ENGINE && window.JR_FARE_ENGINE.getLineCompany) {
      return window.JR_FARE_ENGINE.getLineCompany(lineId, lineName, fromSt, toSt, stations);
    }
    if (typeof require !== 'undefined') {
      try {
        const fe = require('./fare-engine.js');
        if (fe && fe.getLineCompany) return fe.getLineCompany(lineId, lineName, fromSt, toSt, stations);
      } catch (e) {}
    }
    if (!lineId) return 'east';
    if (lineId === 'shinkansen-tokaido' || lineId.startsWith('tokai-')) return 'central';
    if (lineId.startsWith('hokkaido-') || lineId === 'shinkansen-hokkaido') return 'hokkaido';
    if (lineId.startsWith('shikoku-')) return 'shikoku';
    if (lineId !== 'hakataminami-line' && (lineId.startsWith('kyushu-') || lineId === 'shinkansen-kyushu' || lineId === 'shinkansen-nishi-kyushu')) return 'kyushu';
    if (lineId === 'shinkansen-sanyo') return 'west';
    return 'east';
  }

  function isOppositeSideAllowedByBranchRule(startId, endId, currId, edge, oppositeEdges, prev) {
    const meta = getBranchExemptionMeta();
    if (!meta || !meta.bypassRules || meta.bypassRules.length === 0) return false;
    for (const rule of meta.bypassRules) {
      if (rule.corridorStationSet.has(startId) || rule.corridorStationSet.has(endId)) continue;
      if (!edge.isShinkansen) {
        // Case 2a: current edge is conventional strictly inside L..R, and opposite Shinkansen edge matches bypassConfig
        if (!rule.corridorStationSet.has(currId) || !rule.corridorStationSet.has(edge.to)) continue;
        const allOppositeMatch = oppositeEdges.every(oe =>
          rule.shinkansenBypassConfigs.some(cfg =>
            cfg.lineIds.includes(oe.lineId) &&
            ((oe.fromId === cfg.adjStationId && oe.toId === rule.turnaroundStationId) ||
             (oe.fromId === rule.turnaroundStationId && oe.toId === cfg.adjStationId))
          )
        );
        if (allOppositeMatch) return true;
      } else {
        // Case 2b: current edge is Shinkansen R -> adjStationId, and all opposite conventional edges are inside L..R
        const matchesCfg = rule.shinkansenBypassConfigs.find(cfg =>
          cfg.lineIds.includes(edge.lineId) &&
          currId === rule.turnaroundStationId &&
          edge.to === cfg.adjStationId
        );
        if (!matchesCfg) continue;
        const allOppositeInside = oppositeEdges.every(oe =>
          rule.corridorStationSet.has(oe.fromId) && rule.corridorStationSet.has(oe.toId)
        );
        if (!allOppositeInside) continue;
        // Also ensure entry into L was NOT from passedMainNeighborIds
        let entryOk = true;
        for (const oe of oppositeEdges) {
          if (oe.fromId === rule.branchStationId) {
            const pEntry = prev.get(oe.fromKey);
            if (pEntry && matchesCfg.passedMainNeighborIds.includes(pEntry.fromId)) {
              entryOk = false;
              break;
            }
          }
        }
        if (entryOk) return true;
      }
    }
    return false;
  }

  /**
   * 分岐駅を通過する列車（A: 45区間）および特定列車による折り返し区間外乗車（B: 15区間）の特例検出
   */
  function detectBranchAndTurnaroundExemptions(fullSegments, deptId, destId, stations, sameLineCorridors) {
    const emptyResult = {
      exemptions: [],
      exemptedUndirectedEdgeDecr: new Map(),
      exemptedNameEdgeDecr: new Map(),
      exemptedStationCountDecr: new Map(),
      exemptedConvSegIndices: new Set(),
      exemptedCorridorStations: new Set()
    };
    if (!fullSegments || fullSegments.length < 2) return emptyResult;

    const meta = getBranchExemptionMeta();
    if (!meta || !meta.rules || meta.rules.length === 0) return emptyResult;

    const allStationIds = [fullSegments[0].from, ...fullSegments.map(s => s.to)];
    const exemptions = [];
    const exemptedUndirectedEdgeDecr = new Map();
    const exemptedNameEdgeDecr = new Map();
    const exemptedStationCountDecr = new Map();
    const exemptedConvSegIndices = new Set();
    const exemptedCorridorStations = new Set();
    const claimedSegIndices = new Set();

    const addDecr = (map, key, amount = 1) => {
      map.set(key, (map.get(key) || 0) + amount);
    };

    const getEdgeKeys = (seg) => {
      const sepTrackType = getSeparateShinkansenTrackType(seg);
      const trackType = sepTrackType || 'standard';
      const idKey = seg.from < seg.to ? `${trackType}::${seg.from}::${seg.to}` : `${trackType}::${seg.to}::${seg.from}`;
      const n1 = stations[seg.from] ? stations[seg.from].name : seg.from;
      const n2 = stations[seg.to] ? stations[seg.to].name : seg.to;
      const nameKey = (n1 !== n2)
        ? (n1 < n2 ? `name::${trackType}::${n1}::${n2}` : `name::${trackType}::${n2}::${n1}`)
        : null;
      return { idKey, nameKey };
    };

    // Pattern 1: 明示的な折り返しパターン ([... ->] L -> ... -> R -> ... -> L [-> ...])
    for (let i = 0; i <= allStationIds.length - 3; i++) {
      const stL = allStationIds[i];
      const candidates = meta.byBranchId.get(stL);
      if (!candidates || candidates.length === 0) continue;

      for (const rule of candidates) {
        if (!isRuleEndpointsAllowedForRoute(rule, deptId, destId)) continue;
        const leftNeighborId = (i > 0) ? allStationIds[i - 1] : null;
        if (leftNeighborId !== null && rule.corridorStationSet.has(leftNeighborId)) continue;
        if (i === 0 && !(rule.allowedEndpointSet && rule.allowedEndpointSet.has(deptId))) continue;

        let p = i;
        while (
          p < fullSegments.length &&
          !fullSegments[p].isShinkansen &&
          rule.corridorStationSet.has(allStationIds[p + 1])
        ) {
          p++;
        }
        const k = p;
        if (k <= i + 1) continue;
        if (allStationIds[k] !== rule.branchStationId) continue;
        const rightNeighborId = (k + 1 < allStationIds.length) ? allStationIds[k + 1] : null;
        if (rightNeighborId !== null && rule.corridorStationSet.has(rightNeighborId)) continue;
        if (rightNeighborId === null && !(rule.allowedEndpointSet && rule.allowedEndpointSet.has(destId))) continue;
        // 発側と着側が同一駅（単なる単純往復）は除外
        if (leftNeighborId !== null && rightNeighborId !== null && leftNeighborId === rightNeighborId) continue;

        const leftName = leftNeighborId ? ((stations[leftNeighborId] && stations[leftNeighborId].name) || leftNeighborId) : null;
        const rightName = rightNeighborId ? ((stations[rightNeighborId] && stations[rightNeighborId].name) || rightNeighborId) : null;
        if (!checkRuleSideNeighbors(rule, leftName, rightName)) continue;

        // 折り返し区間内 [i+1 .. k-1] で R をちょうど1回通り、L を通らないこと
        let rIdx = -1;
        let rCount = 0;
        let lInMid = false;
        for (let m = i + 1; m < k; m++) {
          if (allStationIds[m] === rule.turnaroundStationId) {
            rIdx = m;
            rCount++;
          } else if (allStationIds[m] === rule.branchStationId) {
            lInMid = true;
          }
        }
        if (rCount !== 1 || lInMid) continue;

        let conflict = false;
        let turnaroundTenths = 0;
        for (let sIdx = i; sIdx < k; sIdx++) {
          if (claimedSegIndices.has(sIdx)) { conflict = true; break; }
          turnaroundTenths += Math.round((fullSegments[sIdx].dist || 0) * 10);
        }
        if (conflict) continue;

        const turnaroundKm = turnaroundTenths / 10;
        if (Math.abs(turnaroundKm - rule.oneWayKm * 2) > 0.3) continue;

        // 適用確定
        for (let sIdx = i; sIdx < k; sIdx++) {
          claimedSegIndices.add(sIdx);
          exemptedConvSegIndices.add(sIdx);
        }

        // 重複エッジ・重複駅の相殺カウント
        const fwdEdgeCounts = new Map();
        const bwdEdgeCounts = new Map();
        for (let sIdx = i; sIdx < rIdx; sIdx++) {
          const { idKey } = getEdgeKeys(fullSegments[sIdx]);
          fwdEdgeCounts.set(idKey, (fwdEdgeCounts.get(idKey) || 0) + 1);
        }
        for (let sIdx = rIdx; sIdx < k; sIdx++) {
          const { idKey, nameKey } = getEdgeKeys(fullSegments[sIdx]);
          bwdEdgeCounts.set(idKey, { count: (bwdEdgeCounts.get(idKey)?.count || 0) + 1, nameKey });
        }
        bwdEdgeCounts.forEach((info, idKey) => {
          const fwdC = fwdEdgeCounts.get(idKey) || 0;
          const overlap = Math.min(fwdC, info.count);
          if (overlap > 0) {
            addDecr(exemptedUndirectedEdgeDecr, idKey, overlap);
            if (info.nameKey) addDecr(exemptedNameEdgeDecr, info.nameKey, overlap);
          }
        });

        // 駅出現回数相殺: Lは往復端点として2回通るため1回分を免除、途中駅も往復双方にあれば1回分を免除
        addDecr(exemptedStationCountDecr, rule.branchStationId, 1);
        const fwdStations = new Set(allStationIds.slice(i + 1, rIdx));
        const bwdStations = new Set(allStationIds.slice(rIdx + 1, k));
        fwdStations.forEach(stId => {
          if (bwdStations.has(stId)) {
            addDecr(exemptedStationCountDecr, stId, 1);
          }
        });

        const branchName = (stations[rule.branchStationId] && stations[rule.branchStationId].name) || rule.branchStationName;
        const turnName = (stations[rule.turnaroundStationId] && stations[rule.turnaroundStationId].name) || rule.turnaroundStationName;
        const appliedType = rule.alsoSpecificTrainTurnaround ? 'specific-train-turnaround' : rule.type;

        exemptions.push({
          id: rule.id,
          type: appliedType,
          pattern: 'explicit-turnaround',
          branchStationId: rule.branchStationId,
          branchStation: branchName,
          turnaroundStationId: rule.turnaroundStationId,
          turnaroundStation: turnName,
          oneWayKm: rule.oneWayKm,
          shortenKm: turnaroundKm,
          company: rule.company,
          companyDeductions: { [rule.company]: turnaroundKm },
          isLocal: !!rule.isLocal,
          label: `${branchName}〜${turnName}`,
          startSegIdx: i,
          endSegIdx: k - 1,
          forbiddenEndpointIds: [...rule.corridorStationIds],
          nonStopoverStationIds: [...rule.nonStopoverStationIds]
        });
      }
    }

    // Pattern 2: 新幹線・通過列車による分岐駅通過＋折り返し駅乗継パターン
    for (let s = 0; s < fullSegments.length; s++) {
      if (claimedSegIndices.has(s)) continue;
      const segS = fullSegments[s];
      if (!segS.isShinkansen) continue;

      for (const rule of meta.bypassRules) {
        if (rule.corridorStationSet.has(deptId) || rule.corridorStationSet.has(destId)) continue;

        let matched = null;

        for (const cfg of rule.shinkansenBypassConfigs) {
          if (isSeparateShinkansen(segS) && !cfg.allowSeparateShinkansen) continue;
          if (!cfg.lineIds.includes(segS.lineId)) continue;

          // Case 2a: Shinkansen adj -> R, followed by conventional R -> ... -> L -> outside(!passedMainNeighbor)
          if (segS.from === cfg.adjStationId && segS.to === rule.turnaroundStationId) {
            let p = s + 1;
            while (
              p < fullSegments.length &&
              !fullSegments[p].isShinkansen &&
              rule.corridorStationSet.has(allStationIds[p + 1]) &&
              allStationIds[p + 1] !== rule.turnaroundStationId
            ) {
              p++;
            }
            const k = p;
            if (k > s + 1 && allStationIds[k] === rule.branchStationId && k + 1 < allStationIds.length) {
              const nextOutId = allStationIds[k + 1];
              if (!rule.corridorStationSet.has(nextOutId) && !cfg.passedMainNeighborIds.includes(nextOutId)) {
                const convIndices = [];
                let ok = true;
                for (let idx = s + 1; idx < k; idx++) {
                  if (claimedSegIndices.has(idx)) { ok = false; break; }
                  convIndices.push(idx);
                }
                if (ok && convIndices.length > 0) {
                  matched = { cfg, convIndices, startSegIdx: s, endSegIdx: k - 1 };
                  break;
                }
              }
            }
          }

          // Case 2b: outside(!passedMainNeighbor) -> L -> ... -> R, followed by Shinkansen R -> adj
          if (segS.from === rule.turnaroundStationId && segS.to === cfg.adjStationId) {
            let p = s - 1;
            while (
              p >= 0 &&
              !fullSegments[p].isShinkansen &&
              rule.corridorStationSet.has(allStationIds[p]) &&
              allStationIds[p] !== rule.turnaroundStationId
            ) {
              p--;
            }
            const i = p + 1;
            if (i < s && allStationIds[i] === rule.branchStationId && i > 0) {
              const prevOutId = allStationIds[i - 1];
              if (!rule.corridorStationSet.has(prevOutId) && !cfg.passedMainNeighborIds.includes(prevOutId)) {
                const convIndices = [];
                let ok = true;
                for (let idx = i; idx < s; idx++) {
                  if (claimedSegIndices.has(idx)) { ok = false; break; }
                  convIndices.push(idx);
                }
                if (ok && convIndices.length > 0) {
                  matched = { cfg, convIndices, startSegIdx: i, endSegIdx: s };
                  break;
                }
              }
            }
          }
        }

        if (!matched) continue;

        let convTenths = 0;
        for (const idx of matched.convIndices) {
          convTenths += Math.round((fullSegments[idx].dist || 0) * 10);
        }
        const convKm = convTenths / 10;
        if (Math.abs(convKm - rule.oneWayKm) > 0.2) continue;

        // 適用確定
        claimedSegIndices.add(s);
        for (const idx of matched.convIndices) {
          claimedSegIndices.add(idx);
          exemptedConvSegIndices.add(idx);
        }

        // 並行在来線途中駅（Lおよび途中駅）の8の字重複判定から除外
        const sFromName = stations[segS.from] ? stations[segS.from].name : segS.from;
        const sToName = stations[segS.to] ? stations[segS.to].name : segS.to;
        (sameLineCorridors || []).forEach(c => {
          const isMatchS = c.shinkansenLines ? c.shinkansenLines.has(segS.lineId) : (segS.lineId === c.shinkansenLine);
          if (isMatchS && c.shinkansenStations.has(sFromName) && c.shinkansenStations.has(sToName)) {
            rule.corridorStationIds.forEach(stId => {
              exemptedCorridorStations.add(`${c.id}::${stId}`);
            });
          }
        });

        const isSeparateOnly = !!(matched.cfg && matched.cfg.separateConvOnlyDeduction);
        const shinkKm = isSeparateOnly ? 0 : rule.oneWayKm;
        const shortenKm = Math.round((convKm + shinkKm) * 10) / 10;
        const shinkComp = getLineCompanyLocal(segS.lineId, segS.lineName, segS.from, segS.to, stations);
        const companyDeductions = {};
        companyDeductions[rule.company] = convKm;
        if (!isSeparateOnly) {
          companyDeductions[shinkComp] = Math.round(((companyDeductions[shinkComp] || 0) + shinkKm) * 10) / 10;
        }

        const branchName = (stations[rule.branchStationId] && stations[rule.branchStationId].name) || rule.branchStationName;
        const turnName = (stations[rule.turnaroundStationId] && stations[rule.turnaroundStationId].name) || rule.turnaroundStationName;

        exemptions.push({
          id: rule.id,
          type: 'branch-pass',
          pattern: 'shinkansen-bypass',
          branchStationId: rule.branchStationId,
          branchStation: branchName,
          turnaroundStationId: rule.turnaroundStationId,
          turnaroundStation: turnName,
          oneWayKm: rule.oneWayKm,
          shortenKm: shortenKm,
          company: rule.company,
          companyDeductions: companyDeductions,
          isLocal: !!rule.isLocal,
          label: `${branchName}〜${turnName}`,
          startSegIdx: matched.startSegIdx,
          endSegIdx: matched.endSegIdx,
          shinkansenSegIdx: s,
          forbiddenEndpointIds: [...rule.corridorStationIds],
          nonStopoverStationIds: [...rule.nonStopoverStationIds]
        });
        break;
      }
    }

    return {
      exemptions,
      exemptedUndirectedEdgeDecr,
      exemptedNameEdgeDecr,
      exemptedStationCountDecr,
      exemptedConvSegIndices,
      exemptedCorridorStations
    };
  }

  function getParentStationKilo(parentLineIds, stId, stName, stations, lines) {
    if (!Array.isArray(parentLineIds) || !Array.isArray(lines)) return null;
    const normKe = (s) => String(s || '').replace(/ヶ/g, 'ケ');
    const getStName = (id) => (stations && stations[id] ? stations[id].name : id);
    const lineById = new Map();
    for (const l of lines) {
      if (l && l.id) lineById.set(l.id, l);
    }

    const nTarget = stName ? normKe(stName) : null;
    for (const lid of parentLineIds) {
      const line = lineById.get(lid);
      if (!line || !line.stationKilos) continue;
      const kilos = line.stationKilos;
      if (stId && kilos[stId] !== undefined && kilos[stId] !== null) {
        return kilos[stId];
      }
      if (stName) {
        if (kilos[stName] !== undefined && kilos[stName] !== null) return kilos[stName];
        if (kilos[nTarget] !== undefined && kilos[nTarget] !== null) return kilos[nTarget];
        const allIds = [...(line.stations || []), ...((line.branches || []).flat())];
        for (const id of allIds) {
          if (normKe(getStName(id)) === nTarget && kilos[id] !== undefined && kilos[id] !== null) {
            return kilos[id];
          }
        }
      }
    }
    return null;
  }

  function isInsideParent(spec, neighborId, neighborName, stations, lines) {
    if (!spec || (!neighborId && !neighborName)) return false;
    const kA = getParentStationKilo(spec.parentLineIds, null, spec.endA.name, stations, lines);
    const kB = getParentStationKilo(spec.parentLineIds, null, spec.endB.name, stations, lines);
    const kN = getParentStationKilo(spec.parentLineIds, neighborId, neighborName, stations, lines);
    if (kA === undefined || kA === null || kB === undefined || kB === null || kN === undefined || kN === null) {
      return false;
    }
    const minK = Math.min(kA, kB);
    const maxK = Math.max(kA, kB);
    return (kN > minK + 1e-6 && kN < maxK - 1e-6);
  }

  function applySpecialViaLines(runs, stations, lines, specialViaLines) {
    if (!Array.isArray(runs) || runs.length <= 1 || !Array.isArray(specialViaLines) || specialViaLines.length === 0) {
      return runs;
    }
    const normKe = (s) => String(s || '').replace(/ヶ/g, 'ケ');
    const getStName = (id) => (id && stations && stations[id] ? stations[id].name : id);

    const outRuns = [];
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (r.isShinkansen) {
        outRuns.push(r);
        continue;
      }

      const spec = specialViaLines.find(
        s => s.lineId === r.lineId && (!s.subLineKey || s.subLineKey === r.subLineKey)
      );
      if (!spec) {
        outRuns.push(r);
        continue;
      }

      const entryName = normKe(getStName(r.from));
      const exitName = normKe(getStName(r.to));
      const endAName = normKe(spec.endA.name);
      const endBName = normKe(spec.endB.name);
      const prevRun = runs[i - 1];
      const nextRun = runs[i + 1];

      const isParentRun = (run) => !!(
        run &&
        !run.isShinkansen &&
        spec.parentLineIds.includes(run.lineId) &&
        (!spec.subLineKey || run.subLineKey !== spec.subLineKey)
      );
      const prevIsParent = isParentRun(prevRun);
      const nextIsParent = isParentRun(nextRun);

      const prevNeighborId = (prevRun && Array.isArray(prevRun.stationIds) && prevRun.stationIds.length >= 2)
        ? prevRun.stationIds[prevRun.stationIds.length - 2]
        : (prevRun ? prevRun.from : null);
      const nextNeighborId = (nextRun && Array.isArray(nextRun.stationIds) && nextRun.stationIds.length >= 2)
        ? nextRun.stationIds[1]
        : (nextRun ? nextRun.to : null);

      const printNameFor = (name) => (
        name === endAName ? spec.endA.printName : (name === endBName ? spec.endB.printName : null)
      );

      if (
        prevIsParent &&
        nextIsParent &&
        ((entryName === endAName && exitName === endBName) || (entryName === endBName && exitName === endAName))
      ) {
        const entryInside = isInsideParent(spec, prevNeighborId, getStName(prevNeighborId), stations, lines);
        const exitInside = isInsideParent(spec, nextNeighborId, getStName(nextNeighborId), stations, lines);
        if (!entryInside && !exitInside) {
          r.specialViaPassThrough = true;
          if (spec.omitPrintOnNormalPass) {
            r.omitPrint = true;
          }
          outRuns.push(r);
        } else {
          outRuns.push({
            ...r,
            stationIds: [...(r.stationIds || [])],
            segments: [...(r.segments || [])],
            marsName: printNameFor(entryName),
            subLineKey: spec.id + ':sp1',
            omitPrint: false,
            allowDuplicateAdjacentName: false,
            isSpecialVia: true
          });
          outRuns.push({
            ...r,
            stationIds: [...(r.stationIds || [])],
            segments: [...(r.segments || [])],
            marsName: printNameFor(exitName),
            subLineKey: spec.id + ':sp2',
            omitPrint: false,
            allowDuplicateAdjacentName: false,
            isSpecialVia: true
          });
        }
      } else if (prevIsParent && !nextRun && printNameFor(entryName)) {
        if (isInsideParent(spec, prevNeighborId, getStName(prevNeighborId), stations, lines)) {
          r.marsName = printNameFor(entryName);
          r.omitPrint = false;
          r.isSpecialVia = true;
        }
        outRuns.push(r);
      } else if (nextIsParent && !prevRun && printNameFor(exitName)) {
        if (isInsideParent(spec, nextNeighborId, getStName(nextNeighborId), stations, lines)) {
          r.marsName = printNameFor(exitName);
          r.omitPrint = false;
          r.isSpecialVia = true;
        }
        outRuns.push(r);
      } else if (prevIsParent && nextRun && !nextIsParent && printNameFor(entryName)) {
        r.marsName = printNameFor(entryName);
        r.omitPrint = false;
        r.isSpecialVia = true;
        outRuns.push(r);
      } else if (nextIsParent && prevRun && !prevIsParent && printNameFor(exitName)) {
        r.marsName = printNameFor(exitName);
        r.omitPrint = false;
        r.isSpecialVia = true;
        outRuns.push(r);
      } else {
        outRuns.push(r);
      }
    }
    return outRuns;
  }

  /**
   * 実物マルス経由印字フォーマッタ (JRマルス券面印字仕様完全準拠)
   * fareRules (特定都区市内・山手線内・第70条適用結果) 確定後に呼び出される
   */
  function buildMarsTicketViaString(lineRuns, fareRules, deptName, destName, stations, fullSegments, options = {}) {
    if (!lineRuns || lineRuns.length === 0) {
      return {
        marsFormatString: '(直通)',
        marsNamesList: ['(直通)'],
        marsPrintedString: '(直通)',
        marsPrintedTokens: ['(直通)'],
        marsOverflowTokens: [],
        marsUsedShortNames: false,
        marsRouteCount: 1,
        isMarsIssuable: true,
        marsConnectionCodeCount: 0,
        marsTicketSize: '85mm',
        marsViaBytes: 8,
        marsPrintedBytes: 8,
        marsPrintOverflow: false
      };
    }

    options = options || {};
    const resolvedDeptId = options.deptId || (Array.isArray(fullSegments) && fullSegments.length > 0 ? fullSegments[0].from : (lineRuns[0] ? lineRuns[0].from : null));
    const resolvedDestId = options.destId || (Array.isArray(fullSegments) && fullSegments.length > 0 ? fullSegments[fullSegments.length - 1].to : (lineRuns[lineRuns.length - 1] ? lineRuns[lineRuns.length - 1].to : null));
    const resolvedGraph = options.graph || cachedGraph;
    const resolvedLines = options.lines || cachedLines || (typeof window !== 'undefined' && window.JR_LINES) || [];

    let FareRulesDataLocal = (typeof window !== 'undefined' && window.JR_FARE_RULES_DATA) ? window.JR_FARE_RULES_DATA : null;
    if (!FareRulesDataLocal && typeof require !== 'undefined') {
      try {
        FareRulesDataLocal = require('./data/fare-rules-data.js');
      } catch (e) {}
    }

    let FareEngineLocal = (typeof window !== 'undefined' && window.JR_FARE_ENGINE) ? window.JR_FARE_ENGINE : null;
    if (!FareEngineLocal && typeof require !== 'undefined') {
      try {
        FareEngineLocal = require('./fare-engine.js');
      } catch (e) {}
    }

    const SPECIFIC_CITY_ZONES = (FareRulesDataLocal && FareRulesDataLocal.SPECIFIC_CITY_ZONES) || {};
    const ARTICLE_69_CORRIDORS = (FareRulesDataLocal && FareRulesDataLocal.ARTICLE_69_CORRIDORS) || [];
    const MARS_SPECIAL_VIA_LINES = (FareRulesDataLocal && FareRulesDataLocal.MARS_SPECIAL_VIA_LINES) || [];
    const RULE_70_STATION_NAMES = (FareRulesDataLocal && FareRulesDataLocal.RULE_70_STATION_NAMES)
      ? FareRulesDataLocal.RULE_70_STATION_NAMES
      : new Set([
          '東京', '有楽町', '新橋', '浜松町', '田町', '高輪ゲートウェイ', '品川', '大崎', '五反田', '目黒', '恵比寿',
          '渋谷', '原宿', '代々木', '新宿', '新大久保', '高田馬場', '目白', '池袋', '大塚', '巣鴨', '駒込', '田端',
          '西日暮里', '日暮里', '鶯谷', '上野', '御徒町', '秋葉原', '神田',
          '板橋', '十条', '赤羽', '尾久', '上中里', '王子', '東十条',
          '御茶ノ水', '水道橋', '飯田橋', '市ケ谷', '市ヶ谷', '四ツ谷', '信濃町', '千駄ケ谷', '千駄ヶ谷',
          '浅草橋', '両国', '錦糸町', '新日本橋', '馬喰町'
        ]);

    const classifyMarsSegmentFn = (FareRulesDataLocal && FareRulesDataLocal.classifyMarsSegment) || ((seg) => ({
      subLineKey: seg.lineId,
      marsName: seg.marsName || MARS_LINE_NAMES[seg.lineId] || seg.lineName || '',
      omitPrint: false,
      allowDuplicateAdjacentName: false,
      isYamanote2: false,
      isTohoku2: false,
      isSobu2: false
    }));

    const isStationInZone = (FareEngineLocal && FareEngineLocal.isStationInZone) || ((stId, stName, zone, stMap) => {
      if (!zone || !zone.stationNames || !stName) return false;
      const alt1 = stName.replace(/ヶ/g, 'ケ');
      const alt2 = stName.replace(/ケ/g, 'ヶ');
      const alt3 = stName.replace(/祗/g, '祇');
      const alt4 = stName.replace(/祇/g, '祗');
      if (
        !zone.stationNames.has(stName) &&
        !zone.stationNames.has(alt1) &&
        !zone.stationNames.has(alt2) &&
        !zone.stationNames.has(alt3) &&
        !zone.stationNames.has(alt4)
      ) {
        return false;
      }
      if (!stId || !stMap || !stMap[stId]) return true;
      const st = stMap[stId];
      const centerSt = stMap[zone.centerId];
      if (centerSt && st.pref && centerSt.pref && st.pref !== centerSt.pref) return false;
      if (!centerSt || st.lat == null || centerSt.lat == null) return true;
      return Math.abs(st.lat - centerSt.lat) < 0.6 && Math.abs(st.lng - centerSt.lng) < 0.6;
    });

    const normKe = (s) => String(s || '').replace(/ヶ/g, 'ケ');
    const getStName = (id) => (stations && stations[id] ? stations[id].name : id);

    // 1. 第69条補正（運賃計算経路への差し替え）
    let workingSegs = Array.isArray(fullSegments) ? fullSegments.slice() : null;
    if (workingSegs && workingSegs.length > 0 && fareRules && fareRules.article69Applied && Array.isArray(fareRules.article69Details)) {
      const corridorById = new Map(ARTICLE_69_CORRIDORS.map(cor => [cor.id, cor]));
      const validReplacements = [];
      for (const c of fareRules.article69Details) {
        if (!c || c.id === 'art69::shinkansen-shiniwakuni-tokuyama') continue;
        if (!Number.isInteger(c.startSegIdx) || !Number.isInteger(c.endSegIdx)) continue;
        if (c.startSegIdx < 0 || c.endSegIdx < c.startSegIdx || c.endSegIdx >= workingSegs.length) continue;
        const corridor = corridorById.get(c.id);
        if (!corridor || !Array.isArray(corridor.endStationNames) || corridor.endStationNames.length < 2) continue;

        const spanStartId = workingSegs[c.startSegIdx].from;
        const spanEndId = workingSegs[c.endSegIdx].to;
        const sName = normKe(getStName(spanStartId));
        const eName = normKe(getStName(spanEndId));
        const end0 = normKe(corridor.endStationNames[0]);
        const end1 = normKe(corridor.endStationNames[1]);
        if ((sName === end0 && eName === end1) || (sName === end1 && eName === end0)) {
          validReplacements.push({ c, corridor, spanStartId, spanEndId, sName, eName });
        }
      }

      if (validReplacements.length > 0) {
        validReplacements.sort((a, b) => b.c.startSegIdx - a.c.startSegIdx);
        let chibaId = (stations && stations.chiba && stations.chiba.name === '千葉') ? 'chiba' : null;
        if (!chibaId && stations) {
          for (const [id, st] of Object.entries(stations)) {
            if (st && st.name === '千葉') {
              chibaId = id;
              break;
            }
          }
        }

        for (const item of validReplacements) {
          const { c, corridor, spanStartId, spanEndId, sName, eName } = item;
          let replSegs;
          if (corridor.id === 'art69::tokyo-soga' && chibaId) {
            if (sName === '東京' && eName === '蘇我') {
              replSegs = [
                { from: spanStartId, to: chibaId, lineId: 'sobu-main', lineName: '総武本線', marsName: MARS_LINE_NAMES['sobu-main'] || '総武', isShinkansen: false },
                { from: chibaId, to: spanEndId, lineId: 'sotobo-line', lineName: '外房線', marsName: MARS_LINE_NAMES['sotobo-line'] || '外房', isShinkansen: false }
              ];
            } else {
              replSegs = [
                { from: spanStartId, to: chibaId, lineId: 'sotobo-line', lineName: '外房線', marsName: MARS_LINE_NAMES['sotobo-line'] || '外房', isShinkansen: false },
                { from: chibaId, to: spanEndId, lineId: 'sobu-main', lineName: '総武本線', marsName: MARS_LINE_NAMES['sobu-main'] || '総武', isShinkansen: false }
              ];
            }
          } else {
            const scId = corridor.shortcutLineId;
            replSegs = [
              {
                from: spanStartId,
                to: spanEndId,
                lineId: scId,
                lineName: '',
                marsName: MARS_LINE_NAMES[scId] || '',
                isShinkansen: false
              }
            ];
          }
          workingSegs.splice(c.startSegIdx, c.endSegIdx - c.startSegIdx + 1, ...replSegs);
        }
      }
    }

    // 第70条ブロック検出ヘルパー（両端駅がRULE_70_STATION_NAMES内の非東海道新幹線セグメントの連続ブロック）
    const isIn70Seg = (seg) => {
      if (!seg || seg.lineId === 'shinkansen-tokaido' || seg.lineName === '東海道新幹線') return false;
      return RULE_70_STATION_NAMES.has(getStName(seg.from)) && RULE_70_STATION_NAMES.has(getStName(seg.to));
    };

    const collectBlocks70 = (segs) => {
      const blocks = [];
      let cur = null;
      for (let i = 0; i < segs.length; i++) {
        if (isIn70Seg(segs[i])) {
          if (!cur) {
            cur = { startIdx: i, endIdx: i };
          } else {
            cur.endIdx = i;
          }
        } else if (cur) {
          blocks.push(cur);
          cur = null;
        }
      }
      if (cur) blocks.push(cur);
      return blocks;
    };

    // 2. 第70条通過の最短補正
    if (
      workingSegs && workingSegs.length > 0 &&
      !RULE_70_STATION_NAMES.has(deptName) &&
      !RULE_70_STATION_NAMES.has(destName) &&
      fareRules && fareRules.article70Applied === true &&
      resolvedGraph
    ) {
      const blocks70 = collectBlocks70(workingSegs);
      if (blocks70.length === 1) {
        const blk = blocks70[0];
        const entryId = workingSegs[blk.startIdx].from;
        const exitId = workingSegs[blk.endIdx].to;
        if (entryId && exitId && entryId !== exitId) {
          const blockKm = workingSegs
            .slice(blk.startIdx, blk.endIdx + 1)
            .reduce((sum, s) => sum + (s.dist !== undefined ? s.dist : (s.km || 0)), 0);
          const shortestSegs = findLeg(resolvedGraph, entryId, exitId, { allowShinkansen: false, useShinkansen: false });
          if (Array.isArray(shortestSegs) && shortestSegs.length > 0) {
            const shortestKm = shortestSegs.reduce((sum, s) => sum + (s.dist !== undefined ? s.dist : (s.km || 0)), 0);
            if (shortestKm + 0.05 < blockKm) {
              workingSegs.splice(blk.startIdx, blk.endIdx - blk.startIdx + 1, ...shortestSegs);
            }
          }
        }
      }
    }

    // 3. 補正後セグメントからマルス経由ラン構築
    const AKITA_TAZAWAKO_NAMES = new Set(['盛岡', '雫石', '田沢湖', '角館', '大曲']);
    const sourceSegs = (workingSegs && workingSegs.length > 0)
      ? workingSegs
      : lineRuns.flatMap(r => (Array.isArray(r.segments) ? r.segments : []));

    const runs = [];
    if (sourceSegs.length > 0) {
      for (const seg of sourceSegs) {
        let effLineId = seg.lineId;
        let effLineName = seg.lineName || '';
        let effMarsName = seg.marsName || '';
        let effIsShinkansen = !!seg.isShinkansen;

        if (seg.lineId === 'shinkansen-yamagata') {
          effLineId = 'ou-main';
          effLineName = '奥羽本線';
          effMarsName = '奥羽';
          effIsShinkansen = false;
        } else if (seg.lineId === 'shinkansen-akita') {
          const fn = getStName(seg.from);
          const tn = getStName(seg.to);
          const isTazawako = AKITA_TAZAWAKO_NAMES.has(fn) && AKITA_TAZAWAKO_NAMES.has(tn);
          effLineId = isTazawako ? 'tazawako-line' : 'ou-main';
          effLineName = isTazawako ? '田沢湖線' : '奥羽本線';
          effMarsName = isTazawako ? '田沢湖線' : '奥羽';
          effIsShinkansen = false;
        }

        let cls;
        if (effIsShinkansen) {
          cls = {
            subLineKey: effLineId,
            marsName: effMarsName || '新幹線',
            omitPrint: false,
            allowDuplicateAdjacentName: false,
            isYamanote2: false,
            isTohoku2: false,
            isSobu2: false
          };
        } else {
          const segForCls = (effLineId === seg.lineId && effMarsName === (seg.marsName || ''))
            ? seg
            : { ...seg, lineId: effLineId, lineName: effLineName, marsName: effMarsName, isShinkansen: false };
          cls = classifyMarsSegmentFn(segForCls, stations);
        }

        const lastRun = runs.length > 0 ? runs[runs.length - 1] : null;
        const canMerge = lastRun && (
          (!lastRun.isShinkansen && !effIsShinkansen && lastRun.subLineKey === cls.subLineKey) ||
          (lastRun.isShinkansen && effIsShinkansen && lastRun.lineId === effLineId)
        );
        if (canMerge) {
          lastRun.to = seg.to;
          lastRun.stationIds.push(seg.to);
          lastRun.segments.push(seg);
        } else {
          runs.push({
            lineId: effLineId,
            lineName: effLineName,
            subLineKey: cls.subLineKey,
            marsName: cls.marsName,
            omitPrint: !!cls.omitPrint,
            allowDuplicateAdjacentName: !!cls.allowDuplicateAdjacentName,
            isYamanote2: !!cls.isYamanote2,
            isTohoku2: !!cls.isTohoku2,
            isSobu2: !!cls.isSobu2,
            isShinkansen: effIsShinkansen,
            from: seg.from,
            to: seg.to,
            stationIds: [seg.from, seg.to],
            segments: [seg]
          });
        }
      }
    } else {
      for (const r of lineRuns) {
        if (r.lineId === 'shinkansen-yamagata') {
          runs.push({
            ...r,
            lineId: 'ou-main',
            lineName: '奥羽本線',
            subLineKey: 'ou-main',
            marsName: '奥羽',
            omitPrint: false,
            allowDuplicateAdjacentName: false,
            isYamanote2: false,
            isTohoku2: false,
            isSobu2: false,
            isShinkansen: false,
            stationIds: [...(r.stationIds || [])],
            segments: [...(r.segments || [])]
          });
        } else {
          const isShink = !!r.isShinkansen;
          const cls = isShink
            ? { subLineKey: r.lineId, marsName: r.marsName || '新幹線', omitPrint: false, allowDuplicateAdjacentName: false, isYamanote2: false, isTohoku2: false, isSobu2: false }
            : classifyMarsSegmentFn({ from: r.from, to: r.to, lineId: r.lineId, lineName: r.lineName, marsName: r.marsName }, stations);
          runs.push({
            ...r,
            subLineKey: cls.subLineKey,
            marsName: cls.marsName,
            omitPrint: !!cls.omitPrint,
            allowDuplicateAdjacentName: !!cls.allowDuplicateAdjacentName,
            isYamanote2: !!cls.isYamanote2,
            isTohoku2: !!cls.isTohoku2,
            isSobu2: !!cls.isSobu2,
            stationIds: [...(r.stationIds || [])],
            segments: [...(r.segments || [])]
          });
        }
      }
    }

    // 4. 中央東・山手統合ルール
    const isYamanoteLikeRun = (x) => !!(x && !x.isShinkansen && (x.subLineKey === 'yamanote' || x.subLineKey === 'yamanote-2'));
    const isChuoMainRun = (x) => !!(x && !x.isShinkansen && x.subLineKey === 'chuo-main');

    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (r.isShinkansen) continue;
      const fName = getStName(r.from);
      const tName = getStName(r.to);
      const prev = runs[i - 1];
      const next = runs[i + 1];

      if (r.subLineKey === 'tohoku-main') {
        const isTokyoKanda = (!r.segments || r.segments.length === 1) && ((fName === '東京' && tName === '神田') || (fName === '神田' && tName === '東京'));
        if (isTokyoKanda && (isChuoMainRun(prev) || isChuoMainRun(next))) {
          r.marsName = '中央東';
          r.subLineKey = 'chuo-main';
        }
      } else if (r.subLineKey === 'chuo-main') {
        const isYoyogiShinjuku = (!r.segments || r.segments.length === 1) && ((fName === '代々木' && tName === '新宿') || (fName === '新宿' && tName === '代々木'));
        if (isYoyogiShinjuku && (isYamanoteLikeRun(prev) || isYamanoteLikeRun(next))) {
          r.marsName = '山手';
          r.subLineKey = 'yamanote';
          r.isYamanote2 = false;
        }
      } else if (r.subLineKey === 'yamanote') {
        const isYoyogiShinjuku = (!r.segments || r.segments.length === 1) && ((fName === '代々木' && tName === '新宿') || (fName === '新宿' && tName === '代々木'));
        if (isYoyogiShinjuku) {
          const adjChuoNoYamanoteOpp =
            (isChuoMainRun(prev) && !isYamanoteLikeRun(next)) ||
            (isChuoMainRun(next) && !isYamanoteLikeRun(prev));
          if (adjChuoNoYamanoteOpp) {
            r.marsName = '中央東';
            r.subLineKey = 'chuo-main';
          }
        }
      }
    }

    const mergedRuns4 = [];
    for (const r of runs) {
      if (mergedRuns4.length > 0) {
        const last = mergedRuns4[mergedRuns4.length - 1];
        if (!last.isShinkansen && !r.isShinkansen && last.subLineKey === r.subLineKey) {
          last.to = r.to;
          last.stationIds.push(...r.stationIds.slice(1));
          last.segments.push(...(r.segments || []));
          continue;
        }
      }
      mergedRuns4.push({
        ...r,
        stationIds: [...(r.stationIds || [])],
        segments: [...(r.segments || [])]
      });
    }

    // 4-b. 特殊経由線判定（御殿場線・越後線・長与支線・成田線・予讃線海回り等）
    const specialViaRuns = applySpecialViaLines(mergedRuns4, stations, resolvedLines, MARS_SPECIAL_VIA_LINES);

    // 特定都区市内・東京山手線内ゾーン解決 & 共通ヘルパー
    let deptZone = null;
    let destZone = null;
    if (fareRules) {
      const getZoneObj = (applied, zoneName) => {
        if (!applied) return null;
        if (fareRules.deptZone && fareRules.deptZone.displayName === zoneName) return fareRules.deptZone;
        if (fareRules.destZone && fareRules.destZone.displayName === zoneName) return fareRules.destZone;
        for (const z of Object.values(SPECIFIC_CITY_ZONES)) {
          if (z.displayName === zoneName || z.id === applied || z.name === zoneName) return z;
        }
        return null;
      };
      deptZone = getZoneObj(fareRules.deptZoneApplied, fareRules.displayDeptName);
      destZone = getZoneObj(fareRules.destZoneApplied, fareRules.displayDestName);
    }

    const resolveZoneCenterName = (zoneObj, displayName) => {
      if (zoneObj && zoneObj.centerName) return zoneObj.centerName;
      if (!displayName) return null;
      for (const z of Object.values(SPECIFIC_CITY_ZONES)) {
        if (z.displayName === displayName || z.name === displayName) {
          return z.centerName;
        }
      }
      return null;
    };
    const deptCenterName = resolveZoneCenterName(fareRules ? fareRules.deptZone : null, fareRules ? fareRules.displayDeptName : null);
    const destCenterName = resolveZoneCenterName(fareRules ? fareRules.destZone : null, fareRules ? fareRules.displayDestName : null);

    function isTokaidoTohokuTokyoTransfer(r1, r2) {
      if (!r1 || !r2 || !r1.isShinkansen || !r2.isShinkansen) return false;
      const transSt = getStName(r1.to);
      if (transSt !== '東京') return false;
      const isTokaido = (lid) => lid === 'shinkansen-tokaido';
      const isTohokuSystem = (lid) => lid && lid.startsWith('shinkansen-') && lid !== 'shinkansen-tokaido' && lid !== 'shinkansen-sanyo' && lid !== 'shinkansen-kyushu' && lid !== 'shinkansen-nishi-kyushu';
      return (isTokaido(r1.lineId) && isTohokuSystem(r2.lineId)) || (isTohokuSystem(r1.lineId) && isTokaido(r2.lineId));
    }

    function mergeShinkansenRuns(runsList) {
      const merged = [];
      for (let i = 0; i < runsList.length; i++) {
        const r = runsList[i];
        if (r.isShinkansen &&
            merged.length > 0 &&
            merged[merged.length - 1].isShinkansen &&
            merged[merged.length - 1].to === r.from &&
            merged[merged.length - 1].from !== r.to &&
            !isTokaidoTohokuTokyoTransfer(merged[merged.length - 1], r)) {
          merged[merged.length - 1].to = r.to;
          merged[merged.length - 1].stationIds.push(...r.stationIds.slice(1));
          merged[merged.length - 1].segments.push(...(r.segments || []));
        } else {
          merged.push({
            ...r,
            stationIds: [...(r.stationIds || [])],
            segments: [...(r.segments || [])]
          });
        }
      }
      return merged;
    }

    const isZoneOmittedShinkansenStation = (stId, zone, centerName, displayName) => {
      const rawName = getStName(stId);
      if (!rawName) return false;
      if (displayName === '大阪・新大阪' && rawName === '新大阪') return true;
      if (!zone) return false;
      if (centerName && rawName === centerName) return true;
      if (zone.id === 'osaka' && rawName === '新大阪') return true;
      if (zone.id === 'yokohama' && rawName === '新横浜') return true;
      if (zone.id === 'kobe' && rawName === '新神戸') return true;
      return false;
    };

    const OSAKA_SHINOSAKA_STATIONS = new Set(['大阪', '新大阪']);
    function trimZoneRuns(runsList, dZone, aZone) {
      const res = runsList.map(r => ({
        ...r,
        stationIds: [...(r.stationIds || [])],
        segments: [...(r.segments || [])]
      }));
      const hasDeptTrim = !!(dZone || (fareRules && fareRules.displayDeptName === '大阪・新大阪'));
      if (hasDeptTrim) {
        while (res.length > 1) {
          const first = res[0];
          if (first.isShinkansen) break;
          const allInZone = (first.stationIds || []).length > 0 && first.stationIds.every(id => {
            const stName = getStName(id);
            return dZone ? isStationInZone(id, stName, dZone, stations) : OSAKA_SHINOSAKA_STATIONS.has(stName);
          });
          if (allInZone) res.shift();
          else break;
        }
      }
      const hasDestTrim = !!(aZone || (fareRules && fareRules.displayDestName === '大阪・新大阪'));
      if (hasDestTrim) {
        while (res.length > 1) {
          const last = res[res.length - 1];
          if (last.isShinkansen) break;
          const allInZone = (last.stationIds || []).length > 0 && last.stationIds.every(id => {
            const stName = getStName(id);
            return aZone ? isStationInZone(id, stName, aZone, stations) : OSAKA_SHINOSAKA_STATIONS.has(stName);
          });
          if (allInZone) res.pop();
          else break;
        }
      }
      return res;
    }

    // 5. 分岐駅通過特例（exemptedConvSegSet）および新幹線乗換駅省略
    let activeRuns = specialViaRuns;
    if (options.exemptedConvSegSet && options.exemptedConvSegSet.size > 0) {
      const nonExemptRuns = specialViaRuns.filter(r => {
        if (r.isShinkansen || !r.segments || r.segments.length === 0) return true;
        return !r.segments.every(seg => options.exemptedConvSegSet.has(seg));
      });
      if (nonExemptRuns.length > 0) {
        activeRuns = nonExemptRuns;
      }
    }

    const omittedShinkansenTransferIds = new Set();
    if (Array.isArray(options.branchExemptions)) {
      for (const ex of options.branchExemptions) {
        if (ex && ex.pattern === 'shinkansen-bypass' && ex.turnaroundStationId) {
          omittedShinkansenTransferIds.add(ex.turnaroundStationId);
        }
      }
    }

    // A) marsRouteCount（16経路制限: 6-d準拠、分岐駅通過特例除外前の specialViaRuns ベース）
    const countRuns = mergeShinkansenRuns(trimZoneRuns(specialViaRuns, deptZone, destZone));
    let marsRouteCount = 0;
    for (let i = 0; i < countRuns.length; i++) {
      const r = countRuns[i];
      marsRouteCount += 1;
      if (r.isShinkansen) {
        const prevShinkSameNode = i > 0 && countRuns[i - 1].isShinkansen && countRuns[i - 1].to === r.from;
        const isFirstOmitted = (i === 0) && isZoneOmittedShinkansenStation(r.from, deptZone, deptCenterName, fareRules ? fareRules.displayDeptName : null);
        const isDeptSelf = !deptZone && (resolvedDeptId ? (r.from === resolvedDeptId) : (i === 0 && getStName(r.from) === deptName));
        if (!prevShinkSameNode && !isDeptSelf && !isFirstOmitted) {
          marsRouteCount += 1;
        }
        const isLast = (i === countRuns.length - 1);
        const isLastOmitted = isLast && isZoneOmittedShinkansenStation(r.to, destZone, destCenterName, fareRules ? fareRules.displayDestName : null);
        const isDestSelf = !destZone && (resolvedDestId ? (r.to === resolvedDestId) : (isLast && getStName(r.to) === destName));
        if (!isDestSelf && !isLastOmitted) {
          marsRouteCount += 1;
        }
      }
    }
    const isMarsIssuable = (marsRouteCount <= 16);

    // B) marsConnectionCodeCount（85mm/120mm判定: 6-a準拠、Step 5後・非印字支線残存）
    const connRuns = mergeShinkansenRuns(trimZoneRuns(activeRuns, deptZone, destZone));
    let marsConnectionCodeCount = 0;

    const isOneSegTokyoUenoShink = (sr) => {
      if (!sr || !sr.isShinkansen) return false;
      const fn = getStName(sr.from);
      const tn = getStName(sr.to);
      return ((fn === '東京' && tn === '上野') || (fn === '上野' && tn === '東京')) &&
        (!sr.segments || sr.segments.length === 1);
    };

    // 1) ラン切替点
    for (let i = 0; i < connRuns.length - 1; i++) {
      const r1 = connRuns[i];
      const r2 = connRuns[i + 1];
      const connId = r1.to;
      if (connId && (connId === resolvedDeptId || connId === resolvedDestId)) continue;

      const connStName = getStName(connId);
      const connMarsStName = getMarsStationName(connId, stations);
      const inDeptZone = !!(deptZone && isStationInZone(connId, connMarsStName, deptZone, stations));
      const inDestZone = !!(destZone && isStationInZone(connId, connMarsStName, destZone, stations));
      const isShinkBoundary = !!(r1.isShinkansen || r2.isShinkansen);
      if ((inDeptZone || inDestZone) && !isShinkBoundary) continue;

      if (
        connStName === '上野' &&
        (
          (i === 0 && isOneSegTokyoUenoShink(r1) && !r2.isShinkansen) ||
          (i + 1 === connRuns.length - 1 && isOneSegTokyoUenoShink(r2) && !r1.isShinkansen)
        )
      ) {
        continue;
      }

      marsConnectionCodeCount += 1;
    }

    // 2) 特殊経由線の通常通過 + 3) 新幹線ランの並行在来線境界駅展開（6-a-13）
    const SANYO_WEST_OF_KOBE = new Set([
      '西明石', '姫路', '相生', '岡山', '新倉敷', '福山', '新尾道', '三原',
      '東広島', '広島', '新岩国', '徳山', '新山口', '厚狭', '新下関', '小倉', '博多'
    ]);
    for (const r of connRuns) {
      if (r.specialViaPassThrough === true) {
        marsConnectionCodeCount += 1;
      }
      if (!r.isShinkansen) continue;

      const stIds = r.stationIds || [];
      const stNames = new Set(stIds.map(id => getStName(id)));
      const interNames = new Set(stIds.slice(1, -1).map(id => getStName(id)));
      const segs = r.segments || [];

      const hasSanyo = segs.some(s => s.lineId === 'shinkansen-sanyo');
      const hasJoetsu = segs.some(s => s.lineId === 'shinkansen-joetsu');
      const hasHokuriku = segs.some(s => s.lineId === 'shinkansen-hokuriku');

      const crossesKobe = hasSanyo && (stNames.has('新大阪') || stNames.has('新神戸')) && Array.from(stNames).some(n => SANYO_WEST_OF_KOBE.has(n));
      if (crossesKobe && deptName !== '神戸' && destName !== '神戸') {
        marsConnectionCodeCount += 1;
      }

      const crossesMoji = segs.some(s => {
        if (s.lineId !== 'shinkansen-sanyo') return false;
        const fn = getStName(s.from);
        const tn = getStName(s.to);
        return (fn === '新下関' && tn === '小倉') || (fn === '小倉' && tn === '新下関');
      });
      if (crossesMoji && deptName !== '門司' && destName !== '門司') {
        marsConnectionCodeCount += 1;
      }

      if (hasJoetsu || hasHokuriku) {
        if (interNames.has('大宮') && deptName !== '大宮' && destName !== '大宮') {
          marsConnectionCodeCount += 1;
        }
        if (interNames.has('高崎') && deptName !== '高崎' && destName !== '高崎') {
          marsConnectionCodeCount += 1;
        }
      }

      if (hasJoetsu) {
        const crossesUrasaNagaoka = segs.some(s => {
          if (s.lineId !== 'shinkansen-joetsu') return false;
          const fn = getStName(s.from);
          const tn = getStName(s.to);
          return (fn === '浦佐' && tn === '長岡') || (fn === '長岡' && tn === '浦佐');
        });
        if (crossesUrasaNagaoka) {
          if (deptName !== '越後川口' && destName !== '越後川口') marsConnectionCodeCount += 1;
          if (deptName !== '宮内' && destName !== '宮内') marsConnectionCodeCount += 1;
        }
      }
    }

    const marsTicketSize = !isMarsIssuable ? 'supplementary' : (marsConnectionCodeCount >= 11 ? '120mm' : '85mm');

    // 6. 第70条太線区間の3区分印字フィルタ
    const isStIn70 = (id) => RULE_70_STATION_NAMES.has(getStName(id));
    const isMutual70 =
      RULE_70_STATION_NAMES.has(deptName) &&
      RULE_70_STATION_NAMES.has(destName) &&
      activeRuns.every(r => (r.stationIds || []).length > 0 && (r.stationIds || []).every(isStIn70));
    const bothOutside70 = !RULE_70_STATION_NAMES.has(deptName) && !RULE_70_STATION_NAMES.has(destName);
    const blockCount70 = sourceSegs.length > 0
      ? collectBlocks70(sourceSegs).length
      : collectBlocks70(activeRuns.flatMap(r => r.segments || [])).length;

    let filteredRuns = activeRuns.map(r => ({
      ...r,
      stationIds: [...(r.stationIds || [])],
      segments: [...(r.segments || [])]
    }));

    if (isMutual70 || (bothOutside70 && blockCount70 >= 2)) {
      const ART70_MUTUAL_KEEP_KEYS = new Set(['tokaido', 'tohoku-main', 'tohoku-oku', 'chuo-main', 'sobu-main']);
      const remaining = filteredRuns.filter(r => {
        if (r.isShinkansen) return true;
        const allIn70 = (r.stationIds || []).length > 0 && (r.stationIds || []).every(isStIn70);
        if (!allIn70) return true;
        return ART70_MUTUAL_KEEP_KEYS.has(r.subLineKey);
      });
      if (remaining.length > 0) {
        filteredRuns = remaining;
      }
    } else if (bothOutside70 && blockCount70 === 1) {
      const ART70_PASS_OMIT_KEYS = new Set([
        'yamanote', 'yamanote-2', 'akabane-line',
        'sobu-main', 'sobu-2',
        'tokaido',
        'tohoku-main', 'tohoku-oku', 'tohoku-2'
      ]);
      const remaining = filteredRuns.filter(r => {
        if (r.isShinkansen) return true;
        const allIn70 = (r.stationIds || []).length > 0 && (r.stationIds || []).every(isStIn70);
        if (!allIn70) return true;
        return !ART70_PASS_OMIT_KEYS.has(r.subLineKey);
      });
      if (remaining.length > 0) {
        filteredRuns = remaining;
      }
    }

    // 7. 特定都区市内・東京山手線内完結区間の省略（新幹線隣接制約の撤廃）
    if (fareRules) {
      filteredRuns = trimZoneRuns(filteredRuns, deptZone, destZone);
    }

    // 7-b. 総称線「内浦湾線」（函館〜長万部〜室蘭線〜千歳線〜白石〜小樽）の函館線印字省略
    const HAKODATE_SOUTH_NAMES = new Set([
      '函館', '五稜郭', '桔梗', '大中山', '七飯', '新函館北斗', '仁山', '大沼', '大沼公園',
      '赤井川', '駒ヶ岳', '森', '石倉', '落部', '野田生', '山越', '八雲', '山崎', '黒岩', '国縫', '長万部'
    ]);
    const HAKODATE_OTARU_SHIROISHI_NAMES = new Set([
      '小樽', '南小樽', '小樽築港', '朝里', '銭函', 'ほしみ', '星置', '稲穂', '手稲',
      '稲積公園', '発寒', '発寒中央', '琴似', '桑園', '札幌', '苗穂', '白石'
    ]);
    const isUchiuraMuroranRun = (r) => {
      if (!r || r.isShinkansen || r.subLineKey !== 'hokkaido-muroran') return false;
      const names = new Set((r.stationIds || []).map(id => getStName(id)));
      return names.has('長万部') && names.has('沼ノ端');
    };
    const isUchiuraChitoseRun = (r) => {
      if (!r || r.isShinkansen || r.subLineKey !== 'hokkaido-chitose') return false;
      const names = new Set((r.stationIds || []).map(id => getStName(id)));
      return names.has('沼ノ端') && names.has('白石');
    };
    const isHakodateRunInSet = (r, nameSet) => {
      if (!r || r.isShinkansen || r.subLineKey !== 'hokkaido-hakodate') return false;
      const stIds = r.stationIds || [];
      return stIds.length > 0 && stIds.every(id => nameSet.has(getStName(id)));
    };
    for (let i = 0; i < filteredRuns.length - 1; i++) {
      const rA = filteredRuns[i];
      const rB = filteredRuns[i + 1];
      if (isUchiuraMuroranRun(rA) && isUchiuraChitoseRun(rB)) {
        if (i - 1 >= 0 && isHakodateRunInSet(filteredRuns[i - 1], HAKODATE_SOUTH_NAMES)) {
          filteredRuns[i - 1].omitPrint = true;
        }
        if (i + 2 < filteredRuns.length && isHakodateRunInSet(filteredRuns[i + 2], HAKODATE_OTARU_SHIROISHI_NAMES)) {
          filteredRuns[i + 2].omitPrint = true;
        }
      } else if (isUchiuraChitoseRun(rA) && isUchiuraMuroranRun(rB)) {
        if (i - 1 >= 0 && isHakodateRunInSet(filteredRuns[i - 1], HAKODATE_OTARU_SHIROISHI_NAMES)) {
          filteredRuns[i - 1].omitPrint = true;
        }
        if (i + 2 < filteredRuns.length && isHakodateRunInSet(filteredRuns[i + 2], HAKODATE_SOUTH_NAMES)) {
          filteredRuns[i + 2].omitPrint = true;
        }
      }
    }

    // 8. 連続新幹線ランの統合・乗換駅印字・非印字支線の除去＆重複圧縮
    const finalMergedRuns = mergeShinkansenRuns(filteredRuns);

    const marsTokens = [];
    for (let i = 0; i < finalMergedRuns.length; i++) {
      const r = finalMergedRuns[i];
      const deptSt = getMarsStationName(r.from, stations);
      const destSt = getMarsStationName(r.to, stations);
      const rawDeptName = getStName(r.from);
      const rawDestName = getStName(r.to);
      const isDeptDup = !!(r.from && MARS_DUPLICATE_STATION_MAP[r.from]);
      const isDestDup = !!(r.to && MARS_DUPLICATE_STATION_MAP[r.to]);

      if (r.isShinkansen) {
        const isFirstRun = (i === 0);
        const isLastRun = (i === finalMergedRuns.length - 1);

        let omitDeptStation = false;
        if (omittedShinkansenTransferIds.has(r.from)) {
          omitDeptStation = true;
        } else if (isFirstRun) {
          const isOmittedZoneSt = isZoneOmittedShinkansenStation(r.from, deptZone, deptCenterName, fareRules ? fareRules.displayDeptName : null);
          if (isOmittedZoneSt || (!deptZone && (deptSt === deptName || (!isDeptDup && rawDeptName === deptName)))) {
            omitDeptStation = true;
          }
        }

        if (!omitDeptStation) {
          marsTokens.push({ name: deptSt, subLineKey: null, allowDuplicateAdjacentName: false });
        }

        marsTokens.push({ name: '新幹線', subLineKey: r.lineId, allowDuplicateAdjacentName: false });

        let omitDestStation = false;
        if (omittedShinkansenTransferIds.has(r.to)) {
          omitDestStation = true;
        } else if (isLastRun) {
          const isOmittedZoneSt = isZoneOmittedShinkansenStation(r.to, destZone, destCenterName, fareRules ? fareRules.displayDestName : null);
          if (isOmittedZoneSt || (!destZone && (destSt === destName || (!isDestDup && rawDestName === destName)))) {
            omitDestStation = true;
          }
        }

        if (!omitDestStation) {
          marsTokens.push({ name: destSt, subLineKey: null, allowDuplicateAdjacentName: false });
        }
      } else {
        if (!r.omitPrint && r.marsName) {
          marsTokens.push({
            name: r.marsName,
            subLineKey: r.subLineKey,
            allowDuplicateAdjacentName: !!r.allowDuplicateAdjacentName
          });
        }
      }
    }

    const compressedTokens = [];
    for (const tok of marsTokens) {
      if (!tok.name) continue;
      if (compressedTokens.length === 0) {
        compressedTokens.push(tok);
        continue;
      }
      const prev = compressedTokens[compressedTokens.length - 1];
      if (prev.name === tok.name) {
        const keepDuplicate =
          (prev.allowDuplicateAdjacentName || tok.allowDuplicateAdjacentName) &&
          prev.subLineKey !== tok.subLineKey;
        if (!keepDuplicate) continue;
      }
      compressedTokens.push(tok);
    }

    let compressedList = compressedTokens.map(t => t.name);
    if (compressedList.length === 0) {
      if (lineRuns.length > 0 && lineRuns[0].marsName) {
        compressedList.push(lineRuns[0].marsName);
      } else {
        compressedList.push('(直通)');
      }
    }

    // C) 名称短縮（6経路以上一律適用）とバイト数上限による末尾カット（2-b-i / 実マルス準拠）
    const calcMarsViaBytesFn = (FareRulesDataLocal && FareRulesDataLocal.calcMarsViaBytes) || ((arr) => {
      if (!Array.isArray(arr) || arr.length === 0) return 0;
      return arr.reduce((sum, s) => sum + String(s).length * 2, 0) + (arr.length - 1);
    });
    const applyMarsShortNamesFn = (FareRulesDataLocal && FareRulesDataLocal.applyMarsShortNames) || ((arr) => arr.slice());
    const splitMarsViaByBytesFn = (FareRulesDataLocal && FareRulesDataLocal.splitMarsViaByBytes) || ((arr, limit) => {
      const list = Array.isArray(arr) ? arr.slice() : [];
      const total = calcMarsViaBytesFn(list);
      if (limit === null || limit === undefined || limit === Infinity) {
        return { printedTokens: list, overflowTokens: [], printedViaBytes: total, totalViaBytes: total, isOverflow: false };
      }
      const printed = [];
      const overflow = [];
      let over = false;
      for (const tok of list) {
        if (over) { overflow.push(tok); continue; }
        const cand = [...printed, tok];
        if (calcMarsViaBytesFn(cand) <= limit || printed.length === 0) {
          printed.push(tok);
          if (calcMarsViaBytesFn(printed) > limit) over = true;
        } else {
          over = true;
          overflow.push(tok);
        }
      }
      return {
        printedTokens: printed,
        overflowTokens: overflow,
        printedViaBytes: calcMarsViaBytesFn(printed),
        totalViaBytes: total,
        isOverflow: overflow.length > 0
      };
    });

    const marsUsedShortNames = (marsRouteCount >= 6);
    if (marsUsedShortNames) {
      compressedList = applyMarsShortNamesFn(compressedList, true);
    }

    const byteLimit = (marsTicketSize === 'supplementary') ? Infinity : (marsTicketSize === '120mm' ? 75 : 49);
    const splitRes = splitMarsViaByBytesFn(compressedList, byteLimit);
    const marsFormatString = compressedList.join('・');
    const marsPrintedString = splitRes.printedTokens.join('・');
    const marsOverflowTokens = splitRes.overflowTokens;
    const marsViaBytes = splitRes.totalViaBytes;
    const marsPrintOverflow = splitRes.isOverflow;

    return {
      marsFormatString,
      marsNamesList: compressedList,
      marsPrintedString,
      marsPrintedTokens: splitRes.printedTokens,
      marsOverflowTokens,
      marsUsedShortNames,
      marsRouteCount,
      isMarsIssuable,
      marsConnectionCodeCount,
      marsTicketSize,
      marsViaBytes,
      marsPrintedBytes: splitRes.printedViaBytes,
      marsPrintOverflow
    };
  }

  // マルチストップルート探索メインAPI
  function searchMarsRoute(...args) {
    let graph, tracks, stations, stops, options;
    let deptId, destId, viaIds = [];

    if (typeof args[0] === 'string') {
      deptId = args[0];
      viaIds = Array.isArray(args[1]) ? args[1] : (args[1] ? [args[1]] : []);
      destId = args[2];
      options = args[3] || {};
      stops = [deptId, ...viaIds, destId];

      if (options.stations && options.lines) {
        buildGraph(options.stations, options.lines);
      } else if (!cachedGraph) {
        buildGraph();
      }
      graph = cachedGraph;
      stations = cachedStations || options.stations || (typeof window !== 'undefined' ? window.JR_STATIONS : {}) || {};
      tracks = options.tracks || (typeof window !== 'undefined' ? window.JR_TRACKS : null);
      if (!tracks && typeof require !== 'undefined') {
        try {
          tracks = require('./data/tracks.js');
        } catch (e) {}
      }
    } else {
      graph = args[0];
      tracks = args[1];
      stations = args[2];
      stops = args[3] || [];
      options = args[4] || {};
      deptId = stops[0];
      destId = stops[stops.length - 1];
      viaIds = stops.slice(1, -1);
    }

    if (!stops || stops.length < 2) {
      return { success: false, error: '発駅と着駅を指定してください。' };
    }

    const rawStops = [...stops];
    const deptName = (stations[deptId] && stations[deptId].name) || deptId;
    const destName = (stations[destId] && stations[destId].name) || destId;

    // 旅規第16条の2 同一線扱い新幹線・並行在来線区間 Corridor 定義
    const SAME_LINE_PARALLEL_CORRIDORS = getSameLineParallelCorridors(stations, cachedLines);

    // 新幹線特定区間の探索設定
    const shinkansenSegs = options.shinkansenSegments || [];
    const forceShinkansenOnly = !!options.forceShinkansenOnlyInSegments;

    // 新幹線指定区間を stops に自動統合
    stops = expandStopsWithShinkansen(stops, shinkansenSegs, stations);

    const searchMode = options.searchMode || options.mode || 'shortest';
    const requireOneWay = (searchMode === 'oneway' || searchMode === 'no-overlap');

    const fullSegments = [];
    let hasDuplicate = false;

    // 一周ルート (発着同一駅) の判定
    const isLoopRoute = (stops.length >= 2 && stops[0] === stops[stops.length - 1]);

    // 重複区間なし（一筆書き）探索におけるバックトラック・代替経路探索
    // 前半レグの最短経路が後半レグの唯一のアクセス路を塞いでしまった場合に、
    // 原因となった路線・エッジを特定して前レグの別ルートを再探索する
    const MAX_BACKTRACK_ATTEMPTS = (options && typeof options.maxBacktrackAttempts === 'number') ? options.maxBacktrackAttempts : 24;
    let attemptCount = 0;
    let fullLegs = null;
    let lastStuckOrigin = null;
    let lastStuckDest = null;

    const legForbiddenLines = Array.from({ length: stops.length - 1 }, () => new Set());
    const legForbiddenEdges = Array.from({ length: stops.length - 1 }, () => new Set());

    // レグ単位の新幹線利用可否・強制フラグを判定する共通ヘルパー
    function getLegShinkansenFlags(origin, destination) {
      const oSt = stations[origin];
      const dSt = stations[destination];
      const oName = oSt ? oSt.name : origin;
      const dName = dSt ? dSt.name : destination;

      let isThisLegShinkansen = false;
      if (shinkansenSegs && shinkansenSegs.length > 0) {
        const matchesShinkansenSeg = (seg, reverse) => {
          const fromSt = resolveStation(seg.fromId, seg.from || seg.fromName, stops, stations);
          const toSt = resolveStation(seg.toId, seg.to || seg.toName, stops, stations);
          const fId = fromSt ? fromSt.id : seg.fromId;
          const tId = toSt ? toSt.id : seg.toId;
          const fName = fromSt ? fromSt.name : (seg.fromName || seg.from);
          const tName = toSt ? toSt.name : (seg.toName || seg.to);
          return reverse
            ? (origin === tId || oName === tName) && (destination === fId || dName === fName)
            : (origin === fId || oName === fName) && (destination === tId || dName === tName);
        };

        isThisLegShinkansen = shinkansenSegs.some(seg => matchesShinkansenSeg(seg, false));
        // 順方向がない場合のみ単一レグで逆方向も許容
        if (!isThisLegShinkansen && stops.length === 2) {
          isThisLegShinkansen = shinkansenSegs.some(seg => matchesShinkansenSeg(seg, true));
        }
      }

      let legAllowShinkansen = (options.useShinkansen !== undefined) ? options.useShinkansen : (options.allowShinkansen !== false);
      let legForceShinkansen = false;

      if (isThisLegShinkansen) {
        legAllowShinkansen = true;
        legForceShinkansen = true;
      } else if (shinkansenSegs && shinkansenSegs.length > 0) {
        // 特定区間のみ新幹線指定されている場合、未指定レグは新幹線を使用しない
        legAllowShinkansen = false;
      } else if (forceShinkansenOnly) {
        legAllowShinkansen = false;
      }

      return { legAllowShinkansen, legForceShinkansen };
    }

    // レグが指定コリドーの新幹線側・並行在来線側のどちらを通過しているか判定するヘルパー
    function getLegCorridorUsage(leg, corridor) {
      let usedShinkansen = false;
      let usedConventional = false;
      for (const seg of leg) {
        const st1 = stations[seg.from];
        const st2 = stations[seg.to];
        const n1 = st1 ? st1.name : seg.from;
        const n2 = st2 ? st2.name : seg.to;
        const isMatchS = corridor.shinkansenLines ? corridor.shinkansenLines.has(seg.lineId) : (seg.lineId === corridor.shinkansenLine);
        if (isMatchS && corridor.shinkansenStations.has(n1) && corridor.shinkansenStations.has(n2)) {
          usedShinkansen = true;
        }
        if (corridor.conventionalLines.has(seg.lineId) && corridor.conventionalStations.has(n1) && corridor.conventionalStations.has(n2)) {
          usedConventional = true;
        }
      }
      return { usedShinkansen, usedConventional };
    }

    // 新幹線指定レグの失敗時、グラフ上に制約なし新幹線単独経路が存在する場合はフォールバックしない
    function findLegWithShinkansenFallback(origin, destination, legOpts, legForceShinkansen) {
      let leg = findLeg(graph, origin, destination, legOpts);
      if (!leg && legForceShinkansen) {
        const hasPureShinkansen = findLeg(graph, origin, destination, {
          allowShinkansen: true,
          forceShinkansen: true
        });
        if (!hasPureShinkansen) {
          leg = findLeg(graph, origin, destination, {
            ...legOpts,
            allowShinkansen: true,
            forceShinkansen: false
          });
        }
      }
      return leg;
    }

    // 将来レグの新幹線指定区間が通過する原則同一線コリドーを事前特定 (requireOneWay 時の先行レグ事前ブロック用)
    const futureForceShinkansenCorridors = Array.from({ length: stops.length - 1 }, () => []);
    const futureForceShinkansenFirstSegs = Array.from({ length: stops.length - 1 }, () => null);
    if (requireOneWay) {
      for (let k = 0; k < stops.length - 1; k++) {
        const { legForceShinkansen: kForceShinkansen } = getLegShinkansenFlags(stops[k], stops[k + 1]);
        if (!kForceShinkansen) continue;
        const kIdealLeg = findLegWithShinkansenFallback(stops[k], stops[k + 1], {
          allowShinkansen: true,
          forceShinkansen: true,
          requireOneWay: true
        }, true);
        if (!kIdealLeg) continue;
        if (kIdealLeg.length > 0) futureForceShinkansenFirstSegs[k] = kIdealLeg[0];
        SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
          if (c.isParagraph2) return;
          if (getLegCorridorUsage(kIdealLeg, c).usedShinkansen) {
            futureForceShinkansenCorridors[k].push(c);
          }
        });
      }
    }

    const branchExemptionMeta = getBranchExemptionMeta();

    // 経由駅 [..., R, L, ...] 指定時、前段レグ（origin -> R）における L（および途中駅）の通過禁止を特例解除するヘルパー
    function relaxFutureStopsForTurnaroundEntry(legIdx, originId, targetSetToRelax, alsoDeleteFromSet) {
      if (!requireOneWay || !branchExemptionMeta || branchExemptionMeta.rules.length === 0) return;
      if (legIdx + 2 >= stops.length) return;
      const nextStopR = stops[legIdx + 1];
      const followingStopL = stops[legIdx + 2];
      if (!nextStopR || !followingStopL || originId === nextStopR) return;
      const candidateRules = branchExemptionMeta.byTurnaroundId.get(nextStopR) || [];
      let appearsLater = false;
      for (let k = legIdx + 3; k < stops.length; k++) {
        if (stops[k] === followingStopL) { appearsLater = true; break; }
      }
      if (appearsLater) return;
      for (const rule of candidateRules) {
        if (rule.branchStationId !== followingStopL) continue;
        if (!isRuleEndpointsAllowedForRoute(rule, deptId, destId)) continue;
        if (rule.corridorStationSet.has(originId) && !(rule.allowedEndpointSet && rule.allowedEndpointSet.has(originId))) continue;
        targetSetToRelax.delete(rule.branchStationId);
        if (alsoDeleteFromSet) alsoDeleteFromSet.delete(rule.branchStationId);
        (rule.intermediateStationIds || []).forEach(stId => {
          let midLater = false;
          for (let k = legIdx + 3; k < stops.length; k++) {
            if (stops[k] === stId) { midLater = true; break; }
          }
          if (!midLater) {
            targetSetToRelax.delete(stId);
            if (alsoDeleteFromSet) alsoDeleteFromSet.delete(stId);
          }
        });
      }
    }

    // 旅規第16条の2 第2項（条件付き別線15区間）判定ヘルパー (cond1: 途中駅発着 / cond2: 途中駅他線接続)
    function evaluateParagraph2Conditions(c, dName, aName, segs, stMap) {
      const endSet = new Set(c.endpoints);
      const intermediateStations = new Set();
      c.shinkansenStations.forEach(name => { if (!endSet.has(name)) intermediateStations.add(name); });
      c.conventionalStations.forEach(name => { if (!endSet.has(name)) intermediateStations.add(name); });

      const cond1 = intermediateStations.has(dName) || intermediateStations.has(aName);
      let cond2 = false;
      const isSegInCorridor = (seg) => {
        if (!seg) return false;
        const n1 = stMap[seg.from] ? stMap[seg.from].name : seg.from;
        const n2 = stMap[seg.to] ? stMap[seg.to].name : seg.to;
        if (c.shinkansenLines.has(seg.lineId) && c.shinkansenStations.has(n1) && c.shinkansenStations.has(n2)) return true;
        if (c.conventionalLines.has(seg.lineId) && c.conventionalStations.has(n1) && c.conventionalStations.has(n2)) return true;
        return false;
      };

      for (let k = 0; k < segs.length - 1; k++) {
        const s1 = segs[k];
        const s2 = segs[k + 1];
        const transSt = stMap[s1.to];
        const transName = transSt ? transSt.name : s1.to;
        if (intermediateStations.has(transName)) {
          const in1 = isSegInCorridor(s1);
          const in2 = isSegInCorridor(s2);
          if ((in1 && !in2) || (!in1 && in2)) {
            cond2 = true;
            break;
          }
        }
      }
      return { cond1, cond2, isSeparate: (cond1 || cond2) };
    }

    while (attemptCount < MAX_BACKTRACK_ATTEMPTS) {
      attemptCount++;
      const currentVisitedStations = new Set();
      const currentVisitedEdges = new Set();
      const currentLegs = [];
      let stuckLegIdx = -1;
      let dupStationId = null;

      for (let i = 0; i < stops.length - 1; i++) {
        const origin = stops[i];
        const destination = stops[i + 1];

        const { legAllowShinkansen, legForceShinkansen } = getLegShinkansenFlags(origin, destination);

        // 基本制約チェック: 訪問済み駅 + まだ通過していない将来の経由駅および着駅の途中通過を禁止
        const futureStops = new Set();
        const legForbiddenStations = new Set();

        if (requireOneWay) {
          // 1. これまでに訪問した全駅を禁止リストに追加
          currentVisitedStations.forEach(id => legForbiddenStations.add(id));

          // 例外1: 現在の区間の出発駅（直前区間の到着駅＝接続点）は許容
          legForbiddenStations.delete(origin);

          // 2. まだ通過していない将来の経由駅および着駅の途中通過を禁止
          for (let j = i + 2; j < stops.length; j++) {
            const stId = stops[j];
            if (isLoopRoute && j === stops.length - 1 && stId === stops[0]) continue;
            futureStops.add(stId);
            legForbiddenStations.add(stId);
          }

          // 例外2: 最終区間の到着駅が発駅と一致する場合（一周一筆書きルート: deptId === destId のみ終点として再訪問を許可）
          if (isLoopRoute && i === stops.length - 2 && destination === stops[0]) {
            legForbiddenStations.delete(destination);
          }

          // 例外3: 次ストップRのさらに次が分岐駅L（[R, L]順指定）のとき、今レグでのL〜R進入通過を許可
          relaxFutureStopsForTurnaroundEntry(i, origin, legForbiddenStations, futureStops);
        }

        if (legForceShinkansen) {
          // 別線新幹線探索時は終点駅および別線接続駅を禁止対象から外す
          legForbiddenStations.delete(destination);
          legForbiddenStations.delete(origin);
        }

        const legForbiddenEdgesMerged = new Set(legForbiddenEdges[i]);
        if (requireOneWay) {
          currentVisitedEdges.forEach(e => legForbiddenEdgesMerged.add(e));

          // 旅規第16条の2 第1項・第16条の3: 原則同一線コリドー（isParagraph2 === false）の並行往復防止
          // 過去レグで新幹線を使った場合は並行在来線エッジを、在来線を使った場合は並行新幹線エッジをブロック
          SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
            if (c.isParagraph2) return; // 第2項の15区間は探索段階では一律ブロックしない
            let cUsedShinkansen = false;
            let cUsedConventional = false;
            currentLegs.forEach(prevLg => {
              const usage = getLegCorridorUsage(prevLg, c);
              if (usage.usedShinkansen) cUsedShinkansen = true;
              if (usage.usedConventional) cUsedConventional = true;
            });

            if (cUsedShinkansen || cUsedConventional) {
              const edgesObj = getCorridorEdges(graph, stations, c);
              if (cUsedShinkansen) {
                edgesObj.cEdges.forEach(eKey => legForbiddenEdgesMerged.add(eKey));
              }
              if (cUsedConventional) {
                edgesObj.sEdges.forEach(eKey => legForbiddenEdgesMerged.add(eKey));
              }
            }
          });

          // 将来のレグに新幹線指定区間がある場合、その区間が通る原則同一線コリドーの並行在来線側を先行レグで事前ブロック
          for (let k = i + 1; k < stops.length - 1; k++) {
            futureForceShinkansenCorridors[k].forEach(c => {
              const edgesObj = getCorridorEdges(graph, stations, c);
              edgesObj.cEdges.forEach(eKey => legForbiddenEdgesMerged.add(eKey));
              if (c.conventionalIntermediateStationIds) {
                c.conventionalIntermediateStationIds.forEach(id => {
                  if (id !== origin && id !== destination) {
                    legForbiddenStations.add(id);
                  }
                });
              }
            });
          }

          // 特例免除（Pattern 1 / Pattern 2）による経由駅折り返し・分岐通過区間の探索解放
          if (branchExemptionMeta && branchExemptionMeta.rules.length > 0) {
            // 1) 直前レグまでの累積経路末尾が Pattern 1 (... -> L -> ... -> R) または Pattern 2a (Shinkansen adj -> R) で到達した場合
            const combinedPrevSegs = [];
            for (let p = 0; p < i; p++) {
              if (currentLegs[p]) currentLegs[p].forEach(s => combinedPrevSegs.push(s));
            }
            if (combinedPrevSegs.length > 0) {
              const lastSeg = combinedPrevSegs[combinedPrevSegs.length - 1];
              const candidateRules = branchExemptionMeta.byTurnaroundId.get(origin) || [];

              for (const rule of candidateRules) {
                if (!isRuleEndpointsAllowedForRoute(rule, deptId, destId)) continue;

                // Pattern 1: 累積経路末尾が outside -> L -> ... -> R (非新幹線)
                let matchedPrevEntryIdx = -1;
                if (!lastSeg.isShinkansen) {
                  let p = combinedPrevSegs.length - 1;
                  while (p >= 0 && !combinedPrevSegs[p].isShinkansen && rule.corridorStationSet.has(combinedPrevSegs[p].from)) {
                    if (combinedPrevSegs[p].from === rule.branchStationId) {
                      matchedPrevEntryIdx = p;
                    }
                    p--;
                  }
                  if (matchedPrevEntryIdx >= 0) {
                    if (matchedPrevEntryIdx === 0) {
                      if (!(rule.allowedEndpointSet && rule.allowedEndpointSet.has(deptId))) {
                        matchedPrevEntryIdx = -1;
                      }
                    } else {
                      const prevOutSt = combinedPrevSegs[matchedPrevEntryIdx - 1].from;
                      if (rule.corridorStationSet.has(prevOutSt)) {
                        matchedPrevEntryIdx = -1;
                      }
                    }
                  }
                }

                // Pattern 2a: 末尾が Shinkansen adj -> R
                let matchedPattern2a = false;
                if (lastSeg.isShinkansen && rule.shinkansenBypassConfigs) {
                  matchedPattern2a = rule.shinkansenBypassConfigs.some(cfg =>
                    (!isSeparateShinkansen(lastSeg) || cfg.allowSeparateShinkansen) &&
                    cfg.lineIds.includes(lastSeg.lineId) &&
                    lastSeg.from === cfg.adjStationId &&
                    lastSeg.to === rule.turnaroundStationId
                  );
                }

                if (matchedPrevEntryIdx >= 0 || matchedPattern2a) {
                  // L以前（matchedPrevEntryIdx より前）に訪問された駅は除外不可
                  const beforeEntrySet = new Set();
                  const limitIdx = matchedPattern2a ? combinedPrevSegs.length : matchedPrevEntryIdx;
                  for (let x = 0; x < limitIdx; x++) {
                    beforeEntrySet.add(combinedPrevSegs[x].from);
                    if (x < limitIdx - 1) beforeEntrySet.add(combinedPrevSegs[x].to);
                  }

                  // L および L..R 途中駅を禁止駅から解除、L..R 間のエッジも解除
                  const allowIds = [rule.branchStationId, ...(rule.intermediateStationIds || [])];
                  allowIds.forEach(stId => {
                    if (!beforeEntrySet.has(stId) && !futureStops.has(stId)) {
                      legForbiddenStations.delete(stId);
                    }
                  });
                  const corridorAllIds = rule.corridorStationIds;
                  for (let a = 0; a < corridorAllIds.length; a++) {
                    for (let b = a + 1; b < corridorAllIds.length; b++) {
                      const u = corridorAllIds[a];
                      const v = corridorAllIds[b];
                      legForbiddenEdgesMerged.delete(u + '::' + v);
                      legForbiddenEdgesMerged.delete(v + '::' + u);
                    }
                  }
                }
              }
            }

            // 2) Pattern 2b: 直後の将来レグ (i + 1) が destination (= R) から Shinkansen R -> adj を強制利用する場合
            if (i + 1 < stops.length - 1 && futureForceShinkansenFirstSegs[i + 1]) {
              const nextShinkSeg = futureForceShinkansenFirstSegs[i + 1];
              const candidateRules = branchExemptionMeta.byTurnaroundId.get(destination) || [];
              for (const rule of candidateRules) {
                if (!rule.shinkansenBypassConfigs) continue;
                if (rule.corridorStationSet.has(deptId) || rule.corridorStationSet.has(destId)) continue;
                const match2b = rule.shinkansenBypassConfigs.some(cfg =>
                  (!isSeparateShinkansen(nextShinkSeg) || cfg.allowSeparateShinkansen) &&
                  cfg.lineIds.includes(nextShinkSeg.lineId) &&
                  nextShinkSeg.from === rule.turnaroundStationId &&
                  nextShinkSeg.to === cfg.adjStationId
                );
                if (match2b) {
                  const allowIds = [rule.branchStationId, ...(rule.intermediateStationIds || [])];
                  allowIds.forEach(stId => {
                    if (!currentVisitedStations.has(stId) && !futureStops.has(stId)) {
                      legForbiddenStations.delete(stId);
                    }
                  });
                  const corridorAllIds = rule.corridorStationIds;
                  for (let a = 0; a < corridorAllIds.length; a++) {
                    for (let b = a + 1; b < corridorAllIds.length; b++) {
                      const u = corridorAllIds[a];
                      const v = corridorAllIds[b];
                      legForbiddenEdgesMerged.delete(u + '::' + v);
                      legForbiddenEdgesMerged.delete(v + '::' + u);
                    }
                  }
                }
              }
            }
          }
        }

        const legOptions = {
          allowShinkansen: legAllowShinkansen,
          forceShinkansen: legForceShinkansen,
          forbiddenStations: legForbiddenStations,
          forbiddenLines: legForbiddenLines[i],
          forbiddenEdges: legForbiddenEdgesMerged,
          requireOneWay: requireOneWay,
          convTransferPenalty: options.convTransferPenalty,
          maxCost: (options.maxCost !== undefined) ? options.maxCost : options.maxLegCost
        };

        let leg = null;
        if (requireOneWay) {
          leg = findLegWithShinkansenFallback(origin, destination, legOptions, legForceShinkansen);
        } else {
          // 最短経路モード: 禁止ノードなしで探索
          leg = findLegWithShinkansenFallback(origin, destination, {
            allowShinkansen: legAllowShinkansen,
            forceShinkansen: legForceShinkansen,
            forbiddenStations: new Set(),
            forbiddenLines: legForbiddenLines[i],
            forbiddenEdges: legForbiddenEdges[i],
            convTransferPenalty: options.convTransferPenalty
          }, legForceShinkansen);
        }

        if (!leg) {
          stuckLegIdx = i;
          lastStuckOrigin = origin;
          lastStuckDest = destination;
          break;
        }

        currentLegs.push(leg);
        leg.forEach(seg => {
          currentVisitedStations.add(seg.from);
          currentVisitedStations.add(seg.to);
          currentVisitedEdges.add(seg.from + '::' + seg.to);
          currentVisitedEdges.add(seg.to + '::' + seg.from);
        });

        // 旅規第16条の2 第1項・第16条の3: 原則同一線コリドー（isParagraph2 === false）の途中駅展開
        // 新幹線で通過した同一線コリドーの並行在来線途中駅（神田・秋葉原・御徒町等）を訪問済み駅として追加し、
        // 次レグ以降でその駅を通る8の字交差を禁止
        if (requireOneWay) {
          SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
            if (c.isParagraph2) return;
            const { usedShinkansen: usedS, usedConventional: usedC } = getLegCorridorUsage(leg, c);
            if (usedS && c.conventionalIntermediateStationIds) {
              c.conventionalIntermediateStationIds.forEach(id => currentVisitedStations.add(id));
            }
            if (usedC && c.shinkansenIntermediateStationIds) {
              c.shinkansenIntermediateStationIds.forEach(id => currentVisitedStations.add(id));
            }
          });
        }
      }

      if (stuckLegIdx === -1) {
        if (requireOneWay && currentLegs.length > 1) {
          // 全レグ結合時の一筆書き・重複チェック (新在別線・ノード重複・コリドー重複)
          const testFullSegments = [];
          currentLegs.forEach(leg => leg.forEach(s => testFullSegments.push(s)));
          if (testFullSegments.length === 0) {
            break;
          }
          const testExemption = detectBranchAndTurnaroundExemptions(testFullSegments, deptId, destId, stations, SAME_LINE_PARALLEL_CORRIDORS);
          const testStationIds = [testFullSegments[0].from, ...testFullSegments.map(s => s.to)];
          const testStationCounts = new Map();
          testStationIds.forEach(id => testStationCounts.set(id, (testStationCounts.get(id) || 0) + 1));

          let hasDup = false;
          dupStationId = null;
          const originId = stops[0];
          const isLoop = (testStationIds.length >= 2 && testStationIds[0] === testStationIds[testStationIds.length - 1]);

          for (const [id, rawCount] of testStationCounts.entries()) {
            const decr = testExemption.exemptedStationCountDecr.get(id) || 0;
            const count = Math.max(0, rawCount - decr);
            if (isLoop && id === originId) {
              if (count > 2) { hasDup = true; dupStationId = id; break; }
            } else {
              if (count > 1) { hasDup = true; dupStationId = id; break; }
            }
          }

          if (!hasDup) {
            const corrSMap = new Map();
            const corrCMap = new Map();
            testFullSegments.forEach((seg, segIdx) => {
              const n1 = stations[seg.from]?.name || seg.from;
              const n2 = stations[seg.to]?.name || seg.to;
              SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
                const isMatchS = c.shinkansenLines ? c.shinkansenLines.has(seg.lineId) : (seg.lineId === c.shinkansenLine);
                if (isMatchS && c.shinkansenStations.has(n1) && c.shinkansenStations.has(n2)) {
                  corrSMap.set(c.id, (corrSMap.get(c.id) || 0) + 1);
                } else if (!testExemption.exemptedConvSegIndices.has(segIdx) && c.conventionalLines.has(seg.lineId) && c.conventionalStations.has(n1) && c.conventionalStations.has(n2)) {
                  corrCMap.set(c.id, (corrCMap.get(c.id) || 0) + 1);
                }
              });
            });

            for (const c of SAME_LINE_PARALLEL_CORRIDORS) {
              const hasS = (corrSMap.get(c.id) || 0) > 0;
              const hasC = (corrCMap.get(c.id) || 0) > 0;
              if (!hasS && !hasC) continue;
              const isSameLine = !c.isParagraph2 || !evaluateParagraph2Conditions(c, deptName, destName, testFullSegments, stations).isSeparate;
              if (!isSameLine) continue;
              if (hasS && hasC) {
                hasDup = true;
                break;
              }
              if (hasS && c.conventionalIntermediateStationIds) {
                for (const stId of c.conventionalIntermediateStationIds) {
                  if (testExemption.exemptedCorridorStations.has(c.id + '::' + stId)) continue;
                  if (testStationIds.includes(stId)) {
                    hasDup = true;
                    dupStationId = stId;
                    break;
                  }
                }
              }
              if (hasDup) break;
            }
          }


          if (hasDup) {
            // 重複区間なし（requireOneWay）モードでは、結合時に重複がある場合は確定させずバックトラックで別ルートを探索
            stuckLegIdx = currentLegs.length - 1;
            lastStuckOrigin = stops[stuckLegIdx];
            lastStuckDest = stops[stuckLegIdx + 1];
          } else {
            fullLegs = currentLegs;
            break;
          }
        } else {
          // 全レグ探索成功！ (初回成功時は Fast Path で追加コストゼロ)
          fullLegs = currentLegs;
          break;
        }
      }

      // 最短経路モードの場合はバックトラックせず終了
      if (!requireOneWay) {
        break;
      }

      // --- バックトラック・原因区間特定 (逆算チェック) ---
      const stuckOrigin = stops[stuckLegIdx];
      const stuckDest = stops[stuckLegIdx + 1];

      // 1. レグ stuckLegIdx を過去の訪問済み制約なしで探索 (理想ルートの取得)
      const futureStopsOnly = new Set();
      for (let j = stuckLegIdx + 2; j < stops.length; j++) {
        const stId = stops[j];
        if (isLoopRoute && j === stops.length - 1 && stId === stops[0]) continue;
        futureStopsOnly.add(stId);
      }
      relaxFutureStopsForTurnaroundEntry(stuckLegIdx, stuckOrigin, futureStopsOnly, null);

      const { legAllowShinkansen: stuckAllowShinkansen, legForceShinkansen: stuckForceShinkansen } = getLegShinkansenFlags(stuckOrigin, stuckDest);
      const idealLeg = findLegWithShinkansenFallback(stuckOrigin, stuckDest, {
        allowShinkansen: stuckAllowShinkansen,
        forceShinkansen: stuckForceShinkansen,
        forbiddenStations: futureStopsOnly,
        requireOneWay: true
      }, stuckForceShinkansen);

      if (!idealLeg) {
        // 制約なしでも到達不能な場合は救済不能
        break;
      }

      // 2. 理想ルートで使用されている路線・エッジ・ノードを特定
      const idealLines = new Set(idealLeg.map(s => s.lineId));
      const idealEdges = new Set();
      const idealNodes = new Set();
      idealLeg.forEach(s => {
        idealEdges.add(s.from + '::' + s.to);
        idealEdges.add(s.to + '::' + s.from);
        if (s.from !== stuckOrigin && s.from !== stuckDest) idealNodes.add(s.from);
        if (s.to !== stuckOrigin && s.to !== stuckDest) idealNodes.add(s.to);
      });

      // 3. 直前のレグから順に過去レグ (p = stuckLegIdx - 1 .. 0) を逆順スキャンし、衝突要素を前レグで除外
      let conflictResolved = false;
      const sortedIdealLines = Array.from(idealLines);

      for (let p = stuckLegIdx - 1; p >= 0 && !conflictResolved; p--) {
        const prevLeg = currentLegs[p];
        if (!prevLeg) continue;

        const prevLines = new Set(prevLeg.map(s => s.lineId));
        const conflictLines = [];
        sortedIdealLines.forEach(l => {
          if (prevLines.has(l) && !conflictLines.includes(l)) conflictLines.push(l);
        });

        let anyAdded = false;
        for (const lineId of conflictLines) {
          if (!legForbiddenLines[p].has(lineId)) {
            legForbiddenLines[p].add(lineId);
            anyAdded = true;
          }
        }
        if (anyAdded) {
          conflictResolved = true;
        }

        if (!conflictResolved) {
          // 路線レベルで共通がない場合、共有エッジを探して禁止
          const commonEdges = prevLeg.filter(s => idealEdges.has(s.from + '::' + s.to));
          for (const edgeSeg of commonEdges) {
            const eKey = edgeSeg.from + '::' + edgeSeg.to;
            if (!legForbiddenEdges[p].has(eKey)) {
              legForbiddenEdges[p].add(eKey);
              conflictResolved = true;
              break;
            }
          }
        }

        if (!conflictResolved) {
          // エッジレベルでも共通がない場合、共有ノード（駅）を探して前レグでその駅を通るエッジを禁止
          const prevNodes = new Set();
          prevLeg.forEach(s => {
            if (s.from !== stops[p] && s.from !== stops[p + 1]) prevNodes.add(s.from);
            if (s.to !== stops[p] && s.to !== stops[p + 1]) prevNodes.add(s.to);
          });
          const commonNodes = Array.from(prevNodes).filter(id => idealNodes.has(id));
          for (const nodeId of commonNodes) {
            const connectedEdges = prevLeg.filter(s => s.from === nodeId || s.to === nodeId);
            for (const edgeSeg of connectedEdges) {
              const eKey = edgeSeg.from + '::' + edgeSeg.to;
              if (!legForbiddenEdges[p].has(eKey)) {
                legForbiddenEdges[p].add(eKey);
                conflictResolved = true;
              }
            }
            if (conflictResolved) break;
          }
        }

        if (!conflictResolved) {
          // 路線・エッジ・ノードレベルで共通がない場合、同一線コリドーの反対側通過による衝突を検出（第2項区間でも条件不成立時は対象）
          const candSegmentsForP2 = [];
          for (let q = 0; q < currentLegs.length; q++) {
            if (q === stuckLegIdx) continue;
            if (currentLegs[q]) currentLegs[q].forEach(s => candSegmentsForP2.push(s));
          }
          if (idealLeg) idealLeg.forEach(s => candSegmentsForP2.push(s));

          for (const c of SAME_LINE_PARALLEL_CORRIDORS) {
            if (c.isParagraph2 && evaluateParagraph2Conditions(c, deptName, destName, candSegmentsForP2, stations).isSeparate) continue;
            const idealUsage = getLegCorridorUsage(idealLeg, c);
            if (!idealUsage.usedShinkansen && !idealUsage.usedConventional) continue;

            const prevUsage = getLegCorridorUsage(prevLeg, c);
            const isOppositeConflict =
              (idealUsage.usedShinkansen && prevUsage.usedConventional) ||
              (idealUsage.usedConventional && prevUsage.usedShinkansen);
            if (!isOppositeConflict) continue;

            const edgesObj = getCorridorEdges(graph, stations, c);
            let addedCorridorEdge = false;
            if (prevUsage.usedConventional) {
              edgesObj.cEdges.forEach(eKey => {
                if (!legForbiddenEdges[p].has(eKey)) {
                  legForbiddenEdges[p].add(eKey);
                  addedCorridorEdge = true;
                }
              });
            }
            if (prevUsage.usedShinkansen) {
              edgesObj.sEdges.forEach(eKey => {
                if (!legForbiddenEdges[p].has(eKey)) {
                  legForbiddenEdges[p].add(eKey);
                  addedCorridorEdge = true;
                }
              });
            }
            if (addedCorridorEdge) {
              conflictResolved = true;
              break;
            }
          }
        }

        if (!conflictResolved && dupStationId) {
          const connectedEdges = prevLeg.filter(s => s.from === dupStationId || s.to === dupStationId);
          for (const edgeSeg of connectedEdges) {
            const eKey = edgeSeg.from + '::' + edgeSeg.to;
            if (!legForbiddenEdges[p].has(eKey)) {
              legForbiddenEdges[p].add(eKey);
              conflictResolved = true;
            }
          }
        }

        if (conflictResolved) {
          // 過去レグ p の制約を変更したため、p より後ろのレグのオーバーライドをリセットして再試行
          for (let r = p + 1; r < stops.length - 1; r++) {
            legForbiddenLines[r].clear();
            legForbiddenEdges[r].clear();
          }
        }
      }

      if (!conflictResolved) {
        // これ以上除外できる衝突要素がない場合は終了
        break;
      }
    }

    if (!fullLegs || fullLegs.length === 0) {
      const originName = (stations[lastStuckOrigin] && stations[lastStuckOrigin].name) || lastStuckOrigin;
      const destName = (stations[lastStuckDest] && stations[lastStuckDest].name) || lastStuckDest;
      const msg = requireOneWay
        ? `「${originName}」から「${destName}」への重複区間なし（一筆書き）ルートが見つかりませんでした。「最短経路」をお試しください。`
        : `「${originName}」から「${destName}」への経路が見つかりませんでした。`;
      return { success: false, error: msg };
    }

    fullLegs.forEach(leg => {
      leg.forEach(seg => {
        fullSegments.push(seg);
      });
    });

    if (fullSegments.length === 0) {
      return { success: false, error: '有効な経路が見つかりませんでした。' };
    }

    // 分岐駅通過・特定列車折り返し特例の判定
    const exemptionResult = detectBranchAndTurnaroundExemptions(fullSegments, deptId, destId, stations, SAME_LINE_PARALLEL_CORRIDORS);
    const branchExemptions = exemptionResult.exemptions || [];
    const branchShortenTenths = branchExemptions.reduce((sum, ex) => sum + Math.round((ex.shortenKm || 0) * 10), 0);
    const branchShortenKm = branchShortenTenths / 10;
    const hasBranchShortening = branchExemptions.length > 0;
    const exemptedConvSegSet = new Set();
    exemptionResult.exemptedConvSegIndices.forEach(idx => {
      if (fullSegments[idx]) exemptedConvSegSet.add(fullSegments[idx]);
    });

    // エッジごとの通過回数集計 (無向エッジとして同一区間の往復または重複通過を検出)
    // 2026年3月改定対応:
    // - 東海道新幹線と東海道本線の東京〜熱海間は完全別線扱いのため、乗り分け往復は「重複なし」として許可
    // - 熱海〜新大阪間および東北・山陽・上越・九州・西九州の同一線区間は同一線扱い
    const edgeCountMap = new Map();
    const corridorShinkansenMap = new Map();
    const corridorConventionalMap = new Map();

    fullSegments.forEach((seg, segIdx) => {
      const sepTrackType = getSeparateShinkansenTrackType(seg);
      const trackType = sepTrackType || 'standard';
      const idKey = seg.from < seg.to ? `${trackType}::${seg.from}::${seg.to}` : `${trackType}::${seg.to}::${seg.from}`;
      edgeCountMap.set(idKey, (edgeCountMap.get(idKey) || 0) + 1);

      const st1 = stations[seg.from];
      const st2 = stations[seg.to];
      const n1 = st1 ? st1.name : seg.from;
      const n2 = st2 ? st2.name : seg.to;
      if (n1 !== n2) {
        const nameKey = n1 < n2 ? `name::${trackType}::${n1}::${n2}` : `name::${trackType}::${n2}::${n1}`;
        edgeCountMap.set(nameKey, (edgeCountMap.get(nameKey) || 0) + 1);
      }

      // 2. 同一線扱い区間 (Corridor) の集計
      SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
        const isMatchShinkansen = c.shinkansenLines ? c.shinkansenLines.has(seg.lineId) : (seg.lineId === c.shinkansenLine);
        if (isMatchShinkansen && c.shinkansenStations.has(n1) && c.shinkansenStations.has(n2)) {
          corridorShinkansenMap.set(c.id, (corridorShinkansenMap.get(c.id) || 0) + 1);
        } else if (!exemptionResult.exemptedConvSegIndices.has(segIdx) && c.conventionalLines.has(seg.lineId) && c.conventionalStations.has(n1) && c.conventionalStations.has(n2)) {
          corridorConventionalMap.set(c.id, (corridorConventionalMap.get(c.id) || 0) + 1);
        }
      });
    });

    let hasDuplicateEdges = false;
    fullSegments.forEach((seg, segIdx) => {
      const sepTrackType = getSeparateShinkansenTrackType(seg);
      const trackType = sepTrackType || 'standard';
      const idKey = seg.from < seg.to ? `${trackType}::${seg.from}::${seg.to}` : `${trackType}::${seg.to}::${seg.from}`;
      const st1 = stations[seg.from];
      const st2 = stations[seg.to];
      const n1 = st1 ? st1.name : seg.from;
      const n2 = st2 ? st2.name : seg.to;
      const nameKey = n1 < n2 ? `name::${trackType}::${n1}::${n2}` : `name::${trackType}::${n2}::${n1}`;

      const rawIdCount = edgeCountMap.get(idKey) || 0;
      const idCount = Math.max(0, rawIdCount - (exemptionResult.exemptedUndirectedEdgeDecr.get(idKey) || 0));
      const rawNameCount = (n1 !== n2) ? (edgeCountMap.get(nameKey) || 0) : rawIdCount;
      const nameCount = (n1 !== n2)
        ? Math.max(0, rawNameCount - (exemptionResult.exemptedNameEdgeDecr.get(nameKey) || 0))
        : idCount;

      let isCorridorDuplicate = false;
      if (!exemptionResult.exemptedConvSegIndices.has(segIdx)) {
        SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
          const hasShinkansen = (corridorShinkansenMap.get(c.id) || 0) > 0;
          const hasConventional = (corridorConventionalMap.get(c.id) || 0) > 0;
          // 同一線新幹線と並行在来線の両方を通過した場合の判定
          if (hasShinkansen && hasConventional) {
            let duplicateForCorridor = false;
            if (!c.isParagraph2) {
              // 原則同一線区間 (第16条の2 第1項 ＋ 第16条の3): 無条件で重複
              duplicateForCorridor = true;
            } else {
              // 第16条の2 第2項（条件付き別線15区間）:
              // 途中駅発着 (cond1) または 途中駅での他線接続 (cond2) があれば別線 (重複なし)
              const p2Eval = evaluateParagraph2Conditions(c, deptName, destName, fullSegments, stations);
              if (!p2Eval.isSeparate) {
                duplicateForCorridor = true;
              }
            }

            if (duplicateForCorridor) {
              const isMatchShinkansen = c.shinkansenLines ? c.shinkansenLines.has(seg.lineId) : (seg.lineId === c.shinkansenLine);
              if (isMatchShinkansen && c.shinkansenStations.has(n1) && c.shinkansenStations.has(n2)) {
                isCorridorDuplicate = true;
              } else if (c.conventionalLines.has(seg.lineId) && c.conventionalStations.has(n1) && c.conventionalStations.has(n2)) {
                isCorridorDuplicate = true;
              }
            }
          }
        });
      }

      seg.isDuplicate = (idCount > 1 || nameCount > 1 || isCorridorDuplicate);
      if (seg.isDuplicate) hasDuplicateEdges = true;
    });

    // 通過全駅IDリスト
    const allStationIds = [fullSegments[0].from, ...fullSegments.map(s => s.to)];

    // 各駅の出現回数集計
    // 旅規第68条: 片道乗車券は環状線一周となるものを除き、折り返し又は同一駅を2度以上通過しないこと
    // エッジ（区間）の重複がない場合でも、発着一致（一周）以外の途中駅が2回以上出現している場合（8の字交差等）は重複あり（成立不可）
    // ※東京〜熱海、新下関〜博多の新在別線駅（東京・品川・新横浜・小田原・熱海・新下関・小倉・博多）や他線接続駅（古川・新花巻・新鳥栖等）であっても、
    //   同一物理駅を途中駅として2回通る8の字交差は、通常のノード重複チェックで引き続き不成立とする（発着一致の一周を除く）
    const stationCountMap = new Map();
    for (let sIdx = 0; sIdx < allStationIds.length; sIdx++) {
      const stId = allStationIds[sIdx];
      stationCountMap.set(stId, (stationCountMap.get(stId) || 0) + 1);
    }

    const duplicateStationIds = [];
    const originId = stops[0];
    const isLoop = (allStationIds.length >= 2 && allStationIds[0] === allStationIds[allStationIds.length - 1]);

    stationCountMap.forEach((rawCount, id) => {
      const count = Math.max(0, rawCount - (exemptionResult.exemptedStationCountDecr.get(id) || 0));
      if (isLoop && id === originId) {
        if (count > 2) {
          duplicateStationIds.push(id);
        } else if (count === 2) {
          const firstIdx = allStationIds.indexOf(id);
          const lastIdx = allStationIds.lastIndexOf(id);
          if (firstIdx !== 0 || lastIdx !== allStationIds.length - 1) {
            duplicateStationIds.push(id);
          }
        }
      } else {
        if (count > 1) {
          duplicateStationIds.push(id);
        }
      }
    });

    // 新幹線同一線区間の並行在来線途中駅との8の字交差判定
    // 経路中で新幹線を利用したコリドーが同一線扱い（isParagraph2 === false、または isParagraph2 === true かつ条件不成立）の場合、
    // 並行在来線の全途中駅は新幹線利用によりすでに通過したものとみなされる。
    // その途中駅が allStationIds（在来線側）に現れている場合、駅の2度通過（8の字交差）として重複判定する。
    SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
      const hasShinkansen = (corridorShinkansenMap.get(c.id) || 0) > 0;
      const hasConventional = (corridorConventionalMap.get(c.id) || 0) > 0;
      if (!hasShinkansen && !hasConventional) return;

      let isSameLine = false;
      if (!c.isParagraph2) {
        isSameLine = true;
      } else {
        const p2Eval = evaluateParagraph2Conditions(c, deptName, destName, fullSegments, stations);
        if (!p2Eval.isSeparate) {
          isSameLine = true;
        }
      }

      if (hasShinkansen && isSameLine && c.conventionalIntermediateStationIds) {
        c.conventionalIntermediateStationIds.forEach(stId => {
          if (exemptionResult.exemptedCorridorStations.has(c.id + '::' + stId)) return;
          if (allStationIds.includes(stId)) {
            if (!duplicateStationIds.includes(stId)) {
              duplicateStationIds.push(stId);
            }
          }
        });
      }

      if (hasConventional && isSameLine && c.shinkansenIntermediateStationIds) {
        c.shinkansenIntermediateStationIds.forEach(stId => {
          if (allStationIds.includes(stId)) {
            if (!duplicateStationIds.includes(stId)) {
              duplicateStationIds.push(stId);
            }
          }
        });
      }
    });

    // 純粋な駅交差（8の字交差: 例 秋葉原、古川）のセグメント重複マーク
    // その重複駅を発着するセグメントのうち、すでに isDuplicate が付いているセグメントが1つもない場合のみ、
    // その駅で交差しているセグメントに seg.isDuplicate = true を付与する
    // （すでにコリドー重複やエッジ重複の端点として赤くなっている駅に接続するだけの無関係な路線には付与しない）
    duplicateStationIds.forEach(stId => {
      const connectedSegs = fullSegments.filter(seg => seg.from === stId || seg.to === stId);
      const alreadyHasDuplicate = connectedSegs.some(seg => seg.isDuplicate);
      if (!alreadyHasDuplicate) {
        connectedSegs.forEach(seg => {
          seg.isDuplicate = true;
        });
      }
    });

    hasDuplicate = hasDuplicateEdges || (duplicateStationIds.length > 0);

    if (requireOneWay && hasDuplicate) {
      return {
        success: false,
        error: `「${deptName}」から「${destName}」への重複区間なし（一筆書き）ルートが見つかりませんでした。「最短経路」をお試しください。`
      };
    }

    // 路線ごとの区間ラン（連続乗車区間）の圧縮集計
    // 小数点計算の誤差防止のため、0.1km単位の整数(tenths)で積算
    const lineRuns = [];
    fullSegments.forEach(seg => {
      const segTenths = Math.round(seg.dist * 10);
      if (lineRuns.length === 0 || lineRuns[lineRuns.length - 1].lineId !== seg.lineId) {
        lineRuns.push({
          lineId: seg.lineId,
          lineName: seg.lineName,
          marsName: seg.marsName,
          color: seg.color,
          isShinkansen: seg.isShinkansen,
          from: seg.from,
          to: seg.to,
          stationIds: [seg.from, seg.to],
          segments: [seg],
          distTenths: segTenths,
          dist: segTenths / 10,
          hasDuplicate: !!seg.isDuplicate,
          isEstimated: !!seg.isEstimated
        });
      } else {
        const last = lineRuns[lineRuns.length - 1];
        last.to = seg.to;
        last.stationIds.push(seg.to);
        if (!last.segments) last.segments = [];
        last.segments.push(seg);
        last.distTenths += segTenths;
        last.dist = last.distTenths / 10;
        if (seg.isDuplicate) last.hasDuplicate = true;
        if (seg.isEstimated) last.isEstimated = true;
      }
    });

    // 概算距離（直線距離フォールバック）の有無および未登録路線名の集計
    let hasEstimatedDistance = false;
    const unregisteredLinesSet = new Set();
    fullSegments.forEach(seg => {
      if (seg.isEstimated) {
        hasEstimatedDistance = true;
        if (seg.lineName) unregisteredLinesSet.add(seg.lineName);
      }
    });
    const unregisteredLines = Array.from(unregisteredLinesSet);

    // 総距離 (0.1km単位の整数で合算してから10で割ることで浮動小数点誤差を完全防止)
    const totalDistTenths = fullSegments.reduce((sum, s) => sum + Math.round(s.dist * 10), 0);
    const totalDist = totalDistTenths / 10;

    // 軽量モード: options.skipGeometry === true のときは線路ポリライン抽出およびスパイク除去を完全スキップ
    const skipGeometry = !!options.skipGeometry;

    // 線路ジオメトリの抽出 (連続する通常区間・新幹線区間・重複区間をそれぞれ1本の長い連続Polylineに連結)
    const geometryLatlngs = [];
    const normalPolylines = [];    // 通常通過区間の連続座標群 (青色用)
    const shinkansenPolylines = []; // 新幹線通過区間の連続座標群 (新幹線専用ハイライト用)
    const duplicatePolylines = []; // 重複通過区間の連続座標群 (赤色用)

    function pushPolylineChain(type, chain) {
      if (!chain || chain.length === 0) return;
      const cleaned = cleanPolylineSpikes(chain);
      if (cleaned.length === 0) return;
      if (type === 'duplicate') duplicatePolylines.push(cleaned);
      else if (type === 'shinkansen') shinkansenPolylines.push(cleaned);
      else normalPolylines.push(cleaned);
    }

    if (!skipGeometry && tracks) {
      let currentChain = [];
      let currentType = null;

      for (let s = 0; s < fullSegments.length; s++) {
        const seg = fullSegments[s];
        const coords = getSegmentCoords(tracks, stations, seg.lineId, seg.from, seg.to, cachedLines);
        seg.coords = coords;
        if (!coords || coords.length === 0) continue;

        // 全体ジオメトリへの追加 (スムーズ接続)
        if (geometryLatlngs.length > 0) {
          geometryLatlngs.push(...coords.slice(1));
        } else {
          geometryLatlngs.push(...coords);
        }

        const segType = seg.isDuplicate ? 'duplicate' : (seg.isShinkansen ? 'shinkansen' : 'normal');

        if (currentType === null) {
          currentType = segType;
          currentChain = [...coords];
        } else if (currentType === segType) {
          // 同一状態が連続: 駅ごとに分けないで1本の長いチェーンに連結！
          if (coords.length > 1) {
            currentChain.push(...coords.slice(1));
          } else {
            currentChain.push(...coords);
          }
        } else {
          // 通常/新幹線/重複の状態が切り替わったところで1本のPolylineとして確定
          pushPolylineChain(currentType, currentChain);
          currentType = segType;
          currentChain = [...coords];
        }
      }

      pushPolylineChain(currentType, currentChain);
    } else if (skipGeometry) {
      // 軽量モード: セグメント座標を空配列に初期化
      fullSegments.forEach(seg => {
        seg.coords = [];
      });
    }

    // フォールバック: tracks がない、またはジオメトリ抽出できなかった場合は駅間座標を連続連結
    if (!skipGeometry && geometryLatlngs.length === 0) {
      allStationIds.forEach(stId => {
        const st = stations[stId];
        if (st) geometryLatlngs.push([st.lat, st.lng]);
      });

      let currentChain = [];
      let currentType = null;

      for (let s = 0; s < fullSegments.length; s++) {
        const seg = fullSegments[s];
        const st1 = stations[seg.from];
        const st2 = stations[seg.to];
        if (!st1 || !st2) continue;

        const coords = [[st1.lat, st1.lng], [st2.lat, st2.lng]];
        const segType = seg.isDuplicate ? 'duplicate' : (seg.isShinkansen ? 'shinkansen' : 'normal');

        if (currentType === null) {
          currentType = segType;
          currentChain = [...coords];
        } else if (currentType === segType) {
          currentChain.push(coords[1]);
        } else {
          pushPolylineChain(currentType, currentChain);
          currentType = segType;
          currentChain = [...coords];
        }
      }

      pushPolylineChain(currentType, currentChain);
    }

    // UI用セクション一覧
    const sections = lineRuns.map(r => {
      const secCoords = [];
      if (!skipGeometry) {
        (r.segments || []).forEach(seg => {
          if (seg.coords && seg.coords.length > 0) {
            if (secCoords.length > 0) {
              secCoords.push(...seg.coords.slice(1));
            } else {
              secCoords.push(...seg.coords);
            }
          }
        });
      }
      return {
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
        coords: skipGeometry ? [] : cleanPolylineSpikes(secCoords),
        isDuplicate: !!r.hasDuplicate,
        isEstimated: !!r.isEstimated
      };
    });

    // 通過するユニークな路線IDのリスト
    const passedLineIds = Array.from(new Set(fullSegments.map(s => s.lineId)));

    // 山手線内特定区間 (旅規第70条)・特定区間最短 (第69条)・近郊区間最短・特定都区市内は FareEngine の Stage 3 パイプラインで一括適用
    const preArt70TotalKm = Math.max(0, Math.round((totalDist - branchShortenKm) * 10) / 10);

    // 発着駅間の直接最短営業キロ・最短セグメント列 (大都市近郊区間の運賃計算特例用)
    let directShortestKm = preArt70TotalKm;
    let directShortestSegments = null;
    if (deptId === destId) {
      directShortestKm = 0.0;
      directShortestSegments = [];
    } else {
      try {
        const directLeg = findLeg(graph, deptId, destId, {
          allowShinkansen: false,
          useShinkansen: false
        });
        if (directLeg && directLeg.length > 0) {
          directShortestSegments = directLeg;
          const directTenths = directLeg.reduce((sum, seg) => sum + Math.round(seg.dist * 10), 0);
          directShortestKm = directTenths / 10;
        }
      } catch (e) {
        console.warn('Direct leg calculation failed:', e);
      }
    }

    // 運賃・途中下車・有効期間等のJR旅客営業規則判定 (Stage 3 & Stage 4)
    let fareRules = null;
    let fareMod = null;
    if (typeof window !== 'undefined' && window.JR_FARE_ENGINE) {
      fareMod = window.JR_FARE_ENGINE;
    } else if (typeof require !== 'undefined') {
      try {
        fareMod = require('./fare-engine.js');
      } catch (e) {}
    }
    if (fareMod && fareMod.evaluateRouteFareAndRules) {
      fareRules = fareMod.evaluateRouteFareAndRules({
        totalKm: preArt70TotalKm,
        actualKm: Math.round(totalDist * 10) / 10,
        directShortestKm: directShortestKm,
        directShortestSegments: directShortestSegments,
        sections: sections,
        fullSegments: fullSegments,
        deptId: deptId,
        destId: destId,
        deptName: deptName,
        destName: destName,
        allStationIds: allStationIds,
        lineRuns: lineRuns,
        stops: stops,
        graph: graph,
        article70Applied: false,
        article70ShortenKm: 0,
        hasBranchShortening: hasBranchShortening,
        branchShortenKm: branchShortenKm,
        branchExemptions: branchExemptions,
        success: true
      }, stations, cachedLines || [], options);
    }

    const isArticle70Applied = fareRules ? !!fareRules.actualRouteArticle70Applied : false;
    const article70ShortenKm = fareRules ? (fareRules.actualRouteArticle70ShortenKm || 0) : 0;
    const effectiveTotalKm = (fareRules && fareRules.totalKm !== undefined)
      ? fareRules.totalKm
      : preArt70TotalKm;

    // 実物マルス経由印字フォーマッタの適用（唯一の経由文字列生成元）
    let finalMarsString = '';
    let finalMarsNamesList = [];
    let ticketVia = null;
    try {
      ticketVia = buildMarsTicketViaString(lineRuns, fareRules, deptName, destName, stations, fullSegments, {
        ...options,
        exemptedConvSegSet,
        branchExemptions,
        deptId,
        destId,
        graph,
        lines: cachedLines || []
      });
      if (ticketVia && ticketVia.marsFormatString) {
        finalMarsString = ticketVia.marsFormatString;
        finalMarsNamesList = ticketVia.marsNamesList;
      }
    } catch (e) {
      console.warn('buildMarsTicketViaString failed, falling back:', e);
      finalMarsNamesList = lineRuns.map(r => r.marsName || r.lineName).filter(Boolean);
      finalMarsString = finalMarsNamesList.join('・');
    }

    // E-03 / E-07: マルス経由線数（16経路制限）・接続駅符号数（85mm/120mm）・印字バイト数を同期
    if (fareRules && ticketVia) {
      const count = ticketVia.marsRouteCount || (Array.isArray(finalMarsNamesList) && finalMarsNamesList.length > 0 ? finalMarsNamesList.length : 1);
      fareRules.marsRouteCount = count;
      fareRules.isMarsIssuable = ticketVia.isMarsIssuable !== undefined ? ticketVia.isMarsIssuable : (count <= 16);
      fareRules.marsIssuableStatus = fareRules.isMarsIssuable
        ? `マルス発券可能（経由線数: ${count} / 16経路以内）`
        : `マルス発券不可・出札補充券対応（経由線数: ${count} / 16経路超過）`;
      fareRules.marsConnectionCodeCount = ticketVia.marsConnectionCodeCount !== undefined ? ticketVia.marsConnectionCodeCount : 0;
      fareRules.marsTicketSize = ticketVia.marsTicketSize || (!fareRules.isMarsIssuable ? 'supplementary' : (fareRules.marsConnectionCodeCount >= 11 ? '120mm' : '85mm'));
      fareRules.marsViaBytes = ticketVia.marsViaBytes !== undefined ? ticketVia.marsViaBytes : 0;
      fareRules.marsPrintedBytes = ticketVia.marsPrintedBytes !== undefined ? ticketVia.marsPrintedBytes : fareRules.marsViaBytes;
      fareRules.marsPrintOverflow = !!ticketVia.marsPrintOverflow;
      fareRules.marsPrintedString = ticketVia.marsPrintedString || finalMarsString;
      fareRules.marsPrintedTokens = Array.isArray(ticketVia.marsPrintedTokens) ? ticketVia.marsPrintedTokens : [];
      fareRules.marsOverflowTokens = Array.isArray(ticketVia.marsOverflowTokens) ? ticketVia.marsOverflowTokens : [];
      fareRules.marsUsedShortNames = !!ticketVia.marsUsedShortNames;
      fareRules.marsNamesList = finalMarsNamesList;
    } else if (fareRules && Array.isArray(finalMarsNamesList) && finalMarsNamesList.length > 0) {
      const postOmissionCount = finalMarsNamesList.length;
      fareRules.marsRouteCount = postOmissionCount;
      fareRules.isMarsIssuable = (postOmissionCount <= 16);
      fareRules.marsIssuableStatus = fareRules.isMarsIssuable
        ? `マルス発券可能（経由線数: ${postOmissionCount} / 16経路以内）`
        : `マルス発券不可・出札補充券対応（経由線数: ${postOmissionCount} / 16経路超過）`;
      fareRules.marsNamesList = finalMarsNamesList;
    }

    // 適用特例バッジ (parallelRuleBadges) の生成
    const parallelRuleBadges = [];
    if (!hasDuplicate) {
      // 1. 完全別線区間 (東京〜熱海)
      const hasTokaidoShinkansenSep = fullSegments.some(s => getSeparateShinkansenTrackType(s) === 'tokaido-shinkansen');
      const hasTokaidoConvSep = fullSegments.some(s => {
        if (s.lineId !== 'tokaido') return false;
        const n1 = stations[s.from]?.name || s.from;
        const n2 = stations[s.to]?.name || s.to;
        return TOKAIDO_CONV_SEPARATE_NAMES.has(n1) || TOKAIDO_CONV_SEPARATE_NAMES.has(n2);
      });
      if (hasTokaidoShinkansenSep && hasTokaidoConvSep) {
        parallelRuleBadges.push({
          type: 'full-separate',
          label: '完全別線適用（東京〜熱海）',
          detail: '運賃水準差により新幹線と在来線が完全別線扱い（選択乗車不可）'
        });
      }

      // 2. 新在別線適用 (旅規第16条の2 第2項 15区間) & 3. 選択乗車可能区間 (旅規第157条第1項・第16条の2第1項) & う回乗車 (旅規第158条)
      const allStationNames = new Set(allStationIds.map(id => stations[id]?.name || id));
      const hasNormStationName = (name) => {
        const n1 = String(name || '');
        const n2 = n1.replace(/ヶ/g, 'ケ');
        const n3 = n1.replace(/ケ/g, 'ヶ');
        return allStationNames.has(n1) || allStationNames.has(n2) || allStationNames.has(n3);
      };
      const frdForBadges = getFareRulesDataLocal();
      const rule70NamesSet = (frdForBadges && frdForBadges.RULE_70_STATION_NAMES)
        ? frdForBadges.RULE_70_STATION_NAMES
        : new Set();
      const isBothInRule70Zone = !!(rule70NamesSet.has(deptName) && rule70NamesSet.has(destName));

      const optionalRidingNames = [];
      const nonPara2OptionalNames = [];
      const convOptionalRidingNames = [];
      const detourRidingNames = [];

      SAME_LINE_PARALLEL_CORRIDORS.forEach(c => {
        const hasShinkansen = (corridorShinkansenMap.get(c.id) || 0) > 0;
        const hasConventional = (corridorConventionalMap.get(c.id) || 0) > 0;
        const corridorName = `${c.endpoints[0]}〜${c.endpoints[1]}`;

        if (c.isParagraph2 && hasShinkansen && hasConventional) {
          // 両方通過し、途中駅発着または他線接続で成立した場合
          const p2Eval = evaluateParagraph2Conditions(c, deptName, destName, fullSegments, stations);
          if (p2Eval.isSeparate) {
            parallelRuleBadges.push({
              type: 'shin-zai-bessen',
              label: `新在別線適用（${corridorName}）`,
              detail: '旅規第16条の2第2項により途中駅発着・他線接続のため新幹線と在来線を別線として扱い一筆書き成立'
            });
          }
        } else if ((hasShinkansen || hasConventional) && !(hasShinkansen && hasConventional)) {
          // 片側のみ通過（選択乗車可能区間: 当該区間の両端駅を両方通過している場合のみ対象）
          if (hasNormStationName(c.endpoints[0]) && hasNormStationName(c.endpoints[1])) {
            if (c.id === 'same-line::tohoku::tokyo-ueno' && isBothInRule70Zone) {
              // 旅規第160条第2項: 第70条太線区間内相互発着時は東北新幹線(東京〜上野)う回不可
              if (hasConventional) {
                parallelRuleBadges.push({
                  type: 'art160-2-no-shinkansen-detour',
                  label: '東北新幹線う回不可（東京〜上野）',
                  detail: '旅規第160条第2項により第70条太線区間内相互発着では東北新幹線（東京〜上野）へのう回乗車不可'
                });
              }
            } else if (c.isParagraph2) {
              optionalRidingNames.push(corridorName);
            } else if (
              c.id === 'same-line::sanyo::shinshimonoseki-kokura' ||
              c.id === 'same-line::sanyo::kokura-hakata' ||
              c.id.startsWith('same-line::yamagata::') ||
              c.id.startsWith('same-line::akita::')
            ) {
              // 第16条の3（新下関〜博多：他社別線・選択乗車対象外）およびミニ新幹線（同一線路・選択乗車対象外）は「選択乗車可」バッジを付与しない
            } else {
              nonPara2OptionalNames.push(corridorName);
            }
          }
        }
      });

      // 旅規第158条 第69条特定区間の別経路う回乗車 & 第157条第1項 在来線選択乗車区間 (rules-riding-exemptions.js 参照)
      const ARTICLE_158_DETOUR_CORRIDORS = (frdForBadges && frdForBadges.ARTICLE_158_DETOUR_CORRIDORS) || [];
      ARTICLE_158_DETOUR_CORRIDORS.forEach(corr => {
        if (hasNormStationName(corr.endpoints[0]) && hasNormStationName(corr.endpoints[1])) {
          if (fullSegments.some(seg => corr.lines.has(seg.lineId))) {
            if (!detourRidingNames.includes(corr.label)) {
              detourRidingNames.push(corr.label);
            }
          }
        }
      });

      const CONVENTIONAL_OPTIONAL_RIDING_CORRIDORS = (frdForBadges && frdForBadges.CONVENTIONAL_OPTIONAL_RIDING_CORRIDORS) || [];
      CONVENTIONAL_OPTIONAL_RIDING_CORRIDORS.forEach(corr => {
        if (hasNormStationName(corr.endpoints[0]) && hasNormStationName(corr.endpoints[1])) {
          if (fullSegments.some(seg => corr.lines.has(seg.lineId))) {
            if (!convOptionalRidingNames.includes(corr.label)) {
              convOptionalRidingNames.push(corr.label);
            }
          }
        }
      });

      // 旅規第157条第1項第23号: 名古屋〜岐阜・岐阜羽島（ただし {金山, 尾頭橋, 名古屋} ⇔ {岐阜, 岐阜羽島} 相互発着時は除外）
      const nagoyaSide = new Set(['金山', '尾頭橋', '名古屋']);
      const gifuSide = new Set(['岐阜', '岐阜羽島']);
      const isMutualNagoyaGifuExcluded =
        (nagoyaSide.has(deptName) && gifuSide.has(destName)) ||
        (gifuSide.has(deptName) && nagoyaSide.has(destName));
      if (!isMutualNagoyaGifuExcluded) {
        const passedTokaidoGifu = hasNormStationName('名古屋') && hasNormStationName('岐阜') &&
          fullSegments.some(seg => seg.lineId === 'tokai-tokaido');
        const passedShinkGifuHashima = hasNormStationName('名古屋') && hasNormStationName('岐阜羽島') &&
          fullSegments.some(seg => seg.lineId === 'shinkansen-tokaido');
        if (passedTokaidoGifu || passedShinkGifuHashima) {
          convOptionalRidingNames.push('名古屋〜岐阜・岐阜羽島');
        }
      }

      if (convOptionalRidingNames.length > 0) {
        const displayConvNames = convOptionalRidingNames.length > 3
          ? `${convOptionalRidingNames.slice(0, 3).join('・')} 等`
          : convOptionalRidingNames.join('・');
        parallelRuleBadges.push({
          type: 'optional-riding',
          label: `選択乗車可（${displayConvNames}）`,
          detail: '旅規第157条第1項により並行する新幹線・在来線または指定選択乗車経路のいずれかを選択乗車可能'
        });
      }

      if (optionalRidingNames.length > 0) {
        const displayNames = optionalRidingNames.length > 3
          ? `${optionalRidingNames.slice(0, 3).join('・')} 等`
          : optionalRidingNames.join('・');
        parallelRuleBadges.push({
          type: 'optional-riding',
          label: `選択乗車可（${displayNames}）`,
          detail: '旅規第157条第1項により並行する新幹線・在来線または指定選択乗車経路のいずれかを選択乗車可能'
        });
      }

      if (nonPara2OptionalNames.length > 0) {
        const displaySameLineNames = nonPara2OptionalNames.length > 3
          ? `${nonPara2OptionalNames.slice(0, 3).join('・')} 等`
          : nonPara2OptionalNames.join('・');
        parallelRuleBadges.push({
          type: 'optional-riding',
          label: `選択乗車可（${displaySameLineNames}）`,
          detail: '旅規第16条の2第1項により新幹線・在来線を同一線路として利用可能'
        });
      }

      if (detourRidingNames.length > 0) {
        const displayDetourNames = detourRidingNames.length > 3
          ? `${detourRidingNames.slice(0, 3).join('・')} 等`
          : detourRidingNames.join('・');
        parallelRuleBadges.push({
          type: 'detour-riding',
          label: `う回乗車可（${displayDetourNames}）`,
          detail: '旅規第158条により第69条特定区間の別経路（かっこ内に○印のない側）をう回乗車可能'
        });
      }
    }

    return {
      success: true,
      deptId: deptId,
      destId: destId,
      deptName: deptName,
      destName: destName,
      viaIds: viaIds,
      marsString: finalMarsString,
      totalKm: effectiveTotalKm,
      directShortestKm: directShortestKm,
      actualKm: Math.round(totalDist * 10) / 10,
      hasEstimatedDistance: hasEstimatedDistance,
      unregisteredLines: unregisteredLines,
      isOneWayTrip: !hasDuplicate,
      isLoopRoute: isLoopRoute,
      article70Applied: isArticle70Applied,
      article70ShortenKm: article70ShortenKm,
      hasBranchShortening: hasBranchShortening,
      branchShortenKm: branchShortenKm,
      branchExemptions: branchExemptions,
      fareRules: fareRules,
      parallelRuleBadges: parallelRuleBadges,
      sections: sections,
      fullSegments: fullSegments,
      geometryLatlngs: skipGeometry ? [] : cleanPolylineSpikes(geometryLatlngs),
      normalPolylines: normalPolylines,
      shinkansenPolylines: shinkansenPolylines,
      duplicatePolylines: duplicatePolylines,
      passedLineIds: passedLineIds,

      // 従来互換フィールド
      isOneWay: !hasDuplicate,
      stops: stops,
      marsFormat: finalMarsString,
      marsNamesList: finalMarsNamesList,
      totalDist: effectiveTotalKm,
      lineRuns: lineRuns,
      allStationIds: allStationIds,
      duplicateStationIds: duplicateStationIds,
      shinkansenSegments: shinkansenSegs.map(s => ({ ...s })),
      useShinkansen: !!options.useShinkansen
    };
  }

  /**
   * 経由地列 [deptId, ...viaIds, destId] を連続するレグごとに独立探索し、
   * 他レグとの重複を気にせず最短経路を1本の経路オブジェクトに連結する
   */
  function buildLegwiseShortestRoute(deptId, viaIds = [], destId, options = {}) {
    const cleanVias = Array.isArray(viaIds) ? viaIds.filter(Boolean) : [];
    const shSegs = Array.isArray(options.shinkansenSegments) ? options.shinkansenSegments : [];
    const res = searchMarsRoute(deptId, cleanVias, destId, {
      ...options,
      searchMode: 'shortest',
      mode: 'shortest',
      shinkansenSegments: shSegs,
      forceShinkansenOnlyInSegments: (options.forceShinkansenOnlyInSegments !== undefined)
        ? !!options.forceShinkansenOnlyInSegments
        : (shSegs.length > 0)
    });
    if (res && res.success) {
      res.isLegwiseShortestRoute = true;
    }
    return res;
  }

  /**
   * 単一始点ダイクストラ法による全駅到達距離・概算片道運賃の一括計算
   * @param {Map} graph - buildGraph / getGraph で構築した隣接リストグラフ
   * @param {string} originId - 基準駅ID
   * @param {Object} options - { useShinkansen: boolean, stations, fareEngine, fareRulesData }
   * @returns {{ originId: string, useShinkansen: boolean, stations: Map, reachableCount: number, elapsedMs: number }}
   */
  function computeStationReachability(graph, originId, options = {}) {
    const t0 = Date.now();
    const targetGraph = graph || getGraph();
    const stations = options.stations || cachedStations || (typeof window !== 'undefined' ? (window.JR_STATIONS || window.STATIONS) : null) || {};
    const useShinkansen = !!(options.useShinkansen !== undefined ? options.useShinkansen : options.allowShinkansen);

    let fareRulesData = options.fareRulesData || frdTop;
    if ((!fareRulesData || typeof fareRulesData.getLineCompany !== 'function') && typeof window !== 'undefined' && window.JR_FARE_RULES_DATA) {
      fareRulesData = window.JR_FARE_RULES_DATA;
    }

    let fareEngine = options.fareEngine || (typeof window !== 'undefined' ? window.JR_FARE_ENGINE : null);
    if (!fareEngine && typeof require !== 'undefined') {
      try {
        fareEngine = require('./fare-engine.js');
      } catch (e) {}
    }

    const resultStations = new Map();
    if (!originId || !targetGraph || !targetGraph.has(originId)) {
      if (originId && stations[originId]) {
        resultStations.set(originId, {
          km: 0,
          fare: 0,
          trunkKm: 0,
          localKm: 0,
          companyKms: { east: 0, central: 0, west: 0, hokkaido: 0, shikoku: 0, kyushu: 0 }
        });
      }
      return {
        originId: originId || '',
        useShinkansen,
        stations: resultStations,
        reachableCount: resultStations.size,
        elapsedMs: Date.now() - t0
      };
    }

    const getCompFn = (fareRulesData && typeof fareRulesData.getLineCompany === 'function')
      ? fareRulesData.getLineCompany
      : ((lineId, lineName, fromId, toId, sts) => getLineCompanyLocal(lineId, lineName, fromId, toId, sts));
    const isLocalFn = (fareRulesData && typeof fareRulesData.isLocalLineSegment === 'function')
      ? fareRulesData.isLocalLineSegment
      : (() => false);
    const calcBaseFareFn = (fareEngine && typeof fareEngine.calculateBaseFare === 'function')
      ? fareEngine.calculateBaseFare
      : null;

    const COMP_INDEX = { east: 0, central: 1, west: 2, hokkaido: 3, shikoku: 4, kyushu: 5 };
    const COMP_KEYS = ['east', 'central', 'west', 'hokkaido', 'shikoku', 'kyushu'];

    const distTenthsMap = new Map();
    const parentEdgeMap = new Map();
    const settledSet = new Set();
    const settledOrder = [];
    const pq = new MinHeap();

    distTenthsMap.set(originId, 0);
    pq.push({ id: originId, d: 0 });

    while (pq.size() > 0) {
      const curr = pq.pop();
      if (settledSet.has(curr.id)) continue;
      settledSet.add(curr.id);
      settledOrder.push(curr.id);

      const neighbors = targetGraph.get(curr.id) || [];
      for (let i = 0; i < neighbors.length; i++) {
        const edge = neighbors[i];
        if (!useShinkansen && edge.isShinkansen) continue;
        if (settledSet.has(edge.to)) continue;

        const stepTenths = Math.round((edge.dist || 0) * 10);
        const nd = curr.d + stepTenths;
        const prevD = distTenthsMap.get(edge.to);

        if (prevD === undefined || nd < prevD) {
          distTenthsMap.set(edge.to, nd);
          parentEdgeMap.set(edge.to, { from: curr.id, edge, stepTenths });
          pq.push({ id: edge.to, d: nd });
        } else if (nd === prevD) {
          const existing = parentEdgeMap.get(edge.to);
          if (existing && existing.edge && existing.edge.isShinkansen && !edge.isShinkansen) {
            parentEdgeMap.set(edge.to, { from: curr.id, edge, stepTenths });
          }
        }
      }
    }

    // 確定順（最短経路木）で会社別・幹地別キロを O(V) 伝播し、概算運賃を算出
    const accMap = new Map();
    accMap.set(originId, {
      kmTenths: 0,
      trunkTenths: 0,
      localTenths: 0,
      cTrunk: [0, 0, 0, 0, 0, 0],
      cLocal: [0, 0, 0, 0, 0, 0]
    });

    resultStations.set(originId, {
      km: 0,
      fare: 0,
      trunkKm: 0,
      localKm: 0,
      companyKms: { east: 0, central: 0, west: 0, hokkaido: 0, shikoku: 0, kyushu: 0 }
    });

    for (let i = 1; i < settledOrder.length; i++) {
      const stId = settledOrder[i];
      const pInfo = parentEdgeMap.get(stId);
      if (!pInfo) continue;
      const pAcc = accMap.get(pInfo.from);
      if (!pAcc) continue;

      const edge = pInfo.edge;
      const stepT = pInfo.stepTenths;
      const comp = getCompFn(edge.lineId, edge.lineName, pInfo.from, stId, stations);
      const compIdx = COMP_INDEX[comp] !== undefined ? COMP_INDEX[comp] : 0;
      const isLocal = !!isLocalFn(edge.lineId, pInfo.from, stId, stations);

      const cTrunk = pAcc.cTrunk.slice();
      const cLocal = pAcc.cLocal.slice();
      if (isLocal) {
        cLocal[compIdx] += stepT;
      } else {
        cTrunk[compIdx] += stepT;
      }

      const kmTenths = pAcc.kmTenths + stepT;
      const trunkTenths = pAcc.trunkTenths + (isLocal ? 0 : stepT);
      const localTenths = pAcc.localTenths + (isLocal ? stepT : 0);

      accMap.set(stId, { kmTenths, trunkTenths, localTenths, cTrunk, cLocal });

      const km = kmTenths / 10;
      const trunkKm = trunkTenths / 10;
      const localKm = localTenths / 10;

      const companyKms = {
        east: (cTrunk[0] + cLocal[0]) / 10,
        central: (cTrunk[1] + cLocal[1]) / 10,
        west: (cTrunk[2] + cLocal[2]) / 10,
        hokkaido: (cTrunk[3] + cLocal[3]) / 10,
        shikoku: (cTrunk[4] + cLocal[4]) / 10,
        kyushu: (cTrunk[5] + cLocal[5]) / 10
      };

      let fare = 0;
      if (kmTenths > 0 && calcBaseFareFn) {
        let primaryCompany = 'east';
        let maxTenths = -1;
        let activeCount = 0;
        for (let c = 0; c < 6; c++) {
          const totalC = cTrunk[c] + cLocal[c];
          if (totalC > 0) activeCount++;
          if (totalC > maxTenths) {
            maxTenths = totalC;
            primaryCompany = COMP_KEYS[c];
          }
        }
        const isInterCompany = activeCount > 1;
        const salesKmRounded = Math.ceil(kmTenths / 10);
        const isShikokuOrKyushuSingle = (!isInterCompany && (primaryCompany === 'shikoku' || primaryCompany === 'kyushu'));
        const isMixedUnder10km = (trunkTenths > 0 && localTenths > 0 && kmTenths <= 100 && !isShikokuOrKyushuSingle);
        const isMixedGisei = (trunkTenths > 0 && localTenths > 0 && isShikokuOrKyushuSingle);
        const convertedLocalKm = Math.round((localTenths * 11) / 10) / 10;

        let fareKm;
        if (trunkTenths > 0 && localTenths > 0) {
          fareKm = isMixedUnder10km
            ? km
            : Math.ceil((trunkTenths + Math.round(convertedLocalKm * 10)) / 10);
        } else if (trunkTenths === 0 && localTenths > 0) {
          fareKm = (!isShikokuOrKyushuSingle) ? localKm : Math.ceil(convertedLocalKm);
        } else {
          fareKm = trunkKm;
        }

        fare = calcBaseFareFn(fareKm, {
          company: primaryCompany,
          isInterCompany,
          eastKm: companyKms.east,
          centralKm: companyKms.central,
          hokkaidoKm: companyKms.hokkaido,
          shikokuKm: companyKms.shikoku,
          kyushuKm: companyKms.kyushu,
          eastTrunkKm: cTrunk[0] / 10,
          eastLocalKm: cLocal[0] / 10,
          hokkaidoTrunkKm: cTrunk[3] / 10,
          hokkaidoLocalKm: cLocal[3] / 10,
          shikokuTrunkKm: cTrunk[4] / 10,
          shikokuLocalKm: cLocal[4] / 10,
          kyushuTrunkKm: cTrunk[5] / 10,
          kyushuLocalKm: cLocal[5] / 10,
          isLocalOnly: (trunkTenths === 0 && localTenths > 0),
          isMixedUnder10km,
          isMixedGisei,
          salesKmRounded,
          isDenshaTokuteiOnly: false
        });
      }

      resultStations.set(stId, {
        km,
        fare,
        trunkKm,
        localKm,
        companyKms
      });
    }

    return {
      originId,
      useShinkansen,
      stations: resultStations,
      reachableCount: resultStations.size,
      elapsedMs: Date.now() - t0
    };
  }

  // グローバルエクスポート
  const RouteEngine = {
    MARS_LINE_NAMES,
    MARS_DUPLICATE_STATION_MAP,
    MARS_STATION_DISPLAY_MAP,
    getMarsLineName,
    getMarsStationName,
    buildGraph,
    getGraph,
    getCachedGraph: getGraph,
    findLeg,
    getSegmentCoords,
    getLineTrackGraph,
    findTrackShortestPath,
    offsetLineMeters,
    buildMarsTicketViaString,
    searchMarsRoute,
    buildLegwiseShortestRoute,
    computeStationReachability,
    getSameLineParallelCorridors
  };

  if (typeof window !== 'undefined') {
    window.JR_ROUTE_ENGINE = RouteEngine;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = RouteEngine;
  }
})();
