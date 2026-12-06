/**
 * JR Fare & Passenger Rules Engine (JR旅客営業規則・運賃計算・途中下車・有効期間判定)
 * 2026年3月14日 JR東日本運賃改定（通算加算方式・東海道新幹線別線化・鉄道駅バリアフリー料金廃止）完全準拠
 * 普通乗車券（片道マルス券）特化版
 */
(function() {
  // 外部マスタデータ（fare-rules-data.js）の安全な取得
  let FareRulesData = null;
  if (typeof window !== 'undefined' && window.JR_FARE_RULES_DATA) {
    FareRulesData = window.JR_FARE_RULES_DATA;
  } else if (typeof require !== 'undefined') {
    try {
      FareRulesData = require('./data/fare-rules-data.js');
    } catch (e) {}
  }

  // 1. JR東日本 幹線普通旅客運賃表 (2026年3月14日改定 公式A表完全準拠)
  const JREAST_BASE_FARE_TABLE = [
    { maxKm: 3, ticket: 160 },
    { maxKm: 6, ticket: 200 },
    { maxKm: 10, ticket: 210 },
    { maxKm: 15, ticket: 260 },
    { maxKm: 20, ticket: 350 },
    { maxKm: 25, ticket: 440 },
    { maxKm: 30, ticket: 530 },
    { maxKm: 35, ticket: 620 },
    { maxKm: 40, ticket: 720 },
    { maxKm: 45, ticket: 810 },
    { maxKm: 50, ticket: 910 },
    { maxKm: 60, ticket: 1040 },
    { maxKm: 70, ticket: 1230 },
    { maxKm: 80, ticket: 1410 },
    { maxKm: 90, ticket: 1600 },
    { maxKm: 100, ticket: 1790 },
    { maxKm: 120, ticket: 2090 },
    { maxKm: 140, ticket: 2420 },
    { maxKm: 160, ticket: 2750 },
    { maxKm: 180, ticket: 3190 },
    { maxKm: 200, ticket: 3520 },
    { maxKm: 220, ticket: 3850 },
    { maxKm: 240, ticket: 4180 },
    { maxKm: 260, ticket: 4620 },
    { maxKm: 280, ticket: 5060 },
    { maxKm: 300, ticket: 5390 },
    { maxKm: 320, ticket: 5720 },
    { maxKm: 340, ticket: 5940 },
    { maxKm: 360, ticket: 6270 },
    { maxKm: 380, ticket: 6600 },
    { maxKm: 400, ticket: 6930 },
    { maxKm: 420, ticket: 7260 },
    { maxKm: 440, ticket: 7480 },
    { maxKm: 460, ticket: 7810 },
    { maxKm: 480, ticket: 8030 },
    { maxKm: 500, ticket: 8360 },
    { maxKm: 520, ticket: 8690 },
    { maxKm: 540, ticket: 9020 },
    { maxKm: 560, ticket: 9350 },
    { maxKm: 580, ticket: 9570 },
    { maxKm: 600, ticket: 9900 },
    { maxKm: 640, ticket: 10230 },
    { maxKm: 680, ticket: 10450 },
    { maxKm: 720, ticket: 10780 },
    { maxKm: 760, ticket: 11110 },
    { maxKm: 800, ticket: 11440 },
    { maxKm: 840, ticket: 11770 },
    { maxKm: 880, ticket: 11990 },
    { maxKm: 920, ticket: 12320 },
    { maxKm: 960, ticket: 12650 },
    { maxKm: 1000, ticket: 12980 }
  ];

  // 2. JR他社・本州3社基準幹線普通旅客運賃表 (JR東海・JR西日本等および跨線通算時の基準額・公式準拠)
  const JR_CENTRAL_WEST_FARE_TABLE = [
    { maxKm: 3, ticket: 150 }, { maxKm: 6, ticket: 190 }, { maxKm: 10, ticket: 200 },
    { maxKm: 15, ticket: 240 }, { maxKm: 20, ticket: 330 }, { maxKm: 25, ticket: 420 },
    { maxKm: 30, ticket: 510 }, { maxKm: 35, ticket: 590 }, { maxKm: 40, ticket: 680 },
    { maxKm: 45, ticket: 770 }, { maxKm: 50, ticket: 860 }, { maxKm: 60, ticket: 990 },
    { maxKm: 70, ticket: 1170 }, { maxKm: 80, ticket: 1340 }, { maxKm: 90, ticket: 1520 },
    { maxKm: 100, ticket: 1690 }, { maxKm: 120, ticket: 1980 }, { maxKm: 140, ticket: 2310 },
    { maxKm: 160, ticket: 2640 }, { maxKm: 180, ticket: 3080 }, { maxKm: 200, ticket: 3410 },
    { maxKm: 220, ticket: 3740 }, { maxKm: 240, ticket: 4070 }, { maxKm: 260, ticket: 4510 },
    { maxKm: 280, ticket: 4840 }, { maxKm: 300, ticket: 5170 }, { maxKm: 320, ticket: 5500 },
    { maxKm: 340, ticket: 5720 }, { maxKm: 360, ticket: 6050 }, { maxKm: 380, ticket: 6380 },
    { maxKm: 400, ticket: 6600 }, { maxKm: 420, ticket: 6930 }, { maxKm: 440, ticket: 7150 },
    { maxKm: 460, ticket: 7480 }, { maxKm: 480, ticket: 7700 }, { maxKm: 500, ticket: 8030 },
    { maxKm: 520, ticket: 8360 }, { maxKm: 540, ticket: 8580 }, { maxKm: 560, ticket: 8910 },
    { maxKm: 580, ticket: 9130 }, { maxKm: 600, ticket: 9460 }, { maxKm: 640, ticket: 9790 },
    { maxKm: 680, ticket: 10010 }, { maxKm: 720, ticket: 10340 }, { maxKm: 760, ticket: 10670 },
    { maxKm: 800, ticket: 11000 }, { maxKm: 840, ticket: 11330 }, { maxKm: 880, ticket: 11550 },
    { maxKm: 920, ticket: 11880 }, { maxKm: 960, ticket: 12210 }, { maxKm: 1000, ticket: 12540 }
  ];

  // 3. JR東日本区間営業キロに対する加算額表 (2026年3月14日改定・公式E表完全準拠)
  const JREAST_ADDON_TABLE = [
    { maxKm: 10, addOn: 10 },
    { maxKm: 30, addOn: 20 },
    { maxKm: 35, addOn: 30 },
    { maxKm: 45, addOn: 40 },
    { maxKm: 60, addOn: 50 },
    { maxKm: 70, addOn: 60 },
    { maxKm: 80, addOn: 70 },
    { maxKm: 90, addOn: 80 },
    { maxKm: 100, addOn: 100 },
    { maxKm: 260, addOn: 110 },
    { maxKm: 380, addOn: 220 },
    { maxKm: 520, addOn: 330 }
  ];

  function calculateEastAddOn(eastKm) {
    if (eastKm <= 0) return 0;
    const rounded = Math.ceil(eastKm);
    for (const row of JREAST_ADDON_TABLE) {
      if (rounded <= row.maxKm) return row.addOn;
    }
    return 440;
  }

  // 汎用運賃表ルックアップ
  function lookupFareTable(table, km) {
    if (!table || table.length === 0 || km <= 0) return 0;
    const rounded = Math.ceil(km);
    for (const row of table) {
      if (rounded <= row.maxKm) return row.ticket;
    }
    return table[table.length - 1].ticket;
  }

  // 三島会社加算額ルックアップ
  function calculateMishimaAddOn(table, km) {
    if (!table || table.length === 0 || km <= 0) return 0;
    const rounded = Math.ceil(km);
    for (const row of table) {
      if (rounded <= row.maxKm) return row.addOn;
    }
    return table[table.length - 1].addOn;
  }

  // JR西日本在来線・新幹線路線一覧
  const JR_WEST_LINES = new Set([
    'shinkansen-sanyo', 'hakataminami-line',
    'osaka-loop', 'tokaido-west', 'jr-tozai', 'osaka-higashi', 'katamachi-line',
    'fukuchiyama-line', 'hanwa-line', 'kanku-line', 'kansai-west', 'nara-line',
    'kosei-line', 'kusatsu-line', 'sakurajima-line', 'wakayama-line', 'sakurai-line',
    'kisei-west', 'hokuriku-main', 'kakogawa-line', 'bantan-line', 'kishin-line',
    'ako-line', 'etsumihoku-line', 'obama-line', 'maizuru-line', 'nanao-line',
    'johana-line', 'himi-line', 'takayama-west',
    'sanyo-main', 'sanyo-wadamisaki', 'sanin-main', 'sanin-senzaki', 'hakubi-line',
    'kure-line', 'kabe-line', 'geibi-line', 'fukuen-line', 'tsuyama-line',
    'kibi-line', 'uno-line', 'seto-ohashi-west', 'imbi-line', 'sakai-line',
    'kisuki-line', 'yamaguchi-line', 'ube-line', 'onoda-line', 'mine-line', 'gantoku-line'
  ]);

  // 北陸新幹線のJR西日本管轄駅（上越妙高以西）
  const HOKURIKU_WEST_STATIONS = new Set([
    '敦賀', '越前たけふ', '福井', '芦原温泉', '加賀温泉', '小松', '金沢', '新高岡', '富山', '黒部宇奈月温泉', '糸魚川'
  ]);

  // 大糸線のJR西日本管轄駅（南小谷以北）
  const OITO_WEST_STATIONS = new Set([
    '糸魚川', '姫川', '頸城大野', '根知', '小滝', '平岩', '北小谷', '中土'
  ]);

  /**
   * 路線の所属会社を判定 (エッジ単位・境界駅対応)
   */
  function getLineCompany(lineId, lineName, fromStation, toStation, stations = {}) {
    if (!lineId) return 'east';

    const getName = (st) => {
      if (!st) return '';
      if (stations[st] && stations[st].name) return stations[st].name;
      return st;
    };
    const fName = getName(fromStation);
    const tName = getName(toStation);

    // 1. 北陸新幹線 (境界: 上越妙高)
    if (lineId === 'shinkansen-hokuriku') {
      if (fName && tName) {
        if (HOKURIKU_WEST_STATIONS.has(fName) || HOKURIKU_WEST_STATIONS.has(tName)) {
          return 'west';
        }
        return 'east';
      }
      return 'east';
    }

    // 2. 大糸線 (境界: 南小谷)
    if (lineId === 'oito-line') {
      if (fName && tName) {
        if (OITO_WEST_STATIONS.has(fName) || OITO_WEST_STATIONS.has(tName)) {
          return 'west';
        }
        return 'east';
      }
      return 'east';
    }

    // 3. 北海道
    if (lineId.startsWith('hokkaido-') || lineId === 'shinkansen-hokkaido') return 'hokkaido';

    // 4. 東海
    if (lineId === 'shinkansen-tokaido' || lineId.startsWith('tokai-')) return 'central';

    // 5. 四国
    if (lineId.startsWith('shikoku-')) return 'shikoku';

    // 6. 九州 (博多南線を除く)
    if (lineId !== 'hakataminami-line' && (lineId.startsWith('kyushu-') || lineId === 'shinkansen-kyushu' || lineId === 'shinkansen-nishi-kyushu')) {
      return 'kyushu';
    }

    // 7. 西日本
    if (JR_WEST_LINES.has(lineId) || lineId.startsWith('west-')) return 'west';

    // 8. 東日本 (上記以外すべて)
    return 'east';
  }

  /**
   * 本州3社基準額の賃率計算 (1001km以上対応・旅規第77条端数処理準拠)
   */
  function calculateCentralWestBaseFare(roundedKm) {
    for (const row of JR_CENTRAL_WEST_FARE_TABLE) {
      if (roundedKm <= row.maxKm) {
        return row.ticket;
      }
    }
    const step = Math.ceil((roundedKm - 600) / 40);
    const midKm = 600 + (step * 40 - 20);
    const calcBase = (300 * 16.20) + (300 * 12.85) + ((midKm - 600) * 7.05);
    return Math.round(Math.round(calcBase / 100) * 100 * 1.10);
  }

  /**
   * JR九州 幹線長距離運賃計算 (第77条の5・601km以上対応)
   */
  function calculateKyushuBaseFare(roundedKm) {
    if (FareRulesData && FareRulesData.KYUSHU_MAIN_FARE_TABLE) {
      for (const row of FareRulesData.KYUSHU_MAIN_FARE_TABLE) {
        if (roundedKm <= row.maxKm) return row.ticket;
      }
    }
    const step = Math.ceil((roundedKm - 600) / 40);
    const midKm = 600 + (step * 40 - 20);
    const calcBase = (300 * 19.75) + (300 * 12.85) + ((midKm - 600) * 7.05);
    return Math.round(Math.round(calcBase / 100) * 100 * 1.10);
  }

  /**
   * JR北海道 幹線長距離運賃計算 (第77条の2・1001km以上対応)
   */
  function calculateHokkaidoBaseFare(roundedKm) {
    if (FareRulesData && FareRulesData.HOKKAIDO_MAIN_FARE_TABLE) {
      for (const row of FareRulesData.HOKKAIDO_MAIN_FARE_TABLE) {
        if (roundedKm <= row.maxKm) return row.ticket;
      }
    }
    const step = Math.ceil((roundedKm - 600) / 40);
    const midKm = 600 + (step * 40 - 20);
    const calcBase = (200 * 21.16) + (100 * 16.36) + (300 * 12.83) + ((midKm - 600) * 7.05);
    return Math.round(Math.round(calcBase / 100) * 100 * 1.10);
  }

  /**
   * JR四国 幹線長距離運賃計算 (第77条の4・401km以上対応)
   */
  function calculateShikokuBaseFare(roundedKm) {
    if (FareRulesData && FareRulesData.SHIKOKU_MAIN_FARE_TABLE) {
      for (const row of FareRulesData.SHIKOKU_MAIN_FARE_TABLE) {
        if (roundedKm <= row.maxKm) return row.ticket;
      }
    }
    if (roundedKm <= 600) {
      const step = Math.ceil((roundedKm - 300) / 20);
      const midKm = 300 + (step * 20 - 10);
      const calcBase = (200 * 19.20) + (100 * 16.20) + ((midKm - 300) * 12.85);
      return Math.round(Math.round(calcBase / 100) * 100 * 1.10);
    }
    const step = Math.ceil((roundedKm - 600) / 40);
    const midKm = 600 + (step * 40 - 20);
    const calcBase = (200 * 19.20) + (100 * 16.20) + (300 * 12.85) + ((midKm - 600) * 7.05);
    return Math.round(Math.round(calcBase / 100) * 100 * 1.10);
  }

  // 大都市近郊区間の厳密な定義 (旅客営業規則 別表第2号)
  const SUBURBAN_DEFINITION = {
    tokyo: {
      name: '東京近郊区間',
      fullLines: new Set([
        'yamanote', 'negishi-line', 'akabane-line', 'tokaido', 'yokosuka-line', 'yokohama-line',
        'nambu', 'sagami', 'tsurumi-line', 'ito-line', 'keiyo', 'musashino', 'takasaki-line',
        'ome-line', 'shinetsu-takasaki', 'kawagoe-line', 'agatsuma-line',
        'karasuyama-line', 'kashima-line', 'togane-line', 'kururi-line', 'ryomo-line',
        'mito-line', 'nikko-line', 'hachiko-line', 'uchibo-line', 'sotobo-line', 'narita-line',
        'sobu-main', 'itsukaichi-line', 'chuo-main', 'chuo-tatsuno'
      ]),
      boundedLines: {
        'tohoku-main': { from: '東京', to: '黒磯' },
        'joban': { from: '日暮里', to: '浪江' },
        'joetsu-line': { from: '高崎', to: '水上' },
        'koumi-line': { from: '小淵沢', to: '野辺山' },
        'suigun-line': { from: '水戸', to: '常陸大子' },
        'oito-line': { from: '松本', to: '白馬' },
        'shinonoi-line': { from: '塩尻', to: '長野' }
      }
    },
    sendai: {
      name: '仙台近郊区間',
      fullLines: new Set([
        'senzan-line', 'senseki-line', 'ishinomaki-line', 'rikuuto-line', 'aterazawa-line'
      ]),
      boundedLines: {
        'tohoku-main': { from: '矢吹', to: '平泉' },
        'joban': { from: '小高', to: '岩沼' },
        'banetsu-west': { from: '郡山', to: '喜多方' },
        'banetsu-east': { from: '郡山', to: '船引' },
        'ou-main': { from: '福島', to: '新庄' }
      }
    },
    niigata: {
      name: '新潟近郊区間',
      fullLines: new Set([
        'echigo-line', 'yahiko-line', 'hakushin-line'
      ]),
      boundedLines: {
        'shinetsu-line': { from: '直江津', to: '新潟' },
        'uetsu-main': { from: '新津', to: '村上' },
        'joetsu-line': { from: '小千谷', to: '宮内' },
        'banetsu-west': { from: '五泉', to: '新津' }
      }
    },
    osaka: {
      name: '大阪近郊区間',
      fullLines: new Set([
        'osaka-loop', 'jr-tozai', 'sakurajima-line', 'kanku-line', 'katamachi-line',
        'osaka-higashi', 'nara-line', 'kusatsu-line', 'kosei-line', 'sakurai-line',
        'sanyo-wadamisaki'
      ]),
      boundedLines: {
        'tokaido-west': { from: '米原', to: '神戸' },
        'sanyo-main': { from: '神戸', to: '相生' },
        'ako-line': { from: '相生', to: '播州赤穂' },
        'hokuriku-main': { from: '米原', to: '近江塩津' },
        'sanin-main': { from: '京都', to: '園部' },
        'kansai-west': { from: '柘植', to: 'JR難波' },
        'hanwa-line': { from: '天王寺', to: '和歌山' },
        'wakayama-line': { from: '王寺', to: '和歌山' },
        'fukuchiyama-line': { from: '尼崎', to: '谷川' },
        'kakogawa-line': { from: '加古川', to: '谷川' }
      }
    },
    fukuoka: {
      name: '福岡近郊区間',
      fullLines: new Set([
        'kyushu-chikuho', 'kyushu-sasaguri', 'kyushu-kashii', 'kyushu-gotoji', 'hakataminami-line'
      ]),
      boundedLines: {
        'kyushu-kagoshima': { from: '門司港', to: '鳥栖' },
        'kyushu-nippo': { from: '小倉', to: '行橋' },
        'kyushu-hitahikosan': { from: '城野', to: '添田' }
      }
    }
  };

  let CACHED_SUBURBAN_STATION_SETS = null;

  function buildSuburbanStationSets(lines, stations) {
    if (CACHED_SUBURBAN_STATION_SETS) return CACHED_SUBURBAN_STATION_SETS;

    let targetLines = lines;
    if (!targetLines || targetLines.length === 0) {
      if (typeof window !== 'undefined' && window.JR_LINES) targetLines = window.JR_LINES;
      else if (typeof require !== 'undefined') {
        try { targetLines = require('./data/build-data.js').JR_LINES; } catch(e) {}
      }
    }

    let targetStations = stations;
    if (!targetStations || Object.keys(targetStations).length === 0) {
      if (typeof window !== 'undefined' && (window.STATIONS || window.JR_STATIONS)) targetStations = window.STATIONS || window.JR_STATIONS;
      else if (typeof require !== 'undefined') {
        try { targetStations = require('./data/build-data.js').JR_STATIONS; } catch(e) {}
      }
    }

    if (!targetLines || !targetStations) return null;

    const lineMap = {};
    targetLines.forEach(l => { lineMap[l.id] = l; });

    const resultSets = {};

    for (const [areaKey, def] of Object.entries(SUBURBAN_DEFINITION)) {
      const stationSet = new Set();

      def.fullLines.forEach(lineId => {
        const l = lineMap[lineId];
        if (l) {
          if (l.stations) l.stations.forEach(id => stationSet.add(id));
          if (l.branches && Array.isArray(l.branches)) {
            l.branches.forEach(b => {
              if (Array.isArray(b)) b.forEach(id => stationSet.add(id));
            });
          }
        }
      });

      for (const [lineId, range] of Object.entries(def.boundedLines)) {
        const l = lineMap[lineId];
        if (!l || !l.stations) continue;
        const idxFrom = l.stations.findIndex(id => targetStations[id] && targetStations[id].name === range.from);
        const idxTo = l.stations.findIndex(id => targetStations[id] && targetStations[id].name === range.to);
        if (idxFrom >= 0 && idxTo >= 0) {
          const start = Math.min(idxFrom, idxTo);
          const end = Math.max(idxFrom, idxTo);
          for (let i = start; i <= end; i++) {
            stationSet.add(l.stations[i]);
          }
        }

        if (l.branches && Array.isArray(l.branches)) {
          l.branches.forEach(b => {
            if (!Array.isArray(b)) return;
            const branchHasStation = (stationName) => b.some(id => targetStations[id] && targetStations[id].name === stationName);

            if (lineId === 'tohoku-main') {
              if (areaKey === 'tokyo' && (branchHasStation('武蔵浦和') || branchHasStation('尾久'))) {
                b.forEach(id => stationSet.add(id));
              } else if (areaKey === 'sendai' && branchHasStation('利府')) {
                b.forEach(id => stationSet.add(id));
              }
            } else if (lineId === 'suigun-line' && areaKey === 'tokyo' && branchHasStation('常陸太田')) {
              b.forEach(id => stationSet.add(id));
            } else if (lineId === 'hanwa-line' && areaKey === 'osaka' && branchHasStation('東羽衣')) {
              b.forEach(id => stationSet.add(id));
            }
          });
        }
      }

      resultSets[areaKey] = stationSet;
    }

    CACHED_SUBURBAN_STATION_SETS = resultSets;
    return resultSets;
  }

  // 大阪近郊区間に例外的に含まれる新幹線区間 (旅規第156条第2号ロ: 東海道新幹線 米原〜新大阪、山陽新幹線 西明石〜相生)
  const OSAKA_INCLUDED_TOKAIDO_SHINKANSEN = new Set(['米原', '京都', '新大阪']);
  const OSAKA_INCLUDED_SANYO_SHINKANSEN = new Set(['西明石', '姫路', '相生']);

  function isAllowedShinkansenInOsaka(seg, allStationIds, stations) {
    if (!seg || !seg.lineId) return false;
    let allowedSet = null;
    if (seg.lineId === 'shinkansen-tokaido') {
      allowedSet = OSAKA_INCLUDED_TOKAIDO_SHINKANSEN;
    } else if (seg.lineId === 'shinkansen-sanyo') {
      allowedSet = OSAKA_INCLUDED_SANYO_SHINKANSEN;
    } else {
      return false;
    }
    let stIds = [];
    if (Array.isArray(seg.stations) && seg.stations.length > 0) {
      stIds = seg.stations;
    } else if (seg.from && seg.to) {
      stIds = [seg.from, seg.to];
    } else {
      stIds = allStationIds || [];
    }
    if (stIds.length === 0) return false;
    return stIds.every(id => {
      const name = stations[id] ? stations[id].name : id;
      return allowedSet.has(name);
    });
  }

  function isRuleShinkansenSeg(seg) {
    if (!seg) return false;
    if (FareRulesData && FareRulesData.isRuleShinkansenSegment) {
      return FareRulesData.isRuleShinkansenSegment(seg);
    }
    const isShink = !!(seg.isShinkansen || (seg.lineId && seg.lineId.startsWith('shinkansen-')));
    return isShink && seg.lineId !== 'shinkansen-yamagata' && seg.lineId !== 'shinkansen-akita';
  }

  function evaluateSuburbanArea(sections, allStationIds = [], stations = {}, lines = [], fullSegments = null) {
    if (!sections || sections.length === 0) {
      return { isSuburbanOnly: false, areaName: null, hasShinkansen: false, shinkansenBypassed: false };
    }

    const edgeList = (Array.isArray(fullSegments) && fullSegments.length > 0) ? fullSegments : sections;
    // 規則上の新幹線のみを近郊区間解除判定の対象とする（山形・秋田ミニ新幹線は在来線扱い）
    const hasShinkansen = sections.some(isRuleShinkansenSeg) || edgeList.some(isRuleShinkansenSeg);

    const stationSets = buildSuburbanStationSets(lines, stations);
    if (!stationSets || !allStationIds || allStationIds.length === 0) {
      return {
        isSuburbanOnly: false,
        areaName: null,
        hasShinkansen,
        shinkansenBypassed: hasShinkansen
      };
    }

    for (const [areaKey, def] of Object.entries(SUBURBAN_DEFINITION)) {
      const areaSet = stationSets[areaKey];
      if (!areaSet) continue;

      const allStationsInArea = allStationIds.every(id => areaSet.has(id));
      if (!allStationsInArea) continue;

      const allEdgesInArea = edgeList.every(sec => {
        if (!sec.lineId) return false;
        if (isRuleShinkansenSeg(sec)) {
          return areaKey === 'osaka' && isAllowedShinkansenInOsaka(sec, allStationIds, stations);
        }
        // 山形新幹線は特別急行列車のため仙台近郊区間（奥羽本線 福島〜新庄間）の対象外
        if (sec.lineId === 'shinkansen-yamagata') {
          return false;
        }
        // 秋田新幹線は田沢湖線・奥羽本線として在来線扱い
        const effectiveLineId = (sec.lineId === 'shinkansen-akita') ? 'tazawako-line' : sec.lineId;
        if (def.fullLines.has(effectiveLineId)) return true;
        if (def.boundedLines[effectiveLineId]) return true;
        return false;
      });

      if (allEdgesInArea) {
        return {
          isSuburbanOnly: true,
          areaName: def.name,
          hasShinkansen,
          shinkansenBypassed: false
        };
      }
    }

    return {
      isSuburbanOnly: false,
      areaName: null,
      hasShinkansen,
      shinkansenBypassed: hasShinkansen
    };
  }

  /**
   * 有効期間日数の計算 (旅規第154条)
   * ※営業キロ（km）で計算する (第154条第1項第2号イにより特定都区市内・山手線内適用時は中心駅営業キロ)
   */
  function calculateValidityDays(km, isSuburbanOnly) {
    if (isSuburbanOnly) return 1;
    const ceilKm = Math.ceil(km);
    if (ceilKm <= 100) return 1;
    return Math.floor((ceilKm - 1) / 200) + 2;
  }

  /**
   * 途中下車可否の判定 (旅規第156条)
   */
  function evaluateStopover(km, isSuburbanOnly, isLoopRoute, hasShinkansen, shinkansenBypassed, hasTokaidoShinkansen, branchExemptions = []) {
    if (km <= 100) {
      return {
        allowed: false,
        summary: '途中下車不可',
        detail: '営業キロが100km以下のため下車前途無効（途中下車不可）です。'
      };
    }

    if (isSuburbanOnly) {
      return {
        allowed: false,
        summary: '途中下車不可 (近郊区間完結)',
        detail: '大都市近郊区間内のみをご利用の場合、乗車経路に関わらず下車前途無効（途中下車不可・当日限り有効）となります。※一部区間に新幹線を指定すると近郊区間特例が解除され、途中下車が可能になります。'
      };
    }

    let detail = '途中下車可能（有効期間内であれば指定区間内の各駅で後戻りしない限り何度でも途中下車できます）。';
    if (isLoopRoute) {
      detail += ' ※発着駅（または同一駅）では下車前途無効となります。';
    }
    if (shinkansenBypassed) {
      detail += ' 【新幹線特例】新幹線利用区間が含まれるため、大都市近郊区間の最短経路特例が解除され、実際の経路通りの営業キロで途中下車が可能です。';
    }
    detail += ' 【特定都区市内・山手線内特例】特定都区市内または東京山手線内発着の乗車券は、そのゾーン内の駅では途中下車できません（ゾーン外では何度でも途中下車可能）。';
    if (hasTokaidoShinkansen) {
      detail += ' 【東海道新幹線別線化（2026年3月改定）】東京〜熱海間の東海道新幹線（JR東海）と東海道本線は完全別線扱いとなり、別線相互の乗り分けが可能です。';
    }
    if (branchExemptions && branchExemptions.length > 0) {
      const labels = branchExemptions.map(ex => ex.label || `${ex.branchStation}〜${ex.turnaroundStation}`).join('・');
      detail += ` ※折り返し区間内（${labels}間）は途中下車不可（下車時は別途運賃が必要）`;
    }

    return {
      allowed: true,
      summary: '途中下車可能',
      detail: detail
    };
  }

  /**
   * 境界駅と中心駅の公式営業キロ辞書（特定都区市内・山手線内中心駅計算用）
   */
  const BORDER_TO_CENTER_KILOS = {
    // 東京山手線内 (yamanote) - 中心駅: 東京
    'yamanote::tokyo': 0,
    'yamanote::shinagawa': 6.8,
    'yamanote::shinjuku': 10.3,
    'yamanote::ikebukuro': 12.3,
    'yamanote::tabata': 7.1,
    'yamanote::ueno': 3.6,
    'yamanote::akihabara': 2.0,
    'yamanote::nippori': 5.8,
    // 東京都区内 (tokyo) - 中心駅: 東京
    'tokyo::shinagawa': 6.8,
    'tokyo::akabane': 13.2,
    'tokyo::kamata': 14.4,
    'tokyo::nishi-oi': 10.4,
    'tokyo::kasairinkai-koen': 10.6,
    'tokyo::ueno': 3.6,
    'tokyo::nishi-ogikubo': 20.6,
    'tokyo::koiwa': 12.8,
    'tokyo::kanamachi': 17.6,
    'tokyo::ukima-funado': 16.1,
    // 横浜市内 (yokohama) - 中心駅: 横浜
    'yokohama::hongodai': 18.5,
    'yokohama::kawasaki': 10.6,
    'yokohama::tsurumi': 7.1,
    'yokohama::totsuka': 12.1,
    'yokohama::st-aqqxtt': 31.5, // 羽沢横浜国大
    'yokohama::nagatsuta': 19.7,
    'yokohama::shin-yokohama': 7.9,
    'yokohama::yako': 13.2,
    // 名古屋市内 (nagoya) - 中心駅: 名古屋
    'nagoya::nagoya': 0,
    'nagoya::st-cngo8': 14.2, // 南大高
    'nagoya::st-fc9sp': 12.3, // 新守山
    'nagoya::st-i0mj': 7.5, // 春田
    // 京都市内 (kyoto) - 中心駅: 京都
    'kyoto::kyoto': 0,
    'kyoto::st-ge4g': 5.5, // 山科
    'kyoto::st-i8yj-1': 5.3, // 桂川
    'kyoto::st-i8pa': 7.2, // 桃山
    'kyoto::st-c86wp': 14.3, // 保津峡
    // 大阪市内 (osaka) - 中心駅: 大阪
    'osaka::shin-osaka': 3.8,
    'osaka::st-fomku': 4.5, // 東淀川
    'osaka::st-flea': 3.4, // 塚本
    'osaka::st-ekba': 9.9, // 加島
    'osaka::st-ho58': 7.4, // 放出
    'osaka::st-fay72': 15.3, // 新加美
    'osaka::st-fmt93': 17.6, // 杉本町
    'osaka::st-er5a': 16.1, // 加美
    // 神戸市内 (kobe) - 中心駅: 神戸 (新神戸は旅規第86条により神戸と同距離扱い = 0km)
    'kobe::shin-kobe': 0,
    'kobe::st-f4sq3j': 12.5, // 甲南山手
    'kobe::st-edhy': 1.8, // 兵庫
    'kobe::st-mmsy': 14.0, // 舞子
    // 広島市内 (hiroshima) - 中心駅: 広島
    'hiroshima::hiroshima': 0,
    'hiroshima::st-jvoi': 15.2, // 瀬野
    'hiroshima::st-c06s1': 12.1, // 五日市
    'hiroshima::st-l6wc': 9.0, // 矢野
    'hiroshima::st-bx3mg': 37.1, // 井原市
    // 北九州市内 (kitakyushu) - 中心駅: 小倉
    'kitakyushu::kokura': 0,
    'kitakyushu::st-pw1k': 5.5, // 門司
    'kitakyushu::st-h9ye': 19.1, // 折尾
    'kitakyushu::st-i905': 15.0, // 朽網
    'kitakyushu::st-f64y': 18.4, // 呼野
    // 福岡市内 (fukuoka) - 中心駅: 博多
    'fukuoka::hakata': 0,
    'fukuoka::st-fq4ypo': 13.1, // 福工大前
    'fukuoka::st-es1d': 1.8, // 吉塚
    'fukuoka::st-csmtl': 6.7, // 南福岡
    'fukuoka::st-f906': 10.3, // 土井
    // 仙台市内 (sendai) - 中心駅: 仙台
    'sendai::sendai': 0,
    'sendai::st-c5l9f': 9.8, // 中野栄
    'sendai::st-dl6qa': 33.8, // 奥新川
    'sendai::st-clbke': 7.7, // 南仙台
    'sendai::st-g7lq': 8.1, // 岩切
    // 札幌市内 (sapporo) - 中心駅: 札幌
    'sapporo::st-do0llb': 12.2, // 森林公園
    'sapporo::st-7c4hv': 15.3, // ほしみ
    'sapporo::st-c4te0': 13.8, // 上野幌
    'sapporo::st-73jq4m': 16.7 // あいの里公園
  };

  /**
   * Graph 上の最短セグメント列を安全に取得する互換ヘルパー (ブラウザ / Node.js 両対応)
   */
  function findShortestLegCompat(graph, startId, endId, legOptions = { useShinkansen: false }) {
    if (!graph || !startId || !endId || startId === endId) return null;
    if (typeof window !== 'undefined' && window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.findLeg) {
      try {
        return window.JR_ROUTE_ENGINE.findLeg(graph, startId, endId, legOptions);
      } catch (e) {}
    }
    if (typeof require !== 'undefined') {
      try {
        const re = require('./route-engine.js');
        if (re && re.findLeg) {
          return re.findLeg(graph, startId, endId, legOptions);
        }
      } catch (e) {}
    }
    return null;
  }

  /**
   * 境界駅と中心駅の距離を取得 (テーブル優先、必要に応じて findLeg フォールバック、未到達時は null)
   */
  function getBorderToCenterDistance(centerKey, stationId, graph, centerStationId, skipTable = false) {
    if (!skipTable) {
      const key1 = `${centerKey}::${stationId}`;
      if (BORDER_TO_CENTER_KILOS[key1] !== undefined) return BORDER_TO_CENTER_KILOS[key1];
    }

    const targetCenterId = centerStationId || centerKey;
    if (stationId === targetCenterId) return 0;
    const leg = findShortestLegCompat(graph, stationId, targetCenterId, { useShinkansen: false });
    if (leg && leg.length > 0) {
      const tenths = leg.reduce((sum, s) => sum + Math.round(s.dist * 10), 0);
      return tenths / 10;
    }
    return null;
  }

  /**
   * 旅規第69条 (特定区間通過の最短キロ計算) の判定・適用
   * 複数回通過や混在経路でも誤マッチしないよう、端駅間の最短非重複スパンを順に検出し、ヶ/ケ表記ゆれを吸収する
   */
  function evaluateArticle69Rules(fullSegments, sections, stations) {
    if (!FareRulesData || !FareRulesData.ARTICLE_69_CORRIDORS) {
      return { totalShortenKm: 0, appliedCorridors: [], trunkDelta: 0, localDelta: 0 };
    }

    const appliedCorridors = [];
    let totalShortenKm = 0;
    let trunkDelta = 0;
    let localDelta = 0;

    const segments = fullSegments || sections || [];
    if (segments.length === 0) return { totalShortenKm: 0, appliedCorridors: [], trunkDelta: 0, localDelta: 0 };

    const normalizeName = (name) => String(name || '').replace(/ヶ/g, 'ケ');

    // 経路上の駅ノード列を構築 (segments[i] は nodeNames[i] から nodeNames[i+1] へのエッジ)
    const nodeNames = [];
    const normNodeNames = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const fName = stations[seg.from] ? stations[seg.from].name : seg.from;
      const tName = stations[seg.to] ? stations[seg.to].name : seg.to;
      if (i === 0) {
        nodeNames.push(fName);
        normNodeNames.push(normalizeName(fName));
      }
      nodeNames.push(tName);
      normNodeNames.push(normalizeName(tName));
    }

    for (const corridor of FareRulesData.ARTICLE_69_CORRIDORS) {
      const nEnd1 = normalizeName(corridor.endStationNames[0]);
      const nEnd2 = normalizeName(corridor.endStationNames[1]);

      let cursorNode = 0;
      while (cursorNode < normNodeNames.length) {
        let firstIdx = -1;
        let targetOther = null;
        for (let i = cursorNode; i < normNodeNames.length; i++) {
          if (normNodeNames[i] === nEnd1) {
            firstIdx = i;
            targetOther = nEnd2;
            break;
          }
          if (normNodeNames[i] === nEnd2) {
            firstIdx = i;
            targetOther = nEnd1;
            break;
          }
        }
        if (firstIdx < 0) break;

        const firstType = normNodeNames[firstIdx];
        let spanStartNode = firstIdx;
        let matchedEndNode = -1;

        for (let j = firstIdx + 1; j < normNodeNames.length; j++) {
          if (normNodeNames[j] === firstType) {
            spanStartNode = j;
          } else if (normNodeNames[j] === targetOther) {
            matchedEndNode = j;
            break;
          }
        }
        if (matchedEndNode < 0) break;

        // 旅規第69条第1項: 端駅発着ではなく両端駅を通過し指定方面へ抜けていること
        // ただし第9号ただし書（岩国〜櫛ヶ浜間相互発着＝両端とも端駅かつ山陽本線迂回）のみ例外適用
        const isPassedThrough = (spanStartNode > 0 && matchedEndNode < normNodeNames.length - 1);
        const isArt9MutualEnd = (
          corridor.id === 'art69::iwakuni-kushigahama' &&
          spanStartNode === 0 &&
          matchedEndNode === normNodeNames.length - 1
        );
        if (!isPassedThrough && !isArt9MutualEnd) {
          cursorNode = matchedEndNode;
          continue;
        }
        if (isPassedThrough && corridor.endAspectNeighbors) {
          const startEndName = normNodeNames[spanStartNode];
          const finishEndName = normNodeNames[matchedEndNode];
          const prevNeighbor = normNodeNames[spanStartNode - 1];
          const nextNeighbor = normNodeNames[matchedEndNode + 1];
          const startAllowed = corridor.endAspectNeighbors[startEndName];
          const finishAllowed = corridor.endAspectNeighbors[finishEndName];
          if ((startAllowed && !startAllowed.has(prevNeighbor)) || (finishAllowed && !finishAllowed.has(nextNeighbor))) {
            cursorNode = matchedEndNode;
            continue;
          }
        }

        const startSegIdx = spanStartNode;
        const endSegIdx = matchedEndNode - 1;
        const subSegments = segments.slice(startSegIdx, endSegIdx + 1);

        const subStationNames = new Set();
        let subActualKm = 0;
        let subLocalKm = 0;
        let subTrunkKm = 0;

        subSegments.forEach(seg => {
          const fName = stations[seg.from] ? stations[seg.from].name : seg.from;
          const tName = stations[seg.to] ? stations[seg.to].name : seg.to;
          subStationNames.add(normalizeName(fName));
          subStationNames.add(normalizeName(tName));
          const segDist = seg.dist !== undefined ? seg.dist : (seg.km || 0);
          subActualKm += segDist;
          const isLoc = FareRulesData.isLocalLineSegment ? FareRulesData.isLocalLineSegment(seg.lineId, seg.from, seg.to, stations) : false;
          if (isLoc) subLocalKm += segDist;
          else subTrunkKm += segDist;
        });

        let passesDetour = false;
        if (corridor.id === 'art69::onuma-mori') {
          passesDetour = subSegments.some(seg => corridor.detourLineIds.has(seg.lineId)) &&
            (subStationNames.has('渡島砂原') || subStationNames.has('鹿部')) &&
            !subStationNames.has('大沼公園');
        } else if (corridor.id === 'art69::nippori-akabane') {
          passesDetour = subStationNames.has('尾久');
        } else if (corridor.id === 'art69::akabane-omiya') {
          passesDetour = subStationNames.has('武蔵浦和');
        } else if (corridor.id === 'art69::shinagawa-tsurumi') {
          passesDetour = subStationNames.has('武蔵小杉') || subStationNames.has('西大井') || subStationNames.has('新川崎');
        } else if (corridor.id === 'art69::tokyo-soga') {
          passesDetour = subSegments.some(seg => corridor.detourLineIds.has(seg.lineId));
        } else if (corridor.id === 'art69::yamashina-omishiotsu') {
          passesDetour = subStationNames.has('米原') && !subStationNames.has('大津京');
        } else if (corridor.id === 'art69::osaka-tennoji') {
          passesDetour = subStationNames.has('西九条') && subSegments.some(seg => corridor.detourLineIds.has(seg.lineId));
        } else if (corridor.id === 'art69::mihara-kaitaichi') {
          passesDetour = subSegments.some(seg => corridor.detourLineIds.has(seg.lineId));
        } else if (corridor.id === 'art69::iwakuni-kushigahama') {
          passesDetour = subStationNames.has('柳井');
        } else {
          passesDetour = subSegments.some(seg => corridor.detourLineIds.has(seg.lineId));
        }

        if (passesDetour) {
          const actualDetourKm = Math.round(subActualKm * 10) / 10;
          const shorten = Math.max(0, Math.round((actualDetourKm - corridor.shortcutKm) * 10) / 10);
          const isEqualMatch = !!(corridor.applyWhenEqualKm && Math.abs(actualDetourKm - corridor.shortcutKm) < 0.05);

          if (shorten > 0 || isEqualMatch) {
            totalShortenKm += shorten;

            let corridorTrunkDelta = 0;
            let corridorLocalDelta = 0;
            // 幹線・地方交通線のキロ数調整
            if (corridor.id === 'art69::mihara-kaitaichi') {
              corridorLocalDelta = -subLocalKm;
              corridorTrunkDelta = (corridor.shortcutKm - subTrunkKm);
            } else if (corridor.id === 'art69::iwakuni-kushigahama') {
              corridorTrunkDelta = -subTrunkKm;
              corridorLocalDelta = (corridor.shortcutKm - subLocalKm);
            } else {
              corridorTrunkDelta = -shorten;
            }
            trunkDelta += corridorTrunkDelta;
            localDelta += corridorLocalDelta;

            appliedCorridors.push({
              id: corridor.id,
              name: corridor.name,
              company: corridor.company,
              detourKm: actualDetourKm,
              shortcutKm: corridor.shortcutKm,
              shortenKm: shorten,
              startSegIdx: startSegIdx,
              endSegIdx: endSegIdx,
              trunkDelta: Math.round(corridorTrunkDelta * 10) / 10,
              localDelta: Math.round(corridorLocalDelta * 10) / 10
            });
          }
        }

        cursorNode = matchedEndNode;
      }
    }

    // 旅規第69条第3項: 新岩国以遠(広島方面) ⇔ 徳山以遠(新南陽・櫛ヶ浜方面) を山陽新幹線で乗車時は岩徳線(43.7km地方)+山陽本線(3.4km幹線)で計算
    for (let sIdx = 1; sIdx <= segments.length - 2; sIdx++) {
      const seg = segments[sIdx];
      if (!seg || seg.lineId !== 'shinkansen-sanyo') continue;
      const fName = stations[seg.from] ? stations[seg.from].name : seg.from;
      const tName = stations[seg.to] ? stations[seg.to].name : seg.to;
      if (!((fName === '新岩国' && tName === '徳山') || (fName === '徳山' && tName === '新岩国'))) continue;

      const prevSeg = segments[sIdx - 1];
      const nextSeg = segments[sIdx + 1];
      const prevName = prevSeg ? (stations[prevSeg.from] ? stations[prevSeg.from].name : prevSeg.from) : '';
      const nextName = nextSeg ? (stations[nextSeg.to] ? stations[nextSeg.to].name : nextSeg.to) : '';
      if (prevName === tName || nextName === fName) continue;

      const actualSegKm = Math.round((seg.dist !== undefined ? seg.dist : (seg.km || 0)) * 10) / 10;
      const shortcutKm = 47.1; // 岩徳線43.7km(地方) + 櫛ヶ浜〜徳山3.4km(幹線)
      const shorten = Math.max(0, Math.round((actualSegKm - shortcutKm) * 10) / 10);
      const corridorTrunkDelta = Math.round(-(actualSegKm - 3.4) * 10) / 10;
      const corridorLocalDelta = 43.7;

      totalShortenKm += shorten;
      trunkDelta += corridorTrunkDelta;
      localDelta += corridorLocalDelta;

      appliedCorridors.push({
        id: 'art69::shinkansen-shiniwakuni-tokuyama',
        name: '新岩国〜徳山（新幹線・岩徳線経由計算 第69条第3項）',
        company: 'west',
        detourKm: actualSegKm,
        shortcutKm: shortcutKm,
        shortenKm: shorten,
        startSegIdx: sIdx,
        endSegIdx: sIdx,
        trunkDelta: corridorTrunkDelta,
        localDelta: corridorLocalDelta
      });
    }

    return {
      totalShortenKm: Math.round(totalShortenKm * 10) / 10,
      appliedCorridors: appliedCorridors,
      trunkDelta: Math.round(trunkDelta * 10) / 10,
      localDelta: Math.round(localDelta * 10) / 10
    };
  }

  // 旅規第70条特定区間 (東京付近太線区間) の駅セット (fare-rules-data.js の単一真実源を参照)
  const RULE_70_STATION_NAMES = (FareRulesData && FareRulesData.RULE_70_STATION_NAMES)
    ? FareRulesData.RULE_70_STATION_NAMES
    : new Set([
      // 山手線全駅
      '東京', '有楽町', '新橋', '浜松町', '田町', '高輪ゲートウェイ', '品川', '大崎', '五反田', '目黒', '恵比寿',
      '渋谷', '原宿', '代々木', '新宿', '新大久保', '高田馬場', '目白', '池袋', '大塚', '巣鴨', '駒込', '田端',
      '西日暮里', '日暮里', '鶯谷', '上野', '御徒町', '秋葉原', '神田',
      // 東北本線・赤羽線 (尾久・上中里・王子・東十条・板橋・十条・赤羽)
      '尾久', '上中里', '王子', '東十条', '板橋', '十条', '赤羽',
      // 中央本線 (神田〜代々木)
      '御茶ノ水', '水道橋', '飯田橋', '市ケ谷', '市ヶ谷', '四ツ谷', '信濃町', '千駄ケ谷', '千駄ヶ谷',
      // 総武本線 (御茶ノ水〜錦糸町、東京〜錦糸町)
      '浅草橋', '両国', '錦糸町', '新日本橋', '馬喰町'
    ]);

  /**
   * 旅規第70条 (東京付近太線区間通過の最短キロ計算) の判定・適用
   * Stage 3 Step 4 として、第69条適用後の状態（かつ分岐駅特例適用後）に対して評価し二重控除を防ぐ
   */
  function evaluateArticle70Rules(segments, stations, graph, branchExemptions = [], art69Corridors = [], options = {}) {
    const emptyResult = { applied: false, shortenKm: 0, appliedBlocks: [] };
    if (!segments || segments.length === 0 || !graph || options._isInternalCheck) {
      return emptyResult;
    }

    const firstStId = segments[0].from;
    const lastStId = segments[segments.length - 1].to;
    const deptName = stations[firstStId] ? stations[firstStId].name : firstStId;
    const destName = stations[lastStId] ? stations[lastStId].name : lastStId;
    if (!deptName || !destName) return emptyResult;

    // 発着駅がどちらも第70条太線区間外にある場合のみ適用
    if (RULE_70_STATION_NAMES.has(deptName) || RULE_70_STATION_NAMES.has(destName)) {
      return emptyResult;
    }

    const akabaneSt = Object.values(stations).find(s => s && s.name === '赤羽');
    const inZoneMoves = [];

    for (let s = 0; s < segments.length; s++) {
      const seg = segments[s];
      const sFrom = stations[seg.from] ? stations[seg.from].name : seg.from;
      const sTo = stations[seg.to] ? stations[seg.to].name : seg.to;
      const segKm = seg.dist !== undefined ? seg.dist : (seg.km || 0);

      // 東海道新幹線（shinkansen-tokaido）は旅規第70条注記により太線区間から完全に除外
      if (seg.lineId === 'shinkansen-tokaido' || seg.lineName === '東海道新幹線') {
        continue;
      }

      if (seg.isShinkansen || (seg.lineId && seg.lineId.startsWith('shinkansen-'))) {
        // 東北・上越・北陸新幹線: 東京〜大宮, 上野〜大宮の赤羽境界補正
        if (akabaneSt) {
          if (sFrom === '大宮' && sTo === '東京') {
            inZoneMoves.push({ fromId: akabaneSt.id, toId: seg.to, fromName: '赤羽', toName: '東京', km: 13.2, segIdx: s });
          } else if (sFrom === '東京' && sTo === '大宮') {
            inZoneMoves.push({ fromId: seg.from, toId: akabaneSt.id, fromName: '東京', toName: '赤羽', km: 13.2, segIdx: s });
          } else if (sFrom === '大宮' && sTo === '上野') {
            inZoneMoves.push({ fromId: akabaneSt.id, toId: seg.to, fromName: '赤羽', toName: '上野', km: 9.6, segIdx: s });
          } else if (sFrom === '上野' && sTo === '大宮') {
            inZoneMoves.push({ fromId: seg.from, toId: akabaneSt.id, fromName: '上野', toName: '赤羽', km: 9.6, segIdx: s });
          } else if (RULE_70_STATION_NAMES.has(sFrom) && RULE_70_STATION_NAMES.has(sTo)) {
            inZoneMoves.push({ fromId: seg.from, toId: seg.to, fromName: sFrom, toName: sTo, km: segKm, segIdx: s });
          }
        } else if (RULE_70_STATION_NAMES.has(sFrom) && RULE_70_STATION_NAMES.has(sTo)) {
          inZoneMoves.push({ fromId: seg.from, toId: seg.to, fromName: sFrom, toName: sTo, km: segKm, segIdx: s });
        }
      } else {
        // 在来線セグメント: 両端が太線区間内の駅であるもの
        if (RULE_70_STATION_NAMES.has(sFrom) && RULE_70_STATION_NAMES.has(sTo)) {
          inZoneMoves.push({ fromId: seg.from, toId: seg.to, fromName: sFrom, toName: sTo, km: segKm, segIdx: s });
        }
      }
    }

    if (inZoneMoves.length === 0) return emptyResult;

    // 連続する太線区間走行をブロックにまとめる
    const blocks = [];
    let currentBlock = null;
    for (const move of inZoneMoves) {
      if (!currentBlock) {
        currentBlock = {
          entryStId: move.fromId,
          entryStName: move.fromName,
          exitStId: move.toId,
          exitStName: move.toName,
          actualKm: move.km,
          segIdxSet: new Set([move.segIdx]),
          startSegIdx: move.segIdx,
          endSegIdx: move.segIdx
        };
      } else if (currentBlock.exitStId === move.fromId) {
        currentBlock.exitStId = move.toId;
        currentBlock.exitStName = move.toName;
        currentBlock.actualKm = Math.round((currentBlock.actualKm + move.km) * 10) / 10;
        currentBlock.segIdxSet.add(move.segIdx);
        if (move.segIdx < currentBlock.startSegIdx) currentBlock.startSegIdx = move.segIdx;
        if (move.segIdx > currentBlock.endSegIdx) currentBlock.endSegIdx = move.segIdx;
      } else {
        blocks.push(currentBlock);
        currentBlock = {
          entryStId: move.fromId,
          entryStName: move.fromName,
          exitStId: move.toId,
          exitStName: move.toName,
          actualKm: move.km,
          segIdxSet: new Set([move.segIdx]),
          startSegIdx: move.segIdx,
          endSegIdx: move.segIdx
        };
      }
    }
    if (currentBlock) blocks.push(currentBlock);

    // 旅規第70条第4項: 東海道新幹線(東京〜品川)を経由し太線区間を通過して京葉線(八丁堀〜千葉みなと) ⇔ 太線外各駅は実経路キロ（第69条第1項第2号除く）
    const KEIYO_HATCHOBORI_TO_CHIBAMINATO = new Set([
      '八丁堀', '越中島', '潮見', '新木場', '葛西臨海公園', '舞浜',
      '新浦安', '市川塩浜', '二俣新町', '南船橋', '新習志野',
      '幕張豊砂', '海浜幕張', '検見川浜', '稲毛海岸', '千葉みなと'
    ]);
    const ART70_4_EXITS = new Set(['大久保', '北赤羽', '川口', '三河島', '亀戸']);
    const ART70_2_EXITS = new Set(['大久保', '三河島', '川口', '北赤羽']);
    const hasTokaidoTokyoShinagawaShink = segments.some(seg => {
      if (!seg || (seg.lineId !== 'shinkansen-tokaido' && seg.lineName !== '東海道新幹線')) return false;
      const fn = stations[seg.from] ? stations[seg.from].name : seg.from;
      const tn = stations[seg.to] ? stations[seg.to].name : seg.to;
      return (fn === '東京' && tn === '品川') || (fn === '品川' && tn === '東京');
    });
    const isDeptKeiyoMid = KEIYO_HATCHOBORI_TO_CHIBAMINATO.has(deptName) && segments[0] && segments[0].lineId === 'keiyo';
    const isDestKeiyoMid = KEIYO_HATCHOBORI_TO_CHIBAMINATO.has(destName) && segments[segments.length - 1] && segments[segments.length - 1].lineId === 'keiyo';
    if (hasTokaidoTokyoShinagawaShink && blocks.length > 0 && (isDeptKeiyoMid !== isDestKeiyoMid)) {
      const otherSideExitsTarget = blocks.some(blk => {
        if (isDeptKeiyoMid && blk.endSegIdx + 1 < segments.length) {
          const nextTo = stations[segments[blk.endSegIdx + 1].to]?.name || segments[blk.endSegIdx + 1].to;
          return ART70_4_EXITS.has(nextTo);
        }
        if (isDestKeiyoMid && blk.startSegIdx - 1 >= 0) {
          const prevFrom = stations[segments[blk.startSegIdx - 1].from]?.name || segments[blk.startSegIdx - 1].from;
          return ART70_4_EXITS.has(prevFrom);
        }
        return false;
      });
      if (otherSideExitsTarget) {
        return { applied: false, shortenKm: 0, appliedBlocks: [], article70Paragraph4Applied: true };
      }
    }

    // 旅規第70条第2項: 蘇我以遠(鎌取・浜野方面) ⇔ 大久保・三河島・川口・北赤羽以遠を京葉線経由＋太線通過で乗車時の事前検出
    const tokyoSt = Object.values(stations).find(s => s && s.name === '東京');
    const sogaSt = Object.values(stations).find(s => s && s.name === '蘇我');
    const kinshichoSt = Object.values(stations).find(s => s && s.name === '錦糸町');
    let keiyoSogaSpan = null;
    if (tokyoSt && sogaSt && kinshichoSt && deptName !== '蘇我' && destName !== '蘇我') {
      const checkKeiyoSogaSpan = (kStart, kEnd) => {
        const sName = stations[segments[kStart].from]?.name || segments[kStart].from;
        const eName = stations[segments[kEnd].to]?.name || segments[kEnd].to;
        if (!((sName === '蘇我' && eName === '東京') || (sName === '東京' && eName === '蘇我'))) return null;
        const sogaAtStart = (sName === '蘇我');
        const adjOutsideSeg = sogaAtStart ? segments[kStart - 1] : segments[kEnd + 1];
        const adjOutsideName = adjOutsideSeg ? (stations[sogaAtStart ? adjOutsideSeg.from : adjOutsideSeg.to]?.name || '') : '';
        if (!adjOutsideSeg || (adjOutsideSeg.lineId !== 'sotobo-line' && adjOutsideSeg.lineId !== 'uchibo-line') ||
            adjOutsideName === '本千葉' || adjOutsideName === '千葉') {
          return null;
        }
        const kmSum = Math.round(segments.slice(kStart, kEnd + 1).reduce((s, sg) => s + (sg.dist !== undefined ? sg.dist : (sg.km || 0)), 0) * 10) / 10;
        return { kStart, kEnd, km: kmSum, tokyoAtEnd: sogaAtStart };
      };
      let kStart = -1;
      let kEnd = -1;
      for (let idx = 0; idx < segments.length; idx++) {
        if (segments[idx].lineId === 'keiyo') {
          if (kStart === -1) kStart = idx;
          kEnd = idx;
        } else if (kStart !== -1) {
          keiyoSogaSpan = checkKeiyoSogaSpan(kStart, kEnd);
          if (keiyoSogaSpan) break;
          kStart = -1;
          kEnd = -1;
        }
      }
      if (!keiyoSogaSpan && kStart !== -1) {
        keiyoSogaSpan = checkKeiyoSogaSpan(kStart, kEnd);
      }
    }

    let totalShortenKm = 0;
    const appliedBlocks = [];

    for (const block of blocks) {
      if (block.entryStId === block.exitStId) continue;

      // 二重控除防止 (分岐駅特例): 当該ブロック内に既に分岐駅通過/折り返し特例の控除があれば除外
      let blockBranchShortenKm = 0;
      for (const ex of branchExemptions) {
        if (RULE_70_STATION_NAMES.has(ex.branchStation) && RULE_70_STATION_NAMES.has(ex.turnaroundStation)) {
          let overlapsBlock = false;
          for (let sIdx = ex.startSegIdx; sIdx <= ex.endSegIdx; sIdx++) {
            if (block.segIdxSet.has(sIdx)) {
              overlapsBlock = true;
              break;
            }
          }
          if (overlapsBlock) {
            blockBranchShortenKm = Math.round((blockBranchShortenKm + (ex.shortenKm || 0)) * 10) / 10;
          }
        }
      }

      // 二重控除防止 (旅規第69条): 当該ブロック内に第69条短縮 (例: 日暮里〜尾久〜赤羽 0.2km) が含まれる場合は除外
      let blockArt69ShortenKm = 0;
      for (const c of art69Corridors) {
        if (typeof c.startSegIdx === 'number' && typeof c.endSegIdx === 'number') {
          let overlapsBlock = false;
          for (let sIdx = c.startSegIdx; sIdx <= c.endSegIdx; sIdx++) {
            if (block.segIdxSet.has(sIdx)) {
              overlapsBlock = true;
              break;
            }
          }
          if (overlapsBlock) {
            blockArt69ShortenKm = Math.round((blockArt69ShortenKm + (c.shortenKm || 0)) * 10) / 10;
          }
        }
      }

      const postPriorRulesKm = Math.max(
        0,
        Math.round((block.actualKm - blockBranchShortenKm - blockArt69ShortenKm) * 10) / 10
      );

      // 旅規第70条第2項の適用判定 (蘇我〜京葉線〜東京 と 太線区間が隣接 & 対側出口が大久保/三河島/川口/北赤羽)
      let matchedArt70_2 = false;
      if (keiyoSogaSpan) {
        const adjToKeiyoEntry = keiyoSogaSpan.tokyoAtEnd && block.entryStId === tokyoSt.id && block.startSegIdx === keiyoSogaSpan.kEnd + 1;
        const adjToKeiyoExit = !keiyoSogaSpan.tokyoAtEnd && block.exitStId === tokyoSt.id && block.endSegIdx === keiyoSogaSpan.kStart - 1;
        if (adjToKeiyoEntry || adjToKeiyoExit) {
          const otherExitSeg = adjToKeiyoEntry ? segments[block.endSegIdx + 1] : segments[block.startSegIdx - 1];
          const otherExitName = otherExitSeg ? (stations[adjToKeiyoEntry ? otherExitSeg.to : otherExitSeg.from]?.name || '') : '';
          if (ART70_2_EXITS.has(otherExitName)) {
            const otherExitId = adjToKeiyoEntry ? block.exitStId : block.entryStId;
            let kinshichoShortestKm = 0;
            const kLeg = findShortestLegCompat(graph, kinshichoSt.id, otherExitId, {
              allowShinkansen: false,
              useShinkansen: false
            });
            if (kLeg && kLeg.length > 0) {
              kinshichoShortestKm = kLeg.reduce((sum, seg) => sum + Math.round((seg.dist !== undefined ? seg.dist : (seg.km || 0)) * 10), 0) / 10;
            }
            const officialArt70_2Km = Math.round((38.2 + kinshichoShortestKm) * 10) / 10;
            const actualSpanKm = Math.round((keiyoSogaSpan.km + postPriorRulesKm) * 10) / 10;
            if (officialArt70_2Km > 0 && officialArt70_2Km < actualSpanKm) {
              const diffKm = Math.round((actualSpanKm - officialArt70_2Km) * 10) / 10;
              totalShortenKm = Math.round((totalShortenKm + diffKm) * 10) / 10;
              appliedBlocks.push({
                entryStId: block.entryStId,
                exitStId: block.exitStId,
                entryStName: block.entryStName,
                exitStName: block.exitStName,
                actualKm: actualSpanKm,
                shortestKm: officialArt70_2Km,
                shortenKm: diffKm,
                startSegIdx: Math.min(block.startSegIdx, keiyoSogaSpan.kStart),
                endSegIdx: Math.max(block.endSegIdx, keiyoSogaSpan.kEnd),
                isArticle70Paragraph2: true
              });
              matchedArt70_2 = true;
            }
          }
        }
      }
      if (matchedArt70_2) continue;

      let shortestKm = 0;
      const shortestLeg = findShortestLegCompat(graph, block.entryStId, block.exitStId, {
        allowShinkansen: false,
        useShinkansen: false
      });
      if (shortestLeg && shortestLeg.length > 0) {
        const sTenths = shortestLeg.reduce((sum, seg) => sum + Math.round((seg.dist !== undefined ? seg.dist : (seg.km || 0)) * 10), 0);
        shortestKm = sTenths / 10;
      }

      if (shortestKm > 0 && shortestKm < postPriorRulesKm) {
        const diffKm = Math.round((postPriorRulesKm - shortestKm) * 10) / 10;
        totalShortenKm = Math.round((totalShortenKm + diffKm) * 10) / 10;
        appliedBlocks.push({
          entryStId: block.entryStId,
          exitStId: block.exitStId,
          entryStName: block.entryStName,
          exitStName: block.exitStName,
          actualKm: postPriorRulesKm,
          shortestKm: shortestKm,
          shortenKm: diffKm,
          startSegIdx: block.startSegIdx,
          endSegIdx: block.endSegIdx
        });
      }
    }

    return {
      applied: totalShortenKm > 0,
      shortenKm: totalShortenKm,
      appliedBlocks: appliedBlocks
    };
  }

  // 特定都区市内・山手線内 マーク定義
  const ZONE_MARK_MAP = {
    yamanote: { char: '山', type: 'yamanote', title: '東京山手線内' },
    tokyo: { char: '区', type: 'city', title: '東京都区内' },
    sapporo: { char: '札', type: 'city', title: '札幌市内' },
    sendai: { char: '仙', type: 'city', title: '仙台市内' },
    yokohama: { char: '浜', type: 'city', title: '横浜市内' },
    nagoya: { char: '名', type: 'city', title: '名古屋市内' },
    kyoto: { char: '京', type: 'city', title: '京都市内' },
    osaka: { char: '阪', type: 'city', title: '大阪市内' },
    kobe: { char: '神', type: 'city', title: '神戸市内' },
    hiroshima: { char: '広', type: 'city', title: '広島市内' },
    kitakyushu: { char: '九', type: 'city', title: '北九州市内' },
    fukuoka: { char: '福', type: 'city', title: '福岡市内' }
  };

  /**
   * 同名駅の他都道府県誤判定を防ぐためのゾーン所属チェック (ヶ/ケ正規化＋都道府県＋近接判定)
   */
  function isStationInZone(stId, stName, zone, stationsMap) {
    if (!zone || !zone.stationNames || !stName) return false;
    const altName1 = stName.replace(/ヶ/g, 'ケ');
    const altName2 = stName.replace(/ケ/g, 'ヶ');
    if (!zone.stationNames.has(stName) && !zone.stationNames.has(altName1) && !zone.stationNames.has(altName2)) {
      return false;
    }
    if (!stId || !stationsMap || !stationsMap[stId]) return true;
    const st = stationsMap[stId];
    const centerSt = stationsMap[zone.centerId];
    if (centerSt && st.pref && centerSt.pref && st.pref !== centerSt.pref) {
      return false;
    }
    if (!centerSt || st.lat == null || centerSt.lat == null) return true;
    const dLat = Math.abs(st.lat - centerSt.lat);
    const dLng = Math.abs(st.lng - centerSt.lng);
    return (dLat < 0.6 && dLng < 0.6);
  }

  /**
   * 駅の所属ゾーンマーク一覧を取得（[山]、[区]など）
   * @param {string|object} stOrId - 駅オブジェクトまたは駅ID
   * @param {object} stationsMap - 駅辞書 (STATIONS)
   * @returns {Array<{char: string, type: string, title: string, zoneId: string}>}
   */
  function getStationZoneMarks(stOrId, stationsMap) {
    if (!FareRulesData || !FareRulesData.SPECIFIC_CITY_ZONES) return [];
    const zones = FareRulesData.SPECIFIC_CITY_ZONES;
    const st = typeof stOrId === 'object' && stOrId ? stOrId : (stationsMap ? stationsMap[stOrId] : null);
    const stId = st ? st.id : (typeof stOrId === 'string' ? stOrId : null);
    const stName = st ? st.name : (stId && stationsMap && stationsMap[stId] ? stationsMap[stId].name : null);
    if (!stName) return [];

    const marks = [];

    // 1. 東京山手線内チェック（存在する場合は左端に [山] を配置）
    if (zones.yamanote && isStationInZone(stId, stName, zones.yamanote, stationsMap)) {
      marks.push({
        zoneId: 'yamanote',
        char: ZONE_MARK_MAP.yamanote.char,
        type: ZONE_MARK_MAP.yamanote.type,
        title: ZONE_MARK_MAP.yamanote.title
      });
    }

    // 2. 11大特定都区市内チェック（[区]、[札]、[仙]、[浜]、[名]、[京]、[阪]、[神]、[広]、[九]、[福]）
    for (const [key, z] of Object.entries(zones)) {
      if (key === 'yamanote') continue;
      if (isStationInZone(stId, stName, z, stationsMap)) {
        const info = ZONE_MARK_MAP[key] || { char: z.displayName ? z.displayName.charAt(0) : '区', type: 'city', title: z.name };
        marks.push({
          zoneId: key,
          char: info.char,
          type: info.type,
          title: info.title
        });
        break; // 特定都区市内は最大1つ
      }
    }

    return marks;
  }

  /**
   * 特定都区市内 (旅規第86条) & 東京山手線内 (旅規第87条) の判定・適用
   */
  function evaluateZoneRules(
    deptStationName, destStationName, deptId, destId, totalKm, fullSegments, stations, graph,
    branchExemptions = [], art69Corridors = [], art70Blocks = [], options = {}
  ) {
    if (!FareRulesData || !FareRulesData.SPECIFIC_CITY_ZONES) {
      return {
        displayDeptName: deptStationName,
        displayDestName: destStationName,
        fareBasisKm: totalKm,
        deptZone: null,
        destZone: null,
        deptApplied: false,
        destApplied: false,
        deptDelta: 0,
        destDelta: 0,
        deptBorderStationId: null,
        destBorderStationId: null,
        deptBorderSegIdx: -1,
        destBorderSegIdx: -1,
        deptBorderDist: 0,
        destBorderDist: 0
      };
    }

    const zones = FareRulesData.SPECIFIC_CITY_ZONES;
    const yamanoteZone = zones.yamanote;

    // 同名駅の他都道府県誤判定を防ぐためのゾーン所属チェック (中心駅との近接判定)
    function isStationInZoneLocal(stId, stName, zone) {
      return isStationInZone(stId, stName, zone, stations);
    }

    // 1. 発駅・着駅が属する特定都区市内ゾーン（tokyo, osaka, etc.）
    let deptCityZone = null;
    let destCityZone = null;
    for (const [key, z] of Object.entries(zones)) {
      if (key === 'yamanote') continue;
      if (isStationInZoneLocal(deptId, deptStationName, z)) deptCityZone = z;
      if (isStationInZoneLocal(destId, destStationName, z)) destCityZone = z;
    }

    const isDeptYamanote = isStationInZoneLocal(deptId, deptStationName, yamanoteZone);
    const isDestYamanote = isStationInZoneLocal(destId, destStationName, yamanoteZone);

    const segments = fullSegments || [];

    // 横浜市内特例（第86条第2号）: 新横浜駅で東海道新幹線に乗車・下車する場合、中心駅は「新横浜」（以外は「横浜」）
    const usesShinYokohamaTokaidoShink = (() => {
      if (segments.length === 0) return false;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (!seg || seg.lineId !== 'shinkansen-tokaido') continue;
        if (seg.from === 'shin-yokohama') {
          if (i === 0 || segments[i - 1].lineId !== 'shinkansen-tokaido') return true;
        }
        if (seg.to === 'shin-yokohama') {
          if (i === segments.length - 1 || segments[i + 1].lineId !== 'shinkansen-tokaido') return true;
        }
      }
      return false;
    })();

    const getEffectiveZoneCenter = (zone) => {
      if (zone && zone.id === 'yokohama' && usesShinYokohamaTokaidoShink) {
        return { centerId: 'shin-yokohama', centerName: '新横浜' };
      }
      return { centerId: zone ? zone.centerId : null, centerName: zone ? zone.centerName : null };
    };

    // 第86条・第87条単駅特例: 明示指定された新幹線区間が対象ゾーン内に収まり、非中心駅の発駅/着駅を結ぶ場合はゾーン非適用（単駅発着）
    const hasExplicitShinkansenWhollyInZone = (zone, side) => {
      if (!zone || !Array.isArray(options.shinkansenSegments) || options.shinkansenSegments.length === 0) {
        return false;
      }
      const endId = (side === 'dept') ? deptId : destId;
      const endName = stations[endId] ? stations[endId].name : endId;
      const effCenter = getEffectiveZoneCenter(zone);
      if (endName === effCenter.centerName) return false;

      return options.shinkansenSegments.some(s => {
        if (!s) return false;
        const fId = s.fromId || s.from;
        const tId = s.toId || s.to;
        const fName = s.fromName || (stations[fId] ? stations[fId].name : fId);
        const tName = s.toName || (stations[tId] ? stations[tId].name : tId);
        if (!fName || !tName) return false;
        // 第86条第2項・第87条第2項: 東京〜品川間の東海道新幹線は東海道本線とみなしゾーン判定を妨げない
        if ((fName === '東京' && tName === '品川') || (fName === '品川' && tName === '東京')) return false;
        if (!isStationInZoneLocal(fId, fName, zone) || !isStationInZoneLocal(tId, tName, zone)) return false;
        return (fId === endId || tId === endId || fName === endName || tName === endName);
      });
    };

    // 旅規第160条の3第2項: 特定都区市内発着時における一部他都市圏・近接駅通過の再進入免除マスク
    const zoneMaskCache = new Map();
    function buildEffectiveInZoneMask(zone) {
      if (!zone || segments.length === 0) return [];
      const cacheKey = zone.id || zone.centerId || 'zone';
      if (zoneMaskCache.has(cacheKey)) return zoneMaskCache.get(cacheKey);
      const allSts = [segments[0].from, ...segments.map(s => s.to)];
      const names = allSts.map(stId => (stations[stId] ? stations[stId].name : stId));
      const mask = allSts.map((stId, idx) => isStationInZoneLocal(stId, names[idx], zone));

      if ((zone.id === 'osaka' || zone.id === 'yokohama') && allSts.length >= 3) {
        let i = 1;
        while (i < mask.length - 1) {
          if (mask[i]) {
            i++;
            continue;
          }
          let end = i;
          while (end + 1 < mask.length - 1 && !mask[end + 1]) {
            end++;
          }
          if (mask[i - 1] && mask[end + 1]) {
            const leftName = names[i - 1];
            const rightName = names[end + 1];
            let shouldBridge = false;
            if (zone.id === 'osaka' && i === end) {
              const midName = names[i];
              if (midName === '尼崎' && ((leftName === '塚本' && rightName === '加島') || (leftName === '加島' && rightName === '塚本'))) {
                shouldBridge = true;
              } else if (midName === '久宝寺' && ((leftName === '加美' && rightName === '新加美') || (leftName === '新加美' && rightName === '加美'))) {
                shouldBridge = true;
              }
            } else if (zone.id === 'yokohama') {
              const endsMatch = (leftName === '鶴見' && rightName === '羽沢横浜国大') || (leftName === '羽沢横浜国大' && rightName === '鶴見');
              if (endsMatch) {
                let allBridgeSts = true;
                for (let m = i; m <= end; m++) {
                  if (names[m] !== '新川崎' && names[m] !== '武蔵小杉') {
                    allBridgeSts = false;
                    break;
                  }
                }
                if (allBridgeSts) shouldBridge = true;
              }
            }
            if (shouldBridge) {
              for (let m = i; m <= end; m++) {
                mask[m] = true;
              }
            }
          }
          i = end + 1;
        }
      }

      zoneMaskCache.set(cacheKey, mask);
      return mask;
    }

    // ゾーン遷移状態の圧縮列 (['IN', 'OUT', 'IN'] 等) を取得
    function getZoneTransitions(zone) {
      if (!zone || segments.length === 0) return [];
      const mask = buildEffectiveInZoneMask(zone);
      const transitions = [];
      mask.forEach(inZ => {
        const state = inZ ? 'IN' : 'OUT';
        if (transitions.length === 0 || transitions[transitions.length - 1] !== state) {
          transitions.push(state);
        }
      });
      return transitions;
    }

    // ゾーン再通過（第86条・第87条ただし書）判定
    // IN -> OUT -> IN -> OUT 等、ゾーンを出て再び入ってまた抜ける場合は適用除外
    function isZoneReentry(zone, isDept, isDest) {
      if (!zone || segments.length === 0) return false;
      const trans = getZoneTransitions(zone);
      if (trans.length <= 1) return false;

      if (isDept && isDest) {
        // 同一ゾーン発着: ['IN', 'OUT', 'IN'] は再通過ではない (正常)
        // 長さ > 3 (例: ['IN', 'OUT', 'IN', 'OUT', ...]) は再通過 (除外)
        return trans.length > 3;
      } else if (isDept) {
        // 発駅側ゾーン: ['IN', 'OUT'] は正常
        // 長さ > 2 (例: ['IN', 'OUT', 'IN', ...]) は再進入・再通過 (除外)
        return trans.length > 2;
      } else if (isDest) {
        // 着駅側ゾーン: ['OUT', 'IN'] は正常
        // 長さ > 2 (例: ['OUT', 'IN', 'OUT', 'IN', ...] や ['IN', ...]) は再進入・再通過 (除外)
        return trans.length > 2;
      }
      return false;
    }

    // 発側境界駅・補正キロの算出
    function calcDeptBorder(zone) {
      let deptBorderStationId = null;
      let distDeptToBorder = 0;
      let deptDelta = 0;
      let deptCenterKm = totalKm;
      let deptBorderSegIdx = -1;

      const mask = buildEffectiveInZoneMask(zone);
      let cumDist = 0;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const segDist = seg.dist !== undefined ? seg.dist : (seg.km || 0);

        const isFromInZone = mask[i];
        const isToInZone = mask[i + 1];

        if (isFromInZone && !isToInZone) {
          deptBorderStationId = seg.from;
          distDeptToBorder = cumDist;
          deptBorderSegIdx = i;
          break;
        }
        cumDist += segDist;
      }

      if (deptBorderStationId) {
        if (deptBorderSegIdx > 0) {
          let prefixReductionKm = 0;
          if (branchExemptions && branchExemptions.length > 0) {
            branchExemptions.forEach(ex => {
              if (typeof ex.endSegIdx === 'number' && ex.endSegIdx < deptBorderSegIdx) {
                prefixReductionKm += (ex.shortenKm || 0);
              }
            });
          }
          if (art69Corridors && art69Corridors.length > 0) {
            art69Corridors.forEach(c => {
              if (typeof c.endSegIdx === 'number' && c.endSegIdx < deptBorderSegIdx) {
                prefixReductionKm += (c.shortenKm || 0);
              }
            });
          }
          if (art70Blocks && art70Blocks.length > 0) {
            art70Blocks.forEach(b => {
              if (typeof b.endSegIdx === 'number' && b.endSegIdx < deptBorderSegIdx) {
                prefixReductionKm += (b.shortenKm || 0);
              }
            });
          }
          if (prefixReductionKm > 0) {
            distDeptToBorder = Math.max(0, Math.round((distDeptToBorder - prefixReductionKm) * 10) / 10);
          }
        }
        const borderStName = stations[deptBorderStationId] ? stations[deptBorderStationId].name : deptBorderStationId;
        const effCenter = getEffectiveZoneCenter(zone);
        const skipBorderTable = (zone.id === 'yokohama' && effCenter.centerId === 'shin-yokohama');
        let borderToCenter = null;
        if (effCenter.centerName === borderStName) {
          borderToCenter = 0;
        } else if (zone.id === 'tokyo' && borderStName === '赤羽') {
          borderToCenter = 13.2;
        } else {
          borderToCenter = getBorderToCenterDistance(zone.id, deptBorderStationId, graph, effCenter.centerId, skipBorderTable);
        }
        if (borderToCenter === null) {
          deptDelta = 0;
        } else {
          deptDelta = borderToCenter - distDeptToBorder;
        }
        deptCenterKm = totalKm + deptDelta;
      }
      return { deptBorderStationId, distDeptToBorder, deptDelta, deptCenterKm, deptBorderSegIdx };
    }

    // 着側境界駅・補正キロの算出 (終点側から逆走査)
    function calcDestBorder(zone) {
      let destBorderStationId = null;
      let distBorderToDest = 0;
      let destDelta = 0;
      let destCenterKm = totalKm;
      let destBorderSegIdx = -1;

      const mask = buildEffectiveInZoneMask(zone);
      let cumDistBack = 0;
      for (let i = segments.length - 1; i >= 0; i--) {
        const seg = segments[i];
        const segDist = seg.dist !== undefined ? seg.dist : (seg.km || 0);

        const isFromInZone = mask[i];
        const isToInZone = mask[i + 1];

        if (isToInZone && !isFromInZone) {
          destBorderStationId = seg.to;
          distBorderToDest = cumDistBack;
          destBorderSegIdx = i;
          break;
        }
        cumDistBack += segDist;
      }

      if (!destBorderStationId && segments.length > 0) {
        destBorderStationId = segments[0].from;
        distBorderToDest = totalKm;
      }

      if (destBorderStationId) {
        if (destBorderSegIdx >= 0) {
          let suffixReductionKm = 0;
          if (branchExemptions && branchExemptions.length > 0) {
            branchExemptions.forEach(ex => {
              if (typeof ex.startSegIdx === 'number' && ex.startSegIdx > destBorderSegIdx) {
                suffixReductionKm += (ex.shortenKm || 0);
              }
            });
          }
          if (art69Corridors && art69Corridors.length > 0) {
            art69Corridors.forEach(c => {
              if (typeof c.startSegIdx === 'number' && c.startSegIdx > destBorderSegIdx) {
                suffixReductionKm += (c.shortenKm || 0);
              }
            });
          }
          if (art70Blocks && art70Blocks.length > 0) {
            art70Blocks.forEach(b => {
              if (typeof b.startSegIdx === 'number' && b.startSegIdx > destBorderSegIdx) {
                suffixReductionKm += (b.shortenKm || 0);
              }
            });
          }
          if (suffixReductionKm > 0) {
            distBorderToDest = Math.max(0, Math.round((distBorderToDest - suffixReductionKm) * 10) / 10);
          }
        }
        const borderStName = stations[destBorderStationId] ? stations[destBorderStationId].name : destBorderStationId;
        const effCenter = getEffectiveZoneCenter(zone);
        const skipBorderTable = (zone.id === 'yokohama' && effCenter.centerId === 'shin-yokohama');
        let borderToCenter = null;
        if (effCenter.centerName === borderStName) {
          borderToCenter = 0;
        } else if (zone.id === 'osaka' && borderStName === '新大阪') {
          borderToCenter = 3.8;
        } else {
          borderToCenter = getBorderToCenterDistance(zone.id, destBorderStationId, graph, effCenter.centerId, skipBorderTable);
        }
        if (borderToCenter === null) {
          destDelta = 0;
        } else {
          destDelta = borderToCenter - distBorderToDest;
        }
        destCenterKm = totalKm + destDelta;
      }
      return { destBorderStationId, distBorderToDest, destDelta, destCenterKm, destBorderSegIdx };
    }

    let deptDelta = 0;
    let destDelta = 0;
    let deptApplied = false;
    let destApplied = false;
    let displayDeptName = deptStationName;
    let displayDestName = destStationName;
    let deptBorderStationId = null;
    let destBorderStationId = null;
    let deptBorderSegIdx = -1;
    let destBorderSegIdx = -1;
    let distDeptToBorder = 0;
    let distBorderToDest = 0;
    let candidateDeptZone = null;
    let candidateDestZone = null;

    const isSameCityZone = !!(deptCityZone && destCityZone && deptCityZone.id === destCityZone.id);
    const isSameYamanote = !!(isDeptYamanote && isDestYamanote);

    // A. 同一特定都区市内発着 (第86条)
    if (isSameCityZone && !hasExplicitShinkansenWhollyInZone(deptCityZone, 'dept') && !hasExplicitShinkansenWhollyInZone(deptCityZone, 'dest')) {
      const trans = getZoneTransitions(deptCityZone);
      if (trans.length === 3 && trans[0] === 'IN' && trans[1] === 'OUT' && trans[2] === 'IN') {
        const dInfo = calcDeptBorder(deptCityZone);
        const aInfo = calcDestBorder(deptCityZone);
        const centerFareKm = totalKm + dInfo.deptDelta + aInfo.destDelta;
        if (centerFareKm > 200.0) {
          deptApplied = true;
          destApplied = true;
          candidateDeptZone = deptCityZone;
          candidateDestZone = deptCityZone;
          displayDeptName = deptCityZone.displayName;
          displayDestName = deptCityZone.displayName;
          deptDelta = dInfo.deptDelta;
          destDelta = aInfo.destDelta;
          deptBorderStationId = dInfo.deptBorderStationId;
          destBorderStationId = aInfo.destBorderStationId;
          deptBorderSegIdx = dInfo.deptBorderSegIdx;
          destBorderSegIdx = aInfo.destBorderSegIdx;
          distDeptToBorder = dInfo.distDeptToBorder;
          distBorderToDest = aInfo.distBorderToDest;
        }
      }
    }

    // B. 同一東京山手線内発着 (第87条) (都区市内が未適用の場合)
    if (!deptApplied && !destApplied && isSameYamanote && !hasExplicitShinkansenWhollyInZone(yamanoteZone, 'dept') && !hasExplicitShinkansenWhollyInZone(yamanoteZone, 'dest')) {
      const trans = getZoneTransitions(yamanoteZone);
      if (trans.length === 3 && trans[0] === 'IN' && trans[1] === 'OUT' && trans[2] === 'IN') {
        const dInfo = calcDeptBorder(yamanoteZone);
        const aInfo = calcDestBorder(yamanoteZone);
        const centerFareKm = totalKm + dInfo.deptDelta + aInfo.destDelta;
        if (centerFareKm > 100.0 && centerFareKm <= 200.0) {
          deptApplied = true;
          destApplied = true;
          candidateDeptZone = yamanoteZone;
          candidateDestZone = yamanoteZone;
          displayDeptName = yamanoteZone.displayName;
          displayDestName = yamanoteZone.displayName;
          deptDelta = dInfo.deptDelta;
          destDelta = aInfo.destDelta;
          deptBorderStationId = dInfo.deptBorderStationId;
          destBorderStationId = aInfo.destBorderStationId;
          deptBorderSegIdx = dInfo.deptBorderSegIdx;
          destBorderSegIdx = aInfo.destBorderSegIdx;
          distDeptToBorder = dInfo.distDeptToBorder;
          distBorderToDest = aInfo.distBorderToDest;
        }
      }
    }

    // C. 異なるゾーンまたは片側ゾーン発着
    if (!deptApplied && !destApplied) {
      const deptCityEligible = !isSameCityZone && !!deptCityZone && !isZoneReentry(deptCityZone, true, false) && !hasExplicitShinkansenWhollyInZone(deptCityZone, 'dept');
      const destCityEligible = !isSameCityZone && !!destCityZone && !isZoneReentry(destCityZone, false, true) && !hasExplicitShinkansenWhollyInZone(destCityZone, 'dest');

      if (deptCityEligible && destCityEligible) {
        // 異なる特定都区市内相互発着は中心駅間営業キロが200kmを超える場合に限り両端適用（第86条第1項）
        const dInfo = calcDeptBorder(deptCityZone);
        const aInfo = calcDestBorder(destCityZone);
        const bothCenterKm = totalKm + dInfo.deptDelta + aInfo.destDelta;
        if (bothCenterKm > 200.0) {
          deptApplied = true;
          candidateDeptZone = deptCityZone;
          displayDeptName = deptCityZone.displayName;
          deptDelta = dInfo.deptDelta;
          deptBorderStationId = dInfo.deptBorderStationId;
          deptBorderSegIdx = dInfo.deptBorderSegIdx;
          distDeptToBorder = dInfo.distDeptToBorder;

          destApplied = true;
          candidateDestZone = destCityZone;
          displayDestName = destCityZone.displayName;
          destDelta = aInfo.destDelta;
          destBorderStationId = aInfo.destBorderStationId;
          destBorderSegIdx = aInfo.destBorderSegIdx;
          distBorderToDest = aInfo.distBorderToDest;
        }
      } else {
        if (deptCityEligible) {
          const dInfo = calcDeptBorder(deptCityZone);
          if (dInfo.deptCenterKm > 200.0) {
            deptApplied = true;
            candidateDeptZone = deptCityZone;
            displayDeptName = deptCityZone.displayName;
            deptDelta = dInfo.deptDelta;
            deptBorderStationId = dInfo.deptBorderStationId;
            deptBorderSegIdx = dInfo.deptBorderSegIdx;
            distDeptToBorder = dInfo.distDeptToBorder;
          }
        }
        if (destCityEligible) {
          const aInfo = calcDestBorder(destCityZone);
          if (aInfo.destCenterKm > 200.0) {
            destApplied = true;
            candidateDestZone = destCityZone;
            displayDestName = destCityZone.displayName;
            destDelta = aInfo.destDelta;
            destBorderStationId = aInfo.destBorderStationId;
            destBorderSegIdx = aInfo.destBorderSegIdx;
            distBorderToDest = aInfo.distBorderToDest;
          }
        }
      }

      // 同一特定都区市内（東京都区内）でも200km以下不成立かつ片側のみ山手線内の場合は第87条判定へフォールバック可能
      if (!deptApplied && !isSameYamanote && isDeptYamanote && !isZoneReentry(yamanoteZone, true, false) && !hasExplicitShinkansenWhollyInZone(yamanoteZone, 'dept')) {
        const yInfo = calcDeptBorder(yamanoteZone);
        if (yInfo.deptCenterKm > 100.0 && yInfo.deptCenterKm <= 200.0) {
          deptApplied = true;
          candidateDeptZone = yamanoteZone;
          displayDeptName = yamanoteZone.displayName;
          deptDelta = yInfo.deptDelta;
          deptBorderStationId = yInfo.deptBorderStationId;
          deptBorderSegIdx = yInfo.deptBorderSegIdx;
          distDeptToBorder = yInfo.distDeptToBorder;
        }
      }
      if (!destApplied && !isSameYamanote && isDestYamanote && !isZoneReentry(yamanoteZone, false, true) && !hasExplicitShinkansenWhollyInZone(yamanoteZone, 'dest')) {
        const yInfo = calcDestBorder(yamanoteZone);
        if (yInfo.destCenterKm > 100.0 && yInfo.destCenterKm <= 200.0) {
          destApplied = true;
          candidateDestZone = yamanoteZone;
          displayDestName = yamanoteZone.displayName;
          destDelta = yInfo.destDelta;
          destBorderStationId = yInfo.destBorderStationId;
          destBorderSegIdx = yInfo.destBorderSegIdx;
          distBorderToDest = yInfo.distBorderToDest;
        }
      }
    }

    // 両方適用時の正確な基準キロ合算 (旅規第86条・第87条 中心駅間営業キロ)
    let fareBasisKm = totalKm;
    if (deptApplied && destApplied) {
      fareBasisKm = totalKm + deptDelta + destDelta;
    } else if (deptApplied) {
      fareBasisKm = totalKm + deptDelta;
    } else if (destApplied) {
      fareBasisKm = totalKm + destDelta;
    }

    return {
      displayDeptName: displayDeptName,
      displayDestName: displayDestName,
      fareBasisKm: Math.round(fareBasisKm * 10) / 10,
      deptZone: deptApplied ? candidateDeptZone : null,
      destZone: destApplied ? candidateDestZone : null,
      deptApplied: deptApplied,
      destApplied: destApplied,
      deptDelta: deptDelta,
      destDelta: destDelta,
      deptBorderStationId: deptBorderStationId,
      destBorderStationId: destBorderStationId,
      deptBorderSegIdx: deptBorderSegIdx,
      destBorderSegIdx: destBorderSegIdx,
      deptBorderToCenter: deptBorderStationId ? Math.max(0, Math.round((deptDelta + distDeptToBorder) * 10) / 10) : 0,
      destBorderToCenter: destBorderStationId ? Math.max(0, Math.round((destDelta + distBorderToDest) * 10) / 10) : 0,
      distDeptToBorder: distDeptToBorder,
      distBorderToDest: distBorderToDest
    };
  }

  /**
   * 旅規第85条第1項: 跨線加算額の厳密差額算出
   * 当該会社線内の乗車区間に対する単独運賃 − 同一キロに対する本州3社基準額
   */
  function calculateCompanyAddOn(company, trunkKm, localKm) {
    const tTenths = Math.round((trunkKm || 0) * 10);
    const lTenths = Math.round((localKm || 0) * 10);
    const totalTenths = tTenths + lTenths;
    if (totalTenths <= 0) return 0;

    const roundedTotal = Math.ceil(totalTenths / 10);
    const convLocalTenths = Math.round((lTenths * 11) / 10);
    const giseiTotalKm = Math.ceil((tTenths + convLocalTenths) / 10);

    let aloneFare = 0;
    let honshuRefFare = 0;

    if (lTenths <= 0) {
      // 幹線のみ
      aloneFare = calculateBaseFare(tTenths / 10, { company, isInterCompany: false, isLocalOnly: false });
      honshuRefFare = calculateCentralWestBaseFare(Math.ceil(tTenths / 10));
    } else if (tTenths <= 0) {
      // 地方交通線のみ
      const isGiseiComp = (company === 'shikoku' || company === 'kyushu');
      aloneFare = calculateBaseFare(
        isGiseiComp ? giseiTotalKm : roundedTotal,
        { company, isInterCompany: false, isLocalOnly: true, salesKmRounded: roundedTotal }
      );
      if (roundedTotal <= 10 && FareRulesData && FareRulesData.LOCAL_UNDER_10KM_TABLES) {
        honshuRefFare = lookupFareTable(FareRulesData.LOCAL_UNDER_10KM_TABLES.west, roundedTotal);
      } else if (FareRulesData && typeof FareRulesData.calculateLocalOnlyOver10Fare === 'function') {
        honshuRefFare = FareRulesData.calculateLocalOnlyOver10Fare('west', roundedTotal);
      } else {
        honshuRefFare = calculateCentralWestBaseFare(giseiTotalKm);
      }
    } else {
      // 幹地混在
      if (company === 'kyushu') {
        if (giseiTotalKm <= 10) {
          // 第85条第1項第4号ハただし書: 運賃計算キロ10km以下に限り第84条の5第2号 − 第84条第1号
          aloneFare = calculateKyushuBaseFare(giseiTotalKm);
          honshuRefFare = calculateCentralWestBaseFare(giseiTotalKm);
        } else {
          // 第85条第1項第4号ロ: 11km以上は第81条の5 − 第81条
          aloneFare = calculateBaseFare(giseiTotalKm, { company, isInterCompany: false, isLocalOnly: false, isMixedGisei: true });
          honshuRefFare = calculateCentralWestBaseFare(giseiTotalKm);
        }
      } else if (roundedTotal <= 10 && FareRulesData && FareRulesData.LOCAL_UNDER_10KM_TABLES) {
        if (company === 'shikoku') {
          aloneFare = calculateShikokuBaseFare(giseiTotalKm);
          honshuRefFare = lookupFareTable(FareRulesData.LOCAL_UNDER_10KM_TABLES.west, roundedTotal);
        } else {
          aloneFare = lookupFareTable(FareRulesData.LOCAL_UNDER_10KM_TABLES[company] || FareRulesData.LOCAL_UNDER_10KM_TABLES.west, roundedTotal);
          honshuRefFare = lookupFareTable(FareRulesData.LOCAL_UNDER_10KM_TABLES.west, roundedTotal);
        }
      } else {
        aloneFare = calculateBaseFare(giseiTotalKm, { company, isInterCompany: false, isLocalOnly: false, isMixedGisei: true });
        honshuRefFare = calculateCentralWestBaseFare(giseiTotalKm);
      }
    }
    return Math.max(0, aloneFare - honshuRefFare);
  }

  /**
   * 普通旅客運賃の計算 (大人・片道)
   * 2026年3月14日改定・通算加算方式対応 & JR6社・地方交通線完全対応
   */
  function calculateBaseFare(km, options = {}) {
    if (km <= 0) return 0;
    const roundedKm = Math.ceil(km);
    const company = options.company || 'east';
    const isInterCompany = !!options.isInterCompany;
    const isLocalOnly = !!options.isLocalOnly;
    const isDenshaTokuteiOnly = !!options.isDenshaTokuteiOnly;
    const salesKmRounded = options.salesKmRounded || roundedKm;

    const eastKm = options.eastKm || 0;
    const hokkaidoKm = options.hokkaidoKm || 0;
    const shikokuKm = options.shikokuKm || 0;
    const kyushuKm = options.kyushuKm || 0;

    // 1. 跨線利用 (通算加算方式・第85条第1項 厳密差額算出)
    if (isInterCompany && !isDenshaTokuteiOnly) {
      // 地方交通線単独または幹線＋地方混在で合計営業キロ10km以下の場合、基準額は地方交通線10km以下表を適用 (旅規第84条・第85条)
      const useLocalUnder10Base = (
        (isLocalOnly || !!options.isMixedUnder10km) &&
        roundedKm <= 10 &&
        FareRulesData &&
        FareRulesData.LOCAL_UNDER_10KM_TABLES
      );
      const under10BaseCompany = (options.centralKm > 0 || company === 'central') ? 'central' : 'west';
      let baseAmount;
      if (useLocalUnder10Base) {
        baseAmount = lookupFareTable(FareRulesData.LOCAL_UNDER_10KM_TABLES[under10BaseCompany] || FareRulesData.LOCAL_UNDER_10KM_TABLES.west, roundedKm);
      } else if (isLocalOnly && roundedKm > 10 && FareRulesData && typeof FareRulesData.calculateLocalOnlyOver10Fare === 'function') {
        baseAmount = FareRulesData.calculateLocalOnlyOver10Fare(under10BaseCompany, roundedKm);
      } else {
        baseAmount = calculateCentralWestBaseFare(roundedKm);
      }
      const eastAddOn = eastKm > 0 ? calculateCompanyAddOn('east', options.eastTrunkKm !== undefined ? options.eastTrunkKm : eastKm, options.eastLocalKm || 0) : 0;
      const hokkaidoAddOn = hokkaidoKm > 0 ? calculateCompanyAddOn('hokkaido', options.hokkaidoTrunkKm !== undefined ? options.hokkaidoTrunkKm : hokkaidoKm, options.hokkaidoLocalKm || 0) : 0;
      const shikokuAddOn = shikokuKm > 0 ? calculateCompanyAddOn('shikoku', options.shikokuTrunkKm !== undefined ? options.shikokuTrunkKm : shikokuKm, options.shikokuLocalKm || 0) : 0;
      const kyushuAddOn = kyushuKm > 0 ? calculateCompanyAddOn('kyushu', options.kyushuTrunkKm !== undefined ? options.kyushuTrunkKm : kyushuKm, options.kyushuLocalKm || 0) : 0;

      return baseAmount + eastAddOn + hokkaidoAddOn + shikokuAddOn + kyushuAddOn;
    }

    // 2. JR西日本 電車特定区間 (第78条・第80条連携: 101km以上も公式賃率で計算、大阪環状線統合済み)
    if (isDenshaTokuteiOnly) {
      if (FareRulesData && FareRulesData.calculateWestDenshaBaseFare) {
        return FareRulesData.calculateWestDenshaBaseFare(roundedKm);
      }
      if (FareRulesData && FareRulesData.WEST_DENSHA_TOKUTEI_TABLE) {
        return lookupFareTable(FareRulesData.WEST_DENSHA_TOKUTEI_TABLE, roundedKm);
      }
    }

    // 3. 地方交通線単独・混在の特例 (旅規第84条〜第84条の5・第77条の6〜10)
    if (company === 'kyushu' && (isLocalOnly || !!options.isMixedGisei)) {
      if (roundedKm === 4 && salesKmRounded === 3) return 210;
      if (roundedKm === 11 && salesKmRounded === 10) return 320;
      if (isLocalOnly && salesKmRounded >= 11 && FareRulesData && FareRulesData.lookupKyushuLocalOver10SpecialFare) {
        const sp = FareRulesData.lookupKyushuLocalOver10SpecialFare(roundedKm, salesKmRounded);
        if (sp !== null) return sp;
      }
      return calculateKyushuBaseFare(roundedKm);
    }

    if (company === 'shikoku' && (isLocalOnly || !!options.isMixedGisei)) {
      return calculateShikokuBaseFare(roundedKm);
    }

    if (isLocalOnly) {
      if (roundedKm <= 10 && FareRulesData && FareRulesData.LOCAL_UNDER_10KM_TABLES && FareRulesData.LOCAL_UNDER_10KM_TABLES[company]) {
        return lookupFareTable(FareRulesData.LOCAL_UNDER_10KM_TABLES[company], roundedKm);
      }
      if (roundedKm > 10 && FareRulesData && typeof FareRulesData.calculateLocalOnlyOver10Fare === 'function') {
        const localOver10Fare = FareRulesData.calculateLocalOnlyOver10Fare(company, roundedKm);
        if (localOver10Fare !== null) return localOver10Fare;
      }
      return calculateBaseFare(roundedKm, {
        company: company,
        isInterCompany: false,
        isLocalOnly: false,
        isDenshaTokuteiOnly: false
      });
    }

    // 4. 幹線単独利用
    if (company === 'east') {
      for (const row of JREAST_BASE_FARE_TABLE) {
        if (roundedKm <= row.maxKm) return row.ticket;
      }
      // 第77条の3: 1001km以上直接計算 (第1地帯16.96円・第2地帯13.45円・第3地帯7.05円、100円単位四捨五入＋消費税10%整数演算)
      const step = Math.ceil((roundedKm - 600) / 40);
      const midKm = 600 + (step * 40 - 20);
      const calcBase = (300 * 16.96) + (300 * 13.45) + ((midKm - 600) * 7.05);
      const base = Math.round(calcBase / 100) * 100;
      return base + (base / 10);
    }

    if (company === 'central') {
      return calculateCentralWestBaseFare(roundedKm);
    }

    if (company === 'west') {
      return calculateCentralWestBaseFare(roundedKm);
    }

    if (company === 'hokkaido') {
      return calculateHokkaidoBaseFare(roundedKm);
    }

    if (company === 'shikoku') {
      return calculateShikokuBaseFare(roundedKm);
    }

    if (company === 'kyushu') {
      return calculateKyushuBaseFare(roundedKm);
    }

    return calculateCentralWestBaseFare(roundedKm);
  }

  /**
   * 経路セグメント配列から会社別・幹地別・駅リスト・生営業キロを集計する共通ヘルパー
   */
  function computeSegmentBreakdown(segs, stations) {
    let eastKm = 0;
    let centralKm = 0;
    let westKm = 0;
    let hokkaidoKm = 0;
    let shikokuKm = 0;
    let kyushuKm = 0;
    const companyTrunkKms = { east: 0, central: 0, west: 0, hokkaido: 0, shikoku: 0, kyushu: 0 };
    const companyLocalKms = { east: 0, central: 0, west: 0, hokkaido: 0, shikoku: 0, kyushu: 0 };
    let trunkKm = 0;
    let localKm = 0;
    let hasTokaidoShinkansen = false;
    let rawTenths = 0;
    const stationIds = [];

    (segs || []).forEach((seg, idx) => {
      const segKm = seg.dist !== undefined ? seg.dist : (seg.km || 0);
      rawTenths += Math.round(segKm * 10);
      if (idx === 0 && seg.from) stationIds.push(seg.from);
      if (seg.to) stationIds.push(seg.to);

      const comp = getLineCompany(seg.lineId, seg.lineName, seg.from, seg.to, stations);
      if (comp === 'east') eastKm += segKm;
      else if (comp === 'central') centralKm += segKm;
      else if (comp === 'west') westKm += segKm;
      else if (comp === 'hokkaido') hokkaidoKm += segKm;
      else if (comp === 'shikoku') shikokuKm += segKm;
      else if (comp === 'kyushu') kyushuKm += segKm;

      if (seg.lineId === 'shinkansen-tokaido' || seg.lineName === '東海道新幹線') {
        hasTokaidoShinkansen = true;
      }

      const isLocal = FareRulesData ? FareRulesData.isLocalLineSegment(seg.lineId, seg.from, seg.to, stations) : false;
      if (isLocal) {
        localKm += segKm;
        if (companyLocalKms[comp] !== undefined) companyLocalKms[comp] += segKm;
      } else {
        trunkKm += segKm;
        if (companyTrunkKms[comp] !== undefined) companyTrunkKms[comp] += segKm;
      }
    });

    for (const c of Object.keys(companyTrunkKms)) {
      companyTrunkKms[c] = Math.round(companyTrunkKms[c] * 10) / 10;
      companyLocalKms[c] = Math.round(companyLocalKms[c] * 10) / 10;
    }

    return {
      rawKm: rawTenths / 10,
      companyKms: { east: eastKm, central: centralKm, west: westKm, hokkaido: hokkaidoKm, shikoku: shikokuKm, kyushu: kyushuKm },
      companyTrunkKms: companyTrunkKms,
      companyLocalKms: companyLocalKms,
      trunkKm: trunkKm,
      localKm: localKm,
      hasTokaidoShinkansen: hasTokaidoShinkansen,
      stationIds: stationIds
    };
  }

  function addCompanyKm(companyKms, comp, delta) {
    if (!comp || companyKms[comp] === undefined) return;
    companyKms[comp] = Math.max(0, Math.round((companyKms[comp] + delta) * 10) / 10);
  }

  function addCompanySplitKm(companyTrunkKms, companyLocalKms, comp, trunkDelta, localDelta) {
    if (!comp || companyTrunkKms[comp] === undefined) return;
    let t = Math.round((companyTrunkKms[comp] + (trunkDelta || 0)) * 10) / 10;
    let l = Math.round((companyLocalKms[comp] + (localDelta || 0)) * 10) / 10;
    if (t < 0) {
      l = Math.round((l + t) * 10) / 10;
      t = 0;
    }
    if (l < 0) {
      t = Math.round((t + l) * 10) / 10;
      l = 0;
    }
    companyTrunkKms[comp] = Math.max(0, t);
    companyLocalKms[comp] = Math.max(0, l);
  }

  /**
   * Stage 3 Steps 2〜4 (分岐駅・特定列車控除 -> 第69条 -> 第70条) を指定セグメント列に順適用
   */
  function evaluateSteps2to4(segments, sections, stations, graph, branchExemptions = [], options = {}, fallbackArt70Km = 0) {
    const breakdown = computeSegmentBreakdown(segments, stations);
    const companyKms = { ...breakdown.companyKms };
    const companyTrunkKms = { ...breakdown.companyTrunkKms };
    const companyLocalKms = { ...breakdown.companyLocalKms };
    let effectiveTrunkKm = breakdown.trunkKm;
    let effectiveLocalKm = breakdown.localKm;

    // Step 2: 分岐駅通過特例・特定列車折り返し特例 (第160条の4 / 6)
    const branchList = Array.isArray(branchExemptions) ? branchExemptions : [];
    let branchShortenKm = 0;
    if (branchList.length > 0) {
      branchList.forEach(ex => {
        const sKm = ex.shortenKm || 0;
        if (sKm <= 0) return;
        branchShortenKm = Math.round((branchShortenKm + sKm) * 10) / 10;
        if (ex.isLocal) {
          effectiveLocalKm = Math.max(0, Math.round((effectiveLocalKm - sKm) * 10) / 10);
        } else {
          effectiveTrunkKm = Math.max(0, Math.round((effectiveTrunkKm - sKm) * 10) / 10);
        }
        if (ex.companyDeductions) {
          Object.entries(ex.companyDeductions).forEach(([comp, cKm]) => {
            if (cKm > 0) {
              addCompanyKm(companyKms, comp, -cKm);
              addCompanySplitKm(companyTrunkKms, companyLocalKms, comp, ex.isLocal ? 0 : -cKm, ex.isLocal ? -cKm : 0);
            }
          });
        } else if (ex.company) {
          addCompanyKm(companyKms, ex.company, -sKm);
          addCompanySplitKm(companyTrunkKms, companyLocalKms, ex.company, ex.isLocal ? 0 : -sKm, ex.isLocal ? -sKm : 0);
        }
      });
    }

    // Step 3: 旅規第69条 (特定区間最短キロ)
    const art69Result = evaluateArticle69Rules(segments, sections, stations);
    effectiveTrunkKm += art69Result.trunkDelta;
    effectiveLocalKm += art69Result.localDelta;
    if (art69Result.appliedCorridors && art69Result.appliedCorridors.length > 0) {
      art69Result.appliedCorridors.forEach(c => {
        if (c.company) {
          if (c.shortenKm > 0) addCompanyKm(companyKms, c.company, -c.shortenKm);
          addCompanySplitKm(companyTrunkKms, companyLocalKms, c.company, c.trunkDelta || 0, c.localDelta || 0);
        }
      });
    }

    // Step 4: 旅規第70条 (東京付近太線区間短縮: 第69条・分岐駅特例控除後の残余短縮のみ適用)
    let art70Result = evaluateArticle70Rules(segments, stations, graph, branchList, art69Result.appliedCorridors, options);
    if (!graph && !art70Result.applied && fallbackArt70Km > 0) {
      art70Result = { applied: true, shortenKm: fallbackArt70Km, appliedBlocks: [] };
    }
    if (art70Result.shortenKm > 0) {
      effectiveTrunkKm = Math.max(0, Math.round((effectiveTrunkKm - art70Result.shortenKm) * 10) / 10);
      addCompanyKm(companyKms, 'east', -art70Result.shortenKm);
      addCompanySplitKm(companyTrunkKms, companyLocalKms, 'east', -art70Result.shortenKm, 0);
    }

    effectiveTrunkKm = Math.max(0, Math.round(effectiveTrunkKm * 10) / 10);
    effectiveLocalKm = Math.max(0, Math.round(effectiveLocalKm * 10) / 10);
    const postArt70Km = Math.max(
      0,
      Math.round((breakdown.rawKm - branchShortenKm - art69Result.totalShortenKm - art70Result.shortenKm) * 10) / 10
    );

    return {
      rawKm: breakdown.rawKm,
      postArt70Km: postArt70Km,
      companyKms: companyKms,
      companyTrunkKms: companyTrunkKms,
      companyLocalKms: companyLocalKms,
      effectiveTrunkKm: effectiveTrunkKm,
      effectiveLocalKm: effectiveLocalKm,
      hasTokaidoShinkansen: breakdown.hasTokaidoShinkansen,
      stationIds: breakdown.stationIds,
      branchExemptions: branchList,
      branchShortenKm: branchShortenKm,
      art69Result: art69Result,
      art70Result: art70Result
    };
  }

  const ZONE_COMPANY_MAP = {
    tokyo: 'east',
    yamanote: 'east',
    yokohama: 'east',
    sendai: 'east',
    nagoya: 'central',
    kyoto: 'west',
    osaka: 'west',
    kobe: 'west',
    hiroshima: 'west',
    sapporo: 'hokkaido',
    kitakyushu: 'kyushu',
    fukuoka: 'kyushu'
  };

  /**
   * Stage 3 Step 5: 特定都区市内・山手線内適用時の会社別・幹地別キロ同期補正
   */
  function stripAndReplaceZoneEndpoint(
    side, workingSegments, zoneResult, state, stations, fallbackComp
  ) {
    const isDept = (side === 'dept');
    const applied = isDept ? zoneResult.deptApplied : zoneResult.destApplied;
    const zone = isDept ? zoneResult.deptZone : zoneResult.destZone;
    const borderSegIdx = isDept ? zoneResult.deptBorderSegIdx : zoneResult.destBorderSegIdx;
    if (!applied || !zone || borderSegIdx < 0 || borderSegIdx >= workingSegments.length) return;

    const borderSeg = workingSegments[borderSegIdx];
    const borderStId = isDept ? zoneResult.deptBorderStationId : zoneResult.destBorderStationId;
    const borderStName = stations[borderStId] ? stations[borderStId].name : borderStId;
    const borderToCenter = isDept ? (zoneResult.deptBorderToCenter || 0) : (zoneResult.destBorderToCenter || 0);

    const isInsideTrimRange = (idx) => (isDept ? idx < borderSegIdx : idx > borderSegIdx);
    const isRuleInsideTrimRange = (rule) => (
      isDept
        ? (typeof rule.endSegIdx === 'number' && rule.endSegIdx < borderSegIdx)
        : (typeof rule.startSegIdx === 'number' && rule.startSegIdx > borderSegIdx)
    );

    // 除去区間内に含まれていた Step 2〜4 の控除を戻してから、生セグメントを控除する
    state.branchExemptions.forEach(ex => {
      if (!isRuleInsideTrimRange(ex)) return;
      const sKm = ex.shortenKm || 0;
      if (sKm > 0) {
        if (ex.isLocal) state.effectiveLocalKm += sKm;
        else state.effectiveTrunkKm += sKm;
      }
      if (ex.companyDeductions) {
        Object.entries(ex.companyDeductions).forEach(([comp, cKm]) => {
          if (cKm > 0) {
            addCompanyKm(state.companyKms, comp, cKm);
            addCompanySplitKm(state.companyTrunkKms, state.companyLocalKms, comp, ex.isLocal ? 0 : cKm, ex.isLocal ? cKm : 0);
          }
        });
      } else if (ex.company) {
        addCompanyKm(state.companyKms, ex.company, sKm);
        addCompanySplitKm(state.companyTrunkKms, state.companyLocalKms, ex.company, ex.isLocal ? 0 : sKm, ex.isLocal ? sKm : 0);
      }
    });

    (state.art69Result.appliedCorridors || []).forEach(c => {
      if (!isRuleInsideTrimRange(c)) return;
      state.effectiveTrunkKm -= (c.trunkDelta || 0);
      state.effectiveLocalKm -= (c.localDelta || 0);
      if (c.company) {
        if (c.shortenKm > 0) addCompanyKm(state.companyKms, c.company, c.shortenKm);
        addCompanySplitKm(state.companyTrunkKms, state.companyLocalKms, c.company, -(c.trunkDelta || 0), -(c.localDelta || 0));
      }
    });

    (state.art70Result.appliedBlocks || []).forEach(b => {
      if (!isRuleInsideTrimRange(b)) return;
      if (b.shortenKm > 0) {
        state.effectiveTrunkKm += b.shortenKm;
        addCompanyKm(state.companyKms, 'east', b.shortenKm);
        addCompanySplitKm(state.companyTrunkKms, state.companyLocalKms, 'east', b.shortenKm, 0);
      }
    });

    for (let i = 0; i < workingSegments.length; i++) {
      if (!isInsideTrimRange(i)) continue;
      const seg = workingSegments[i];
      const segKm = seg.dist !== undefined ? seg.dist : (seg.km || 0);
      const comp = getLineCompany(seg.lineId, seg.lineName, seg.from, seg.to, stations);
      addCompanyKm(state.companyKms, comp, -segKm);
      const isLocal = FareRulesData ? FareRulesData.isLocalLineSegment(seg.lineId, seg.from, seg.to, stations) : false;
      addCompanySplitKm(state.companyTrunkKms, state.companyLocalKms, comp, isLocal ? 0 : -segKm, isLocal ? -segKm : 0);
      // 第69条等で既に幹地転換済みの場合は残高から溢れた分をもう一方へ相殺し、クランプによるキロ消失を防ぐ
      if (isLocal) {
        const fromLocal = Math.min(Math.max(0, state.effectiveLocalKm), segKm);
        const fromTrunk = segKm - fromLocal;
        state.effectiveLocalKm -= fromLocal;
        state.effectiveTrunkKm -= fromTrunk;
      } else {
        const fromTrunk = Math.min(Math.max(0, state.effectiveTrunkKm), segKm);
        const fromLocal = segKm - fromTrunk;
        state.effectiveTrunkKm -= fromTrunk;
        state.effectiveLocalKm -= fromLocal;
      }
    }

    let endpointComp = ZONE_COMPANY_MAP[zone.id] || fallbackComp;
    // 特例: 東京都区内・山手線内で境界駅が「品川」かつ境界エッジが東海道新幹線の場合、中心駅(東京)〜品川はJR東海(central)に帰属
    if (
      (zone.id === 'tokyo' || zone.id === 'yamanote') &&
      (borderStName === '品川' || borderStId === 'shinagawa') &&
      borderSeg &&
      (borderSeg.lineId === 'shinkansen-tokaido' || borderSeg.lineName === '東海道新幹線')
    ) {
      endpointComp = 'central';
    }
    addCompanyKm(state.companyKms, endpointComp, borderToCenter);
    addCompanySplitKm(state.companyTrunkKms, state.companyLocalKms, endpointComp, borderToCenter, 0);
    state.effectiveTrunkKm += borderToCenter;
    state.effectiveTrunkKm = Math.max(0, Math.round(state.effectiveTrunkKm * 10) / 10);
    state.effectiveLocalKm = Math.max(0, Math.round(state.effectiveLocalKm * 10) / 10);
  }

  /**
   * 総合判定メインAPI (JR普通乗車券・片道マルス券規則完全準拠: Stage 3 単一方向パイプライン + Stage 4)
   */
  function evaluateRouteFareAndRules(routeResult, stations = {}, lines = [], options = {}) {
    if (!routeResult || !routeResult.success) {
      return null;
    }

    if (!stations || Object.keys(stations).length === 0) {
      if (typeof window !== 'undefined' && (window.STATIONS || window.JR_STATIONS)) {
        stations = window.STATIONS || window.JR_STATIONS;
      } else if (typeof require !== 'undefined') {
        try {
          stations = require('./data/build-data.js').JR_STATIONS;
        } catch (e) {
          try { stations = require('./jr-map/data/build-data.js').JR_STATIONS; } catch (e2) {}
        }
      }
    }
    stations = stations || {};

    const sections = routeResult.sections || [];
    const fullSegments = routeResult.fullSegments || sections;
    const deptId = routeResult.deptId;
    const destId = routeResult.destId;
    const deptName = routeResult.deptName || (stations[deptId] ? stations[deptId].name : deptId);
    const destName = routeResult.destName || (stations[destId] ? stations[destId].name : destId);
    const allStationIds = routeResult.allStationIds || [];
    const lineRuns = routeResult.lineRuns || [];
    const isLoopRoute = (deptId === destId);
    const graph = routeResult.graph || options.graph;
    const originalBranchExemptions = Array.isArray(routeResult.branchExemptions) ? routeResult.branchExemptions : [];

    // =========================================================================
    // Stage 3: 営業キロ補正パイプライン (単一方向: 近郊 -> 分岐 -> 69条 -> 70条 -> 86/87条)
    // =========================================================================
    const appliedRules = [];

    // Step 1: 大都市近郊区間完結判定 & 最短経路セグメント置換 (旅規第157条第2項)
    const suburbanInfo = evaluateSuburbanArea(sections, allStationIds, stations, lines, fullSegments);
    const actualSteps = evaluateSteps2to4(
      fullSegments,
      sections,
      stations,
      graph,
      originalBranchExemptions,
      options,
      routeResult.article70ShortenKm || 0
    );

    const actualRouteTotalKm = fullSegments.length > 0
      ? actualSteps.postArt70Km
      : (routeResult.totalKm || 0);

    if (suburbanInfo.isSuburbanOnly && isLoopRoute) {
      appliedRules.push({
        step: 1,
        ruleId: 'B-03',
        code: 'SUBURBAN_LOOP_UNAVAILABLE',
        label: `大都市近郊区間内完結・発着同一駅（${suburbanInfo.areaName}・発売不可）`,
        deltaKm: -actualSteps.rawKm,
        basisKmAfter: 0
      });

      const marsRouteCount = lineRuns.length > 0 ? lineRuns.length : (sections.length > 0 ? sections.length : 1);
      const isMarsIssuable = (marsRouteCount <= 16);
      const loopNote = '【大都市近郊区間特例】近郊区間内完結のため、発着区間の最短営業キロ（0km・0円）が適用され、同一駅発着の片道乗車券は発売されません。';
      const stopoverInfo = evaluateStopover(0, true, true, suburbanInfo.hasShinkansen, suburbanInfo.shinkansenBypassed, actualSteps.hasTokaidoShinkansen, originalBranchExemptions);

      return {
        totalKm: actualRouteTotalKm,
        fareKm: 0.0,
        trunkKm: 0.0,
        localKm: 0.0,
        fareBasisKm: 0.0,
        effectiveBasisKm: 0.0,
        displayDeptName: deptName,
        displayDestName: destName,
        deptZoneApplied: false,
        destZoneApplied: false,
        deptZone: null,
        destZone: null,
        deptBorderStationId: null,
        destBorderStationId: null,
        isAvailable: false,
        baseFare: 0,
        adultFare: 0,
        childFare: 0,
        studentFare: 0,
        isStudentEligible: false,
        isEast2026Revision: true,
        primaryCompany: 'east',
        isInterCompany: false,
        eastKm: 0,
        centralKm: 0,
        westKm: 0,
        hokkaidoKm: 0,
        shikokuKm: 0,
        kyushuKm: 0,
        article69Applied: false,
        article69Details: [],
        article70Applied: false,
        article70ShortenKm: 0,
        actualRouteArticle70Applied: actualSteps.art70Result.applied,
        actualRouteArticle70ShortenKm: actualSteps.art70Result.shortenKm,
        hasBranchShortening: originalBranchExemptions.length > 0,
        branchShortenKm: actualSteps.branchShortenKm,
        branchExemptions: originalBranchExemptions.map(ex => ({
          type: ex.type,
          branchStation: ex.branchStation,
          turnaroundStation: ex.turnaroundStation,
          shortenKm: ex.shortenKm,
          company: ex.company,
          label: ex.label,
          nonStopoverStationIds: ex.nonStopoverStationIds || []
        })),
        appliedRules: appliedRules,
        marsRouteCount: marsRouteCount,
        isMarsIssuable: isMarsIssuable,
        marsIssuableStatus: isMarsIssuable
          ? `マルス発券可能（経由線数: ${marsRouteCount} / 16経路以内）`
          : `マルス発券不可・出札補充券対応（経由線数: ${marsRouteCount} / 16経路超過）`,
        hasShinkansen: suburbanInfo.hasShinkansen,
        hasTokaidoShinkansen: actualSteps.hasTokaidoShinkansen,
        isSuburbanOnly: true,
        suburbanAreaName: suburbanInfo.areaName,
        shinkansenBypassed: suburbanInfo.shinkansenBypassed,
        validityDays: 1,
        validityText: '1日間有効 (当日限り)',
        stopoverAllowed: stopoverInfo.allowed,
        stopoverSummary: stopoverInfo.summary,
        stopoverDetail: stopoverInfo.detail,
        isLoopRoute: true,
        loopNote: loopNote
      };
    }

    let workingSegments = fullSegments;
    let workingSections = sections;
    let workingSteps = actualSteps;
    let replacedByShortest = false;

    if (suburbanInfo.isSuburbanOnly && !isLoopRoute) {
      let shortestSegments = Array.isArray(routeResult.directShortestSegments) && routeResult.directShortestSegments.length > 0
        ? routeResult.directShortestSegments
        : null;
      if (!shortestSegments && graph && deptId && destId) {
        shortestSegments = findShortestLegCompat(graph, deptId, destId, {
          allowShinkansen: false,
          useShinkansen: false
        });
      }
      if (shortestSegments && shortestSegments.length > 0) {
        const shortestBreakdown = computeSegmentBreakdown(shortestSegments, stations);
        if (shortestBreakdown.rawKm < actualSteps.rawKm - 1e-9) {
          replacedByShortest = true;
          workingSegments = shortestSegments;
          workingSections = shortestSegments;
          workingSteps = evaluateSteps2to4(workingSegments, workingSections, stations, graph, [], options, 0);
          appliedRules.push({
            step: 1,
            ruleId: 'B-03',
            code: 'SUBURBAN_SHORTEST',
            label: `大都市近郊区間最短経路計算（${suburbanInfo.areaName}）`,
            deltaKm: Math.round((shortestBreakdown.rawKm - actualSteps.rawKm) * 10) / 10,
            basisKmAfter: shortestBreakdown.rawKm
          });
        }
      }
      if (!replacedByShortest) {
        appliedRules.push({
          step: 1,
          ruleId: 'B-03',
          code: 'SUBURBAN_SHORTEST',
          label: `大都市近郊区間内完結（${suburbanInfo.areaName}・当日限り有効）`,
          deltaKm: 0,
          basisKmAfter: workingSteps.rawKm
        });
      }
    }

    let workingStationIds = workingSteps.stationIds.length > 0 ? workingSteps.stationIds : allStationIds;

    // 旅規第88条（大阪・新大阪 ⇔ 姫路以遠）および 第89条（北新地 ⇔ 尼崎以遠 加島経由）起点・経由特例
    let article88Applied = false;
    let article88Side = null;
    let article89Applied = false;
    const preArt88_89State = {
      workingSegments,
      workingSections,
      workingSteps,
      workingStationIds
    };
    if (!isLoopRoute && graph && workingSegments.length >= 2) {
      const carryOverBranchExemptions = (origExemptions, splitNodeIdx, keepAfterSplit, segOffset) => {
        if (!Array.isArray(origExemptions) || origExemptions.length === 0) return [];
        const res = [];
        origExemptions.forEach(ex => {
          if (!ex || typeof ex.startSegIdx !== 'number' || typeof ex.endSegIdx !== 'number') return;
          const insideKept = keepAfterSplit
            ? (ex.startSegIdx >= splitNodeIdx)
            : (ex.endSegIdx < splitNodeIdx);
          if (!insideKept) return;
          res.push({
            ...ex,
            startSegIdx: ex.startSegIdx + segOffset,
            endSegIdx: ex.endSegIdx + segOffset
          });
        });
        return res;
      };
      const osakaId = 'st-fzkz';
      const himejiId = 'himeji';
      const deptIsOsakaPair = (deptName === '新大阪' || deptName === '大阪');
      const destIsOsakaPair = (destName === '新大阪' || destName === '大阪');
      if (deptIsOsakaPair !== destIsOsakaPair) {
        const hNodeIdx = workingStationIds.indexOf(himejiId);
        if (hNodeIdx > 0 && hNodeIdx < workingStationIds.length - 1) {
          const betweenSegs = deptIsOsakaPair ? workingSegments.slice(0, hNodeIdx) : workingSegments.slice(hNodeIdx);
          const isArt88Corridor = betweenSegs.length > 0 && betweenSegs.every(s => (
            s && (s.lineId === 'tokaido-west' || s.lineId === 'sanyo-main' || s.lineId === 'shinkansen-sanyo')
          ));
          const beyondStId = deptIsOsakaPair ? workingStationIds[hNodeIdx + 1] : workingStationIds[hNodeIdx - 1];
          const beyondName = stations[beyondStId] ? stations[beyondStId].name : beyondStId;
          if (isArt88Corridor && beyondName !== '東姫路' && beyondName !== '西明石') {
            const osakaHimejiLeg = findShortestLegCompat(graph, osakaId, himejiId, { allowShinkansen: false, useShinkansen: false });
            if (osakaHimejiLeg && osakaHimejiLeg.length > 0) {
              article88Applied = true;
              article88Side = deptIsOsakaPair ? 'dept' : 'dest';
              if (deptIsOsakaPair) {
                const suffixSegs = workingSegments.slice(hNodeIdx);
                const newSegs = [...osakaHimejiLeg, ...suffixSegs];
                const newActualTenths = newSegs.reduce((s, sg) => s + Math.round((sg.dist !== undefined ? sg.dist : (sg.km || 0)) * 10), 0);
                if (Math.abs(newActualTenths - Math.round(workingSteps.rawKm * 10)) > 0 || deptName === '新大阪') {
                  const carried = carryOverBranchExemptions(workingSteps.branchExemptions, hNodeIdx, true, osakaHimejiLeg.length - hNodeIdx);
                  workingSegments = newSegs;
                  workingSections = newSegs;
                  workingSteps = evaluateSteps2to4(workingSegments, workingSections, stations, graph, carried, options, 0);
                  workingStationIds = workingSteps.stationIds;
                }
              } else {
                const himejiToOsakaLeg = findShortestLegCompat(graph, himejiId, osakaId, { allowShinkansen: false, useShinkansen: false });
                if (himejiToOsakaLeg && himejiToOsakaLeg.length > 0) {
                  const prefixSegs = workingSegments.slice(0, hNodeIdx);
                  const newSegs = [...prefixSegs, ...himejiToOsakaLeg];
                  const newActualTenths = newSegs.reduce((s, sg) => s + Math.round((sg.dist !== undefined ? sg.dist : (sg.km || 0)) * 10), 0);
                  if (Math.abs(newActualTenths - Math.round(workingSteps.rawKm * 10)) > 0 || destName === '新大阪') {
                    const carried = carryOverBranchExemptions(workingSteps.branchExemptions, hNodeIdx, false, 0);
                    workingSegments = newSegs;
                    workingSections = newSegs;
                    workingSteps = evaluateSteps2to4(workingSegments, workingSections, stations, graph, carried, options, 0);
                    workingStationIds = workingSteps.stationIds;
                  }
                }
              }
            }
          }
        }
      }

      // 旅規第89条: 北新地 ⇔ 尼崎以遠(立花・塚口方面) を加島経由で乗車時 → 大阪・塚本経由計算 (第86条大阪市内適用時除く)
      if (!article88Applied && (deptName === '北新地' || destName === '北新地')) {
        const amagasakiId = 'st-g76a';
        const kashimaId = 'st-ekba';
        const tsukamotoId = 'st-flea';
        const aNodeIdx = workingStationIds.indexOf(amagasakiId);
        const kNodeIdx = workingStationIds.indexOf(kashimaId);
        const deptIsKitashinchi = (deptName === '北新地');
        if (deptIsKitashinchi && kNodeIdx > 0 && aNodeIdx === kNodeIdx + 1 && aNodeIdx < workingStationIds.length - 1) {
          const beyondAmaId = workingStationIds[aNodeIdx + 1];
          if (beyondAmaId !== tsukamotoId && beyondAmaId !== kashimaId) {
            const osakaAmaLeg = findShortestLegCompat(graph, osakaId, amagasakiId, { allowShinkansen: false, useShinkansen: false });
            if (osakaAmaLeg && osakaAmaLeg.length > 0) {
              article89Applied = true;
              const carried = carryOverBranchExemptions(workingSteps.branchExemptions, aNodeIdx, true, osakaAmaLeg.length - aNodeIdx);
              const newSegs = [...osakaAmaLeg, ...workingSegments.slice(aNodeIdx)];
              workingSegments = newSegs;
              workingSections = newSegs;
              workingSteps = evaluateSteps2to4(workingSegments, workingSections, stations, graph, carried, options, 0);
              workingStationIds = workingSteps.stationIds;
            }
          }
        } else if (!deptIsKitashinchi && aNodeIdx > 0 && kNodeIdx === aNodeIdx + 1 && kNodeIdx < workingStationIds.length - 1) {
          const beyondAmaId = workingStationIds[aNodeIdx - 1];
          if (beyondAmaId !== tsukamotoId && beyondAmaId !== kashimaId) {
            const amaOsakaLeg = findShortestLegCompat(graph, amagasakiId, osakaId, { allowShinkansen: false, useShinkansen: false });
            if (amaOsakaLeg && amaOsakaLeg.length > 0) {
              article89Applied = true;
              const carried = carryOverBranchExemptions(workingSteps.branchExemptions, aNodeIdx, false, 0);
              const newSegs = [...workingSegments.slice(0, aNodeIdx), ...amaOsakaLeg];
              workingSegments = newSegs;
              workingSections = newSegs;
              workingSteps = evaluateSteps2to4(workingSegments, workingSections, stations, graph, carried, options, 0);
              workingStationIds = workingSteps.stationIds;
            }
          }
        }
      }
    }

    // Step 2〜4 ログ記録
    if (workingSteps.branchShortenKm > 0) {
      const isTurnaroundEx = (t) => (t === 'specific-train-turnaround' || t === 'turnaround');
      const hasTurnaround = workingSteps.branchExemptions.some(ex => isTurnaroundEx(ex.type));
      const hasBranchPass = workingSteps.branchExemptions.some(ex => !isTurnaroundEx(ex.type));
      const branchRuleId = (hasBranchPass && hasTurnaround) ? 'A-05/A-06' : (hasTurnaround ? 'A-06' : 'A-05');
      appliedRules.push({
        step: 2,
        ruleId: branchRuleId,
        code: 'BRANCH_EXEMPTION',
        label: workingSteps.branchExemptions.map(ex => ex.label || `${ex.branchStation}〜${ex.turnaroundStation}`).join('・'),
        deltaKm: -workingSteps.branchShortenKm,
        basisKmAfter: Math.round((workingSteps.rawKm - workingSteps.branchShortenKm) * 10) / 10
      });
    }

    if (workingSteps.art69Result.appliedCorridors.length > 0) {
      appliedRules.push({
        step: 3,
        ruleId: 'B-01',
        code: 'ARTICLE_69',
        label: workingSteps.art69Result.appliedCorridors.map(c => c.name).join('・'),
        deltaKm: -workingSteps.art69Result.totalShortenKm,
        basisKmAfter: Math.round((workingSteps.rawKm - workingSteps.branchShortenKm - workingSteps.art69Result.totalShortenKm) * 10) / 10
      });
    }

    if (workingSteps.art70Result.applied && workingSteps.art70Result.shortenKm > 0) {
      appliedRules.push({
        step: 4,
        ruleId: 'B-02',
        code: 'ARTICLE_70',
        label: '東京付近特定区間通過最短計算（旅規第70条）',
        deltaKm: -workingSteps.art70Result.shortenKm,
        basisKmAfter: workingSteps.postArt70Km
      });
    }

    // Step 5: 特定都区市内・東京山手線内 (旅規第86条・第87条)
    // ※近郊区間置換・分岐駅控除・第69条・第70条のすべて反映後の postArt70Km で判定・補正する
    let workingBasisKm = workingSegments.length > 0
      ? workingSteps.postArt70Km
      : (routeResult.totalKm || 0);

    let zoneResult = evaluateZoneRules(
      deptName,
      destName,
      deptId,
      destId,
      workingBasisKm,
      workingSegments,
      stations,
      graph,
      workingSteps.branchExemptions,
      workingSteps.art69Result.appliedCorridors,
      workingSteps.art70Result.appliedBlocks,
      options
    );

    // 第89条ただし書: 第86条(大阪市内)が適用される場合は第89条を除外して元経路を評価
    if (article89Applied && ((zoneResult.deptZone && zoneResult.deptZone.id === 'osaka') || (zoneResult.destZone && zoneResult.destZone.id === 'osaka'))) {
      article89Applied = false;
      workingSegments = preArt88_89State.workingSegments;
      workingSections = preArt88_89State.workingSections;
      workingSteps = preArt88_89State.workingSteps;
      workingStationIds = preArt88_89State.workingStationIds;
      workingBasisKm = workingSegments.length > 0 ? workingSteps.postArt70Km : (routeResult.totalKm || 0);
      zoneResult = evaluateZoneRules(
        deptName, destName, deptId, destId, workingBasisKm, workingSegments, stations, graph,
        workingSteps.branchExemptions, workingSteps.art69Result.appliedCorridors, workingSteps.art70Result.appliedBlocks, options
      );
    }

    // 第187条第6号: 第88条適用かつ特定都区市内不適用時の発着駅表示「大阪・新大阪」
    if (article88Applied) {
      if (article88Side === 'dept' && !zoneResult.deptApplied) {
        zoneResult.displayDeptName = '大阪・新大阪';
      } else if (article88Side === 'dest' && !zoneResult.destApplied) {
        zoneResult.displayDestName = '大阪・新大阪';
      }
      appliedRules.push({
        step: 5,
        ruleId: 'C-01',
        code: 'ARTICLE_88_OSAKA_ORIGIN',
        label: '大阪駅起点計算特例（旅規第88条・第187条第6号）',
        deltaKm: Math.round((workingBasisKm - actualRouteTotalKm) * 10) / 10,
        basisKmAfter: workingBasisKm
      });
    } else if (article89Applied) {
      appliedRules.push({
        step: 5,
        ruleId: 'C-01',
        code: 'ARTICLE_89_KITASHINCHI',
        label: '北新地駅大阪起点塚本経由計算特例（旅規第89条）',
        deltaKm: Math.round((workingBasisKm - actualRouteTotalKm) * 10) / 10,
        basisKmAfter: workingBasisKm
      });
    }

    stripAndReplaceZoneEndpoint('dept', workingSegments, zoneResult, workingSteps, stations, 'east');
    stripAndReplaceZoneEndpoint('dest', workingSegments, zoneResult, workingSteps, stations, 'west');

    const eastKm = workingSteps.companyKms.east;
    const centralKm = workingSteps.companyKms.central;
    const westKm = workingSteps.companyKms.west;
    const hokkaidoKm = workingSteps.companyKms.hokkaido;
    const shikokuKm = workingSteps.companyKms.shikoku;
    const kyushuKm = workingSteps.companyKms.kyushu;
    const effectiveTrunkKm = workingSteps.effectiveTrunkKm;
    const effectiveLocalKm = workingSteps.effectiveLocalKm;
    const hasTokaidoShinkansen = actualSteps.hasTokaidoShinkansen;

    if (zoneResult.deptApplied || zoneResult.destApplied) {
      const zoneNames = [];
      if (zoneResult.deptApplied && zoneResult.displayDeptName) zoneNames.push(`発:${zoneResult.displayDeptName}`);
      if (zoneResult.destApplied && zoneResult.displayDestName) zoneNames.push(`着:${zoneResult.displayDestName}`);
      const isYamanoteUsed = (zoneResult.deptZone && zoneResult.deptZone.id === 'yamanote') ||
        (zoneResult.destZone && zoneResult.destZone.id === 'yamanote');
      appliedRules.push({
        step: 5,
        ruleId: isYamanoteUsed ? 'C-02' : 'C-01',
        code: isYamanoteUsed ? 'YAMANOTE_ZONE' : 'CITY_ZONE',
        label: zoneNames.join(' / '),
        deltaKm: Math.round((zoneResult.fareBasisKm - workingBasisKm) * 10) / 10,
        basisKmAfter: zoneResult.fareBasisKm
      });
    }

    // =========================================================================
    // Stage 4: 会社配分・地方交通線換算・特定運賃・運賃決定
    // =========================================================================
    const kmMap = {
      east: Math.round(eastKm * 10) / 10,
      central: Math.round(centralKm * 10) / 10,
      west: Math.round(westKm * 10) / 10,
      hokkaido: Math.round(hokkaidoKm * 10) / 10,
      shikoku: Math.round(shikokuKm * 10) / 10,
      kyushu: Math.round(kyushuKm * 10) / 10
    };
    let primaryCompany = 'east';
    let maxKm = -1;
    for (const [comp, km] of Object.entries(kmMap)) {
      if (km > maxKm) {
        maxKm = km;
        primaryCompany = comp;
      }
    }
    const activeCompanies = Object.entries(kmMap).filter(([_, km]) => km > 0).map(([c]) => c);
    const isInterCompany = activeCompanies.length > 1;

    // 7. 運賃計算キロ (fareKm) の算出 (旅規第84条 換算キロ & 第86条・第87条 中心駅基準)
    let calcLocalKm = effectiveLocalKm;
    let calcTrunkKm = effectiveTrunkKm;
    if (zoneResult.deptApplied || zoneResult.destApplied) {
      const diffFromZoneBasis = Math.abs((calcTrunkKm + calcLocalKm) - zoneResult.fareBasisKm);
      if (diffFromZoneBasis <= 0.15) {
        calcTrunkKm = Math.max(0, Math.round((zoneResult.fareBasisKm - calcLocalKm) * 10) / 10);
      }
    }

    const rawStage4Km = Math.round((calcTrunkKm + calcLocalKm) * 10) / 10;

    // 8. JR西日本の特定運賃適用チェック (第78条 電車特定区間・第80条 新幹線並行連携: 100km制限撤廃・大阪環状線統合)
    const westDenshaEval = (FareRulesData && FareRulesData.evaluateWestDenshaAndArt80)
      ? FareRulesData.evaluateWestDenshaAndArt80(workingSegments, deptName, destName, isLoopRoute, stations)
      : { isDenshaTokuteiOnly: false, isArticle80Applied: false };
    const isDenshaTokuteiOnly = westDenshaEval.isDenshaTokuteiOnly;
    const isArticle80Applied = westDenshaEval.isArticle80Applied;

    const salesKmRounded = Math.ceil(rawStage4Km);
    const isShikokuOrKyushuSingle = (!isInterCompany && (primaryCompany === 'shikoku' || primaryCompany === 'kyushu'));
    const isMixedUnder10km = (calcTrunkKm > 0 && calcLocalKm > 0 && rawStage4Km <= 10.0 && !isShikokuOrKyushuSingle);
    const isMixedGisei = (calcTrunkKm > 0 && calcLocalKm > 0 && isShikokuOrKyushuSingle);
    const convertedLocalKm = Math.round((Math.round(calcLocalKm * 10) * 11) / 10) / 10;

    let fareKm = workingBasisKm;
    const isArt16_5Segs = (segs) => {
      if (!segs || segs.length === 0) return false;
      const isKitasenjuAyasePair = (deptName === '北千住' && destName === '綾瀬') || (deptName === '綾瀬' && destName === '北千住');
      return isKitasenjuAyasePair && segs.every(s => s && s.lineId === 'joban');
    };
    const brtSet = (FareRulesData && FareRulesData.BRT_SOEDA_YOAKE_STATION_NAMES) || null;
    const isArt16_6Segs = (segs) => {
      if (!segs || segs.length === 0 || !brtSet) return false;
      return segs.some(s => {
        if (!s || s.lineId !== 'kyushu-hitahikosan') return false;
        const fName = stations[s.from] ? stations[s.from].name : s.from;
        const tName = stations[s.to] ? stations[s.to].name : s.to;
        return brtSet.has(fName) && brtSet.has(tName);
      });
    };
    const hasArt16_5Unavailable = isArt16_5Segs(fullSegments) || isArt16_5Segs(workingSegments);
    const hasArt16_6Unavailable = isArt16_6Segs(fullSegments) || isArt16_6Segs(workingSegments);
    const isAvailable = !(
      hasArt16_5Unavailable ||
      hasArt16_6Unavailable
    );
    if (isDenshaTokuteiOnly) {
      fareKm = rawStage4Km;
    } else if (calcTrunkKm > 0 && calcLocalKm > 0) {
      fareKm = isMixedUnder10km
        ? rawStage4Km
        : Math.ceil((Math.round(calcTrunkKm * 10) + Math.round(convertedLocalKm * 10)) / 10);
    } else if (calcTrunkKm === 0 && calcLocalKm > 0) {
      fareKm = (!isShikokuOrKyushuSingle)
        ? calcLocalKm
        : Math.ceil(convertedLocalKm);
    } else {
      fareKm = calcTrunkKm;
    }

    // 9. 運賃計算 (大人・小児・学割・特定区間運賃 D-04・加算運賃 D-05・バリアフリー料金 第140条)
    const fareOpts = {
      company: isDenshaTokuteiOnly ? 'west' : primaryCompany,
      isInterCompany: isDenshaTokuteiOnly ? false : isInterCompany,
      eastKm: kmMap.east,
      centralKm: kmMap.central,
      hokkaidoKm: kmMap.hokkaido,
      shikokuKm: kmMap.shikoku,
      kyushuKm: kmMap.kyushu,
      eastTrunkKm: workingSteps.companyTrunkKms.east,
      eastLocalKm: workingSteps.companyLocalKms.east,
      hokkaidoTrunkKm: workingSteps.companyTrunkKms.hokkaido,
      hokkaidoLocalKm: workingSteps.companyLocalKms.hokkaido,
      shikokuTrunkKm: workingSteps.companyTrunkKms.shikoku,
      shikokuLocalKm: workingSteps.companyLocalKms.shikoku,
      kyushuTrunkKm: workingSteps.companyTrunkKms.kyushu,
      kyushuLocalKm: workingSteps.companyLocalKms.kyushu,
      isLocalOnly: (calcTrunkKm === 0 && calcLocalKm > 0),
      isMixedUnder10km: isMixedUnder10km,
      isMixedGisei: isMixedGisei,
      salesKmRounded: salesKmRounded,
      isDenshaTokuteiOnly: isDenshaTokuteiOnly
    };

    const rawAdultFare = isAvailable ? calculateBaseFare(fareKm, fareOpts) : 0;
    const hasRuleShinkansenInWorking = workingSegments.some(s => (
      FareRulesData && FareRulesData.isRuleShinkansenSegment
        ? FareRulesData.isRuleShinkansenSegment(s)
        : !!(s && (s.isShinkansen || (s.lineId && s.lineId.startsWith('shinkansen-'))))
    ));
    let specialFareCandidate = null;
    if (isAvailable && FareRulesData) {
      if (typeof FareRulesData.isTokyoShinagawaShinkansenSegments === 'function' && FareRulesData.isTokyoShinagawaShinkansenSegments(workingSegments)) {
        specialFareCandidate = {
          id: 'spec::central::tokyo-shinagawa-shinkansen',
          company: 'central',
          name: '東京〜品川（第79条の2）',
          fare: 170,
          ruleId: 'D-04'
        };
      } else if (isArticle80Applied && typeof FareRulesData.findArticle80SpecialFare === 'function') {
        specialFareCandidate = FareRulesData.findArticle80SpecialFare(deptName, destName, workingSegments, stations);
      } else if (typeof FareRulesData.findSpecialSectionFare === 'function') {
        specialFareCandidate = FareRulesData.findSpecialSectionFare(deptName, destName, {
          workingSegments,
          primaryCompany,
          isInterCompany,
          zoneApplied: !!(zoneResult.deptApplied || zoneResult.destApplied),
          isLoopRoute,
          hasRuleShinkansen: hasRuleShinkansenInWorking
        });
      }
    }

    const appliedSpecialFare = (specialFareCandidate && specialFareCandidate.fare < rawAdultFare)
      ? { name: specialFareCandidate.name, fare: specialFareCandidate.fare, company: specialFareCandidate.company }
      : null;

    const baseBeforeAddons = appliedSpecialFare ? appliedSpecialFare.fare : rawAdultFare;

    // 9-1. 加算普通旅客運賃 (旅規第85条の2・第85条の3)
    const addonRes = (isAvailable && FareRulesData && typeof FareRulesData.calculateSegmentAddonFare === 'function')
      ? FareRulesData.calculateSegmentAddonFare(workingSegments)
      : { totalAddon: 0, items: [] };
    const addonFare = addonRes.totalAddon || 0;

    // 9-2. 鉄道駅バリアフリー料金 (旅規第140条: JR東日本0円 / JR西日本・JR東海対象区間相互発着 +10円)
    const isCentralBF = (
      isAvailable &&
      !isInterCompany &&
      primaryCompany === 'central' &&
      FareRulesData &&
      typeof FareRulesData.isCentralBarrierFreeSegments === 'function' &&
      FareRulesData.isCentralBarrierFreeSegments(workingSegments, isLoopRoute, stations)
    );
    const isWestBF = (isAvailable && isDenshaTokuteiOnly);
    let barrierFreeFee = (isWestBF || isCentralBF) ? 10 : 0;

    // 9-3. JR東海 バリアフリー料金逆転防止調整 (旅規第79条第2項)
    let article79Adjustment = 0;
    if (isCentralBF && barrierFreeFee > 0 && graph && workingSegments.length > 0 && FareRulesData && FareRulesData.isCentralBarrierFreeSegment) {
      const candidateOutFares = [];
      const visitedInBf = new Set(workingStationIds);
      const bfQueue = [{ id: destId, extTrunkTenths: 0, extLocalTenths: 0, prevId: workingSegments[workingSegments.length - 1].from }];
      let ops = 0;
      const baseTrunkTenths = Math.round(calcTrunkKm * 10);
      const baseLocalTenths = Math.round(calcLocalKm * 10);
      while (bfQueue.length > 0 && ops < 200) {
        ops++;
        const cur = bfQueue.shift();
        const edges = graph.get(cur.id) || [];
        for (const e of edges) {
          if (e.to === cur.prevId || visitedInBf.has(e.to)) continue;
          const eComp = getLineCompany(e.lineId, e.lineName, cur.id, e.to, stations);
          if (eComp !== 'central') continue;
          const edgeObj = { from: cur.id, to: e.to, lineId: e.lineId, isShinkansen: e.isShinkansen };
          const edgeTenths = Math.round((e.dist || 0) * 10);
          const isLocalEdge = !!(FareRulesData.isLocalLineSegment && FareRulesData.isLocalLineSegment(e.lineId, cur.id, e.to, stations));
          const nextTrunkTenths = cur.extTrunkTenths + (isLocalEdge ? 0 : edgeTenths);
          const nextLocalTenths = cur.extLocalTenths + (isLocalEdge ? edgeTenths : 0);
          if (!FareRulesData.isCentralBarrierFreeSegment(edgeObj, stations)) {
            const totalTrunkTenths = baseTrunkTenths + nextTrunkTenths;
            const totalLocalTenths = baseLocalTenths + nextLocalTenths;
            let extTotalKm;
            if (totalTrunkTenths > 0 && totalLocalTenths > 0) {
              if (totalTrunkTenths + totalLocalTenths <= 100) {
                extTotalKm = Math.ceil((totalTrunkTenths + totalLocalTenths) / 10);
              } else {
                const convLocalTenths = Math.round((totalLocalTenths * 11) / 10);
                extTotalKm = Math.ceil((totalTrunkTenths + convLocalTenths) / 10);
              }
            } else if (totalLocalTenths > 0) {
              extTotalKm = Math.ceil(totalLocalTenths / 10);
            } else {
              extTotalKm = Math.ceil(totalTrunkTenths / 10);
            }
            const outFare = (totalTrunkTenths === 0 && totalLocalTenths > 0 && extTotalKm > 10 && FareRulesData.calculateLocalOnlyOver10Fare)
              ? FareRulesData.calculateLocalOnlyOver10Fare('central', extTotalKm)
              : calculateCentralWestBaseFare(extTotalKm);
            candidateOutFares.push(outFare);
          } else {
            visitedInBf.add(e.to);
            bfQueue.push({ id: e.to, extTrunkTenths: nextTrunkTenths, extLocalTenths: nextLocalTenths, prevId: cur.id });
          }
        }
      }
      if (candidateOutFares.length > 0) {
        const minOutFare = Math.min(...candidateOutFares);
        const curWithBf = baseBeforeAddons + addonFare + barrierFreeFee;
        if (minOutFare < curWithBf) {
          const diff = curWithBf - minOutFare;
          article79Adjustment = Math.min(barrierFreeFee, diff);
          barrierFreeFee -= article79Adjustment;
        }
      }
    }

    const adultFare = baseBeforeAddons + addonFare + barrierFreeFee;
    const childFare = Math.floor(adultFare / 2 / 10) * 10;

    // 学割運賃 (旅規第28条・第74条の2: 判定営業キロが100km超過で合算額を2割引・10円未満端数切捨)
    const evalBasisKm = (zoneResult.deptApplied || zoneResult.destApplied) ? zoneResult.fareBasisKm : workingBasisKm;
    const isStudentEligible = isAvailable && evalBasisKm > 100.0;
    const studentFare = isStudentEligible ? Math.floor((adultFare * 0.8) / 10) * 10 : adultFare;

    if (hasArt16_5Unavailable) {
      appliedRules.push({
        step: appliedRules.length + 1,
        ruleId: 'A-01',
        code: 'UNAVAILABLE_SECTION_ART16_5',
        label: '発売不可区間（旅規第16条の5：常磐線 北千住〜綾瀬間）',
        deltaKm: 0,
        basisKmAfter: Math.round(evalBasisKm * 10) / 10
      });
    }
    if (hasArt16_6Unavailable) {
      appliedRules.push({
        step: appliedRules.length + 1,
        ruleId: 'A-01',
        code: 'UNAVAILABLE_SECTION_ART16_6',
        label: '発売不可区間（旅規第16条の6：日田彦山線 添田〜夜明間BRT）',
        deltaKm: 0,
        basisKmAfter: Math.round(evalBasisKm * 10) / 10
      });
    }
    if (appliedSpecialFare) {
      appliedRules.push({
        step: appliedRules.length + 1,
        ruleId: 'D-04',
        code: 'SPECIAL_SECTION_FARE',
        label: `特定区間運賃（${appliedSpecialFare.name}：${appliedSpecialFare.fare.toLocaleString()}円）`,
        deltaKm: 0,
        basisKmAfter: Math.round(evalBasisKm * 10) / 10
      });
    }
    if (addonFare > 0) {
      appliedRules.push({
        step: appliedRules.length + 1,
        ruleId: 'D-05',
        code: 'ADDON_FARE',
        label: `加算普通旅客運賃（${addonRes.items.map(it => `${it.name}+${it.addOn}円`).join('・')}）`,
        deltaKm: 0,
        basisKmAfter: Math.round(evalBasisKm * 10) / 10
      });
    }
    if (barrierFreeFee > 0) {
      appliedRules.push({
        step: appliedRules.length + 1,
        ruleId: 'D-04',
        code: 'BARRIER_FREE_FEE',
        label: `鉄道駅バリアフリー料金（${isCentralBF ? 'JR東海' : 'JR西日本'}：+${barrierFreeFee}円）`,
        deltaKm: 0,
        basisKmAfter: Math.round(evalBasisKm * 10) / 10
      });
    }
    if (article79Adjustment > 0) {
      appliedRules.push({
        step: appliedRules.length + 1,
        ruleId: 'D-04',
        code: 'ARTICLE_79_2_ADJUST',
        label: `バリアフリー料金逆転防止調整（旅規第79条第2項：-${article79Adjustment}円）`,
        deltaKm: 0,
        basisKmAfter: Math.round(evalBasisKm * 10) / 10
      });
    }

    // 10. 有効期間日数 (旅規第154条: 営業キロまたは中心駅営業キロ)
    const validityDays = calculateValidityDays(evalBasisKm, suburbanInfo.isSuburbanOnly);

    // 11. 途中下車可否 (旅規第156条第1号: 運賃計算上の営業キロまたは中心駅営業キロ)
    const stopoverInfo = evaluateStopover(
      evalBasisKm,
      suburbanInfo.isSuburbanOnly,
      isLoopRoute,
      suburbanInfo.hasShinkansen,
      suburbanInfo.shinkansenBypassed,
      hasTokaidoShinkansen,
      originalBranchExemptions
    );

    // 12. マルス経由線数カウント (16経路の壁: 実省略後要素があれば優先)
    const marsRouteCount = (Array.isArray(routeResult.marsNamesList) && routeResult.marsNamesList.length > 0)
      ? routeResult.marsNamesList.length
      : (lineRuns.length > 0 ? lineRuns.length : (sections.length > 0 ? sections.length : 1));
    const isMarsIssuable = (marsRouteCount <= 16);
    const marsIssuableStatus = isMarsIssuable
      ? `マルス発券可能（経由線数: ${marsRouteCount} / 16経路以内）`
      : `マルス発券不可・出札補充券対応（経由線数: ${marsRouteCount} / 16経路超過）`;

    // 一周乗車券 (発着同一駅) の特記事項
    let loopNote = null;
    if (isLoopRoute) {
      if (actualRouteTotalKm > 100) {
        loopNote = '【一周片道乗車券】営業キロ100km超過のため、みどりの窓口等で購入可能な片道普通乗車券です（旅規第68条第4号）。';
      } else {
        loopNote = '【一周片道乗車券】大都市近郊区間外の発着同一駅（100km以下）のため発売可能です（下車前途無効・旅規第26条・第68条第4項第1号）。';
      }
    }

    const reportBranchExemptions = originalBranchExemptions;
    const hasBranchShortening = !!(routeResult.hasBranchShortening || reportBranchExemptions.length > 0);

    return {
      totalKm: Math.round(actualRouteTotalKm * 10) / 10,
      fareKm: Math.round(fareKm * 10) / 10,
      trunkKm: Math.round(calcTrunkKm * 10) / 10,
      localKm: Math.round(calcLocalKm * 10) / 10,
      fareBasisKm: Math.round(evalBasisKm * 10) / 10,
      effectiveBasisKm: Math.round(evalBasisKm * 10) / 10,

      displayDeptName: zoneResult.displayDeptName,
      displayDestName: zoneResult.displayDestName,
      deptZoneApplied: zoneResult.deptApplied,
      destZoneApplied: zoneResult.destApplied,
      deptZone: zoneResult.deptZone,
      destZone: zoneResult.destZone,
      deptBorderStationId: zoneResult.deptBorderStationId,
      destBorderStationId: zoneResult.destBorderStationId,

      isAvailable: isAvailable,
      baseFare: adultFare,
      adultFare: adultFare,
      childFare: childFare,
      studentFare: studentFare,
      isStudentEligible: isStudentEligible,
      appliedSpecialFare: appliedSpecialFare,
      addonFare: addonFare,
      appliedAddonFares: addonRes.items,
      barrierFreeFee: barrierFreeFee,
      article79Adjustment: article79Adjustment,

      isEast2026Revision: true,
      primaryCompany: primaryCompany,
      isInterCompany: isInterCompany,
      eastKm: kmMap.east,
      centralKm: kmMap.central,
      westKm: kmMap.west,
      hokkaidoKm: kmMap.hokkaido,
      shikokuKm: kmMap.shikoku,
      kyushuKm: kmMap.kyushu,

      article69Applied: workingSteps.art69Result.appliedCorridors.length > 0,
      article69Details: workingSteps.art69Result.appliedCorridors,
      article70Applied: workingSteps.art70Result.applied,
      article70ShortenKm: workingSteps.art70Result.shortenKm,
      actualRouteArticle70Applied: actualSteps.art70Result.applied,
      actualRouteArticle70ShortenKm: actualSteps.art70Result.shortenKm,
      hasBranchShortening: hasBranchShortening,
      branchShortenKm: Math.round((routeResult.branchShortenKm !== undefined ? routeResult.branchShortenKm : actualSteps.branchShortenKm) * 10) / 10,
      branchExemptions: reportBranchExemptions.map(ex => ({
        type: ex.type,
        branchStation: ex.branchStation,
        turnaroundStation: ex.turnaroundStation,
        shortenKm: ex.shortenKm,
        company: ex.company,
        label: ex.label,
        nonStopoverStationIds: ex.nonStopoverStationIds || []
      })),

      appliedRules: appliedRules,

      marsRouteCount: marsRouteCount,
      isMarsIssuable: isMarsIssuable,
      marsIssuableStatus: marsIssuableStatus,

      hasShinkansen: suburbanInfo.hasShinkansen,
      hasTokaidoShinkansen: hasTokaidoShinkansen,
      isSuburbanOnly: suburbanInfo.isSuburbanOnly,
      suburbanAreaName: suburbanInfo.areaName,
      shinkansenBypassed: suburbanInfo.shinkansenBypassed,

      validityDays: validityDays,
      validityText: `${validityDays}日間有効` + (suburbanInfo.isSuburbanOnly ? ' (当日限り)' : ''),
      stopoverAllowed: stopoverInfo.allowed,
      stopoverSummary: stopoverInfo.summary,
      stopoverDetail: stopoverInfo.detail,
      isLoopRoute: isLoopRoute,
      loopNote: loopNote
    };
  }

  // グローバルエクスポート
  const FareEngine = {
    JREAST_BASE_FARE_TABLE,
    JR_CENTRAL_WEST_FARE_TABLE,
    JREAST_ADDON_TABLE,
    SUBURBAN_DEFINITION,
    BORDER_TO_CENTER_KILOS,
    RULE_70_STATION_NAMES,
    getLineCompany,
    calculateEastAddOn,
    calculateCentralWestBaseFare,
    calculateKyushuBaseFare,
    calculateHokkaidoBaseFare,
    calculateShikokuBaseFare,
    calculateBaseFare,
    buildSuburbanStationSets,
    evaluateSuburbanArea,
    evaluateArticle69Rules,
    evaluateArticle70Rules,
    calculateValidityDays,
    ZONE_MARK_MAP,
    isStationInZone,
    getStationZoneMarks,
    evaluateStopover,
    evaluateRouteFareAndRules
  };

  if (typeof window !== 'undefined') {
    window.JR_FARE_ENGINE = FareEngine;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FareEngine;
  }
})();
