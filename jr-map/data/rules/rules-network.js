/**
 * JR Rules Master: ネットワーク区分・会社境界・地方交通線・発売不可区間
 * 根拠: JR旅客営業規則 第14条の2・第16条の2・第16条の3・第16条の5・第16条の6・別表第1号（2026年3月14日改定基準）
 */
(function() {
  // 1. 会社境界・所属会社判定マスタ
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

  const HOKURIKU_WEST_STATIONS = new Set([
    '敦賀', '越前たけふ', '福井', '芦原温泉', '加賀温泉', '小松', '金沢', '新高岡', '富山', '黒部宇奈月温泉', '糸魚川'
  ]);

  const OITO_WEST_STATIONS = new Set([
    '糸魚川', '姫川', '頸城大野', '根知', '小滝', '平岩', '北小谷', '中土'
  ]);

  const COMPANY_BORDER_STATION_NAMES = new Set([
    '熱海', '米原', '新下関', '上越妙高', '児島', '塩尻', '亀山', '猪谷', '南小谷', '新青森'
  ]);

  function getLineCompany(lineId, lineName, fromStation, toStation, stations = {}) {
    if (!lineId) return 'east';

    const getName = (st) => {
      if (!st) return '';
      if (stations[st] && stations[st].name) return stations[st].name;
      return st;
    };
    const fName = getName(fromStation);
    const tName = getName(toStation);

    // 北陸新幹線 (境界: 上越妙高)
    if (lineId === 'shinkansen-hokuriku') {
      if (fName && tName && (HOKURIKU_WEST_STATIONS.has(fName) || HOKURIKU_WEST_STATIONS.has(tName))) {
        return 'west';
      }
      return 'east';
    }

    // 大糸線 (境界: 南小谷)
    if (lineId === 'oito-line') {
      if (fName && tName && (OITO_WEST_STATIONS.has(fName) || OITO_WEST_STATIONS.has(tName))) {
        return 'west';
      }
      return 'east';
    }

    if (lineId.startsWith('hokkaido-') || lineId === 'shinkansen-hokkaido') return 'hokkaido';
    if (lineId === 'shinkansen-tokaido' || lineId.startsWith('tokai-')) return 'central';
    if (lineId.startsWith('shikoku-')) return 'shikoku';
    if (lineId !== 'hakataminami-line' && (lineId.startsWith('kyushu-') || lineId === 'shinkansen-kyushu' || lineId === 'shinkansen-nishi-kyushu')) {
      return 'kyushu';
    }
    if (JR_WEST_LINES.has(lineId) || lineId.startsWith('west-')) return 'west';
    return 'east';
  }

  // 2. 地方交通線 (旅規別表第1号 公式全87路線 / data/build-data.js 88路線ID)
  const LOCAL_LINE_IDS = new Set([
    // JR東日本 (33路線)
    'agatsuma-line',     // 吾妻線
    'aterazawa-line',    // 左沢線
    'iiyama-line',       // 飯山線
    'ishinomaki-line',   // 石巻線
    'echigo-line',       // 越後線
    'oito-line',         // 大糸線 (松本〜糸魚川)
    'ofunato-line',      // 大船渡線 (一ノ関〜気仙沼)
    'ominato-line',      // 大湊線
    'oga-line',          // 男鹿線
    'kashima-line',      // 鹿島線
    'kamaishi-line',     // 釜石線
    'karasuyama-line',   // 烏山線
    'kesennuma-line',    // 気仙沼線 (前谷地〜柳津)
    'koumi-line',        // 小海線
    'gonou-line',        // 五能線
    'suigun-line',       // 水郡線
    'tazawako-line',     // 田沢湖線
    'tadami-line',       // 只見線
    'tsugaru-line',      // 津軽線
    'togane-line',       // 東金線
    'nikko-line',        // 日光線
    'hachiko-line',      // 八高線
    'hachinohe-line',    // 八戸線
    'hanawa-line',       // 花輪線
    'banetsu-east',      // 磐越東線
    'kururi-line',       // 久留里線
    'kitakami-line',     // 北上線
    'yamada-line',       // 山田線
    'yahiko-line',       // 弥彦線
    'yonesaka-line',     // 米坂線
    'rikuusai-line',     // 陸羽西線
    'rikuuto-line',      // 陸羽東線

    // JR東海 (7路線)
    'tokai-iida',        // 飯田線
    'tokai-sangu',       // 参宮線
    'tokai-taita',       // 太多線
    'tokai-takayama',    // 高山線 (岐阜〜猪谷)
    'tokai-taketoyo',    // 武豊線
    'tokai-minobu',      // 身延線
    'tokai-meisho',      // 名松線

    // JR西日本 (24路線; 高山線はJR東海と合わせて1路線)
    'ako-line',          // 赤穂線 (相生〜東岡山)
    'imbi-line',         // 因美線
    'etsumihoku-line',   // 越美北線
    'onoda-line',        // 小野田線
    'obama-line',        // 小浜線
    'kakogawa-line',     // 加古川線
    'kabe-line',         // 可部線
    'gantoku-line',      // 岩徳線
    'kishin-line',       // 姫新線
    'kisuki-line',       // 木次線
    'kibi-line',         // 吉備線
    'geibi-line',        // 芸備線
    'sakai-line',        // 境線
    'sakurai-line',      // 桜井線
    'johana-line',       // 城端線
    'takayama-west',     // 高山線 (猪谷〜富山)
    'tsuyama-line',      // 津山線
    'nanao-line',        // 七尾線
    'bantan-line',       // 播但線
    'himi-line',         // 氷見線
    'fukuen-line',       // 福塩線
    'maizuru-line',      // 舞鶴線
    'yamaguchi-line',    // 山口線
    'wakayama-line',     // 和歌山線

    // JR四国 (5路線)
    'shikoku-uchiko',    // 内子線
    'shikoku-tokushima', // 徳島線
    'shikoku-naruto',    // 鳴門線
    'shikoku-mugi',      // 牟岐線
    'shikoku-yodo',      // 予土線

    // JR北海道 (7路線)
    'hokkaido-kaikyo',   // 海峡線 (中小国〜木古内)
    'hokkaido-sassho',   // 札沼線
    'hokkaido-sekihoku', // 石北線
    'hokkaido-senmo',    // 釧網線
    'hokkaido-soya',     // 宗谷線 (旭川〜稚内 全線)
    'hokkaido-hidaka',   // 日高線
    'hokkaido-furano',   // 富良野線

    // JR九州 (12路線)
    'kyushu-ibusuki',    // 指宿枕崎線
    'kyushu-omura',      // 大村線
    'kyushu-kashii',     // 香椎線
    'kyushu-karatsu',    // 唐津線
    'kyushu-kitto',      // 吉都線
    'kyushu-kyudai',     // 久大線
    'kyushu-gotoji',     // 後藤寺線
    'kyushu-chikuho',    // 筑豊線 (若松〜原田 全線)
    'kyushu-nichinan',   // 日南線
    'kyushu-hisatsu',    // 肥薩線
    'kyushu-hitahikosan',// 日田彦山線
    'kyushu-hohi',       // 豊肥線
    'kyushu-misumi'      // 三角線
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

  const AKITA_TAZAWAKO_STATION_NAMES = new Set(['盛岡', '雫石', '田沢湖', '角館', '大曲']);

  /**
   * セグメントが地方交通線（旅規別表第1号）かどうか判定
   * - 宗谷線・筑豊線は別表第1号に基づき全線地方交通線
   * - 秋田新幹線は盛岡〜大曲（田沢湖線＝地方交通線）のみ true、大曲〜秋田（奥羽本線＝幹線）は false
   */
  function isLocalLineSegment(lineId, fromId, toId, stations = {}) {
    if (LOCAL_LINE_IDS.has(lineId)) return true;

    if (lineId === 'shinkansen-akita') {
      const stFrom = stations[fromId];
      const stTo = stations[toId];
      const nFrom = stFrom ? stFrom.name : fromId;
      const nTo = stTo ? stTo.name : toId;
      return AKITA_TAZAWAKO_STATION_NAMES.has(nFrom) && AKITA_TAZAWAKO_STATION_NAMES.has(nTo);
    }

    return false;
  }

  // 3. 完全別線・発売不可区間 (旅規第16条の3 / 第16条の5 / 第16条の6)
  // 2026年3月14日改定: 東海道新幹線（東京〜熱海間）は東海道本線と完全別線
  const TOKAIDO_SHINKANSEN_SEPARATE_STATIONS = new Set([
    'tokyo', 'shinagawa', 'shin-yokohama', 'odawara', 'atami'
  ]);
  const TOKAIDO_CONV_SEPARATE_NAMES = new Set([
    '東京', '有楽町', '新橋', '浜松町', '田町', '高輪ゲートウェイ', '品川',
    '大井町', '大森', '蒲田', '川崎', '鶴見', '新子安', '東神奈川', '横浜',
    '保土ケ谷', '東戸塚', '戸塚', '大船', '藤沢', '辻堂', '茅ケ崎', '平塚',
    '大磯', '二宮', '国府津', '鴨宮', '小田原', '早川', '根府川', '真鶴', '湯河原', '熱海',
    '西大井', '武蔵小杉', '新川崎'
  ]);

  // 旅規第16条の6: 日田彦山線BRT区間 (添田〜夜明)
  const BRT_SOEDA_YOAKE_STATION_NAMES = new Set([
    '添田', '歓遊舎ひこさん', '豊前桝田', '彦山', '筑前岩屋',
    '大行司', '宝珠山', '大鶴', '今山', '夜明'
  ]);

  const NETWORK_RULES_META = {
    source: 'ryokaku',
    articles: {
      companyOwnership: '旅規第1条・会社別管轄定義',
      localLines: '旅規別表第1号（全87路線）',
      separateShinkansen: '旅規第16条の3（東京〜熱海完全別線）',
      brtUnavailable: '旅規第16条の6（添田〜夜明BRT）'
    }
  };

  const RulesNetwork = {
    JR_WEST_LINES,
    HOKURIKU_WEST_STATIONS,
    OITO_WEST_STATIONS,
    COMPANY_BORDER_STATION_NAMES,
    getLineCompany,
    LOCAL_LINE_IDS,
    MINI_SHINKANSEN_LINE_IDS,
    isMiniShinkansenLine,
    isRuleShinkansenSegment,
    isLocalLineSegment,
    TOKAIDO_SHINKANSEN_SEPARATE_STATIONS,
    TOKAIDO_CONV_SEPARATE_NAMES,
    BRT_SOEDA_YOAKE_STATION_NAMES,
    NETWORK_RULES_META
  };

  if (typeof window !== 'undefined') window.JR_RULES_NETWORK = RulesNetwork;
  if (typeof module !== 'undefined' && module.exports) module.exports = RulesNetwork;
})();
