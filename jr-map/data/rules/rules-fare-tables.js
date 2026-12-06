/**
 * JR Rules Master: 運賃表・長距離特定額・地方交通線表・特定区間運賃・加算運賃・バリアフリー料金
 * 根拠: JR旅客営業規則 第77条〜第85条の3・第140条・別表第2号イ〜イの7（2026年3月14日改定基準）
 */
(function() {
  // 1. 本州3社 幹線普通旅客運賃表 (旅規第77条・第77条の3)
  const JREAST_BASE_FARE_TABLE = [
    { maxKm: 3, ticket: 160 }, { maxKm: 6, ticket: 200 }, { maxKm: 10, ticket: 210 },
    { maxKm: 15, ticket: 260 }, { maxKm: 20, ticket: 350 }, { maxKm: 25, ticket: 440 },
    { maxKm: 30, ticket: 530 }, { maxKm: 35, ticket: 620 }, { maxKm: 40, ticket: 720 },
    { maxKm: 45, ticket: 810 }, { maxKm: 50, ticket: 910 }, { maxKm: 60, ticket: 1040 },
    { maxKm: 70, ticket: 1230 }, { maxKm: 80, ticket: 1410 }, { maxKm: 90, ticket: 1600 },
    { maxKm: 100, ticket: 1790 }, { maxKm: 120, ticket: 2090 }, { maxKm: 140, ticket: 2420 },
    { maxKm: 160, ticket: 2750 }, { maxKm: 180, ticket: 3190 }, { maxKm: 200, ticket: 3520 },
    { maxKm: 220, ticket: 3850 }, { maxKm: 240, ticket: 4180 }, { maxKm: 260, ticket: 4620 },
    { maxKm: 280, ticket: 5060 }, { maxKm: 300, ticket: 5390 }, { maxKm: 320, ticket: 5720 },
    { maxKm: 340, ticket: 5940 }, { maxKm: 360, ticket: 6270 }, { maxKm: 380, ticket: 6600 },
    { maxKm: 400, ticket: 6930 }, { maxKm: 420, ticket: 7260 }, { maxKm: 440, ticket: 7480 },
    { maxKm: 460, ticket: 7810 }, { maxKm: 480, ticket: 8030 }, { maxKm: 500, ticket: 8360 },
    { maxKm: 520, ticket: 8690 }, { maxKm: 540, ticket: 9020 }, { maxKm: 560, ticket: 9350 },
    { maxKm: 580, ticket: 9570 }, { maxKm: 600, ticket: 9900 }, { maxKm: 640, ticket: 10230 },
    { maxKm: 680, ticket: 10450 }, { maxKm: 720, ticket: 10780 }, { maxKm: 760, ticket: 11110 },
    { maxKm: 800, ticket: 11440 }, { maxKm: 840, ticket: 11770 }, { maxKm: 880, ticket: 11990 },
    { maxKm: 920, ticket: 12320 }, { maxKm: 960, ticket: 12650 }, { maxKm: 1000, ticket: 12980 }
  ];

  // 別表第2号イの2: JR東日本 幹線特定額 全14区分 (1001km超 8区分を含む)
  const EAST_MAIN_SPECIAL_FARES = [
    { minKm: 201, maxKm: 220, fare: 3850, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 221, maxKm: 240, fare: 4180, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 321, maxKm: 340, fare: 5940, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 341, maxKm: 360, fare: 6270, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 461, maxKm: 480, fare: 8030, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 841, maxKm: 880, fare: 11990, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 1521, maxKm: 1560, fare: 17270, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 1961, maxKm: 2000, fare: 20680, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 2401, maxKm: 2440, fare: 24090, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 2841, maxKm: 2880, fare: 27500, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 3521, maxKm: 3560, fare: 32780, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 3961, maxKm: 4000, fare: 36190, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 4401, maxKm: 4440, fare: 39600, article: '旅規別表第2号イの2', source: 'ryokaku' },
    { minKm: 4841, maxKm: 4880, fare: 43010, article: '旅規別表第2号イの2', source: 'ryokaku' }
  ];

  // JR東海・JR西日本 幹線及び本州3社基準額 (旅規第77条)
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

  // 2. 三島会社 幹線運賃表・特定額 (旅規第77条の2・4・5・別表第2号イ・イの3)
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

  const HOKKAIDO_MAIN_SPECIAL_FARES = [
    { minKm: 321, maxKm: 340, fare: 6820, article: '旅規別表第2号イ', source: 'ryokaku' },
    { minKm: 841, maxKm: 880, fare: 12650, article: '旅規別表第2号イ', source: 'ryokaku' }
  ];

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

  // 別表第2号イの3: JR九州 幹線特定額 全33区分 (301〜2000km)
  const KYUSHU_MAIN_SPECIAL_FARES = [
    { minKm: 301, maxKm: 320, fare: 6600, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 321, maxKm: 340, fare: 6820, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 341, maxKm: 360, fare: 7150, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 381, maxKm: 400, fare: 7700, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 421, maxKm: 440, fare: 8250, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 441, maxKm: 460, fare: 8580, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 461, maxKm: 480, fare: 8800, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 481, maxKm: 500, fare: 9130, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 521, maxKm: 540, fare: 9680, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 561, maxKm: 580, fare: 10230, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 581, maxKm: 600, fare: 10560, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 641, maxKm: 680, fare: 11110, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 681, maxKm: 720, fare: 11440, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 721, maxKm: 760, fare: 11770, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 841, maxKm: 880, fare: 12650, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 881, maxKm: 920, fare: 12980, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 921, maxKm: 960, fare: 13310, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 961, maxKm: 1000, fare: 13640, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1081, maxKm: 1120, fare: 14520, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1121, maxKm: 1160, fare: 14850, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1161, maxKm: 1200, fare: 15180, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1201, maxKm: 1240, fare: 15510, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1321, maxKm: 1360, fare: 16390, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1361, maxKm: 1400, fare: 16720, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1401, maxKm: 1440, fare: 17050, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1521, maxKm: 1560, fare: 17930, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1561, maxKm: 1600, fare: 18260, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1601, maxKm: 1640, fare: 18590, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1641, maxKm: 1680, fare: 18920, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1761, maxKm: 1800, fare: 19800, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1801, maxKm: 1840, fare: 20130, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1841, maxKm: 1880, fare: 20460, article: '旅規別表第2号イの3', source: 'ryokaku' },
    { minKm: 1961, maxKm: 2000, fare: 21340, article: '旅規別表第2号イの3', source: 'ryokaku' }
  ];

  // 後方互換参照用 旧簡易加算テーブル定義
  const JREAST_ADDON_TABLE = [
    { maxKm: 10, addOn: 10 }, { maxKm: 30, addOn: 20 }, { maxKm: 35, addOn: 30 },
    { maxKm: 45, addOn: 40 }, { maxKm: 60, addOn: 50 }, { maxKm: 70, addOn: 60 },
    { maxKm: 80, addOn: 70 }, { maxKm: 90, addOn: 80 }, { maxKm: 100, addOn: 100 },
    { maxKm: 260, addOn: 110 }, { maxKm: 380, addOn: 220 }, { maxKm: 520, addOn: 330 }
  ];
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

  function lookupRangeSpecialFare(rows, roundedKm) {
    if (!rows || roundedKm <= 0) return null;
    for (const r of rows) {
      if (roundedKm >= r.minKm && roundedKm <= r.maxKm) return r.fare;
    }
    return null;
  }

  // 3. 地方交通線 10km以下・11km以上区分・特定額 (旅規第77条の6〜10・第84条〜84条の5・別表第2号イの4〜6)
  const LOCAL_UNDER_10KM_TABLES = {
    east: [{ maxKm: 3, ticket: 160 }, { maxKm: 6, ticket: 200 }, { maxKm: 10, ticket: 220 }],
    central: [{ maxKm: 3, ticket: 150 }, { maxKm: 6, ticket: 190 }, { maxKm: 10, ticket: 210 }],
    west: [{ maxKm: 3, ticket: 150 }, { maxKm: 6, ticket: 190 }, { maxKm: 10, ticket: 210 }],
    hokkaido: [{ maxKm: 3, ticket: 210 }, { maxKm: 6, ticket: 270 }, { maxKm: 10, ticket: 320 }],
    shikoku: [{ maxKm: 3, ticket: 190 }, { maxKm: 6, ticket: 240 }, { maxKm: 10, ticket: 280 }],
    kyushu: [{ maxKm: 3, ticket: 200 }, { maxKm: 6, ticket: 240 }, { maxKm: 10, ticket: 270 }]
  };

  // 別表第2号イの4 地方交通線地帯区分 全57区分
  const LOCAL_OVER_10_BASE_BRACKETS = [
    { low: 11, high: 15, mid: 13 }, { low: 16, high: 20, mid: 18 },
    { low: 21, high: 23, mid: 22 }, { low: 24, high: 28, mid: 26 },
    { low: 29, high: 32, mid: 30 }, { low: 33, high: 37, mid: 35 },
    { low: 38, high: 41, mid: 39 }, { low: 42, high: 46, mid: 44 },
    { low: 47, high: 55, mid: 51 }, { low: 56, high: 64, mid: 60 },
    { low: 65, high: 73, mid: 69 }, { low: 74, high: 82, mid: 78 },
    { low: 83, high: 91, mid: 87 }, { low: 92, high: 100, mid: 96 }
  ];
  (() => {
    let prev = 100;
    for (let t = 120; t <= 1320; t += (t < 600 ? 20 : 40)) {
      const high = Math.ceil((t * 10) / 11);
      const low = prev + 1;
      LOCAL_OVER_10_BASE_BRACKETS.push({ low, high, mid: Math.floor((low + high) / 2) });
      prev = high;
    }
  })();

  const HOKKAIDO_LOCAL_11_TO_100_TABLE = {
    15: 360, 20: 470, 23: 580, 28: 680, 32: 800, 37: 920, 41: 1040,
    46: 1210, 55: 1380, 64: 1590, 73: 1800, 82: 2020, 91: 2240, 100: 2480
  };
  // 別表第2号イの5 (全2区分)
  const HOKKAIDO_LOCAL_OVER_100_SPECIAL = { 110: 2530, 310: 6820 };
  const CW_LOCAL_SPECIAL = {
    15: 240, 20: 330, 23: 420, 28: 510, 37: 680, 46: 860, 55: 990,
    64: 1170, 73: 1340, 82: 1520, 91: 1690, 110: 1980, 310: 5720
  };
  // 別表第2号イの6: JR東日本 地方交通線特定額 全26区分
  const EAST_LOCAL_SPECIAL = {
    15: 260, 20: 350, 23: 440, 28: 530, 37: 720, 46: 910, 55: 1040,
    64: 1230, 73: 1410, 82: 1600, 91: 1790, 110: 2090, 146: 2750,
    200: 3850, 219: 4180, 237: 4620, 310: 5940, 328: 6270, 437: 8030,
    455: 8360, 582: 10120, 619: 10450, 764: 11660, 800: 11990,
    982: 13530, 1164: 15070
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

  // 4. JR西日本 電車特定区間(第78条) / 新幹線連携(第80条) / 第79条の2 / 第140条BF料金
  const WEST_DENSHA_TOKUTEI_TABLE = [
    { maxKm: 3, ticket: 140 }, { maxKm: 6, ticket: 170 }, { maxKm: 10, ticket: 190 },
    { maxKm: 15, ticket: 230 }, { maxKm: 20, ticket: 310 }, { maxKm: 25, ticket: 400 },
    { maxKm: 30, ticket: 480 }, { maxKm: 35, ticket: 570 }, { maxKm: 40, ticket: 650 },
    { maxKm: 45, ticket: 740 }, { maxKm: 50, ticket: 830 }, { maxKm: 60, ticket: 950 },
    { maxKm: 70, ticket: 1110 }, { maxKm: 80, ticket: 1290 }, { maxKm: 90, ticket: 1450 },
    { maxKm: 100, ticket: 1630 }
  ];

  const WEST_DENSHA_TOKUTEI_STATIONS = new Set([
    '野洲', '守山', '栗東', '草津', '南草津', '瀬田', '石山', '膳所', '大津', '山科',
    '京都', '西大路', '桂川', '向日町', '長岡京', '山崎', '島本', '高槻', '摂津富田', 'JR総持寺',
    '茨木', '千里丘', '岸辺', '吹田', '東淀川', '新大阪', '大阪', '塚本', '尼崎', '立花',
    '甲子園口', '西宮', 'さくら夙川', '芦屋', '甲南山手', '摂津本山', '住吉', '六甲道', '摩耶', '灘',
    '三ノ宮', '元町', '神戸', '兵庫', '新長田', '鷹取', '須磨海浜公園', '須磨', '塩屋', '垂水',
    '舞子', '朝霧', '明石', '西明石', '大久保', '魚住', '土山', '東加古川', '加古川', '宝殿',
    '曽根', 'ひめじ別所', '御着', '東姫路', '姫路', '英賀保', 'はりま勝原', '網干',
    '和田岬',
    '大阪', '福島', '野田', '西九条', '弁天町', '大正', '芦原橋', '今宮', '新今宮', '天王寺',
    '寺田町', '桃谷', '鶴橋', '玉造', '森ノ宮', '大阪城公園', '京橋', '桜ノ宮', '天満',
    '安治川口', 'ユニバーサルシティ', '桜島',
    '大阪城北詰', '大阪天満宮', '北新地', '新福島', '海老江', '御幣島', '加島',
    '鴫野', '放出', '徳庵', '鴻池新田', '住道', '野崎', '四条畷', '忍ケ丘', '忍ヶ丘', '東寝屋川', '寝屋川公園',
    '星田', '河内磐船', '津田', '藤阪', '長尾', '松井山手',
    '南吹田', 'JR淡路', '城北公園通', 'JR野江', '高井田中央', 'JR河内永和',
    'JR俊徳道', 'JR長瀬', '衣摺加美北', '新加美', '久宝寺',
    'JR難波', '東部市場前', '平野', '加美', '八尾', '志紀',
    '柏原', '高井田', '河内堅上', '三郷', '王寺', '法隆寺', '大和小泉', '郡山', '奈良',
    '美章園', '南田辺', '鶴ケ丘', '鶴ヶ丘', '長居', '我孫子町', '杉本町', '浅香', '堺市', '三国ケ丘', '三国ヶ丘',
    '百舌鳥', '上野芝', '津久野', '鳳', '富木', '北信太', '信太山', '和泉府中', '久米田', '下松',
    '東岸和田', '東貝塚', '和泉橋本', '東佐野', '熊取', '日根野', '長滝', '新家', '和泉砂川',
    '和泉鳥取', '山中渓', '紀伊', '六十谷', '紀伊中ノ島', '和歌山', '東羽衣',
    'りんくうタウン', '関西空港',
    '東福寺', '稲荷', 'JR藤森', '桃山', '六地蔵', '木幡', '黄檗', '宇治', 'JR小倉', '新田', '城陽',
    '塚口', '猪名寺', '伊丹', '北伊丹', '川西池田', '中山寺', '宝塚', '生瀬', '西宮名塩',
    '武田尾', '道場', '三田', '新三田',
    '梅小路京都西', '丹波口', '二条', '円町', '花園', '太秦', '嵯峨嵐山', '保津峡', '馬堀', '亀岡',
    '大津京', '唐崎', '比叡山坂本', 'おごと温泉', '堅田'
  ]);

  const WEST_DENSHA_TOKUTEI_LINES = new Set([
    'tokaido-west', 'sanyo-main', 'sanyo-wadamisaki', 'osaka-loop', 'sakurajima-line',
    'jr-tozai', 'katamachi-line', 'osaka-higashi', 'kansai-west', 'hanwa-line',
    'kanku-line', 'nara-line', 'fukuchiyama-line', 'sanin-main', 'kosei-line'
  ]);

  const ARTICLE_80_TOKAIDO_SHINK_STATIONS = new Set(['京都', '新大阪']);
  const ARTICLE_80_SANYO_SHINK_STATIONS = new Set(['新大阪', '新神戸', '西明石', '姫路']);
  const ARTICLE_80_P2_STATION_NAMES = new Set([
    '千里丘', '岸辺', '吹田', '茨木', 'JR総持寺', '摂津富田', '高槻', '山崎', '長岡京', '向日町', '桂川', '西大路'
  ]);
  const ART80_CORRIDOR_LINES = new Set(['tokaido-west', 'sanyo-main', 'shinkansen-tokaido', 'shinkansen-sanyo']);

  const normStationKe = (s) => String(s || '').replace(/ヶ/g, 'ケ');
  const normSpecName = (s) => String(s || '').replace(/ヶ/g, 'ケ').replace(/三宮/g, '三ノ宮').replace(/ＪＲ/g, 'JR');

  const WEST_DENSHA_TOKUTEI_STATIONS_NORM = new Set(Array.from(WEST_DENSHA_TOKUTEI_STATIONS, normStationKe));
  const isInWestDenshaStations = (name) => (
    WEST_DENSHA_TOKUTEI_STATIONS.has(name) || WEST_DENSHA_TOKUTEI_STATIONS_NORM.has(normStationKe(name))
  );

  function calculateWestDenshaBaseFare(roundedKm) {
    if (roundedKm <= 0) return 0;
    for (const row of WEST_DENSHA_TOKUTEI_TABLE) {
      if (roundedKm <= row.maxKm) return row.ticket;
    }
    if (roundedKm <= 300) {
      const step = Math.ceil((roundedKm - 100) / 20);
      const midKm = 100 + (step * 20 - 10);
      const calcBase = (100 * 15.50) + ((midKm - 100) * 15.50);
      const base = Math.round(calcBase / 100) * 100;
      return base + (base / 10);
    }
    const step = Math.ceil((roundedKm - 300) / 20);
    const midKm = 300 + (step * 20 - 10);
    const calcBase = (300 * 15.50) + ((midKm - 300) * 12.30);
    const base = Math.round(calcBase / 100) * 100;
    return base + (base / 10);
  }

  function isWestDenshaConvSegment(seg, stations = {}) {
    if (!seg || !seg.lineId) return false;
    if (seg.isShinkansen || seg.lineId.startsWith('shinkansen-')) return false;
    if (!WEST_DENSHA_TOKUTEI_LINES.has(seg.lineId)) return false;
    const fId = seg.from || seg.fromId;
    const tId = seg.to || seg.toId;
    const fName = stations[fId] ? stations[fId].name : fId;
    const tName = stations[tId] ? stations[tId].name : tId;
    return isInWestDenshaStations(fName) && isInWestDenshaStations(tName);
  }

  function isArticle80ShinkSegment(seg, stations = {}) {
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

  function evaluateWestDenshaAndArt80(segs, deptName, destName, isLoopRoute, stations = {}) {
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

  // 5. 特定区間運賃マスタ (旅規第79条・別表第2号イの7 全233区間完全収録)
  // ※「京都・三宮」は駅マスタ基準の「三ノ宮」へ正規化し、検索時も ヶ/ケ・三宮/三ノ宮・全半角JR を正規化
  // ※第140条第1項規定区間は Stage 4 順序通り鉄道駅バリアフリー料金 (+10円) をあわせ収受
  const SPECIAL_SECTION_FARES = [
    // 東京附近 (29区間)
    ['east', '東京', '西船橋', 350],
    ['east', '新宿', '高尾', 720],
    ['east', '新宿', '八王子', 620],
    ['east', '新宿', '拝島', 530],
    ['east', '新宿', '昭島', 530],
    ['east', '新宿', '中神', 530],
    ['east', '大久保', '高尾', 720],
    ['east', '大久保', '八王子', 620],
    ['east', '大久保', '拝島', 530],
    ['east', '大久保', '昭島', 530],
    ['east', '東中野', '高尾', 720],
    ['east', '東中野', '拝島', 530],
    ['east', '渋谷', '吉祥寺', 290],
    ['east', '渋谷', '横浜', 440],
    ['east', '渋谷', '東神奈川', 440],
    ['east', '渋谷', '新子安', 440],
    ['east', '恵比寿', '横浜', 440],
    ['east', '恵比寿', '東神奈川', 440],
    ['east', '目黒', '横浜', 440],
    ['east', '新橋', '逗子', 910],
    ['east', '浜松町', '逗子', 910],
    ['east', '田町', '逗子', 910],
    ['east', '品川', '逗子', 810],
    ['east', '品川', '横浜', 350],
    ['east', '品川', '東神奈川', 350],
    ['east', '大井町', '逗子', 810],
    ['east', '西大井', '逗子', 810],
    ['east', '西大井', '横浜', 350],
    ['east', '横浜', '逗子', 440],

    // 名古屋附近 (32区間)
    ['central', '名古屋', '岡崎', 620],
    ['central', '名古屋', '西岡崎', 620],
    ['central', '名古屋', '安城', 480],
    ['central', '名古屋', '三河安城', 480],
    ['central', '名古屋', '東刈谷', 480],
    ['central', '名古屋', '野田新町', 480],
    ['central', '名古屋', '尾張一宮', 300],
    ['central', '名古屋', '岐阜', 470],
    ['central', '名古屋', '桑名', 350],
    ['central', '名古屋', '朝日', 480],
    ['central', '名古屋', '富田', 480],
    ['central', '名古屋', '富田浜', 480],
    ['central', '名古屋', '四日市', 480],
    ['central', '尾頭橋', '岡崎', 620],
    ['central', '尾頭橋', '安城', 480],
    ['central', '尾頭橋', '三河安城', 480],
    ['central', '尾頭橋', '東刈谷', 480],
    ['central', '尾頭橋', '岐阜', 540],
    ['central', '金山', '岡崎', 620],
    ['central', '金山', '安城', 480],
    ['central', '金山', '三河安城', 480],
    ['central', '金山', '名古屋', 170],
    ['central', '金山', '尾張一宮', 370],
    ['central', '金山', '岐阜', 540],
    ['central', '熱田', '安城', 480],
    ['central', '枇杷島', '岐阜', 430],
    ['central', '八田', '富田', 480],
    ['central', '八田', '富田浜', 480],
    ['central', '八田', '四日市', 480],
    ['central', '春田', '富田浜', 480],
    ['central', '春田', '四日市', 480],
    ['central', '蟹江', '四日市', 480],

    // 大阪附近 (172区間)
    ['west', '大阪', '京都', 570],
    ['west', '大阪', '西大路', 570],
    ['west', '大阪', '桂川', 570],
    ['west', '大阪', '向日町', 570],
    ['west', '大阪', '高槻', 280],
    ['west', '大阪', '摂津富田', 280],
    ['west', '大阪', 'JR総持寺', 270],
    ['west', '大阪', '神戸', 450],
    ['west', '大阪', '元町', 410],
    ['west', '大阪', '三ノ宮', 410],
    ['west', '大阪', '灘', 410],
    ['west', '大阪', '摩耶', 410],
    ['west', '大阪', '六甲道', 410],
    ['west', '大阪', '宝塚', 330],
    ['west', '大阪', '中山寺', 330],
    ['west', '北新地', '神戸', 450],
    ['west', '北新地', '元町', 410],
    ['west', '北新地', '三ノ宮', 410],
    ['west', '北新地', '灘', 410],
    ['west', '北新地', '摩耶', 410],
    ['west', '北新地', '六甲道', 410],
    ['west', '北新地', '宝塚', 330],
    ['west', '北新地', '中山寺', 330],
    ['west', '新福島', '神戸', 450],
    ['west', '新福島', '元町', 410],
    ['west', '新福島', '三ノ宮', 410],
    ['west', '新福島', '灘', 410],
    ['west', '新福島', '摩耶', 410],
    ['west', '新福島', '六甲道', 410],
    ['west', '新福島', '宝塚', 330],
    ['west', '新福島', '中山寺', 330],
    ['west', '海老江', '神戸', 440],
    ['west', '海老江', '元町', 410],
    ['west', '海老江', '三ノ宮', 410],
    ['west', '海老江', '灘', 410],
    ['west', '海老江', '摩耶', 410],
    ['west', '海老江', '宝塚', 330],
    ['west', '海老江', '中山寺', 330],
    ['west', '御幣島', '神戸', 440],
    ['west', '御幣島', '元町', 410],
    ['west', '御幣島', '三ノ宮', 410],
    ['west', '御幣島', '宝塚', 330],
    ['west', '加島', '神戸', 440],
    ['west', '加島', '元町', 410],
    ['west', '加島', '三ノ宮', 410],
    ['west', '新大阪', '京都', 570],
    ['west', '新大阪', '西大路', 570],
    ['west', '新大阪', '高槻', 270],
    ['west', '東淀川', '京都', 570],
    ['west', '東淀川', '西大路', 570],
    ['west', '東淀川', '高槻', 270],
    ['west', '吹田', '京都', 570],
    ['west', '吹田', '神戸', 720],
    ['west', '岸辺', '神戸', 720],
    ['west', '岸辺', '元町', 720],
    ['west', '岸辺', '三ノ宮', 720],
    ['west', '千里丘', '神戸', 720],
    ['west', '千里丘', '元町', 720],
    ['west', '千里丘', '三ノ宮', 720],
    ['west', '茨木', '神戸', 720],
    ['west', '茨木', '元町', 720],
    ['west', '茨木', '三ノ宮', 720],
    ['west', '茨木', '灘', 720],
    ['west', '茨木', '摩耶', 720],
    ['west', '茨木', '六甲道', 720],
    ['west', 'JR総持寺', '神戸', 820],
    ['west', 'JR総持寺', '元町', 820],
    ['west', 'JR総持寺', '三ノ宮', 820],
    ['west', '摂津富田', '神戸', 820],
    ['west', '摂津富田', '元町', 820],
    ['west', '摂津富田', '三ノ宮', 820],
    ['west', '摂津富田', '灘', 820],
    ['west', '摂津富田', '摩耶', 820],
    ['west', '高槻', '神戸', 820],
    ['west', '高槻', '元町', 820],
    ['west', '高槻', '三ノ宮', 820],
    ['west', '高槻', '灘', 820],
    ['west', '高槻', '摩耶', 820],
    ['west', '高槻', '六甲道', 820],
    ['west', '山崎', '神戸', 1100],
    ['west', '山崎', '元町', 1100],
    ['west', '長岡京', '神戸', 1100],
    ['west', '長岡京', '元町', 1100],
    ['west', '長岡京', '三ノ宮', 1100],
    ['west', '長岡京', '灘', 1100],
    ['west', '向日町', '神戸', 1100],
    ['west', '向日町', '元町', 1100],
    ['west', '向日町', '三ノ宮', 1100],
    ['west', '向日町', '灘', 1100],
    ['west', '向日町', '摩耶', 1100],
    ['west', '向日町', '六甲道', 1100],
    ['west', '向日町', '住吉', 1100],
    ['west', '桂川', '神戸', 1100],
    ['west', '桂川', '元町', 1100],
    ['west', '桂川', '三ノ宮', 1100],
    ['west', '桂川', '灘', 1100],
    ['west', '桂川', '摩耶', 1100],
    ['west', '桂川', '六甲道', 1100],
    ['west', '桂川', '住吉', 1100],
    ['west', '西大路', '神戸', 1100],
    ['west', '西大路', '元町', 1100],
    ['west', '西大路', '三ノ宮', 1100],
    ['west', '西大路', '灘', 1100],
    ['west', '西大路', '摩耶', 1100],
    ['west', '西大路', '六甲道', 1100],
    ['west', '西大路', '住吉', 1100],
    ['west', '西大路', '摂津本山', 1100],
    ['west', '西大路', '甲南山手', 1100],
    ['west', '京都', '神戸', 1100],
    ['west', '京都', '元町', 1100],
    ['west', '京都', '三ノ宮', 1100],
    ['west', '京都', '灘', 1100],
    ['west', '京都', '摩耶', 1100],
    ['west', '京都', '六甲道', 1100],
    ['west', '京都', '住吉', 1100],
    ['west', '京都', '摂津本山', 1100],
    ['west', '京都', '甲南山手', 1100],
    ['west', '京都', '芦屋', 1100],
    ['west', '京都', '奈良', 720],
    ['west', '京都', '城陽', 370],
    ['west', '京都', '新田', 300],
    ['west', '京都', 'JR小倉', 300],
    ['west', '東福寺', '奈良', 720],
    ['west', '東福寺', '新田', 300],
    ['west', '東福寺', 'JR小倉', 300],
    ['west', '稲荷', '新田', 300],
    ['west', '塚本', '神戸', 450],
    ['west', '塚本', '元町', 410],
    ['west', '塚本', '三ノ宮', 410],
    ['west', '塚本', '宝塚', 330],
    ['west', '尼崎', '神戸', 420],
    ['west', 'JR難波', '奈良', 570],
    ['west', 'JR難波', '郡山', 570],
    ['west', '今宮', '奈良', 570],
    ['west', '新今宮', '奈良', 570],
    ['west', '東部市場前', '奈良', 500],
    ['west', '東部市場前', '郡山', 500],
    ['west', '平野', '奈良', 500],
    ['west', '加美', '奈良', 500],
    ['west', '久宝寺', '奈良', 500],
    ['west', '天王寺', '奈良', 500],
    ['west', '天王寺', '郡山', 500],
    ['west', '天王寺', '和歌山', 890],
    ['west', '天王寺', '紀伊中ノ島', 890],
    ['west', '天王寺', '六十谷', 890],
    ['west', '天王寺', '紀伊', 870],
    ['west', '美章園', '和歌山', 890],
    ['west', '美章園', '紀伊中ノ島', 890],
    ['west', '美章園', '六十谷', 870],
    ['west', '美章園', '紀伊', 870],
    ['west', '南田辺', '和歌山', 890],
    ['west', '南田辺', '紀伊中ノ島', 890],
    ['west', '南田辺', '六十谷', 870],
    ['west', '南田辺', '紀伊', 870],
    ['west', '鶴ケ丘', '和歌山', 890],
    ['west', '鶴ケ丘', '紀伊中ノ島', 890],
    ['west', '鶴ケ丘', '六十谷', 870],
    ['west', '長居', '和歌山', 870],
    ['west', '長居', '紀伊中ノ島', 870],
    ['west', '長居', '六十谷', 870],
    ['west', '我孫子町', '和歌山', 870],
    ['west', '我孫子町', '紀伊中ノ島', 870],
    ['west', '我孫子町', '六十谷', 870],
    ['west', '杉本町', '和歌山', 870],
    ['west', '杉本町', '紀伊中ノ島', 870],
    ['west', '杉本町', '六十谷', 870],
    ['west', '浅香', '和歌山', 870],
    ['west', '浅香', '紀伊中ノ島', 870],
    ['west', '堺市', '和歌山', 870],
    ['west', '堺市', '紀伊中ノ島', 870],
    ['west', '三国ケ丘', '和歌山', 870],
    ['west', '百舌鳥', '和歌山', 870]
  ].map(([company, a, b, adultFare], idx) => ({
    id: `spec::${company}::${idx + 1}`,
    article: '旅規第79条・別表第2号イの7',
    source: 'ryokaku',
    company,
    name: `${a}〜${b}`,
    a,
    b,
    adultFare
  }));

  const SPECIAL_ENDPOINT_SET = new Set();
  const SPECIAL_SECTION_INDEX = new Map();
  for (const entry of SPECIAL_SECTION_FARES) {
    const aNorm = normSpecName(entry.a);
    const bNorm = normSpecName(entry.b);
    SPECIAL_ENDPOINT_SET.add(aNorm);
    SPECIAL_ENDPOINT_SET.add(bNorm);
    const pairKey = aNorm < bNorm ? `${aNorm}::${bNorm}` : `${bNorm}::${aNorm}`;
    if (!SPECIAL_SECTION_INDEX.has(pairKey)) SPECIAL_SECTION_INDEX.set(pairKey, []);
    SPECIAL_SECTION_INDEX.get(pairKey).push(entry);
  }

  // 在来線最短経路キャッシュ（グラフ単位 WeakMap）
  const shortestConvKmCacheByGraph = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function findLegCompat(graph, startId, endId) {
    if (!graph || !startId || !endId || startId === endId) return null;
    if (typeof window !== 'undefined' && window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.findLeg) {
      try {
        return window.JR_ROUTE_ENGINE.findLeg(graph, startId, endId, { allowShinkansen: false, useShinkansen: false });
      } catch (e) {}
    }
    if (typeof require !== 'undefined') {
      try {
        const re = require('../../route-engine.js');
        if (re && re.findLeg) {
          return re.findLeg(graph, startId, endId, { allowShinkansen: false, useShinkansen: false });
        }
      } catch (e) {}
    }
    return null;
  }

  function getShortestConventionalKm(graph, fromId, toId) {
    if (!graph || !fromId || !toId || fromId === toId) return null;
    const key = fromId < toId ? `${fromId}::${toId}` : `${toId}::${fromId}`;
    let cache = shortestConvKmCacheByGraph ? shortestConvKmCacheByGraph.get(graph) : null;
    if (cache && cache.has(key)) return cache.get(key);

    const leg = findLegCompat(graph, fromId, toId);
    const km = (leg && leg.length > 0)
      ? leg.reduce((sum, seg) => sum + Math.round((seg.dist !== undefined ? seg.dist : (seg.km || 0)) * 10), 0) / 10
      : null;

    if (shortestConvKmCacheByGraph) {
      if (!cache) {
        cache = new Map();
        shortestConvKmCacheByGraph.set(graph, cache);
      }
      cache.set(key, km);
    }
    return km;
  }

  /**
   * 経路営業キロが2駅間の在来線最短営業キロ（誤差±0.1km以内）と一致するか判定
   */
  function matchesSpecialSectionDistance(graph, fromId, toId, routeKm) {
    if (!graph || !fromId || !toId || routeKm === undefined || routeKm === null) return false;
    const shortestKm = getShortestConventionalKm(graph, fromId, toId);
    if (shortestKm === null) return false;
    return Math.abs(routeKm - shortestKm) <= 0.11;
  }

  function findArticle80SpecialFare(deptName, destName, workingSegments) {
    if (Array.isArray(workingSegments) && workingSegments.length > 0) {
      const allOnCorridor = workingSegments.every(s => s && ART80_CORRIDOR_LINES.has(s.lineId));
      if (!allOnCorridor) return null;
    }
    const dN = normSpecName(deptName);
    const aN = normSpecName(destName);
    let matchDept = dN;
    let matchDest = aN;
    if (dN === '新神戸' && (aN === '京都' || ARTICLE_80_P2_STATION_NAMES.has(aN))) {
      matchDept = '神戸';
    } else if (aN === '新神戸' && (dN === '京都' || ARTICLE_80_P2_STATION_NAMES.has(dN))) {
      matchDest = '神戸';
    }
    const pairKey = matchDept < matchDest ? `${matchDept}::${matchDest}` : `${matchDest}::${matchDept}`;
    const candidates = SPECIAL_SECTION_INDEX.get(pairKey);
    if (!candidates) return null;
    for (const entry of candidates) {
      if (entry.company !== 'west') continue;
      return {
        id: entry.id,
        company: 'west',
        name: (dN !== matchDept || aN !== matchDest) ? `${dN}〜${aN}（第80条）` : entry.name,
        fare: entry.adultFare,
        ruleId: 'D-04'
      };
    }
    return null;
  }

  /**
   * 特定区間運賃の適用検索 (旅規第79条・別表第2号イの7)
   * 発着一致・非跨線・ゾーン非適用・新幹線非利用かつ在来線最短経路営業キロ(±0.1km)一致時のみ適用
   */
  function findSpecialSectionFare(deptName, destName, opts = {}) {
    if (!deptName || !destName || opts.isLoopRoute || opts.isInterCompany || opts.hasRuleShinkansen) {
      return null;
    }
    if (opts.zoneApplied) return null;
    const segs = opts.workingSegments;
    if (!Array.isArray(segs) || segs.length === 0) return null;

    const dN = normSpecName(deptName);
    const aN = normSpecName(destName);
    if (!SPECIAL_ENDPOINT_SET.has(dN) || !SPECIAL_ENDPOINT_SET.has(aN)) return null;

    const pairKey = dN < aN ? `${dN}::${aN}` : `${aN}::${dN}`;
    const candidates = SPECIAL_SECTION_INDEX.get(pairKey);
    if (!candidates) return null;

    const startId = segs[0].from || segs[0].fromId;
    const endId = segs[segs.length - 1].to || segs[segs.length - 1].toId;
    const workingKm = (opts.workingKm !== undefined && opts.workingKm !== null)
      ? opts.workingKm
      : segs.reduce((s, sg) => s + Math.round((sg.dist !== undefined ? sg.dist : (sg.km || 0)) * 10), 0) / 10;

    for (const entry of candidates) {
      if (opts.primaryCompany && entry.company !== opts.primaryCompany) continue;
      if (opts.graph) {
        if (!matchesSpecialSectionDistance(opts.graph, startId, endId, workingKm)) continue;
      } else if (entry.allowedLineSet && !segs.every(s => s && entry.allowedLineSet.has(s.lineId))) {
        continue;
      }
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

  // 6. 加算普通旅客運賃区間マスタ (旅規第85条の2・第85条の3 全6区間)
  const ADDON_FARE_SECTIONS = [
    { id: 'addon::chitose-airport', article: '旅規第85条の2', source: 'ryokaku', name: '南千歳・新千歳空港', fromId: 'st-cm78n', toId: 'st-1hea2id', addOn: 20 },
    { id: 'addon::hineno-rinku', article: '旅規第85条の2', source: 'ryokaku', name: '日根野・りんくうタウン', fromId: 'st-fftcq', toId: 'st-ms9ics', addOn: 160 },
    { id: 'addon::hineno-kanku', article: '旅規第85条の2', source: 'ryokaku', name: '日根野・関西空港', fromId: 'st-fftcq', toId: 'st-jg5rrm', stationIds: ['st-fftcq', 'st-ms9ics', 'st-jg5rrm'], addOn: 220 },
    { id: 'addon::rinku-kanku', article: '旅規第85条の2', source: 'ryokaku', name: 'りんくうタウン・関西空港', fromId: 'st-ms9ics', toId: 'st-jg5rrm', addOn: 170 },
    { id: 'addon::kojima-utazu', article: '旅規第85条の2', source: 'ryokaku', name: '児島・宇多津', fromId: 'st-ec9y', toId: 'st-dudjm', addOn: 110 },
    { id: 'addon::tayoshi-miyazaki-airport', article: '旅規第85条の2', source: 'ryokaku', name: '田吉・宮崎空港', fromId: 'st-ke6x', toId: 'st-byia6t', addOn: 130 }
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
    if (hasHinenoRinku && hasRinkuKanku) items.push({ id: 'addon::hineno-kanku', name: '日根野・関西空港', addOn: 220 });
    else if (hasHinenoRinku) items.push({ id: 'addon::hineno-rinku', name: '日根野・りんくうタウン', addOn: 160 });
    else if (hasRinkuKanku) items.push({ id: 'addon::rinku-kanku', name: 'りんくうタウン・関西空港', addOn: 170 });
    if (hasSeto) items.push({ id: 'addon::kojima-utazu', name: '児島・宇多津', addOn: 110 });
    if (hasMiyazaki) items.push({ id: 'addon::tayoshi-miyazaki-airport', name: '田吉・宮崎空港', addOn: 130 });

    let totalAddon = 0;
    for (let i = 0; i < items.length; i++) totalAddon += items[i].addOn;
    return { totalAddon, items };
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

  function isCentralBarrierFreeSegment(seg, stations = {}) {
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

  function isCentralBarrierFreeSegments(segs, isLoopRoute, stations = {}) {
    if (isLoopRoute || !Array.isArray(segs) || segs.length === 0) return false;
    return segs.every(seg => isCentralBarrierFreeSegment(seg, stations));
  }

  const RulesFareTables = {
    JREAST_BASE_FARE_TABLE,
    EAST_MAIN_SPECIAL_FARES,
    JR_CENTRAL_WEST_FARE_TABLE,
    HOKKAIDO_MAIN_FARE_TABLE,
    HOKKAIDO_MAIN_SPECIAL_FARES,
    SHIKOKU_MAIN_FARE_TABLE,
    KYUSHU_MAIN_FARE_TABLE,
    KYUSHU_MAIN_SPECIAL_FARES,
    JREAST_ADDON_TABLE,
    HOKKAIDO_ADDON_TABLE,
    SHIKOKU_ADDON_TABLE,
    KYUSHU_ADDON_TABLE,
    lookupRangeSpecialFare,
    LOCAL_UNDER_10KM_TABLES,
    LOCAL_OVER_10_BASE_BRACKETS,
    HOKKAIDO_LOCAL_11_TO_100_TABLE,
    HOKKAIDO_LOCAL_OVER_100_SPECIAL,
    CW_LOCAL_SPECIAL,
    EAST_LOCAL_SPECIAL,
    calculateLocalOnlyOver10Fare,
    lookupKyushuLocalOver10SpecialFare,
    WEST_DENSHA_TOKUTEI_TABLE,
    WEST_DENSHA_TOKUTEI_STATIONS,
    WEST_DENSHA_TOKUTEI_LINES,
    ARTICLE_80_TOKAIDO_SHINK_STATIONS,
    ARTICLE_80_SANYO_SHINK_STATIONS,
    ARTICLE_80_P2_STATION_NAMES,
    ART80_CORRIDOR_LINES,
    calculateWestDenshaBaseFare,
    isWestDenshaConvSegment,
    isArticle80ShinkSegment,
    evaluateWestDenshaAndArt80,
    findArticle80SpecialFare,
    SPECIAL_SECTION_FARES,
    SPECIAL_SECTION_INDEX,
    SPECIAL_ENDPOINT_SET,
    normSpecName,
    getShortestConventionalKm,
    matchesSpecialSectionDistance,
    findSpecialSectionFare,
    ADDON_FARE_SECTIONS,
    calculateSegmentAddonFare,
    isTokyoShinagawaShinkansenSegments,
    CENTRAL_BF_TOKAIDO_LINE_STATIONS,
    CENTRAL_BF_CHUO_STATIONS,
    CENTRAL_BF_KANSAI_STATIONS,
    isCentralBarrierFreeSegment,
    isCentralBarrierFreeSegments
  };

  if (typeof window !== 'undefined') window.JR_RULES_FARE_TABLES = RulesFareTables;
  if (typeof module !== 'undefined' && module.exports) module.exports = RulesFareTables;
})();
