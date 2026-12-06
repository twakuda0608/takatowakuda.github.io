/**
 * JR Fare Rules & Special Area Data
 * 旅客営業規則（運賃表・幹線地方交通線区分・特定都区市内・旅規第69条）マスターデータ
 */
(function() {
  // 1. 地方交通線 (Local Lines) 路線ID定義 (旅規別表第1号準拠)
  const LOCAL_LINE_IDS = new Set([
    // JR東日本
    'hachiko-line',      // 八高線
    'agatsuma-line',     // 吾妻線
    'karasuyama-line',   // 烏山線
    'nikko-line',        // 日光線
    'suigun-line',       // 水郡線
    'kashima-line',      // 鹿島線
    'kururi-line',       // 久留里線
    'togane-line',       // 東金線
    'koumi-line',        // 小海線
    'iiyama-line',       // 飯山線
    'oito-line',         // 大糸線 (松本〜南小谷)
    'echigo-line',       // 越後線
    'yahiko-line',       // 弥彦線
    'yonesaka-line',     // 米坂線
    'tadami-line',       // 只見線
    'banetsu-east',      // 磐越東線
    'banetsu-west',      // 磐越西線
    'senzan-line',       // 仙山線
    'senseki-line',      // 仙石線
    'ishinomaki-line',   // 石巻線
    'ofunato-line',      // 大船渡線
    'kamaishi-line',     // 釜石線
    'yamada-line',       // 山田線
    'hachinohe-line',    // 八戸線
    'hanawa-line',       // 花輪線
    'kitakami-line',     // 北上線
    'tazawako-line',     // 田沢湖線
    'tsugaru-line',      // 津軽線
    'ominato-line',      // 大湊線
    'gonou-line',        // 五能線
    'oga-line',          // 男鹿線
    'rikuuto-line',      // 陸羽東線
    'rikuusai-line',     // 陸羽西線
    'aterazawa-line',    // 左沢線
    'kesennuma-line',    // 気仙沼線

    // JR東海
    'tokai-takayama',    // 高山本線 (岐阜〜猪谷)
    'tokai-taita',       // 太多線
    'tokai-meisho',      // 名松線
    'tokai-sangu',       // 参宮線
    'tokai-taketoyo',    // 武豊線
    'tokai-iida',        // 飯田線
    'tokai-minobu',      // 身延線

    // JR西日本
    'obama-line',        // 小浜線
    'etsumihoku-line',   // 越美北線
    'nanao-line',        // 七尾線
    'johana-line',       // 城端線
    'himi-line',         // 氷見線
    'takayama-west',     // 高山本線 (猪谷〜富山)
    'sakurai-line',      // 桜井線 (万葉まほろば線)
    'wakayama-line',     // 和歌山線
    'bantan-line',       // 播但線
    'kishin-line',       // 姫新線
    'kakogawa-line',     // 加古川線
    'maizuru-line',      // 舞鶴線
    'tsuyama-line',      // 津山線
    'kibi-line',         // 吉備線 (桃太郎線)
    'imbi-line',         // 因美線
    'sakai-line',        // 境線
    'kisuki-line',       // 木次線
    'geibi-line',        // 芸備線
    'fukuen-line',       // 福塩線
    'kure-line',         // 呉線
    'kabe-line',         // 可部線
    'gantoku-line',      // 岩徳線
    'yamaguchi-line',    // 山口線
    'ube-line',          // 宇部線
    'onoda-line',        // 小野田線
    'mine-line',         // 美祢線

    // JR四国
    'shikoku-naruto',    // 鳴門線
    'shikoku-tokushima', // 徳島線
    'shikoku-mugi',      // 牟岐線
    'shikoku-uchiko',    // 内子線
    'shikoku-yodo',      // 予土線

    // JR北海道
    'hokkaido-furano',   // 富良野線
    'hokkaido-senmo',    // 釧網本線
    'hokkaido-sassho',   // 札沼線 (学園都市線)
    'hokkaido-rumoi',    // 留萌本線
    'hokkaido-hidaka',   // 日高本線
    'hokkaido-sekihoku', // 石北本線

    // JR九州
    'kyushu-chikuhi',    // 筑肥線
    'kyushu-karatsu',    // 唐津線
    'kyushu-omura',      // 大村線
    'kyushu-kyudai',     // 久大本線
    'kyushu-hohi',       // 豊肥本線
    'kyushu-misumi',     // 三角線
    'kyushu-ibusuki',    // 指宿枕崎線
    'kyushu-nichinan',   // 日南線
    'kyushu-miyazaki-airport', // 宮崎空港線
    'kyushu-kitto',      // 吉都線
    'kyushu-hisatsu',    // 肥薩線
    'kyushu-kashii',     // 香椎線
    'kyushu-gotoji',     // 後藤寺線
    'kyushu-hitahikosan' // 日田彦山線
  ]);

  // ミニ新幹線路線（UI・運転系統上は新幹線、旅客営業規則・運賃・近郊区間・経由印字上は在来線扱い）
  const MINI_SHINKANSEN_LINE_IDS = new Set([
    'shinkansen-yamagata', // 山形新幹線（奥羽本線 福島〜新庄）
    'shinkansen-akita'     // 秋田新幹線（田沢湖線 盛岡〜大曲・奥羽本線 大曲〜秋田）
  ]);

  function isMiniShinkansenLine(lineId) {
    return MINI_SHINKANSEN_LINE_IDS.has(lineId);
  }

  function isRuleShinkansenSegment(seg) {
    if (!seg) return false;
    const isShink = !!(seg.isShinkansen || (seg.lineId && seg.lineId.startsWith('shinkansen-')));
    return isShink && !MINI_SHINKANSEN_LINE_IDS.has(seg.lineId);
  }

  /**
   * セグメント（通過区間）が地方交通線かどうか判定
   * ※宗谷本線（名寄〜稚内）、筑豊本線（若松〜折尾、桂川〜原田）、秋田新幹線（盛岡〜大曲＝田沢湖線）の区間判定を含む
   */
  function isLocalLineSegment(lineId, fromId, toId, stations) {
    if (LOCAL_LINE_IDS.has(lineId)) return true;

    // 秋田新幹線 (盛岡〜大曲は田沢湖線＝地方交通線、大曲〜秋田は奥羽本線＝幹線)
    if (lineId === 'shinkansen-akita') {
      const stFrom = stations[fromId];
      const stTo = stations[toId];
      const nFrom = stFrom ? stFrom.name : fromId;
      const nTo = stTo ? stTo.name : toId;
      const akitaTazawakoNames = new Set(['盛岡', '雫石', '田沢湖', '角館', '大曲']);
      if (akitaTazawakoNames.has(nFrom) && akitaTazawakoNames.has(nTo)) {
        return true; // 田沢湖線区間 (地方交通線)
      }
      return false; // 大曲〜秋田 (奥羽本線・幹線) 等
    }

    // 宗谷本線 (名寄〜稚内は地方交通線、旭川〜名寄は幹線)
    if (lineId === 'hokkaido-soya') {
      const stFrom = stations[fromId];
      const stTo = stations[toId];
      const nFrom = stFrom ? stFrom.name : fromId;
      const nTo = stTo ? stTo.name : toId;
      const soyaMainStationNames = new Set([
        '旭川', '旭川四条', '新旭川', '永山', '北永山', '比布', '蘭留',
        '塩狩', '和寒', '剣淵', '士別', '多寄', '瑞穂', '風連', '名寄高校', '名寄'
      ]);
      if (soyaMainStationNames.has(nFrom) && soyaMainStationNames.has(nTo)) {
        return false; // 幹線
      }
      return true; // 名寄以北は地方交通線
    }

    // 筑豊本線 (折尾〜桂川は幹線、若松〜折尾および桂川〜原田は地方交通線)
    if (lineId === 'kyushu-chikuho') {
      const stFrom = stations[fromId];
      const stTo = stations[toId];
      const nFrom = stFrom ? stFrom.name : fromId;
      const nTo = stTo ? stTo.name : toId;
      const chikuhoMainTrunkNames = new Set([
        '折尾', '東水巻', '中間', '筑前垣生', '鞍手', '筑前植木', '新入',
        '直方', '勝野', '小竹', '鯰田', '浦田', '新飯塚', '飯塚', '天道', '桂川'
      ]);
      if (chikuhoMainTrunkNames.has(nFrom) && chikuhoMainTrunkNames.has(nTo)) {
        return false; // 幹線
      }
      return true; // 若松〜折尾、桂川〜原田は地方交通線
    }

    return false;
  }

  // 2. 運賃表 (Fare Tables) 定義

  // A. 各社 地方交通線 10km以下初乗り運賃テーブル (旅規第84条〜第84条の5準拠)
  // ※四国(第84条の4)・九州(第84条の5)は擬制キロ制＋特例計算、北海道は2025年4月改定適用
  const LOCAL_UNDER_10KM_TABLES = {
    east: [
      { maxKm: 3, ticket: 160 },
      { maxKm: 6, ticket: 200 },
      { maxKm: 10, ticket: 220 }
    ],
    central: [
      { maxKm: 3, ticket: 150 },
      { maxKm: 6, ticket: 190 },
      { maxKm: 10, ticket: 210 }
    ],
    west: [
      { maxKm: 3, ticket: 150 },
      { maxKm: 6, ticket: 190 },
      { maxKm: 10, ticket: 210 }
    ],
    hokkaido: [
      { maxKm: 3, ticket: 210 },
      { maxKm: 6, ticket: 270 },
      { maxKm: 10, ticket: 320 }
    ],
    shikoku: [
      { maxKm: 3, ticket: 190 },
      { maxKm: 6, ticket: 240 },
      { maxKm: 10, ticket: 280 }
    ],
    kyushu: [
      { maxKm: 3, ticket: 200 },
      { maxKm: 6, ticket: 240 },
      { maxKm: 10, ticket: 270 }
    ]
  };

  // A-2. 本州3社・JR北海道 地方交通線単独 11km以上 運賃計算 (旅規第77条の6・第77条の7・第77条の8・別表第2号イの4〜6)
  const LOCAL_OVER_10_BASE_BRACKETS = [
    { low: 11, high: 15, mid: 13 },
    { low: 16, high: 20, mid: 18 },
    { low: 21, high: 23, mid: 22 },
    { low: 24, high: 28, mid: 26 },
    { low: 29, high: 32, mid: 30 },
    { low: 33, high: 37, mid: 35 },
    { low: 38, high: 41, mid: 39 },
    { low: 42, high: 46, mid: 44 },
    { low: 47, high: 55, mid: 51 },
    { low: 56, high: 64, mid: 60 },
    { low: 65, high: 73, mid: 69 },
    { low: 74, high: 82, mid: 78 },
    { low: 83, high: 91, mid: 87 },
    { low: 92, high: 100, mid: 96 }
  ];
  (() => {
    let prev = 100;
    for (let t = 120; t <= 2000; t += (t < 600 ? 20 : 40)) {
      const high = Math.ceil(t / 1.1);
      const low = prev + 1;
      LOCAL_OVER_10_BASE_BRACKETS.push({ low, high, mid: Math.floor((low + high) / 2) });
      prev = high;
    }
  })();

  const HOKKAIDO_LOCAL_11_TO_100_TABLE = {
    15: 360, 20: 470, 23: 580, 28: 680, 32: 800, 37: 920, 41: 1040,
    46: 1210, 55: 1380, 64: 1590, 73: 1800, 82: 2020, 91: 2240, 100: 2480
  };
  const HOKKAIDO_LOCAL_OVER_100_SPECIAL = { 110: 2530, 310: 6820 };
  const CW_LOCAL_SPECIAL = {
    15: 240, 20: 330, 23: 420, 28: 510, 37: 680, 46: 860, 55: 990,
    64: 1170, 73: 1340, 82: 1520, 91: 1690, 110: 1980, 310: 5720
  };
  const EAST_LOCAL_SPECIAL = {
    15: 260, 20: 350, 23: 440, 28: 530, 37: 720, 46: 910, 55: 1040,
    64: 1230, 73: 1410, 82: 1600, 91: 1790, 110: 2090, 146: 2750,
    200: 3850, 219: 4180, 237: 4620, 310: 5940, 328: 6270, 437: 8030,
    455: 8360, 582: 10120, 619: 10450, 800: 11990
  };

  function calculateLocalOnlyOver10Fare(company, roundedSalesKm) {
    if (roundedSalesKm <= 10) return null;
    let bracket = null;
    for (const row of LOCAL_OVER_10_BASE_BRACKETS) {
      if (roundedSalesKm <= row.high) {
        bracket = row;
        break;
      }
    }
    if (!bracket) {
      bracket = LOCAL_OVER_10_BASE_BRACKETS[LOCAL_OVER_10_BASE_BRACKETS.length - 1];
    }
    const { high, mid } = bracket;

    if (company === 'hokkaido') {
      if (high <= 100 && HOKKAIDO_LOCAL_11_TO_100_TABLE[high] !== undefined) {
        return HOKKAIDO_LOCAL_11_TO_100_TABLE[high];
      }
      if (HOKKAIDO_LOCAL_OVER_100_SPECIAL[high] !== undefined) {
        return HOKKAIDO_LOCAL_OVER_100_SPECIAL[high];
      }
      let raw = 0;
      if (mid <= 182) raw = mid * 23.11;
      else if (mid <= 273) raw = (182 * 23.11) + ((mid - 182) * 18.35);
      else if (mid <= 546) raw = (182 * 23.11) + (91 * 18.35) + ((mid - 273) * 14.02);
      else raw = (182 * 23.11) + (91 * 18.35) + (273 * 14.02) + ((mid - 546) * 7.72);
      const base = Math.round(raw / 100) * 100;
      return base + (base / 10);
    }

    if (company === 'east') {
      if (EAST_LOCAL_SPECIAL[high] !== undefined) {
        return EAST_LOCAL_SPECIAL[high];
      }
      let raw = 0;
      if (mid <= 273) raw = mid * 18.66;
      else if (mid <= 546) raw = (273 * 18.66) + ((mid - 273) * 14.80);
      else raw = (273 * 18.66) + (273 * 14.80) + ((mid - 546) * 7.70);
      const base = mid <= 100 ? Math.ceil(raw / 10) * 10 : Math.round(raw / 100) * 100;
      return base + Math.ceil(base / 100) * 10;
    }

    // JR東海・JR西日本 (第77条の6)
    if (CW_LOCAL_SPECIAL[high] !== undefined) {
      return CW_LOCAL_SPECIAL[high];
    }
    let raw = 0;
    if (mid <= 273) raw = mid * 17.80;
    else if (mid <= 546) raw = (273 * 17.80) + ((mid - 273) * 14.10);
    else raw = (273 * 17.80) + (273 * 14.10) + ((mid - 546) * 7.70);
    if (mid <= 100) {
      const base = Math.ceil(raw / 10) * 10;
      return base + Math.round(base / 100) * 10;
    }
    const base = Math.round(raw / 100) * 100;
    return base + (base / 10);
  }

  // B. JR西日本 電車特定区間 本体運賃表 (旅規第78条・2025年4月改定統合版、BF 10円を除く本体額)
  // ※101km以上は第78条第1項公式賃率(300km以下 15.50円、600km以下 12.30円＋第77条端数処理)で計算
  // ※大阪環状線単独表(旧D表)は2025年4月改定で電車特定区間へ統合廃止済み
  const WEST_DENSHA_TOKUTEI_TABLE = [
    { maxKm: 3, ticket: 140 }, { maxKm: 6, ticket: 170 }, { maxKm: 10, ticket: 190 },
    { maxKm: 15, ticket: 230 }, { maxKm: 20, ticket: 310 }, { maxKm: 25, ticket: 400 },
    { maxKm: 30, ticket: 480 }, { maxKm: 35, ticket: 570 }, { maxKm: 40, ticket: 650 },
    { maxKm: 45, ticket: 740 }, { maxKm: 50, ticket: 830 }, { maxKm: 60, ticket: 950 },
    { maxKm: 70, ticket: 1110 }, { maxKm: 80, ticket: 1290 }, { maxKm: 90, ticket: 1450 },
    { maxKm: 100, ticket: 1630 }
  ];

  // D. JR北海道 幹線単独運賃表 (2025年4月1日改定・第77条の2・別表第2号イ準拠 1000kmまで完備)
  const HOKKAIDO_MAIN_FARE_TABLE = [
    { maxKm: 3, ticket: 210 }, { maxKm: 6, ticket: 270 }, { maxKm: 10, ticket: 310 },
    { maxKm: 15, ticket: 360 }, { maxKm: 20, ticket: 470 }, { maxKm: 25, ticket: 580 },
    { maxKm: 30, ticket: 680 }, { maxKm: 35, ticket: 800 }, { maxKm: 40, ticket: 920 },
    { maxKm: 45, ticket: 1040 }, { maxKm: 50, ticket: 1210 }, { maxKm: 60, ticket: 1380 },
    { maxKm: 70, ticket: 1590 }, { maxKm: 80, ticket: 1800 }, { maxKm: 90, ticket: 2020 },
    { maxKm: 100, ticket: 2240 }, { maxKm: 120, ticket: 2530 }, { maxKm: 140, ticket: 3080 },
    { maxKm: 160, ticket: 3520 }, { maxKm: 180, ticket: 3960 }, { maxKm: 200, ticket: 4400 },
    { maxKm: 220, ticket: 4840 }, { maxKm: 240, ticket: 5170 }, { maxKm: 260, ticket: 5610 },
    { maxKm: 280, ticket: 5940 }, { maxKm: 300, ticket: 6270 }, { maxKm: 320, ticket: 6600 },
    { maxKm: 340, ticket: 6820 }, { maxKm: 360, ticket: 7150 }, { maxKm: 380, ticket: 7480 },
    { maxKm: 400, ticket: 7700 }, { maxKm: 420, ticket: 8030 }, { maxKm: 440, ticket: 8250 },
    { maxKm: 460, ticket: 8580 }, { maxKm: 480, ticket: 8800 }, { maxKm: 500, ticket: 9130 },
    { maxKm: 520, ticket: 9460 }, { maxKm: 540, ticket: 9680 }, { maxKm: 560, ticket: 10010 },
    { maxKm: 580, ticket: 10230 }, { maxKm: 600, ticket: 10560 },
    { maxKm: 640, ticket: 10890 }, { maxKm: 680, ticket: 11110 }, { maxKm: 720, ticket: 11440 },
    { maxKm: 760, ticket: 11770 }, { maxKm: 800, ticket: 12100 }, { maxKm: 840, ticket: 12430 },
    { maxKm: 880, ticket: 12650 }, { maxKm: 920, ticket: 12980 }, { maxKm: 960, ticket: 13310 },
    { maxKm: 1000, ticket: 13640 }
  ];

  // E. JR四国 幹線単独運賃表 (2023年5月20日改定・第77条の4準拠 400kmまで完備)
  const SHIKOKU_MAIN_FARE_TABLE = [
    { maxKm: 3, ticket: 190 }, { maxKm: 6, ticket: 240 }, { maxKm: 10, ticket: 280 },
    { maxKm: 15, ticket: 330 }, { maxKm: 20, ticket: 430 }, { maxKm: 25, ticket: 530 },
    { maxKm: 30, ticket: 630 }, { maxKm: 35, ticket: 740 }, { maxKm: 40, ticket: 850 },
    { maxKm: 45, ticket: 980 }, { maxKm: 50, ticket: 1080 }, { maxKm: 60, ticket: 1240 },
    { maxKm: 70, ticket: 1430 }, { maxKm: 80, ticket: 1640 }, { maxKm: 90, ticket: 1830 },
    { maxKm: 100, ticket: 2010 }, { maxKm: 120, ticket: 2310 }, { maxKm: 140, ticket: 2750 },
    { maxKm: 160, ticket: 3190 }, { maxKm: 180, ticket: 3630 }, { maxKm: 200, ticket: 3960 },
    { maxKm: 220, ticket: 4400 }, { maxKm: 240, ticket: 4730 }, { maxKm: 260, ticket: 5170 },
    { maxKm: 280, ticket: 5500 }, { maxKm: 300, ticket: 5830 },
    { maxKm: 320, ticket: 6160 }, { maxKm: 340, ticket: 6380 }, { maxKm: 360, ticket: 6710 },
    { maxKm: 380, ticket: 7040 }, { maxKm: 400, ticket: 7260 }
  ];

  // F. JR九州 幹線単独運賃表 (2025年4月1日改定・第77条の5・別表第2号イの3準拠 600kmまで完備)
  const KYUSHU_MAIN_FARE_TABLE = [
    { maxKm: 3, ticket: 200 }, { maxKm: 6, ticket: 240 }, { maxKm: 10, ticket: 270 },
    { maxKm: 15, ticket: 340 }, { maxKm: 20, ticket: 450 }, { maxKm: 25, ticket: 560 },
    { maxKm: 30, ticket: 660 }, { maxKm: 35, ticket: 760 }, { maxKm: 40, ticket: 870 },
    { maxKm: 45, ticket: 990 }, { maxKm: 50, ticket: 1090 }, { maxKm: 60, ticket: 1300 },
    { maxKm: 70, ticket: 1510 }, { maxKm: 80, ticket: 1730 }, { maxKm: 90, ticket: 1930 },
    { maxKm: 100, ticket: 2130 }, { maxKm: 120, ticket: 2420 }, { maxKm: 140, ticket: 2860 },
    { maxKm: 160, ticket: 3300 }, { maxKm: 180, ticket: 3740 }, { maxKm: 200, ticket: 4180 },
    { maxKm: 220, ticket: 4510 }, { maxKm: 240, ticket: 4950 }, { maxKm: 260, ticket: 5390 },
    { maxKm: 280, ticket: 5830 }, { maxKm: 300, ticket: 6270 }, { maxKm: 320, ticket: 6600 },
    { maxKm: 340, ticket: 6820 }, { maxKm: 360, ticket: 7150 }, { maxKm: 380, ticket: 7480 },
    { maxKm: 400, ticket: 7700 }, { maxKm: 420, ticket: 8030 }, { maxKm: 440, ticket: 8250 },
    { maxKm: 460, ticket: 8580 }, { maxKm: 480, ticket: 8800 }, { maxKm: 500, ticket: 9130 },
    { maxKm: 520, ticket: 9460 }, { maxKm: 540, ticket: 9680 }, { maxKm: 560, ticket: 10010 },
    { maxKm: 580, ticket: 10230 }, { maxKm: 600, ticket: 10560 }
  ];

  // G. 三島会社 跨線加算額表 (本州3社と跨る場合、三島会社区間の営業キロに応じて加算)
  const HOKKAIDO_ADDON_TABLE = [
    { maxKm: 25, addOn: 110 }, { maxKm: 50, addOn: 150 }, { maxKm: 75, addOn: 200 },
    { maxKm: 100, addOn: 240 }, { maxKm: 150, addOn: 290 }, { maxKm: 99999, addOn: 330 }
  ];

  const SHIKOKU_ADDON_TABLE = [
    { maxKm: 25, addOn: 110 }, { maxKm: 50, addOn: 150 }, { maxKm: 75, addOn: 190 },
    { maxKm: 100, addOn: 240 }, { maxKm: 150, addOn: 280 }, { maxKm: 99999, addOn: 330 }
  ];

  const KYUSHU_ADDON_TABLE = [
    { maxKm: 25, addOn: 70 }, { maxKm: 50, addOn: 110 }, { maxKm: 75, addOn: 140 },
    { maxKm: 100, addOn: 170 }, { maxKm: 150, addOn: 200 }, { maxKm: 99999, addOn: 220 }
  ];

  // 3. JR西日本 電車特定区間 対象駅セット (旅規第78条第2項準拠・2025年4月改定拡大版)
  const WEST_DENSHA_TOKUTEI_STATIONS = new Set([
    // 東海道・山陽本線: 野洲〜神戸〜網干
    '野洲', '守山', '栗東', '草津', '南草津', '瀬田', '石山', '膳所', '大津', '山科',
    '京都', '西大路', '桂川', '向日町', '長岡京', '山崎', '島本', '高槻', '摂津富田', 'JR総持寺',
    '茨木', '千里丘', '岸辺', '吹田', '東淀川', '新大阪', '大阪', '塚本', '尼崎', '立花',
    '甲子園口', '西宮', 'さくら夙川', '芦屋', '甲南山手', '摂津本山', '住吉', '六甲道', '摩耶', '灘',
    '三ノ宮', '元町', '神戸', '兵庫', '新長田', '鷹取', '須磨海浜公園', '須磨', '塩屋', '垂水',
    '舞子', '朝霧', '明石', '西明石', '大久保', '魚住', '土山', '東加古川', '加古川', '宝殿',
    '曽根', 'ひめじ別所', '御着', '東姫路', '姫路', '英賀保', 'はりま勝原', '網干',

    // 山陽本線(和田岬線): 兵庫〜和田岬
    '和田岬',

    // 大阪環状線: 全線
    '大阪', '福島', '野田', '西九条', '弁天町', '大正', '芦原橋', '今宮', '新今宮', '天王寺',
    '寺田町', '桃谷', '鶴橋', '玉造', '森ノ宮', '大阪城公園', '京橋', '桜ノ宮', '天満',

    // 桜島線 (JRゆめ咲線): 全線
    '安治川口', 'ユニバーサルシティ', '桜島',

    // JR東西線: 全線
    '大阪城北詰', '大阪天満宮', '北新地', '新福島', '海老江', '御幣島', '加島',

    // 片町線 (学研都市線: 松井山手〜京橋)
    '鴫野', '放出', '徳庵', '鴻池新田', '住道', '野崎', '四条畷', '忍ケ丘', '忍ヶ丘', '東寝屋川', '寝屋川公園',
    '星田', '河内磐船', '津田', '藤阪', '長尾', '松井山手',

    // おおさか東線: 新大阪〜久宝寺
    '南吹田', 'JR淡路', '城北公園通', 'JR野江', '高井田中央', 'JR河内永和',
    'JR俊徳道', 'JR長瀬', '衣摺加美北', '新加美', '久宝寺',

    // 関西本線 (大和路線: 奈良〜JR難波)
    'JR難波', '東部市場前', '平野', '加美', '八尾', '志紀',
    '柏原', '高井田', '河内堅上', '三郷', '王寺', '法隆寺', '大和小泉', '郡山', '奈良',

    // 阪和線 (天王寺〜和歌山、鳳〜東羽衣: 全線)
    '美章園', '南田辺', '鶴ケ丘', '鶴ヶ丘', '長居', '我孫子町', '杉本町', '浅香', '堺市', '三国ケ丘', '三国ヶ丘',
    '百舌鳥', '上野芝', '津久野', '鳳', '富木', '北信太', '信太山', '和泉府中', '久米田', '下松',
    '東岸和田', '東貝塚', '和泉橋本', '東佐野', '熊取', '日根野', '長滝', '新家', '和泉砂川',
    '和泉鳥取', '山中渓', '紀伊', '六十谷', '紀伊中ノ島', '和歌山', '東羽衣',

    // 関西空港線 (日根野〜関西空港: 全線)
    'りんくうタウン', '関西空港',

    // 奈良線 (城陽〜京都)
    '東福寺', '稲荷', 'JR藤森', '桃山', '六地蔵', '木幡', '黄檗', '宇治', 'JR小倉',
    '新田', '城陽',

    // 福知山線 (JR宝塚線: 尼崎〜新三田)
    '塚口', '猪名寺', '伊丹', '北伊丹', '川西池田', '中山寺', '宝塚', '生瀬', '西宮名塩',
    '武田尾', '道場', '三田', '新三田',

    // 山陰本線 (嵯峨野線: 京都〜亀岡)
    '梅小路京都西', '丹波口', '二条', '円町', '花園', '太秦', '嵯峨嵐山', '保津峡', '馬堀',
    '亀岡',

    // 湖西線 (山科〜堅田)
    '大津京', '唐崎', '比叡山坂本', 'おごと温泉', '堅田'
  ]);

  // JR西日本 電車特定区間 対象在来線IDセット (第78条第2項準拠・桜井線/和歌山線は対象外)
  const WEST_DENSHA_TOKUTEI_LINES = new Set([
    'tokaido-west', 'sanyo-main', 'sanyo-wadamisaki', 'osaka-loop', 'sakurajima-line',
    'jr-tozai', 'katamachi-line', 'osaka-higashi', 'kansai-west', 'hanwa-line',
    'kanku-line', 'nara-line', 'fukuchiyama-line', 'sanin-main', 'kosei-line'
  ]);

  // 旅規第70条特定区間 (東京付近太線区間) 駅セット (Single Source of Truth)
  // 山手線全駅、赤羽線 (池袋〜赤羽)、東北本線 (東京〜赤羽・尾久含む)、中央本線 (神田〜代々木)、総武本線 (御茶ノ水〜錦糸町、東京〜錦糸町)
  const RULE_70_STATION_NAMES = new Set([
    // 山手線全駅
    '東京', '有楽町', '新橋', '浜松町', '田町', '高輪ゲートウェイ', '品川', '大崎', '五反田', '目黒', '恵比寿',
    '渋谷', '原宿', '代々木', '新宿', '新大久保', '高田馬場', '目白', '池袋', '大塚', '巣鴨', '駒込', '田端',
    '西日暮里', '日暮里', '鶯谷', '上野', '御徒町', '秋葉原', '神田',
    // 赤羽線 (埼京線)
    '板橋', '十条', '赤羽',
    // 東北本線 (京浜東北線・尾久支線含む)
    '尾久', '上中里', '王子', '東十条',
    // 中央本線 (神田〜代々木)
    '御茶ノ水', '水道橋', '飯田橋', '市ケ谷', '市ヶ谷', '四ツ谷', '信濃町', '千駄ケ谷', '千駄ヶ谷',
    // 総武本線 (御茶ノ水〜錦糸町、東京〜錦糸町)
    '浅草橋', '両国', '錦糸町', '新日本橋', '馬喰町'
  ]);

  // 4. 特定都区市内 (旅規第86条) & 東京山手線内 (旅規第87条) 定義
  const SPECIFIC_CITY_ZONES = {
    // A. 東京山手線内 (中心駅: 東京) - 片道101〜200kmで適用
    yamanote: {
      id: 'yamanote',
      displayName: '東京山手線内',
      centerName: '東京',
      centerId: 'tokyo',
      minKm: 101,
      maxKm: 200,
      stationNames: new Set([
        '東京', '有楽町', '新橋', '浜松町', '田町', '高輪ゲートウェイ', '品川',
        '大崎', '五反田', '目黒', '恵比寿', '渋谷', '原宿', '代々木', '新宿',
        '新大久保', '高田馬場', '目白', '池袋', '大塚', '巣鴨', '駒込', '田端',
        '西日暮里', '日暮里', '鶯谷', '上野', '御徒町', '秋葉原', '神田',
        '御茶ノ水', '水道橋', '飯田橋', '市ヶ谷', '市ケ谷', '四ツ谷', '信濃町', '千駄ヶ谷', '千駄ケ谷'
      ])
    },

    // B. 東京都区内 (中心駅: 東京) - 片道201km以上で適用
    tokyo: {
      id: 'tokyo',
      displayName: '東京都区内',
      centerName: '東京',
      centerId: 'tokyo',
      minKm: 201,
      stationNames: new Set([
        '東京', '有楽町', '新橋', '浜松町', '田町', '高輪ゲートウェイ', '品川',
        '大崎', '五反田', '目黒', '恵比寿', '渋谷', '原宿', '代々木', '新宿',
        '新大久保', '高田馬場', '目白', '池袋', '大塚', '巣鴨', '駒込', '田端',
        '西日暮里', '日暮里', '鶯谷', '上野', '御徒町', '秋葉原', '神田',
        '御茶ノ水', '水道橋', '飯田橋', '市ヶ谷', '市ケ谷', '四ツ谷', '信濃町', '千駄ヶ谷', '千駄ケ谷',
        '大久保', '東中野', '中野', '高円寺', '阿佐ヶ谷', '阿佐ケ谷', '荻窪', '西荻窪',
        '浅草橋', '両国', '錦糸町', '亀戸', '平井', '新小岩', '小岩', '新日本橋', '馬喰町',
        '八丁堀', '越中島', '潮見', '新木場', '葛西臨海公園',
        '大井町', '大森', '蒲田', '西大井',
        '尾久', '上中里', '王子', '東十条', '十条', '板橋', '赤羽', '北赤羽', '浮間舟渡',
        '三河島', '南千住', '北千住', '綾瀬', '亀有', '金町'
      ])
    },

    // C. 横浜市内 (中心駅: 横浜) - 片道201km以上で適用
    yokohama: {
      id: 'yokohama',
      displayName: '横浜市内',
      centerName: '横浜',
      centerId: 'yokohama',
      minKm: 201,
      stationNames: new Set([
        // 東海道本線・支線（相鉄・JR直通）
        '川崎', '鶴見', '新子安', '東神奈川', '横浜', '保土ケ谷', '保土ヶ谷', '東戸塚', '戸塚',
        '羽沢横浜国大',
        // 根岸線（大船は含まない）
        '桜木町', '関内', '石川町', '山手', '根岸', '磯子', '新杉田', '洋光台', '港南台', '本郷台',
        // 横浜線
        '大口', '菊名', '新横浜', '小机', '鴨居', '中山', '十日市場', '長津田',
        // 南武線（本線・浜川崎支線）
        '矢向', '尻手', '八丁畷', '川崎新町', '小田栄', '浜川崎',
        // 鶴見線（本線・海芝浦支線・大川支線）
        '国道', '鶴見小野', '弁天橋', '浅野', '安善', '武蔵白石', '昭和', '扇町', '新芝浦', '海芝浦', '大川'
      ])
    },

    // D. 名古屋市内 (中心駅: 名古屋) - 片道201km以上で適用
    nagoya: {
      id: 'nagoya',
      displayName: '名古屋市内',
      centerName: '名古屋',
      centerId: 'nagoya',
      minKm: 201,
      stationNames: new Set([
        '名古屋', '尾頭橋', '金山', '熱田', '笠寺', '大高', '南大高',
        '千種', '大曽根', '新守山', '鶴舞',
        '八田', '春田'
      ])
    },

    // E. 京都市内 (中心駅: 京都) - 片道201km以上で適用
    kyoto: {
      id: 'kyoto',
      displayName: '京都市内',
      centerName: '京都',
      centerId: 'kyoto',
      minKm: 201,
      stationNames: new Set([
        '京都', '山科', '西大路', '桂川',
        '梅小路京都西', '丹波口', '二条', '円町', '花園', '太秦', '嵯峨嵐山', '保津峡',
        '東福寺', '稲荷', 'JR藤森', '桃山'
      ])
    },

    // F. 大阪市内 (中心駅: 大阪) - 片道201km以上で適用
    osaka: {
      id: 'osaka',
      displayName: '大阪市内',
      centerName: '大阪',
      centerId: 'st-fzkz',
      minKm: 201,
      stationNames: new Set([
        '大阪', '東淀川', '塚本', '新大阪',
        '福島', '野田', '西九条', '弁天町', '大正', '芦原橋', '今宮', '新今宮', '天王寺',
        '寺田町', '桃谷', '鶴橋', '玉造', '森ノ宮', '大阪城公園', '京橋', '桜ノ宮', '天満',
        '安治川口', 'ユニバーサルシティ', '桜島',
        '加島', '御幣島', '海老江', '新福島', '北新地', '大阪天満宮', '大阪城北詰',
        '鴫野', '放出',
        '南吹田', 'JR淡路', '城北公園通', 'JR野江', '高井田中央', 'JR河内永和', 'JR俊徳道', 'JR長瀬', '衣摺加美北', '新加美',
        'JR難波', '東部市場前', '平野', '加美',
        '美章園', '南田辺', '鶴ヶ丘', '長居', '我孫子町', '杉本町'
      ])
    },

    // G. 神戸市内 (中心駅: 神戸) - 片道201km以上で適用
    kobe: {
      id: 'kobe',
      displayName: '神戸市内',
      centerName: '神戸',
      centerId: 'st-l6l6',
      minKm: 201,
      stationNames: new Set([
        '神戸', '元町', '三ノ宮', '灘', '摩耶', '六甲道', '住吉', '摂津本山', '甲南山手',
        '兵庫', '新長田', '鷹取', '須磨海浜公園', '須磨', '塩屋', '垂水', '舞子',
        '新神戸'
      ])
    },

    // H. 広島市内 (中心駅: 広島) - 片道201km以上で適用
    hiroshima: {
      id: 'hiroshima',
      displayName: '広島市内',
      centerName: '広島',
      centerId: 'hiroshima',
      minKm: 201,
      stationNames: new Set([
        '広島', '天神川', '向洋', '海田市', '安芸中野', '中野東', '瀬野', '矢野',
        '横川', '西広島', '新井口', '五日市',
        '新白島', '三滝', '安芸長束', '下祗園', '古市橋', '大町', '緑井', '七軒茶屋', '梅林', '上八木', '中島', '可部', '河戸帆待川', 'あき亀山',
        '矢賀', '戸坂', '安芸矢口', '玖村', '下深川', '中深川', '上深川', '狩留家', '白木山', '中三田', '上三田', '志和口', '井原市'
      ])
    },

    // I. 北九州市内 (中心駅: 小倉) - 片道201km以上で適用
    kitakyushu: {
      id: 'kitakyushu',
      displayName: '北九州市内',
      centerName: '小倉',
      centerId: 'kokura',
      minKm: 201,
      stationNames: new Set([
        '小倉', '西小倉', '九州工大前', '戸畑', '枝光', 'スペースワールド', '八幡', '黒崎', '陣原', '折尾',
        '門司港', '小森江', '門司',
        '南小倉', '城野', '安部山公園', '下曽根', '朽網',
        '石田', '志井公園', '志井', '石原町', '呼野',
        '若松', '藤ノ木', '奥洞海', '二島', '本城'
      ])
    },

    // J. 福岡市内 (中心駅: 博多) - 片道201km以上で適用
    // 旅規第86条第10号: 筑肥線（姪浜・下山門・今宿・九大学研都市・周船寺）は福岡市内から除外
    fukuoka: {
      id: 'fukuoka',
      displayName: '福岡市内',
      centerName: '博多',
      centerId: 'hakata',
      minKm: 201,
      stationNames: new Set([
        '博多', '吉塚', '箱崎', '千早', '香椎', '九産大前', '福工大前',
        '竹下', '笹原', '南福岡',
        '西戸崎', '海ノ中道', '雁ノ巣', '奈多', '和白', '香椎神宮', '舞松原', '土井'
      ])
    },

    // K. 仙台市内 (中心駅: 仙台) - 片道201km以上で適用
    sendai: {
      id: 'sendai',
      displayName: '仙台市内',
      centerName: '仙台',
      centerId: 'sendai',
      minKm: 201,
      stationNames: new Set([
        '仙台', '東仙台', '岩切', '南仙台', '太子堂', '長町',
        '東照宮', '北仙台', '北山', '東北福祉大前', '国見', '葛岡', '陸前落合', '愛子', '陸前白沢', '熊ヶ根', '作並', '奥新川',
        'あおば通', '榴ヶ岡', '宮城野原', '陸前原ノ町', '苦竹', '小鶴新田', '福田町', '陸前高砂', '中野栄'
      ])
    },

    // L. 札幌市内 (中心駅: 札幌) - 片道201km以上で適用
    sapporo: {
      id: 'sapporo',
      displayName: '札幌市内',
      centerName: '札幌',
      centerId: 'sapporo',
      minKm: 201,
      stationNames: new Set([
        '札幌', '桑園', '琴似', '発寒中央', '発寒', '稲積公園', '手稲', '稲穂', '星置', 'ほしみ',
        '苗穂', '白石', '厚別', '森林公園',
        '平和', '新札幌', '上野幌',
        '八軒', '新川', '新琴似', '太平', '百合が原', '篠路', '拓北', 'あいの里教育大', 'あいの里公園'
      ])
    }
  };

  // 5. 旅規第69条 (特定区間通過の最短営業キロ計算) 公式全9区間定義
  const ARTICLE_69_CORRIDORS = [
    {
      id: 'art69::onuma-mori',
      name: '大沼〜森（渡島砂原経由・大沼公園経由計算）',
      company: 'hokkaido',
      endStationNames: ['大沼', '森'],
      endAspectNeighbors: {
        '大沼': new Set(['仁山', '新函館北斗']),
        '森': new Set(['石倉'])
      },
      detourLineIds: new Set(['hokkaido-hakodate-sawara']),
      detourStationNames: new Set(['渡島砂原']),
      shortcutLineId: 'hokkaido-hakodate',
      shortcutKm: 22.5,
      detourKm: 35.3
    },
    {
      id: 'art69::nippori-akabane',
      name: '日暮里〜赤羽（尾久経由・田端経由同一扱い）',
      company: 'east',
      endStationNames: ['日暮里', '赤羽'],
      endAspectNeighbors: {
        '日暮里': new Set(['鶯谷', '三河島']),
        '赤羽': new Set(['川口', '北赤羽', '十条'])
      },
      detourLineIds: new Set(['tohoku-main']),
      detourStationNames: new Set(['尾久']),
      shortcutLineId: 'tohoku-main',
      shortcutKm: 7.4,
      detourKm: 7.6
    },
    {
      id: 'art69::akabane-omiya',
      name: '赤羽〜大宮（埼京線迂回）',
      company: 'east',
      endStationNames: ['赤羽', '大宮'],
      endAspectNeighbors: {
        '赤羽': new Set(['尾久', '東十条', '十条']),
        '大宮': new Set(['土呂', '宮原', '日進', '小山', '熊谷'])
      },
      detourLineIds: new Set(['tohoku-main']),
      detourStationNames: new Set(['武蔵浦和']),
      shortcutLineId: 'tohoku-main',
      shortcutKm: 17.1,
      detourKm: 18.0
    },
    {
      id: 'art69::shinagawa-tsurumi',
      name: '品川〜鶴見（品鶴線迂回）',
      company: 'east',
      endStationNames: ['品川', '鶴見'],
      endAspectNeighbors: {
        '品川': new Set(['高輪ゲートウェイ', '東京', '大崎']),
        '鶴見': new Set(['新子安', '国道', '羽沢横浜国大'])
      },
      detourLineIds: new Set(['tokaido']),
      detourStationNames: new Set(['武蔵小杉', '西大井', '新川崎']),
      shortcutLineId: 'tokaido',
      shortcutKm: 14.9,
      detourKm: 17.8
    },
    {
      id: 'art69::tokyo-soga',
      name: '東京〜蘇我（京葉線迂回・総武本線・外房線経由計算）',
      company: 'east',
      endStationNames: ['東京', '蘇我'],
      endAspectNeighbors: {
        '東京': new Set(['品川', '有楽町', '神田']),
        '蘇我': new Set(['鎌取', '浜野'])
      },
      detourLineIds: new Set(['keiyo']),
      detourStationNames: new Set(['新木場', '舞浜', '新浦安', '海浜幕張']),
      shortcutLineId: 'sobu-main',
      shortcutKm: 43.0,
      detourKm: 43.0,
      applyWhenEqualKm: true
    },
    {
      id: 'art69::yamashina-omishiotsu',
      name: '山科〜近江塩津（米原経由・湖西線計算）',
      company: 'west',
      endStationNames: ['山科', '近江塩津'],
      endAspectNeighbors: {
        '山科': new Set(['京都']),
        '近江塩津': new Set(['新疋田'])
      },
      detourLineIds: new Set(['tokaido-west', 'hokuriku-main']),
      detourStationNames: new Set(['米原']),
      shortcutLineId: 'kosei-line',
      shortcutKm: 74.1,
      detourKm: 93.6
    },
    {
      id: 'art69::osaka-tennoji',
      name: '大阪〜天王寺（西九条経由・天満経由計算）',
      company: 'west',
      endStationNames: ['大阪', '天王寺'],
      endAspectNeighbors: {
        '大阪': new Set(['塚本', '新大阪']),
        '天王寺': new Set(['東部市場前', '美章園'])
      },
      detourLineIds: new Set(['osaka-loop']),
      detourStationNames: new Set(['西九条', '福島']),
      shortcutLineId: 'osaka-loop',
      shortcutKm: 10.7,
      detourKm: 11.0
    },
    {
      id: 'art69::mihara-kaitaichi',
      name: '三原〜海田市（呉線迂回）',
      company: 'west',
      endStationNames: ['三原', '海田市'],
      endAspectNeighbors: {
        '三原': new Set(['糸崎', '新尾道']),
        '海田市': new Set(['向洋'])
      },
      detourLineIds: new Set(['kure-line']),
      shortcutLineId: 'sanyo-main',
      shortcutKm: 65.0,
      detourKm: 87.0
    },
    {
      id: 'art69::iwakuni-kushigahama',
      name: '岩国〜櫛ケ浜（山陽本線柳井迂回）',
      company: 'west',
      endStationNames: ['岩国', '櫛ヶ浜'],
      endAspectNeighbors: {
        '岩国': new Set(['和木']),
        '櫛ケ浜': new Set(['徳山'])
      },
      detourLineIds: new Set(['sanyo-main']),
      detourStationNames: new Set(['柳井']),
      shortcutLineId: 'gantoku-line',
      shortcutKm: 43.7,
      detourKm: 65.4
    }
  ];

  // 6. 分岐駅を通過する列車に乗車する場合の特例 (全45区間)
  const BRANCH_PASS_EXEMPTIONS = [
    { id: 'branch-pass::st-fv1g9--st-plgo', type: 'branch-pass', branchStationId: 'st-fv1g9', branchStationName: '東釧路', turnaroundStationId: 'st-plgo', turnaroundStationName: '釧路', intermediateStationIds: [], lineIds: ['hokkaido-nemuro'], oneWayKm: 2.9, company: 'hokkaido', isLocal: false },
    { id: 'branch-pass::st-fe1q8--st-huog', type: 'branch-pass', branchStationId: 'st-fe1q8', branchStationName: '新旭川', turnaroundStationId: 'st-huog', turnaroundStationName: '旭川', intermediateStationIds: ['st-d8zat2'], lineIds: ['hokkaido-soya'], oneWayKm: 3.7, company: 'hokkaido', isLocal: false },
    { id: 'branch-pass::st-kt92-2--sapporo', type: 'branch-pass', branchStationId: 'st-kt92-2', branchStationName: '白石', turnaroundStationId: 'sapporo', turnaroundStationName: '札幌', intermediateStationIds: ['st-mxcb'], lineIds: ['hokkaido-hakodate'], oneWayKm: 5.8, company: 'hokkaido', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::st-i7z5--sapporo', type: 'branch-pass', branchStationId: 'st-i7z5', branchStationName: '桑園', turnaroundStationId: 'sapporo', turnaroundStationName: '札幌', intermediateStationIds: [], lineIds: ['hokkaido-hakodate'], oneWayKm: 1.6, company: 'hokkaido', isLocal: false },
    { id: 'branch-pass::st-g6bvh--st-jmm3n', type: 'branch-pass', branchStationId: 'st-g6bvh', branchStationName: '沼ノ端', turnaroundStationId: 'st-jmm3n', turnaroundStationName: '苫小牧', intermediateStationIds: [], lineIds: ['hokkaido-muroran'], oneWayKm: 8.8, company: 'hokkaido', isLocal: false },
    { id: 'branch-pass::kawabe--hirosaki', type: 'branch-pass', branchStationId: 'kawabe', branchStationName: '川部', turnaroundStationId: 'hirosaki', turnaroundStationName: '弘前', intermediateStationIds: ['st-farsw'], lineIds: ['ou-main'], oneWayKm: 6.3, company: 'east', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::oiwake--akita', type: 'branch-pass', branchStationId: 'oiwake', branchStationName: '追分', turnaroundStationId: 'akita', turnaroundStationName: '秋田', intermediateStationIds: ['st-e3hvb1', 'st-fbv3', 'st-c60s1'], lineIds: ['ou-main'], oneWayKm: 13.0, company: 'east', isLocal: false },
    { id: 'branch-pass::uzen-chitose--yamagata', type: 'branch-pass', branchStationId: 'uzen-chitose', branchStationName: '羽前千歳', turnaroundStationId: 'yamagata', turnaroundStationName: '山形', intermediateStationIds: ['st-cmdm0'], lineIds: ['ou-main'], oneWayKm: 4.8, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-yamagata'], adjStationId: 'st-fu8s', passedMainNeighborIds: ['st-cm3dm'] }] },
    { id: 'branch-pass::st-cmdm0--yamagata', type: 'branch-pass', branchStationId: 'st-cmdm0', branchStationName: '北山形', turnaroundStationId: 'yamagata', turnaroundStationName: '山形', intermediateStationIds: [], lineIds: ['ou-main'], oneWayKm: 1.9, company: 'east', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-yamagata'], adjStationId: 'st-fu8s', passedMainNeighborIds: ['uzen-chitose'] }] },
    { id: 'branch-pass::asaka-nagamori--koriyama', type: 'branch-pass', branchStationId: 'asaka-nagamori', branchStationName: '安積永盛', turnaroundStationId: 'koriyama', turnaroundStationName: '郡山', intermediateStationIds: [], lineIds: ['tohoku-main'], oneWayKm: 4.6, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tohoku', 'shinkansen-yamagata'], adjStationId: 'shin-shirakawa', passedMainNeighborIds: ['st-my42t'] }] },
    { id: 'branch-pass::amarume--sakata', type: 'branch-pass', branchStationId: 'amarume', branchStationName: '余目', turnaroundStationId: 'sakata', turnaroundStationName: '酒田', intermediateStationIds: ['st-cka30', 'st-l6tk', 'st-fuszz'], lineIds: ['uetsu-main'], oneWayKm: 12.2, company: 'east', isLocal: false },
    { id: 'branch-pass::miyauchi--nagaoka', type: 'branch-pass', branchStationId: 'miyauchi', branchStationName: '宮内', turnaroundStationId: 'nagaoka', turnaroundStationName: '長岡', intermediateStationIds: [], lineIds: ['shinetsu-line'], oneWayKm: 3.0, company: 'east', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-joetsu'], adjStationId: 'st-j1ka', passedMainNeighborIds: ['st-i97qnw'] }] },
    { id: 'branch-pass::hoshakuji--utsunomiya', type: 'branch-pass', branchStationId: 'hoshakuji', branchStationName: '宝積寺', turnaroundStationId: 'utsunomiya', turnaroundStationName: '宇都宮', intermediateStationIds: ['st-gbl7'], lineIds: ['tohoku-main'], oneWayKm: 11.7, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tohoku', 'shinkansen-yamagata'], adjStationId: 'nasushiobara', passedMainNeighborIds: ['ujiie'] }] },
    { id: 'branch-pass::shin-maebashi--takasaki', type: 'branch-pass', branchStationId: 'shin-maebashi', branchStationName: '新前橋', turnaroundStationId: 'takasaki', turnaroundStationName: '高崎', intermediateStationIds: ['st-e5zt', 'st-1da94vc'], lineIds: ['joetsu-line'], oneWayKm: 7.3, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-joetsu'], adjStationId: 'jomokogen', passedMainNeighborIds: ['st-gqost3'] }] },
    { id: 'branch-pass::kuragano--takasaki', type: 'branch-pass', branchStationId: 'kuragano', branchStationName: '倉賀野', turnaroundStationId: 'takasaki', turnaroundStationName: '高崎', intermediateStationIds: [], lineIds: ['takasaki-line'], oneWayKm: 4.4, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-joetsu', 'shinkansen-hokuriku'], adjStationId: 'honjowaseda', passedMainNeighborIds: ['shimmachi'] }] },
    { id: 'branch-pass::higashi-kanagawa--yokohama', type: 'branch-pass', branchStationId: 'higashi-kanagawa', branchStationName: '東神奈川', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: [], lineIds: ['tokaido'], oneWayKm: 1.8, company: 'east', isLocal: false },
    { id: 'branch-pass::kanda--tokyo', type: 'branch-pass', branchStationId: 'kanda', branchStationName: '神田', turnaroundStationId: 'tokyo', turnaroundStationName: '東京', intermediateStationIds: [], lineIds: ['tohoku-main', 'chuo-main'], oneWayKm: 1.3, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tohoku', 'shinkansen-joetsu', 'shinkansen-hokuriku', 'shinkansen-yamagata', 'shinkansen-akita'], adjStationId: 'ueno', passedMainNeighborIds: ['akihabara'] }] },
    { id: 'branch-pass::yoyogi--shinjuku', type: 'branch-pass', branchStationId: 'yoyogi', branchStationName: '代々木', turnaroundStationId: 'shinjuku', turnaroundStationName: '新宿', intermediateStationIds: [], lineIds: ['yamanote', 'chuo-main'], oneWayKm: 0.7, company: 'east', isLocal: false },
    { id: 'branch-pass::shiojiri--matsumoto', type: 'branch-pass', branchStationId: 'shiojiri', branchStationName: '塩尻', turnaroundStationId: 'matsumoto', turnaroundStationName: '松本', intermediateStationIds: ['st-cpm9x', 'st-gpi5', 'st-i06c', 'st-gi5x'], lineIds: ['shinonoi-line'], oneWayKm: 13.3, company: 'east', isLocal: false },
    { id: 'branch-pass::st-pb5s--nagoya', type: 'branch-pass', branchStationId: 'st-pb5s', branchStationName: '金山', turnaroundStationId: 'nagoya', turnaroundStationName: '名古屋', intermediateStationIds: ['st-e8uws'], lineIds: ['tokai-tokaido', 'tokai-chuo'], oneWayKm: 3.3, company: 'central', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tokaido'], adjStationId: 'mikawa-anjo', passedMainNeighborIds: ['st-jzbz'] }] },
    { id: 'branch-pass::st-ilbmru--tsuruga', type: 'branch-pass', branchStationId: 'st-ilbmru', branchStationName: '近江塩津', turnaroundStationId: 'tsuruga', turnaroundStationName: '敦賀', intermediateStationIds: ['st-fgtyt'], lineIds: ['hokuriku-main'], oneWayKm: 14.5, company: 'west', isLocal: false },
    { id: 'branch-pass::st-ge4g--kyoto', type: 'branch-pass', branchStationId: 'st-ge4g', branchStationName: '山科', turnaroundStationId: 'kyoto', turnaroundStationName: '京都', intermediateStationIds: [], lineIds: ['tokaido-west'], oneWayKm: 5.5, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tokaido'], adjStationId: 'maibara', passedMainNeighborIds: ['st-frha'] }] },
    { id: 'branch-pass::shin-osaka--st-fzkz', type: 'branch-pass', branchStationId: 'shin-osaka', branchStationName: '新大阪', turnaroundStationId: 'st-fzkz', turnaroundStationName: '大阪', intermediateStationIds: [], lineIds: ['tokaido-west'], oneWayKm: 3.8, company: 'west', isLocal: false },
    { id: 'branch-pass::st-g76a--st-fzkz', type: 'branch-pass', branchStationId: 'st-g76a', branchStationName: '尼崎', turnaroundStationId: 'st-fzkz', turnaroundStationName: '大阪', intermediateStationIds: ['st-flea'], lineIds: ['tokaido-west'], oneWayKm: 7.7, company: 'west', isLocal: false },
    { id: 'branch-pass::st-flpgh--okayama', type: 'branch-pass', branchStationId: 'st-flpgh', branchStationName: '東岡山', turnaroundStationId: 'okayama', turnaroundStationName: '岡山', intermediateStationIds: ['st-quji', 'st-klfs1'], lineIds: ['sanyo-main'], oneWayKm: 7.3, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'aioi', passedMainNeighborIds: ['st-e2dl-1'] }] },
    { id: 'branch-pass::st-e64u--okayama', type: 'branch-pass', branchStationId: 'st-e64u', branchStationName: '倉敷', turnaroundStationId: 'okayama', turnaroundStationName: '岡山', intermediateStationIds: ['st-cw63w', 'st-gpwf', 'st-dtdj'], lineIds: ['sanyo-main'], oneWayKm: 15.9, company: 'west', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'shin-kurashiki', passedMainNeighborIds: ['st-kv879'] }] },
    { id: 'branch-pass::st-ahzz09--st-i1uj', type: 'branch-pass', branchStationId: 'st-ahzz09', branchStationName: '備中神代', turnaroundStationId: 'st-i1uj', turnaroundStationName: '新見', intermediateStationIds: ['st-gg70'], lineIds: ['hakubi-line'], oneWayKm: 6.4, company: 'west', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::st-aiq9lt--st-lo3h', type: 'branch-pass', branchStationId: 'st-aiq9lt', branchStationName: '伯耆大山', turnaroundStationId: 'st-lo3h', turnaroundStationName: '米子', intermediateStationIds: ['st-dfmjba'], lineIds: ['sanin-main'], oneWayKm: 4.8, company: 'west', isLocal: false },
    { id: 'branch-pass::st-dudjm--st-dqh4', type: 'branch-pass', branchStationId: 'st-dudjm', branchStationName: '宇多津', turnaroundStationId: 'st-dqh4', turnaroundStationName: '丸亀', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 2.6, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-dij15--st-dqh4', type: 'branch-pass', branchStationId: 'st-dij15', branchStationName: '多度津', turnaroundStationId: 'st-dqh4', turnaroundStationName: '丸亀', intermediateStationIds: ['st-hzgizz'], lineIds: ['shikoku-yosan'], oneWayKm: 4.2, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-j7br--st-eqe9', type: 'branch-pass', branchStationId: 'st-j7br', branchStationName: '池谷', turnaroundStationId: 'st-eqe9', turnaroundStationName: '勝瑞', intermediateStationIds: [], lineIds: ['shikoku-kotoku'], oneWayKm: 2.7, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-dy8k--st-gsdf', type: 'branch-pass', branchStationId: 'st-dy8k', branchStationName: '佐古', turnaroundStationId: 'st-gsdf', turnaroundStationName: '徳島', intermediateStationIds: [], lineIds: ['shikoku-kotoku'], oneWayKm: 1.4, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-fnn--st-jeos5v', type: 'branch-pass', branchStationId: 'st-fnn', branchStationName: '佃', turnaroundStationId: 'st-jeos5v', turnaroundStationName: '阿波池田', intermediateStationIds: [], lineIds: ['shikoku-dosan'], oneWayKm: 5.1, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-cp3sr--st-byn7o', type: 'branch-pass', branchStationId: 'st-cp3sr', branchStationName: '向井原', turnaroundStationId: 'st-byn7o', turnaroundStationName: '伊予市', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 2.5, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-av3kfu--st-dtigh', type: 'branch-pass', branchStationId: 'st-av3kfu', branchStationName: '北宇和島', turnaroundStationId: 'st-dtigh', turnaroundStationName: '宇和島', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 1.5, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-glnk9--hiroshima', type: 'branch-pass', branchStationId: 'st-glnk9', branchStationName: '海田市', turnaroundStationId: 'hiroshima', turnaroundStationName: '広島', intermediateStationIds: ['st-ewbe', 'st-dnaqw'], lineIds: ['sanyo-main'], oneWayKm: 6.4, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'higashi-hiroshima', passedMainNeighborIds: ['st-c35x3k'] }] },
    { id: 'branch-pass::st-ikmr-1--hiroshima', type: 'branch-pass', branchStationId: 'st-ikmr-1', branchStationName: '横川', turnaroundStationId: 'hiroshima', turnaroundStationName: '広島', intermediateStationIds: ['st-fguyx'], lineIds: ['sanyo-main'], oneWayKm: 3.0, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'shin-iwakuni', passedMainNeighborIds: ['st-kllle'] }] },
    { id: 'branch-pass::st-gp26--st-e3g7', type: 'branch-pass', branchStationId: 'st-gp26', branchStationName: '幡生', turnaroundStationId: 'st-e3g7', turnaroundStationName: '下関', intermediateStationIds: [], lineIds: ['sanyo-main'], oneWayKm: 3.5, company: 'west', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::st-kl40p--kokura', type: 'branch-pass', branchStationId: 'st-kl40p', branchStationName: '西小倉', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: [], lineIds: ['kyushu-kagoshima', 'kyushu-nippo'], oneWayKm: 0.8, company: 'kyushu', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'hakata', passedMainNeighborIds: ['st-yiawa2'], allowSeparateShinkansen: true, separateConvOnlyDeduction: true }] },
    { id: 'branch-pass::st-es1d--hakata', type: 'branch-pass', branchStationId: 'st-es1d', branchStationName: '吉塚', turnaroundStationId: 'hakata', turnaroundStationName: '博多', intermediateStationIds: [], lineIds: ['kyushu-kagoshima'], oneWayKm: 1.8, company: 'kyushu', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'kokura', passedMainNeighborIds: ['st-ljst'], allowSeparateShinkansen: true, separateConvOnlyDeduction: true }] },
    { id: 'branch-pass::st-buxvc--st-e9gw', type: 'branch-pass', branchStationId: 'st-buxvc', branchStationName: '久保田', turnaroundStationId: 'st-e9gw', turnaroundStationName: '佐賀', intermediateStationIds: ['st-pkaz'], lineIds: ['kyushu-nagasaki'], oneWayKm: 6.4, company: 'kyushu', isLocal: false },
    { id: 'branch-pass::st-fqgw--kokura', type: 'branch-pass', branchStationId: 'st-fqgw', branchStationName: '城野', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: ['st-kl40p', 'st-cnjox'], lineIds: ['kyushu-nippo'], oneWayKm: 6.1, company: 'kyushu', isLocal: false },
    { id: 'branch-pass::st-j1b8--nagasaki', type: 'branch-pass', branchStationId: 'st-j1b8', branchStationName: '浦上', turnaroundStationId: 'nagasaki', turnaroundStationName: '長崎', intermediateStationIds: [], lineIds: ['kyushu-nagasaki'], oneWayKm: 1.6, company: 'kyushu', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-nishi-kyushu'], adjStationId: 'isahaya', passedMainNeighborIds: ['st-k8tb'] }] },
    { id: 'branch-pass::st-g1o8--kumamoto', type: 'branch-pass', branchStationId: 'st-g1o8', branchStationName: '宇土', turnaroundStationId: 'kumamoto', turnaroundStationName: '熊本', intermediateStationIds: ['st-kow4h', 'st-ggzi', 'st-g2po'], lineIds: ['kyushu-kagoshima'], oneWayKm: 10.9, company: 'kyushu', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-kyushu'], adjStationId: 'shin-yatsushiro', passedMainNeighborIds: ['st-i6q5'] }] },
    { id: 'branch-pass::st-ke6x--st-cnjxz', type: 'branch-pass', branchStationId: 'st-ke6x', branchStationName: '田吉', turnaroundStationId: 'st-cnjxz', turnaroundStationName: '南宮崎', intermediateStationIds: [], lineIds: ['kyushu-nichinan'], oneWayKm: 2.0, company: 'kyushu', isLocal: true }
  ];

  // 7. 特定の列車による折り返し区間外乗車 (全15区間)
  const SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS = [
    { id: 'specific-train-turnaround::st-kt92-2--sapporo', type: 'specific-train-turnaround', branchStationId: 'st-kt92-2', branchStationName: '白石', turnaroundStationId: 'sapporo', turnaroundStationName: '札幌', intermediateStationIds: ['st-mxcb'], lineIds: ['hokkaido-hakodate'], oneWayKm: 5.8, company: 'hokkaido', isLocal: false },
    { id: 'specific-train-turnaround::kawabe--hirosaki', type: 'specific-train-turnaround', branchStationId: 'kawabe', branchStationName: '川部', turnaroundStationId: 'hirosaki', turnaroundStationName: '弘前', intermediateStationIds: ['st-farsw'], lineIds: ['ou-main'], oneWayKm: 6.3, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::st-cmdm0--yamagata', type: 'specific-train-turnaround', branchStationId: 'st-cmdm0', branchStationName: '北山形', turnaroundStationId: 'yamagata', turnaroundStationName: '山形', intermediateStationIds: [], lineIds: ['ou-main'], oneWayKm: 1.9, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::miyauchi--nagaoka', type: 'specific-train-turnaround', branchStationId: 'miyauchi', branchStationName: '宮内', turnaroundStationId: 'nagaoka', turnaroundStationName: '長岡', intermediateStationIds: [], lineIds: ['shinetsu-line'], oneWayKm: 3.0, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::nippori--ueno', type: 'specific-train-turnaround', branchStationId: 'nippori', branchStationName: '日暮里', turnaroundStationId: 'ueno', turnaroundStationName: '上野', intermediateStationIds: ['uguisudani'], lineIds: ['tohoku-main'], oneWayKm: 2.2, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::st-pb5s--nagoya', type: 'specific-train-turnaround', branchStationId: 'st-pb5s', branchStationName: '金山', turnaroundStationId: 'nagoya', turnaroundStationName: '名古屋', intermediateStationIds: ['st-e8uws'], lineIds: ['tokai-tokaido', 'tokai-chuo'], oneWayKm: 3.3, company: 'central', isLocal: false },
    { id: 'specific-train-turnaround::st-e64u--okayama', type: 'specific-train-turnaround', branchStationId: 'st-e64u', branchStationName: '倉敷', turnaroundStationId: 'okayama', turnaroundStationName: '岡山', intermediateStationIds: ['st-cw63w', 'st-gpwf', 'st-dtdj'], lineIds: ['sanyo-main'], oneWayKm: 15.9, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-ahzz09--st-i1uj', type: 'specific-train-turnaround', branchStationId: 'st-ahzz09', branchStationName: '備中神代', turnaroundStationId: 'st-i1uj', turnaroundStationName: '新見', intermediateStationIds: ['st-gg70'], lineIds: ['hakubi-line'], oneWayKm: 6.4, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-dudjm--st-qwme', type: 'specific-train-turnaround', branchStationId: 'st-dudjm', branchStationName: '宇多津', turnaroundStationId: 'st-qwme', turnaroundStationName: '高松', intermediateStationIds: ['st-qvpi', 'st-r0x1', 'st-lf2q', 'st-f8vd-1', 'st-hzhi66', 'st-r8vp', 'st-cbyke', 'st-faig'], lineIds: ['shikoku-yosan'], oneWayKm: 25.9, company: 'shikoku', isLocal: false },
    { id: 'specific-train-turnaround::st-mm2ih--st-dx79', type: 'specific-train-turnaround', branchStationId: 'st-mm2ih', branchStationName: '長門市', turnaroundStationId: 'st-dx79', turnaroundStationName: '仙崎', intermediateStationIds: [], lineIds: ['sanin-senzaki'], oneWayKm: 2.2, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-gp26--st-e3g7', type: 'specific-train-turnaround', branchStationId: 'st-gp26', branchStationName: '幡生', turnaroundStationId: 'st-e3g7', turnaroundStationName: '下関', intermediateStationIds: [], lineIds: ['sanyo-main'], oneWayKm: 3.5, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-kl40p--st-mb73r', type: 'specific-train-turnaround', branchStationId: 'st-kl40p', branchStationName: '西小倉', turnaroundStationId: 'st-mb73r', turnaroundStationName: '門司港', intermediateStationIds: ['st-dzv5s', 'st-pw1k', 'kokura'], lineIds: ['kyushu-kagoshima'], oneWayKm: 11.8, company: 'kyushu', isLocal: false },
    { id: 'specific-train-turnaround::st-kl40p--kokura', type: 'specific-train-turnaround', branchStationId: 'st-kl40p', branchStationName: '西小倉', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: [], lineIds: ['kyushu-kagoshima', 'kyushu-nippo'], oneWayKm: 0.8, company: 'kyushu', isLocal: false },
    { id: 'specific-train-turnaround::st-iw0o--st-j8xsk', type: 'specific-train-turnaround', branchStationId: 'st-iw0o', branchStationName: '江北', turnaroundStationId: 'st-j8xsk', turnaroundStationName: '肥前浜', intermediateStationIds: ['st-gkrb6m', 'st-gks12v', 'st-gkxyu7'], lineIds: ['kyushu-nagasaki'], oneWayKm: 16.9, company: 'kyushu', isLocal: false },
    { id: 'specific-train-turnaround::st-ke6x--st-byia6t', type: 'specific-train-turnaround', branchStationId: 'st-ke6x', branchStationName: '田吉', turnaroundStationId: 'st-byia6t', turnaroundStationName: '宮崎空港', intermediateStationIds: [], lineIds: ['kyushu-miyazaki-airport'], oneWayKm: 1.4, company: 'kyushu', isLocal: true }
  ];

  // 7-2. 旅規第16条の6 日田彦山線BRT区間 (添田〜夜明)
  const BRT_SOEDA_YOAKE_STATION_NAMES = new Set([
    '添田', '歓遊舎ひこさん', '豊前桝田', '彦山', '筑前岩屋',
    '大行司', '宝珠山', '大鶴', '今山', '夜明'
  ]);

  // 7-3. 旅規第160条の2 特定の分岐区間に対する区間外乗車特例 (全11系統)
  const ARTICLE_160_2_EXEMPTIONS = [
    // ① 西日暮里以遠 ⇔ 三河島以遠：日暮里・東京間
    { id: 'art160-2::1-nippori--tokyo', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'nippori', branchStationName: '日暮里', turnaroundStationId: 'tokyo', turnaroundStationName: '東京', intermediateStationIds: ['uguisudani', 'ueno', 'okachimachi', 'akihabara', 'kanda'], lineIds: ['tohoku-main'], oneWayKm: 5.8, company: 'east', isLocal: false, sideANeighborNames: ['西日暮里'], sideBNeighborNames: ['三河島'] },
    // ② 日暮里/鶯谷/西日暮里以遠/三河島以遠 ⇔ 尾久：日暮里・上野間 / 鶯谷・上野間
    { id: 'art160-2::2a-nippori--ueno', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'nippori', branchStationName: '日暮里', turnaroundStationId: 'ueno', turnaroundStationName: '上野', intermediateStationIds: ['uguisudani'], lineIds: ['tohoku-main'], oneWayKm: 2.2, company: 'east', isLocal: false, allowEndpointIds: ['nippori', 'oku'], sideBNeighborNames: ['尾久'] },
    { id: 'art160-2::2b-uguisudani--ueno', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'uguisudani', branchStationName: '鶯谷', turnaroundStationId: 'ueno', turnaroundStationName: '上野', intermediateStationIds: [], lineIds: ['tohoku-main'], oneWayKm: 1.1, company: 'east', isLocal: false, allowEndpointIds: ['uguisudani', 'oku'] },
    // ③ 西大井以遠 ⇔ 品川以遠：品川・大崎間
    { id: 'art160-2::3-shinagawa--osaki', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'shinagawa', branchStationName: '品川', turnaroundStationId: 'osaki', turnaroundStationName: '大崎', intermediateStationIds: [], lineIds: ['yamanote'], oneWayKm: 2.0, company: 'east', isLocal: false, sideANeighborNames: ['西大井'] },
    // ④ 横浜以遠 ⇔ 羽沢横浜国大：鶴見・武蔵小杉間
    { id: 'art160-2::4-tsurumi--musashi-kosugi', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'tsurumi', branchStationName: '鶴見', turnaroundStationId: 'musashi-kosugi', turnaroundStationName: '武蔵小杉', intermediateStationIds: ['shin-kawasaki'], lineIds: ['tokaido'], oneWayKm: 7.8, company: 'east', isLocal: false, allowEndpointIds: ['yokohama', 'st-aqqxtt'] },
    // ⑤ 新川崎 ⇔ 羽沢横浜国大：新川崎・武蔵小杉間
    { id: 'art160-2::5-shin-kawasaki--musashi-kosugi', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'shin-kawasaki', branchStationName: '新川崎', turnaroundStationId: 'musashi-kosugi', turnaroundStationName: '武蔵小杉', intermediateStationIds: [], lineIds: ['tokaido'], oneWayKm: 2.7, company: 'east', isLocal: false, allowEndpointIds: ['shin-kawasaki', 'st-aqqxtt'] },
    // ⑥⑦ 鶴見〜川崎以遠/国道以遠/大口以遠 ⇔ 羽沢横浜国大/新川崎/西大井/武蔵小杉以遠：鶴見・横浜 / 新子安・横浜 / 東神奈川・横浜間
    { id: 'art160-2::6a-tsurumi--yokohama', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'tsurumi', branchStationName: '鶴見', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: ['shin-koyasu', 'higashi-kanagawa'], lineIds: ['tokaido'], oneWayKm: 7.1, company: 'east', isLocal: false, allowEndpointIds: ['tsurumi'] },
    { id: 'art160-2::6b-shin-koyasu--yokohama', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'shin-koyasu', branchStationName: '新子安', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: ['higashi-kanagawa'], lineIds: ['tokaido'], oneWayKm: 4.0, company: 'east', isLocal: false, allowEndpointIds: ['shin-koyasu'] },
    { id: 'art160-2::6c-higashi-kanagawa--yokohama', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'higashi-kanagawa', branchStationName: '東神奈川', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: [], lineIds: ['tokaido'], oneWayKm: 1.8, company: 'east', isLocal: false, allowEndpointIds: ['higashi-kanagawa'] },
    // ⑧ 武蔵白石/浜川崎以遠 ⇔ 大川：武蔵白石・安善間
    { id: 'art160-2::8-musashi-shiraishi--anzen', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'st-e3qsx1', branchStationName: '武蔵白石', turnaroundStationId: 'anzen', turnaroundStationName: '安善', intermediateStationIds: [], lineIds: ['tsurumi-line'], oneWayKm: 0.6, company: 'east', isLocal: false, allowEndpointIds: ['st-e3qsx1', 'st-fogm'] },
    // ⑨ 今宮/芦原橋以遠 ⇔ JR難波：今宮・新今宮間
    { id: 'art160-2::9-imamiya--shin-imamiya', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'st-dwkk', branchStationName: '今宮', turnaroundStationId: 'st-fa3mc', turnaroundStationName: '新今宮', intermediateStationIds: [], lineIds: ['osaka-loop', 'kansai-west'], oneWayKm: 1.2, company: 'west', isLocal: false, allowEndpointIds: ['st-dwkk', 'st-237af'], sideANeighborNames: ['芦原橋'], sideBNeighborNames: ['JR難波'] },
    // ⑩ 松島/愛宕以遠 ⇔ 高城町以遠：松島・塩釜間
    { id: 'art160-2::10-matsushima--shiogama', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'st-i43c', branchStationName: '松島', turnaroundStationId: 'st-fu6r', turnaroundStationName: '塩釜', intermediateStationIds: [], lineIds: ['tohoku-main'], oneWayKm: 10.0, company: 'east', isLocal: false, allowEndpointIds: ['st-i43c'] },
    // ⑪ 宇多津以遠 ⇔ 児島以遠：宇多津・坂出間
    { id: 'art160-2::11-utazu--sakaide', type: 'specific-train-turnaround', isArticle160_2: true, branchStationId: 'st-dudjm', branchStationName: '宇多津', turnaroundStationId: 'st-faig', turnaroundStationName: '坂出', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 4.6, company: 'shikoku', isLocal: false, sideBNeighborNames: ['児島'] }
  ];

  // 7-4. 旅規第160条の5 小倉・門司港間の区間外乗車特例 (小倉駅以外の駅で途中出場不可)
  const ARTICLE_160_5_EXEMPTIONS = [
    { id: 'art160-5::moji--kokura', type: 'specific-train-turnaround', isArticle160_5: true, branchStationId: 'st-pw1k', branchStationName: '門司', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: [], lineIds: ['kyushu-kagoshima'], oneWayKm: 5.5, company: 'kyushu', isLocal: false, allowEndpointIds: ['st-mb73r'], explicitNonStopoverStationIds: ['st-pw1k'] },
    { id: 'art160-5::moji--mojiko', type: 'specific-train-turnaround', isArticle160_5: true, branchStationId: 'st-pw1k', branchStationName: '門司', turnaroundStationId: 'st-mb73r', turnaroundStationName: '門司港', intermediateStationIds: ['st-dzv5s'], lineIds: ['kyushu-kagoshima'], oneWayKm: 5.5, company: 'kyushu', isLocal: false, allowEndpointIds: ['kokura'], explicitNonStopoverStationIds: ['st-pw1k', 'st-dzv5s', 'st-mb73r'] }
  ];

  // 重複を統合した特例区間マスタ (分岐駅通過45 + 特定列車15 + 第160条の2/5)
  const ALL_BRANCH_TURNAROUND_EXEMPTIONS = (() => {
    const map = new Map();
    const attachSets = (item) => {
      const corridorStationIds = [item.branchStationId, ...(item.intermediateStationIds || []), item.turnaroundStationId];
      return {
        ...item,
        corridorStationIds,
        corridorStationSet: new Set(corridorStationIds),
        allowedEndpointSet: item.allowEndpointIds ? new Set(item.allowEndpointIds) : null,
        sideANeighborSet: item.sideANeighborNames ? new Set(item.sideANeighborNames) : null,
        sideBNeighborSet: item.sideBNeighborNames ? new Set(item.sideBNeighborNames) : null,
        nonStopoverStationIds: item.explicitNonStopoverStationIds
          ? [...item.explicitNonStopoverStationIds]
          : [...(item.intermediateStationIds || []), item.turnaroundStationId],
        lineIdSet: new Set(item.lineIds || [])
      };
    };
    BRANCH_PASS_EXEMPTIONS.forEach(item => {
      const key = `${item.branchStationId}::${item.turnaroundStationId}`;
      map.set(key, attachSets(item));
    });
    SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS.forEach(item => {
      const key = `${item.branchStationId}::${item.turnaroundStationId}`;
      if (!map.has(key)) {
        map.set(key, attachSets(item));
      }
    });
    ARTICLE_160_2_EXEMPTIONS.forEach(item => {
      map.set(item.id, attachSets(item));
    });
    ARTICLE_160_5_EXEMPTIONS.forEach(item => {
      map.set(item.id, attachSets(item));
    });
    return Array.from(map.values());
  })();

  // 7. 特定区間運賃マスタ (旅規第79条・別表第2号イの7準拠)
  // ※ JR東日本は2026年3月14日改定後の継続12区間（18区間廃止済・バリアフリー料金廃止済）
  // ※ JR東海・JR西日本は本体テーブル(JR_CENTRAL_WEST_FARE_TABLE / WEST_DENSHA_TOKUTEI_TABLE)と基準を揃え、
  //    鉄道駅バリアフリー料金(10円)を除く旅客営業規則第79条本体運賃額を格納
  // ※ JR九州（博多〜小倉等）は旅客営業規則上の特定区間運賃なし（在来線・山陽新幹線の各社別運賃計算）
  const RAW_SPECIAL_SECTION_FARES = [
    // JR東日本（2026年3月14日改定後 継続全12区間）
    { id: 'spec::east::tokyo-nishifunabashi', company: 'east', name: '東京〜西船橋', a: '東京', b: '西船橋', adultFare: 350, allowedLines: ['sobu-main'] },
    { id: 'spec::east::shinagawa-yokohama', company: 'east', name: '品川〜横浜', a: '品川', b: '横浜', adultFare: 350, allowedLines: ['tokaido', 'keihin-tohoku', 'yokosuka-line'] },
    { id: 'spec::east::shibuya-yokohama', company: 'east', name: '渋谷〜横浜', a: '渋谷', b: '横浜', adultFare: 440, allowedLines: ['yamanote', 'tokaido', 'keihin-tohoku', 'yokosuka-line', 'shonan-shinjuku'] },
    { id: 'spec::east::shibuya-kichijoji', company: 'east', name: '渋谷〜吉祥寺', a: '渋谷', b: '吉祥寺', adultFare: 290, allowedLines: ['yamanote', 'chuo-main'] },
    { id: 'spec::east::shimbashi-zushi', company: 'east', name: '新橋〜逗子', a: '新橋', b: '逗子', adultFare: 910, allowedLines: ['tokaido', 'yokosuka-line', 'keihin-tohoku'] },
    { id: 'spec::east::hamamatsucho-zushi', company: 'east', name: '浜松町〜逗子', a: '浜松町', b: '逗子', adultFare: 910, allowedLines: ['tokaido', 'yokosuka-line', 'keihin-tohoku'] },
    { id: 'spec::east::tamachi-zushi', company: 'east', name: '田町〜逗子', a: '田町', b: '逗子', adultFare: 910, allowedLines: ['tokaido', 'yokosuka-line', 'keihin-tohoku'] },
    { id: 'spec::east::shinagawa-zushi', company: 'east', name: '品川〜逗子', a: '品川', b: '逗子', adultFare: 810, allowedLines: ['tokaido', 'yokosuka-line'] },
    { id: 'spec::east::yokohama-zushi', company: 'east', name: '横浜〜逗子', a: '横浜', b: '逗子', adultFare: 440, allowedLines: ['tokaido', 'yokosuka-line'] },
    { id: 'spec::east::shinjuku-hachioji', company: 'east', name: '新宿〜八王子', a: '新宿', b: '八王子', adultFare: 620, allowedLines: ['chuo-main'] },
    { id: 'spec::east::shinjuku-takao', company: 'east', name: '新宿〜高尾', a: '新宿', b: '高尾', adultFare: 720, allowedLines: ['chuo-main'] },
    { id: 'spec::east::shinjuku-haijima', company: 'east', name: '新宿〜拝島', a: '新宿', b: '拝島', adultFare: 530, allowedLines: ['chuo-main', 'ome-line'] },

    // JR東海（名古屋附近 旅規第79条）
    { id: 'spec::central::nagoya-owariichinomiya', company: 'central', name: '名古屋〜尾張一宮', a: '名古屋', b: '尾張一宮', adultFare: 300, allowedLines: ['tokai-tokaido'] },
    { id: 'spec::central::nagoya-gifu', company: 'central', name: '名古屋〜岐阜', a: '名古屋', b: '岐阜', adultFare: 470, allowedLines: ['tokai-tokaido'] },
    { id: 'spec::central::nagoya-kuwana', company: 'central', name: '名古屋〜桑名', a: '名古屋', b: '桑名', adultFare: 350, allowedLines: ['tokai-kansai'] },
    { id: 'spec::central::nagoya-yokkaichi', company: 'central', name: '名古屋〜四日市', a: '名古屋', b: '四日市', adultFare: 480, allowedLines: ['tokai-kansai'] },
    { id: 'spec::central::kanayama-owariichinomiya', company: 'central', name: '金山〜尾張一宮', a: '金山', b: '尾張一宮', adultFare: 370, allowedLines: ['tokai-tokaido'] },
    { id: 'spec::central::kanayama-gifu', company: 'central', name: '金山〜岐阜', a: '金山', b: '岐阜', adultFare: 540, allowedLines: ['tokai-tokaido'] },

    // JR西日本（京阪神 旅規第79条・別表第2号イの7・第80条連携区間、BF除く本体額）
    { id: 'spec::west::osaka-kyoto', company: 'west', name: '大阪〜京都', a: '大阪', b: '京都', adultFare: 570, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::shinosaka-kyoto', company: 'west', name: '新大阪〜京都', a: '新大阪', b: '京都', adultFare: 570, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::osaka-sannomiya', company: 'west', name: '大阪〜三ノ宮', a: '大阪', b: '三ノ宮', adultFare: 410, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::osaka-kobe', company: 'west', name: '大阪〜神戸', a: '大阪', b: '神戸', adultFare: 450, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::kyoto-sannomiya', company: 'west', name: '京都〜三ノ宮', a: '京都', b: '三ノ宮', adultFare: 1100, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::kyoto-kobe', company: 'west', name: '京都〜神戸', a: '京都', b: '神戸', adultFare: 1100, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::senrioka-kobe', company: 'west', name: '千里丘〜神戸', a: '千里丘', b: '神戸', adultFare: 720, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::kishibe-kobe', company: 'west', name: '岸辺〜神戸', a: '岸辺', b: '神戸', adultFare: 720, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::suita-kobe', company: 'west', name: '吹田〜神戸', a: '吹田', b: '神戸', adultFare: 720, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::ibaraki-kobe', company: 'west', name: '茨木〜神戸', a: '茨木', b: '神戸', adultFare: 720, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::jrsojiji-kobe', company: 'west', name: 'JR総持寺〜神戸', a: 'JR総持寺', b: '神戸', adultFare: 820, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::settsutonda-kobe', company: 'west', name: '摂津富田〜神戸', a: '摂津富田', b: '神戸', adultFare: 820, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::takatsuki-kobe', company: 'west', name: '高槻〜神戸', a: '高槻', b: '神戸', adultFare: 820, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::yamazaki-kobe', company: 'west', name: '山崎〜神戸', a: '山崎', b: '神戸', adultFare: 820, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::nagaokakyo-kobe', company: 'west', name: '長岡京〜神戸', a: '長岡京', b: '神戸', adultFare: 1100, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::mukomachi-kobe', company: 'west', name: '向日町〜神戸', a: '向日町', b: '神戸', adultFare: 1100, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::katsuragawa-kobe', company: 'west', name: '桂川〜神戸', a: '桂川', b: '神戸', adultFare: 1100, allowedLines: ['tokaido-west'] },
    { id: 'spec::west::nishioji-kobe', company: 'west', name: '西大路〜神戸', a: '西大路', b: '神戸', adultFare: 1100, allowedLines: ['tokaido-west'] }
  ];

  const SPECIAL_SECTION_FARES = RAW_SPECIAL_SECTION_FARES.map(item => ({
    ...item,
    allowedLineSet: new Set(item.allowedLines)
  }));

  // 8. 加算普通旅客運賃区間マスタ (旅規第85条の2・第85条の3準拠 6区間)
  const ADDON_FARE_SECTIONS = [
    { id: 'addon::chitose-airport', name: '南千歳・新千歳空港', fromId: 'st-cm78n', toId: 'st-1hea2id', addOn: 20 },
    { id: 'addon::hineno-rinku', name: '日根野・りんくうタウン', fromId: 'st-fftcq', toId: 'st-ms9ics', addOn: 160 },
    { id: 'addon::hineno-kanku', name: '日根野・関西空港', fromId: 'st-fftcq', toId: 'st-jg5rrm', stationIds: ['st-fftcq', 'st-ms9ics', 'st-jg5rrm'], addOn: 220 },
    { id: 'addon::rinku-kanku', name: 'りんくうタウン・関西空港', fromId: 'st-ms9ics', toId: 'st-jg5rrm', addOn: 170 },
    { id: 'addon::kojima-utazu', name: '児島・宇多津', fromId: 'st-ec9y', toId: 'st-dudjm', addOn: 110 },
    { id: 'addon::tayoshi-miyazaki-airport', name: '田吉・宮崎空港', fromId: 'st-ke6x', toId: 'st-byia6t', addOn: 130 }
  ];

  function calculateSegmentAddonFare(segs) {
    if (!Array.isArray(segs) || segs.length === 0) return { totalAddon: 0, items: [] };
    let hasChitose = false;
    let hasHinenoRinku = false;
    let hasRinkuKanku = false;
    let hasSeto = false;
    let hasMiyazaki = false;

    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (!s) continue;
      const a = s.from || s.fromId;
      const b = s.to || s.toId;
      if ((a === 'st-cm78n' && b === 'st-1hea2id') || (a === 'st-1hea2id' && b === 'st-cm78n')) hasChitose = true;
      else if ((a === 'st-fftcq' && b === 'st-ms9ics') || (a === 'st-ms9ics' && b === 'st-fftcq')) hasHinenoRinku = true;
      else if ((a === 'st-ms9ics' && b === 'st-jg5rrm') || (a === 'st-jg5rrm' && b === 'st-ms9ics')) hasRinkuKanku = true;
      else if ((a === 'st-ec9y' && b === 'st-dudjm') || (a === 'st-dudjm' && b === 'st-ec9y')) hasSeto = true;
      else if ((a === 'st-ke6x' && b === 'st-byia6t') || (a === 'st-byia6t' && b === 'st-ke6x')) hasMiyazaki = true;
    }

    const items = [];
    if (hasChitose) items.push({ id: 'addon::chitose-airport', name: '南千歳・新千歳空港', addOn: 20 });
    if (hasHinenoRinku && hasRinkuKanku) {
      items.push({ id: 'addon::hineno-kanku', name: '日根野・関西空港', addOn: 220 });
    } else if (hasHinenoRinku) {
      items.push({ id: 'addon::hineno-rinku', name: '日根野・りんくうタウン', addOn: 160 });
    } else if (hasRinkuKanku) {
      items.push({ id: 'addon::rinku-kanku', name: 'りんくうタウン・関西空港', addOn: 170 });
    }
    if (hasSeto) items.push({ id: 'addon::kojima-utazu', name: '児島・宇多津', addOn: 110 });
    if (hasMiyazaki) items.push({ id: 'addon::tayoshi-miyazaki-airport', name: '田吉・宮崎空港', addOn: 130 });

    let totalAddon = 0;
    for (let i = 0; i < items.length; i++) totalAddon += items[i].addOn;
    return { totalAddon, items };
  }

  // 9. JR西日本 電車特定区間(第78条) / 新幹線並行(第80条) / 第79条の2 / バリアフリー料金(第140条) 共通ヘルパー
  const ARTICLE_80_TOKAIDO_SHINK_STATIONS = new Set(['京都', '新大阪']);
  const ARTICLE_80_SANYO_SHINK_STATIONS = new Set(['新大阪', '新神戸', '西明石', '姫路']);
  const ARTICLE_80_P2_STATION_NAMES = new Set([
    '千里丘', '岸辺', '吹田', '茨木', 'JR総持寺', '摂津富田', '高槻', '山崎', '長岡京', '向日町', '桂川', '西大路'
  ]);

  function calculateWestDenshaBaseFare(roundedKm) {
    if (roundedKm <= 0) return 0;
    for (const row of WEST_DENSHA_TOKUTEI_TABLE) {
      if (roundedKm <= row.maxKm) return row.ticket;
    }
    if (roundedKm <= 300) {
      const step = Math.ceil((roundedKm - 100) / 20);
      const midKm = 100 + (step * 20 - 10);
      const calcBase = midKm * 15.50;
      return Math.round(Math.round(calcBase / 100) * 100 * 1.10);
    }
    const step = Math.ceil((roundedKm - 300) / 20);
    const midKm = 300 + (step * 20 - 10);
    const calcBase = (300 * 15.50) + ((midKm - 300) * 12.30);
    return Math.round(Math.round(calcBase / 100) * 100 * 1.10);
  }

  const normStationKe = (s) => String(s || '').replace(/ヶ/g, 'ケ');
  const WEST_DENSHA_TOKUTEI_STATIONS_NORM = new Set(Array.from(WEST_DENSHA_TOKUTEI_STATIONS, normStationKe));
  const isInWestDenshaStations = (name) => (
    WEST_DENSHA_TOKUTEI_STATIONS.has(name) || WEST_DENSHA_TOKUTEI_STATIONS_NORM.has(normStationKe(name))
  );
  const ART80_CORRIDOR_LINES = new Set(['tokaido-west', 'sanyo-main', 'shinkansen-tokaido', 'shinkansen-sanyo']);

  function isWestDenshaConvSegment(seg, stations) {
    if (!seg || !seg.lineId) return false;
    if (seg.isShinkansen || seg.lineId.startsWith('shinkansen-')) return false;
    if (!WEST_DENSHA_TOKUTEI_LINES.has(seg.lineId)) return false;
    const fId = seg.from || seg.fromId;
    const tId = seg.to || seg.toId;
    const fName = stations[fId] ? stations[fId].name : fId;
    const tName = stations[tId] ? stations[tId].name : tId;
    return isInWestDenshaStations(fName) && isInWestDenshaStations(tName);
  }

  function isArticle80ShinkSegment(seg, stations) {
    if (!seg || !seg.lineId) return false;
    const fId = seg.from || seg.fromId;
    const tId = seg.to || seg.toId;
    const fName = stations[fId] ? stations[fId].name : fId;
    const tName = stations[tId] ? stations[tId].name : tId;
    if (seg.lineId === 'shinkansen-tokaido') {
      return ARTICLE_80_TOKAIDO_SHINK_STATIONS.has(fName) && ARTICLE_80_TOKAIDO_SHINK_STATIONS.has(tName);
    }
    if (seg.lineId === 'shinkansen-sanyo') {
      return ARTICLE_80_SANYO_SHINK_STATIONS.has(fName) && ARTICLE_80_SANYO_SHINK_STATIONS.has(tName);
    }
    return false;
  }

  function evaluateWestDenshaAndArt80(segs, deptName, destName, isLoopRoute, stations) {
    if (isLoopRoute || !Array.isArray(segs) || segs.length === 0) {
      return { isDenshaTokuteiOnly: false, isArticle80Applied: false };
    }
    let hasArt80Shink = false;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (seg && (seg.isShinkansen || (seg.lineId && seg.lineId.startsWith('shinkansen-')))) {
        if (!isArticle80ShinkSegment(seg, stations)) {
          return { isDenshaTokuteiOnly: false, isArticle80Applied: false };
        }
        hasArt80Shink = true;
      } else if (!isWestDenshaConvSegment(seg, stations)) {
        return { isDenshaTokuteiOnly: false, isArticle80Applied: false };
      }
    }
    if (!hasArt80Shink) {
      return { isDenshaTokuteiOnly: true, isArticle80Applied: false };
    }
    const endOk = (n) => (normStationKe(n) === '新神戸' || isInWestDenshaStations(n));
    if (!endOk(deptName) || !endOk(destName)) {
      return { isDenshaTokuteiOnly: false, isArticle80Applied: false };
    }
    return { isDenshaTokuteiOnly: true, isArticle80Applied: true };
  }

  function findArticle80SpecialFare(deptName, destName, workingSegments) {
    // 旅規第80条: 東海道・山陽本線または東海道・山陽新幹線（京都〜新神戸）経路に限定（他線う回には非適用）
    if (Array.isArray(workingSegments) && workingSegments.length > 0) {
      const allOnCorridor = workingSegments.every(s => s && ART80_CORRIDOR_LINES.has(s.lineId));
      if (!allOnCorridor) return null;
    }
    const norm = normStationKe;
    const dN = norm(deptName);
    const aN = norm(destName);
    // 第80条第2項（千里丘〜西大路 ⇔ 新神戸）及び第80条第1項（京都 ⇔ 新神戸 = 京都〜神戸）
    let matchDept = dN;
    let matchDest = aN;
    if (dN === '新神戸' && (aN === '京都' || ARTICLE_80_P2_STATION_NAMES.has(aN))) {
      matchDept = '神戸';
    } else if (aN === '新神戸' && (dN === '京都' || ARTICLE_80_P2_STATION_NAMES.has(dN))) {
      matchDest = '神戸';
    }
    for (const entry of SPECIAL_SECTION_FARES) {
      if (entry.company !== 'west') continue;
      const eA = norm(entry.a);
      const eB = norm(entry.b);
      if ((matchDept === eA && matchDest === eB) || (matchDept === eB && matchDest === eA)) {
        return {
          id: entry.id,
          company: 'west',
          name: (dN !== matchDept || aN !== matchDest) ? `${dN}〜${aN}（第80条）` : entry.name,
          fare: entry.adultFare,
          ruleId: 'D-04'
        };
      }
    }
    return null;
  }

  function isTokyoShinagawaShinkansenSegments(segs) {
    if (!Array.isArray(segs) || segs.length === 0) return false;
    return segs.every(s => {
      if (!s || s.lineId !== 'shinkansen-tokaido') return false;
      const f = s.from || s.fromId;
      const t = s.to || s.toId;
      return (f === 'tokyo' || f === 'shinagawa') && (t === 'tokyo' || t === 'shinagawa') && f !== t;
    });
  }

  // JR東海 第140条第1項第2号 鉄道駅バリアフリー料金対象区間
  const CENTRAL_BF_TOKAIDO_LINE_STATIONS = new Set([
    '豊橋', '西小坂井', '愛知御津', '三河大塚', '三河三谷', '蒲郡', '三河塩津', '三ケ根', '三ヶ根', '幸田', '相見',
    '岡崎', '西岡崎', '安城', '三河安城', '東刈谷', '野田新町', '刈谷', '逢妻', '大府', '共和', '南大高',
    '大高', '笠寺', '熱田', '金山', '尾頭橋', '名古屋', '枇杷島', '清洲', '稲沢', '尾張一宮', '木曽川',
    '岐阜', '西岐阜', '穂積', '大垣'
  ]);
  const CENTRAL_BF_CHUO_STATIONS = new Set([
    '多治見', '古虎渓', '定光寺', '高蔵寺', '神領', '春日井', '勝川', '新守山', '大曽根', '千種', '鶴舞', '金山', '名古屋'
  ]);
  const CENTRAL_BF_KANSAI_STATIONS = new Set([
    '名古屋', '八田', '春田', '蟹江', '永和', '弥富', '長島', '桑名', '朝日', '富田', '富田浜', '四日市'
  ]);

  function isCentralBarrierFreeSegment(seg, stations) {
    if (!seg || !seg.lineId) return false;
    const fId = seg.from || seg.fromId;
    const tId = seg.to || seg.toId;
    const fName = stations[fId] ? stations[fId].name : fId;
    const tName = stations[tId] ? stations[tId].name : tId;
    if (seg.lineId === 'shinkansen-tokaido') {
      return ((fName === '東京' && tName === '品川') || (fName === '品川' && tName === '東京') ||
        (fName === '名古屋' && tName === '岐阜羽島') || (fName === '岐阜羽島' && tName === '名古屋'));
    }
    if (seg.lineId === 'tokai-taketoyo') return true;
    if (seg.lineId === 'tokai-tokaido') {
      return CENTRAL_BF_TOKAIDO_LINE_STATIONS.has(fName) && CENTRAL_BF_TOKAIDO_LINE_STATIONS.has(tName);
    }
    if (seg.lineId === 'tokai-chuo') {
      return CENTRAL_BF_CHUO_STATIONS.has(fName) && CENTRAL_BF_CHUO_STATIONS.has(tName);
    }
    if (seg.lineId === 'tokai-kansai') {
      return CENTRAL_BF_KANSAI_STATIONS.has(fName) && CENTRAL_BF_KANSAI_STATIONS.has(tName);
    }
    return false;
  }

  function isCentralBarrierFreeSegments(segs, isLoopRoute, stations) {
    if (isLoopRoute || !Array.isArray(segs) || segs.length === 0) return false;
    return segs.every(seg => isCentralBarrierFreeSegment(seg, stations));
  }

  // JR九州 第77条の10第2項 地方交通線内相互発着 特定額表
  function lookupKyushuLocalOver10SpecialFare(giseiCeil, salesCeil) {
    if (giseiCeil === 11) return 320;
    if (giseiCeil === 16) return 360;
    if (giseiCeil === 17 && salesCeil === 15) return 360;
    if (giseiCeil === 21 || giseiCeil === 22) return 470;
    if (giseiCeil === 26 && salesCeil === 23) return 580;
    if (giseiCeil === 31 && salesCeil === 28) return 700;
    if (giseiCeil === 36 && salesCeil === 32) return 840;
    if (giseiCeil === 41 && salesCeil === 37) return 940;
    if (giseiCeil === 46 && salesCeil === 41) return 1070;
    if (giseiCeil === 51 && salesCeil === 46) return 1170;
    if (giseiCeil === 61 && salesCeil === 55) return 1380;
    if (giseiCeil === 71 && salesCeil === 64) return 1610;
    if (giseiCeil === 81 && salesCeil === 73) return 1730;
    if (giseiCeil === 91 && salesCeil === 82) return 1950;
    if (giseiCeil === 101 && salesCeil === 91) return 2130;
    if (giseiCeil === 121) return 2670;
    if (giseiCeil === 141 && salesCeil === 128) return 3150;
    if (giseiCeil === 161 && salesCeil === 146) return 3580;
    if (giseiCeil === 181 && salesCeil === 164) return 4120;
    return null;
  }

  /**
   * 特定区間運賃の適用検索（発着駅・経由路線・ゾーン非適用・会社非跨ぎ・新幹線非利用の厳格一致のみ）
   */
  function findSpecialSectionFare(deptName, destName, opts = {}) {
    if (!deptName || !destName || opts.isLoopRoute || opts.isInterCompany || opts.hasRuleShinkansen) {
      return null;
    }
    if (opts.zoneApplied) return null;
    const segs = opts.workingSegments;
    if (!Array.isArray(segs) || segs.length === 0) return null;

    const norm = (s) => String(s || '').replace(/ヶ/g, 'ケ');
    const dN = norm(deptName);
    const aN = norm(destName);

    for (const entry of SPECIAL_SECTION_FARES) {
      if (opts.primaryCompany && entry.company !== opts.primaryCompany) continue;
      const eA = norm(entry.a);
      const eB = norm(entry.b);
      if (!((dN === eA && aN === eB) || (dN === eB && aN === eA))) continue;
      if (!segs.every(s => s && entry.allowedLineSet.has(s.lineId))) continue;
      return {
        id: entry.id,
        company: entry.company,
        name: entry.name,
        fare: entry.adultFare,
        ruleId: 'D-04'
      };
    }
    return null;
  }

  // 公開オブジェクト
  const FareRulesData = {
    MINI_SHINKANSEN_LINE_IDS,
    isMiniShinkansenLine,
    isRuleShinkansenSegment,
    LOCAL_LINE_IDS,
    isLocalLineSegment,
    LOCAL_UNDER_10KM_TABLES,
    calculateLocalOnlyOver10Fare,
    WEST_DENSHA_TOKUTEI_TABLE,
    calculateWestDenshaBaseFare,
    WEST_DENSHA_TOKUTEI_STATIONS,
    WEST_DENSHA_TOKUTEI_LINES,
    evaluateWestDenshaAndArt80,
    isWestDenshaConvSegment,
    isArticle80ShinkSegment,
    findArticle80SpecialFare,
    isTokyoShinagawaShinkansenSegments,
    isCentralBarrierFreeSegment,
    isCentralBarrierFreeSegments,
    ADDON_FARE_SECTIONS,
    calculateSegmentAddonFare,
    lookupKyushuLocalOver10SpecialFare,
    RULE_70_STATION_NAMES,
    HOKKAIDO_MAIN_FARE_TABLE,
    HOKKAIDO_ADDON_TABLE,
    SHIKOKU_MAIN_FARE_TABLE,
    SHIKOKU_ADDON_TABLE,
    KYUSHU_MAIN_FARE_TABLE,
    KYUSHU_ADDON_TABLE,
    SPECIFIC_CITY_ZONES,
    ARTICLE_69_CORRIDORS,
    BRANCH_PASS_EXEMPTIONS,
    SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS,
    BRT_SOEDA_YOAKE_STATION_NAMES,
    ARTICLE_160_2_EXEMPTIONS,
    ARTICLE_160_5_EXEMPTIONS,
    ALL_BRANCH_TURNAROUND_EXEMPTIONS,
    SPECIAL_SECTION_FARES,
    findSpecialSectionFare
  };

  if (typeof window !== 'undefined') {
    window.JR_FARE_RULES_DATA = FareRulesData;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FareRulesData;
  }
})();
