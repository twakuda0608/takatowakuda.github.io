/**
 * JR Rules Master: マルス経由印字・同名駅略号・アプリ最適化UI定数
 * 根拠: マルス経由線規約 / アプリ仕様 (source: 'mars' / 'app')
 */
(function() {
  // 1. マルス路線略称辞書 (kiha54500準拠, source: 'mars')
  const MARS_LINE_NAMES = {
    'shinkansen-tokaido': '東海新',
    'shinkansen-sanyo': '山陽新',
    'shinkansen-tohoku': '東北新',
    'shinkansen-joetsu': '上越新',
    'shinkansen-hokuriku': '北陸新',
    'shinkansen-kyushu': '九州新',
    'shinkansen-nishi-kyushu': '西九州新',
    'shinkansen-hokkaido': '北海新',
    'shinkansen-yamagata': '奥羽',
    'shinkansen-akita': '田沢湖線',

    'yamanote': '山手',
    'tokaido': '東海道',
    'chuo-main': '中央東',
    'chuo-tatsuno': '中央２',
    'tokai-chuo': '中央西',
    'sobu-main': '総武',
    'tohoku-main': '東北',
    'joban': '常磐',
    'takasaki-line': '高崎線',
    'joetsu-line': '上越',
    'shinetsu-line': '信越',
    'shinetsu-takasaki': '信越',
    'shinonoi-line': '篠ノ井線',
    'negishi-line': '根岸線',
    'yokohama-line': '横浜線',
    'nambu': '南武',
    'tsurumi-line': '鶴見線',
    'musashino': '武蔵野',
    'keiyo': '京葉',
    'akabane-line': '赤羽線',
    'yokosuka-line': '横須賀線',
    'sagami': '相模',
    'ito-line': '伊東線',
    'ome-line': '青梅線',
    'itsukaichi-line': '五日市線',
    'hachiko-line': '八高',
    'kawagoe-line': '川越線',
    'ryomo-line': '両毛',
    'mito-line': '水戸線',
    'nikko-line': '日光線',
    'karasuyama-line': '烏山線',
    'agatsuma-line': '吾妻',
    'uchibo-line': '内房',
    'sotobo-line': '外房',
    'narita-line': '成田線',
    'kashima-line': '鹿島',
    'kururi-line': '久留里線',
    'togane-line': '東金線',
    'suigun-line': '水郡',

    'banetsu-west': '磐越西',
    'banetsu-east': '磐越東',
    'ou-main': '奥羽',
    'uetsu-main': '羽越',
    'senzan-line': '仙山',
    'senseki-line': '仙石',
    'ishinomaki-line': '石巻線',
    'ofunato-line': '大船渡線',
    'kamaishi-line': '釜石線',
    'yamada-line': '山田',
    'hachinohe-line': '八戸線',
    'hanawa-line': '花輪',
    'kitakami-line': '北上線',
    'tazawako-line': '田沢湖線',
    'tsugaru-line': '津軽',
    'ominato-line': '大湊線',
    'gonou-line': '五能',
    'oga-line': '男鹿線',
    'rikuuto-line': '陸羽東',
    'rikuusai-line': '陸羽西',
    'yonesaka-line': '米坂',
    'aterazawa-line': '左沢線',
    'kesennuma-line': '気仙沼線',
    'tadami-line': '只見線',
    'echigo-line': '越後',
    'yahiko-line': '弥彦線',
    'hakushin-line': '白新',
    'iiyama-line': '飯山線',
    'oito-line': '大糸',
    'koumi-line': '小海線',

    'tokai-tokaido': '東海道',
    'tokai-minoakasaka': '東海道',
    'tokai-kansai': '関西',
    'tokai-kisei': '紀勢',
    'tokai-takayama': '高山線',
    'takayama-west': '高山線',
    'tokai-iida': '飯田線',
    'tokai-minobu': '身延線',
    'tokai-gotemba': '御殿場線',
    'tokai-taketoyo': '武豊線',
    'tokai-taita': '太多',
    'tokai-sangu': '参宮',
    'tokai-meisho': '名松',

    'tokaido-west': '東海道',
    'sanyo-main': '山陽',
    'sanyo-wadamisaki': '山陽',
    'sanin-main': '山陰',
    'sanin-senzaki': '山陰',
    'osaka-loop': '大阪環状',
    'jr-tozai': 'ＪＲ東西',
    'fukuchiyama-line': '福知山線',
    'hanwa-line': '阪和',
    'kansai-west': '関西',
    'nara-line': '奈良線',
    'hokuriku-main': '北陸',
    'kosei-line': '湖西',
    'kusatsu-line': '草津線',
    'kisei-west': '紀勢',
    'wakayama-line': '和歌山線',
    'sakurai-line': '桜井線',
    'kanku-line': '関西空港線',
    'katamachi-line': '片町線',
    'osaka-higashi': 'おおさか東',
    'bantan-line': '播但',
    'maizuru-line': '舞鶴',
    'hakubi-line': '伯備',
    'kishin-line': '姫新',
    'tsuyama-line': '津山線',
    'kibi-line': '吉備',
    'uno-line': '宇野線',
    'seto-ohashi-west': '本四備讃',
    'ako-line': '赤穂',
    'geibi-line': '芸備',
    'fukuen-line': '福塩',
    'kure-line': '呉線',
    'kabe-line': '可部線',
    'gantoku-line': '岩徳線',
    'yamaguchi-line': '山口線',
    'mine-line': '美祢線',
    'ube-line': '宇部線',
    'onoda-line': '小野田線',
    'imbi-line': '因美',
    'sakai-line': '境',
    'kisuki-line': '木次線',
    'kakogawa-line': '加古川線',
    'etsumihoku-line': '越美北',
    'obama-line': '小浜線',
    'nanao-line': '七尾線',
    'johana-line': '城端線',
    'himi-line': '氷見線',
    'sakurajima-line': '桜島線',

    'shikoku-yosan': '予讃',
    'shikoku-yosan-new': '予讃',
    'shikoku-dosan': '土讃',
    'shikoku-kotoku': '高徳',
    'shikoku-tokushima': '徳島線',
    'shikoku-naruto': '鳴門線',
    'shikoku-mugi': '牟岐線',
    'shikoku-yodo': '予土',
    'shikoku-uchiko': '内子線',
    'shikoku-seto-ohashi': '本四備讃',

    'kyushu-kagoshima': '鹿児島線',
    'kyushu-nippo': '日豊',
    'kyushu-sanyo': '山陽',
    'kyushu-nagasaki': '長崎線',
    'kyushu-nagasaki-nagayo': '長崎線',
    'kyushu-sasebo': '佐世保線',
    'kyushu-omura': '大村線',
    'kyushu-kyudai': '久大',
    'kyushu-hohi': '豊肥',
    'kyushu-misumi': '三角線',
    'kyushu-hisatsu': '肥薩',
    'kyushu-kitto': '吉都',
    'kyushu-nichinan': '日南',
    'kyushu-miyazaki-airport': '宮崎空港線',
    'kyushu-ibusuki': '指宿枕崎',
    'kyushu-chikuhi': '筑肥線',
    'kyushu-karatsu': '唐津線',
    'kyushu-chikuho': '筑豊',
    'kyushu-sasaguri': '篠栗線',
    'kyushu-gotoji': '後藤寺線',
    'kyushu-kashii': '香椎線',
    'kyushu-hitahikosan': '日田彦山',
    'hakataminami-line': '博多南線',

    'hokkaido-hakodate': '函館線',
    'hokkaido-hakodate-sawara': '函館線',
    'hokkaido-chitose': '千歳線',
    'hokkaido-chitose-airport': '千歳線',
    'hokkaido-muroran': '室蘭線',
    'hokkaido-muroran-branch': '室蘭線',
    'hokkaido-sekisho': '石勝',
    'hokkaido-nemuro': '根室線',
    'hokkaido-furano': '富良野線',
    'hokkaido-soya': '宗谷',
    'hokkaido-sekihoku': '石北',
    'hokkaido-senmo': '釧網',
    'hokkaido-sassho': '札沼',
    'hokkaido-hidaka': '日高',
    'hokkaido-kaikyo': '海峡'
  };

  // 2. マルス同名駅正式略号辞書 (source: 'mars')
  const MARS_DUPLICATE_STATION_MAP = {
    'st-k4t': '(総)旭', 'st-k4t-1': '(土)旭',
    'st-en7t-1': '(陽)入野', 'st-en7t': '(指)入野',
    'oiwake': '(奥)追分', 'st-oxwp': '(室)追分',
    'okubo': '(中)大久保', 'st-dfulb': '(陽)大久保', 'st-dfulb-1': '(奥)大久保',
    'st-dl1o3': '(北)大河原', 'st-dl1o3-1': '(関)大河原',
    'st-frdn': '(奥)大沢', 'st-frdn-1': '(上)大沢',
    'st-ft2r': '(佐世)大町', 'st-ft2r-1': '(可)大町',
    'st-ggin': '(中)小野', 'st-ggin-1': '(湖)小野',
    'st-i46o': '(関)柏原', 'st-i46o-1': '(福)柏原', 'st-i46o-2': '(東)柏原',
    'st-i8yj-1': '(東)桂川', 'st-i8yj': '(筑)桂川',
    'st-ertu': '(信)加茂', 'st-ertu-1': '(関)加茂',
    'st-gevc': '(山)川内', 'st-gevc-1': '(鹿)川内',
    'st-l2rp': '(田沢)神代', 'st-l2rp-1': '(陽)神代',
    'st-rg1v': '(信)黒井', 'st-rg1v-1': '(福)黒井',
    'st-f8vd-1': '(讃)国分', 'st-f8vd': '(豊)国分',
    'st-g86g': '(成)小林', 'st-g86g-1': '(吉)小林',
    'koriyama': '(北)郡山', 'st-p5f4': '(関)郡山',
    'st-nyde': '(篠)西条', 'st-nyde-1': '(陽)西条',
    'st-dsdw': '(磐)三川', 'st-dsdw-1': '(室)三川',
    'misato': '(武蔵)三郷', 'st-e2ha': '(関)三郷',
    'st-gge2-1': '(東)島田', 'st-gge2': '(陽)島田',
    'st-duc3': '(阪)下松', 'st-duc3-1': '(陽)下松',
    'st-kt92': '(北)白石', 'st-kt92-2': '(函)白石', 'st-kt92-1': '(肥)白石',
    'st-kr0l': '(奥)白沢', 'st-kr0l-1': '(指)白沢',
    'st-hxts': '(北)新田', 'st-hxts-1': '(奈)新田',
    'shin-fuji': '(東)新富士', 'st-fcaq7': '(根)新富士',
    'st-i3ha-1': '(播)新野', 'st-i3ha': '(牟)新野',
    'st-dy8q-1': '(東)住吉', 'st-dy8q': '(三)住吉',
    'st-jq10-1': '(東)瀬田', 'st-jq10': '(豊肥)瀬田',
    'st-n4px': '(常)草野', 'st-n4px-1': '(福)草野',
    'st-qzbs-1': '(和)高田', 'st-qzbs': '(長)高田',
    'st-qyc4': '(仙山)高瀬', 'st-qyc4-1': '(讃)高瀬',
    'st-qwme-1': '(七)高松', 'st-qwme': '(讃)高松',
    'st-lwd': '(烏)滝', 'st-lwd-1': '(加)滝',
    'st-er2o': '(房)千歳', 'st-er2o-1': '(千)千歳',
    'st-dxur': '(能)中田', 'st-dxur-1': '(牟)中田',
    'toda': '(北)戸田', 'st-hcl4': '(陽)戸田',
    'st-g99g': '(両)富田', 'st-g99g-1': '(関)富田',
    'st-g7q2': '(房)富浦', 'st-g7q2-1': '(室)富浦',
    'st-bx9z0': '(烏)仁井田', 'st-bx9z0-1': '(土)仁井田',
    'nisshin': '(川)日進', 'st-i4fh': '(宗)日進',
    'negishi': '(岸)根岸', 'st-i8in': '(只)根岸',
    'st-pb7k': '(北)野崎', 'st-pb7k-1': '(片)野崎',
    'hashimoto': '(横)橋本', 'st-in9d': '(和)橋本',
    'st-gvjf': '(常)広野', 'st-gvjf-1': '(福)広野',
    'fukushima': '(北)福島', 'st-l6pz': '(環)福島',
    'st-gis1-1': '(塩)府中', 'st-gis1': '(徳)府中',
    'st-mnpk': '(北)船岡', 'st-mnpk-1': '(陰)船岡',
    'st-e2dl-1': '(陽)上道', 'st-e2dl': '(境)上道',
    'st-i51o': '(北上)柳原', 'st-i51o-1': '(讃)柳原',
    'st-g8fx': '(東)山崎', 'st-g8fx-1': '(函)山崎',
    'st-ikmr': '(信)横川', 'st-ikmr-1': '(陽)横川',
    'st-espv': '(豊)吉富', 'st-espv-1': '(陰)吉富',
    'st-mucs-1': '(東)荒尾',
    'st-mucs': '(鹿)荒尾'
  };

  // 2-b. マルス券面固有駅名略号辞書（同名駅以外のマルス印字略称）
  const MARS_STATION_DISPLAY_MAP = {
    'shin-hakodate-hokuto': '新函館'
  };

  // 3. 新幹線1区間組み込み（大都市近郊区間解除）候補ペア & 要特急券バイパス判定 (source: 'app')
  const SUBURBAN_BYPASS_SHINKANSEN_PAIRS = [
    { fromId: 'tokyo', toId: 'ueno', name: '東京〜上野' },
    { fromId: 'ueno', toId: 'tokyo', name: '上野〜東京' },
    { fromId: 'shinagawa', toId: 'tokyo', name: '品川〜東京' },
    { fromId: 'tokyo', toId: 'shinagawa', name: '東京〜品川' },
    { fromId: 'ueno', toId: 'omiya', name: '上野〜大宮' },
    { fromId: 'omiya', toId: 'ueno', name: '大宮〜上野' },
    { fromId: 'tokyo', toId: 'omiya', name: '東京〜大宮' },
    { fromId: 'omiya', toId: 'tokyo', name: '大宮〜東京' },
    { fromId: 'shinagawa', toId: 'shin-yokohama', name: '品川〜新横浜' },
    { fromId: 'shin-yokohama', toId: 'shinagawa', name: '新横浜〜品川' },
    { fromId: 'tokyo', toId: 'shin-yokohama', name: '東京〜新横浜' },
    { fromId: 'shin-yokohama', toId: 'tokyo', name: '新横浜〜東京' },
    { fromId: 'shin-osaka', toId: 'shin-kobe', name: '新大阪〜新神戸' },
    { fromId: 'shin-kobe', toId: 'shin-osaka', name: '新神戸〜新大阪' },
    { fromId: 'kokura', toId: 'hakata', name: '小倉〜博多' },
    { fromId: 'hakata', toId: 'kokura', name: '博多〜小倉' },
    { fromId: 'sendai', toId: 'st-fg858s', name: '仙台〜白石蔵王' },
    { fromId: 'st-fg858s', toId: 'sendai', name: '白石蔵王〜仙台' },
    { fromId: 'niigata', toId: 'st-h22od', name: '新潟〜燕三条' },
    { fromId: 'st-h22od', toId: 'niigata', name: '燕三条〜新潟' }
  ];

  const SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS = new Set([
    'hakata::kokura',
    'shin-kobe::shin-osaka',
    'sendai::st-fg858s',
    'niigata::st-h22od'
  ]);

  // 4. マルス経由印字 短縮略称・省略対象・経由線分類・特殊経由線・新幹線接続境界マスタ
  const MARS_LINE_SHORT_NAMES = {
    // 在来線
    '東海道': '東海',
    '御殿場線': '御殿',
    '篠ノ井線': '篠井線',
    '陸羽東': '陸東',
    '陸羽西': '陸西',
    '磐越東': '磐東',
    '磐越西': '磐西',
    '越美北': '越北',
    'おおさか東': 'おおさ東',
    '大阪環状': '大阪環',
    '和歌山線': '和歌',
    '関西空港線': '関西空港',
    '福知山線': '福知',
    '加古川線': '加古',
    '宮崎空港線': '宮崎空港',
    // 特殊経由線
    '三河島': '三河',
    '酒々井': '酒井',
    '周防花岡': '花岡',
    // 新幹線乗換駅・同名駅（6経路以上略称）
    '筑後船小屋': '筑後船小',
    '鹿児島中央': '鹿児島中',
    'くりこま高原': 'くりこま',
    '一ノ関': '一関',
    'いわて沼宮内': '沼宮内',
    '奥津軽いまべつ': '奥津軽',
    '新函館北斗': '新函館',
    '本庄早稲田': '本早稲田',
    '黒部宇奈月温泉': '黒部宇奈',
    '越前たけふ': '越前たけ',
    'さくらんぼ東根': 'さくら',
    'かみのやま温泉': 'かみ温泉',
    '(鹿)川内': '川内',
    '(北)郡山': '郡山',
    '(北)福島': '福島',
    '武蔵小杉': '武小杉',
    '鹿島サッカースタジアム': 'サッカー'
  };

  const MARS_OMIT_PRINT_LINE_IDS = new Set([
    'sakurajima-line',
    'tokai-minoakasaka',
    'sanyo-wadamisaki',
    'sanin-senzaki',
    'hokkaido-chitose-airport',
    'hokkaido-muroran-branch',
    'kyushu-nagasaki-nagayo'
  ]);

  const MARS_SEG_SETS = {
    nambu2: new Set(['八丁畷', '川崎新町', '小田栄', '浜川崎']),
    tsurumiBranch: new Set(['新芝浦', '海芝浦', '大川']),
    keiyoBranch: new Set(['西船橋']),
    suigunOta: new Set(['南酒出', '額田', '河合', '谷河原', '常陸太田']),
    hanwaHagoromo: new Set(['東羽衣']),
    onodaMotoyama: new Set(['浜河内', '長門本山']),
    naritaAirport: new Set(['空港第2ビル', '成田空港']),
    narita2: new Set(['我孫子', '東我孫子', '湖北', '新木', '布佐', '木下', '小林', '安食', '下総松崎']),
    kashii2: new Set(['西戸崎', '海ノ中道', '雁ノ巣', '奈多', '和白']),
    osakaLoop2: new Set(['福島', '野田', '西九条', '弁天町', '大正', '芦原橋', '今宮', '新今宮']),
    hinkaku: new Set(['西大井', '武蔵小杉', '新川崎', '羽沢横浜国大']),
    saikyo: new Set(['北赤羽', '浮間舟渡', '戸田公園', '戸田', '北戸田', '武蔵浦和', '中浦和', '南与野', '与野本町', '北与野']),
    tohokuOku: new Set(['尾久']),
    tohoku2: new Set(['上中里', '王子', '東十条']),
    tohokuNishiNippori: new Set(['西日暮里']),
    tohokuRifu: new Set(['新利府', '利府']),
    yoyogi: new Set(['代々木']),
    yamanote2: new Set(['新大久保', '高田馬場', '目白', '池袋', '大塚', '巣鴨', '駒込', '田端']),
    sobu2: new Set(['御茶ノ水', '秋葉原', '浅草橋', '両国']),
    yosanSea: new Set(['高野川', '伊予上灘', '下灘', '串', '喜多灘', '伊予長浜', '伊予出石', '伊予白滝', '八多喜', '春賀', '五郎']),
    joetsuGala: new Set(['ガーラ湯沢'])
  };

  function classifyMarsSegment(seg, stations) {
    const fn = stations?.[seg.from]?.name || seg.from;
    const tn = stations?.[seg.to]?.name || seg.to;
    const hasAny = (set) => set.has(fn) || set.has(tn);

    let subLineKey = seg.lineId;
    let marsName = seg.marsName || MARS_LINE_NAMES[seg.lineId] || seg.lineName || '';
    let omitPrint = MARS_OMIT_PRINT_LINE_IDS.has(seg.lineId);
    let allowDuplicateAdjacentName = false;
    let isYamanote2 = false;
    let isTohoku2 = false;
    let isSobu2 = false;

    if (seg.lineId === 'nambu' && hasAny(MARS_SEG_SETS.nambu2)) {
      subLineKey = 'nambu-2';
      omitPrint = true;
    } else if (seg.lineId === 'tsurumi-line' && hasAny(MARS_SEG_SETS.tsurumiBranch)) {
      subLineKey = 'tsurumi-branch';
      omitPrint = true;
    } else if (seg.lineId === 'keiyo' && hasAny(MARS_SEG_SETS.keiyoBranch)) {
      subLineKey = 'keiyo-branch';
      omitPrint = true;
    } else if (seg.lineId === 'suigun-line' && hasAny(MARS_SEG_SETS.suigunOta)) {
      subLineKey = 'suigun-ota';
      omitPrint = true;
    } else if (seg.lineId === 'hanwa-line' && hasAny(MARS_SEG_SETS.hanwaHagoromo)) {
      subLineKey = 'hanwa-hagoromo';
      omitPrint = true;
    } else if (seg.lineId === 'onoda-line' && hasAny(MARS_SEG_SETS.onodaMotoyama)) {
      subLineKey = 'onoda-motoyama';
      omitPrint = true;
    } else if (seg.lineId === 'narita-line' && hasAny(MARS_SEG_SETS.naritaAirport)) {
      subLineKey = 'narita-airport';
      omitPrint = true;
    } else if (seg.lineId === 'narita-line' && hasAny(MARS_SEG_SETS.narita2)) {
      subLineKey = 'narita-2';
      marsName = '成田線';
      omitPrint = false;
      allowDuplicateAdjacentName = true;
    } else if (seg.lineId === 'hokkaido-hakodate-sawara') {
      subLineKey = 'hakodate-2';
      marsName = '函館線';
      omitPrint = false;
      allowDuplicateAdjacentName = true;
    } else if (seg.lineId === 'kyushu-kashii' && hasAny(MARS_SEG_SETS.kashii2)) {
      subLineKey = 'kashii-2';
      marsName = '香椎線';
      omitPrint = false;
      allowDuplicateAdjacentName = true;
    } else if (seg.lineId === 'osaka-loop' && hasAny(MARS_SEG_SETS.osakaLoop2)) {
      subLineKey = 'osaka-loop-2';
      marsName = '大阪環状';
      omitPrint = false;
    } else if (seg.lineId === 'tokaido' && hasAny(MARS_SEG_SETS.hinkaku)) {
      subLineKey = 'hinkaku';
      marsName = '新川崎';
      omitPrint = false;
    } else if (seg.lineId === 'tohoku-main' && hasAny(MARS_SEG_SETS.saikyo)) {
      subLineKey = 'saikyo';
      marsName = '埼京';
      omitPrint = false;
    } else if (seg.lineId === 'tohoku-main' && hasAny(MARS_SEG_SETS.tohokuOku)) {
      subLineKey = 'tohoku-oku';
      marsName = '東北';
      omitPrint = false;
    } else if (seg.lineId === 'tohoku-main' && hasAny(MARS_SEG_SETS.tohoku2)) {
      subLineKey = 'tohoku-2';
      marsName = '東北';
      omitPrint = false;
      isTohoku2 = true;
    } else if (
      seg.lineId === 'tohoku-main' &&
      (hasAny(MARS_SEG_SETS.tohokuNishiNippori) || ((fn === '田端' && tn === '日暮里') || (fn === '日暮里' && tn === '田端')))
    ) {
      subLineKey = 'yamanote-2';
      marsName = '山手';
      omitPrint = false;
      isYamanote2 = true;
    } else if (seg.lineId === 'tohoku-main' && hasAny(MARS_SEG_SETS.tohokuRifu)) {
      subLineKey = 'tohoku-rifu';
      omitPrint = true;
    } else if (
      seg.lineId === 'yamanote' &&
      (((fn === '新宿' || tn === '新宿') && !hasAny(MARS_SEG_SETS.yoyogi)) || hasAny(MARS_SEG_SETS.yamanote2))
    ) {
      subLineKey = 'yamanote-2';
      marsName = '山手';
      omitPrint = false;
      isYamanote2 = true;
    } else if (seg.lineId === 'sobu-main' && hasAny(MARS_SEG_SETS.sobu2)) {
      subLineKey = 'sobu-2';
      marsName = '総武';
      omitPrint = false;
      isSobu2 = true;
    } else if (seg.lineId === 'shikoku-yosan' && hasAny(MARS_SEG_SETS.yosanSea)) {
      subLineKey = 'yosan-sea';
      marsName = '予讃';
      omitPrint = false;
    } else if (seg.lineId === 'joetsu-line' && hasAny(MARS_SEG_SETS.joetsuGala)) {
      subLineKey = 'joetsu-gala';
      omitPrint = true;
    }

    return {
      subLineKey,
      marsName,
      omitPrint,
      allowDuplicateAdjacentName,
      isYamanote2,
      isTohoku2,
      isSobu2
    };
  }

  const MARS_SPECIAL_VIA_LINES = [
    {
      id: 'tokai-gotemba',
      lineId: 'tokai-gotemba',
      parentLineIds: ['tokaido', 'tokai-tokaido'],
      endA: { name: '国府津', printName: '下曽我' },
      endB: { name: '沼津', printName: '大岡' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'ako-line',
      lineId: 'ako-line',
      parentLineIds: ['sanyo-main'],
      endA: { name: '相生', printName: '西相生' },
      endB: { name: '東岡山', printName: '大多羅' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'echigo-line',
      lineId: 'echigo-line',
      parentLineIds: ['shinetsu-line'],
      endA: { name: '柏崎', printName: '柏崎' },
      endB: { name: '新潟', printName: '上所' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'kure-line',
      lineId: 'kure-line',
      parentLineIds: ['sanyo-main'],
      endA: { name: '三原', printName: '須波' },
      endB: { name: '海田市', printName: '矢野' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'gantoku-line',
      lineId: 'gantoku-line',
      parentLineIds: ['sanyo-main'],
      endA: { name: '岩国', printName: '西岩国' },
      endB: { name: '櫛ヶ浜', printName: '周防花岡' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'ube-line',
      lineId: 'ube-line',
      parentLineIds: ['sanyo-main'],
      endA: { name: '新山口', printName: '上嘉川' },
      endB: { name: '宇部', printName: '岩鼻' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'kyushu-nagasaki-nagayo',
      lineId: 'kyushu-nagasaki-nagayo',
      parentLineIds: ['kyushu-nagasaki'],
      endA: { name: '喜々津', printName: '東園' },
      endB: { name: '浦上', printName: '西浦上' },
      omitPrintOnNormalPass: true
    },
    {
      id: 'hokkaido-hakodate-sawara',
      lineId: 'hokkaido-hakodate-sawara',
      parentLineIds: ['hokkaido-hakodate'],
      endA: { name: '大沼', printName: '鹿部' },
      endB: { name: '森', printName: '東森' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'narita-line',
      lineId: 'narita-line',
      subLineKey: 'narita-line',
      parentLineIds: ['sobu-main'],
      endA: { name: '佐倉', printName: '酒々井' },
      endB: { name: '松岸', printName: '椎柴' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'joban',
      lineId: 'joban',
      parentLineIds: ['tohoku-main'],
      endA: { name: '日暮里', printName: '三河島' },
      endB: { name: '岩沼', printName: '逢隈' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'negishi-line',
      lineId: 'negishi-line',
      parentLineIds: ['tokaido'],
      endA: { name: '横浜', printName: '桜木町' },
      endB: { name: '大船', printName: '本郷台' },
      omitPrintOnNormalPass: false
    },
    {
      id: 'shikoku-yosan',
      lineId: 'shikoku-yosan',
      subLineKey: 'yosan-sea',
      parentLineIds: ['shikoku-yosan'],
      endA: { name: '向井原', printName: '高野川' },
      endB: { name: '伊予大洲', printName: '五郎' },
      omitPrintOnNormalPass: false
    }
  ];

  const MARS_SHINKANSEN_CONV_JUNCTIONS = {
    'shinkansen-tokaido': [],
    'shinkansen-sanyo': [
      { name: '神戸', after: '新神戸', before: '西明石' },
      { name: '門司', after: '新下関', before: '小倉' }
    ],
    'shinkansen-tohoku': [],
    'shinkansen-joetsu': [
      { name: '大宮' },
      { name: '高崎' },
      { name: '越後川口' },
      { name: '宮内' }
    ],
    'shinkansen-hokuriku': [
      { name: '大宮' },
      { name: '高崎' }
    ],
    'shinkansen-kyushu': []
  };

  function calcMarsViaBytes(namesList) {
    if (!Array.isArray(namesList) || namesList.length === 0) return 0;
    let bytes = namesList.length - 1;
    for (let i = 0; i < namesList.length; i++) {
      bytes += String(namesList[i]).length * 2;
    }
    return bytes;
  }

  function applyMarsShortNames(namesList, useShort) {
    const result = Array.isArray(namesList) ? namesList.slice() : [];
    if (!useShort) return result;
    for (let i = 0; i < result.length; i++) {
      if (Object.prototype.hasOwnProperty.call(MARS_LINE_SHORT_NAMES, result[i])) {
        result[i] = MARS_LINE_SHORT_NAMES[result[i]];
      }
    }
    return result;
  }

  function splitMarsViaByBytes(namesList, byteLimit) {
    const list = Array.isArray(namesList) ? namesList.slice() : [];
    const totalViaBytes = calcMarsViaBytes(list);
    if (byteLimit === null || byteLimit === undefined || byteLimit === Infinity) {
      return {
        printedTokens: list,
        overflowTokens: [],
        printedViaBytes: totalViaBytes,
        totalViaBytes,
        viaBytes: totalViaBytes,
        isOverflow: false
      };
    }

    const printedTokens = [];
    const overflowTokens = [];
    let overflowing = false;

    for (let i = 0; i < list.length; i++) {
      const tok = list[i];
      if (overflowing) {
        overflowTokens.push(tok);
        continue;
      }
      const candidate = [...printedTokens, tok];
      if (calcMarsViaBytes(candidate) <= byteLimit || printedTokens.length === 0) {
        printedTokens.push(tok);
        if (calcMarsViaBytes(printedTokens) > byteLimit) {
          overflowing = true;
        }
      } else {
        overflowing = true;
        overflowTokens.push(tok);
      }
    }

    return {
      printedTokens,
      overflowTokens,
      printedViaBytes: calcMarsViaBytes(printedTokens),
      totalViaBytes,
      isOverflow: overflowTokens.length > 0
    };
  }

  // =======================================================
  // 12桁幹在識別記号 (東京〜熱海、米原〜新大阪、新下関〜博多)
  // =======================================================
  function segmentOverlapsRange(line, fromId, toId, targetStartId, targetEndId) {
    if (!line || !line.stations) return false;
    const stations = line.stations;
    const fIdx = stations.indexOf(fromId);
    const tIdx = stations.indexOf(toId);
    if (fIdx === -1 || tIdx === -1 || fIdx === tIdx) return false;
    const sIdx = stations.indexOf(targetStartId);
    const eIdx = stations.indexOf(targetEndId);
    if (sIdx === -1 || eIdx === -1) return false;

    const segMin = Math.min(fIdx, tIdx);
    const segMax = Math.max(fIdx, tIdx);
    const targetMin = Math.min(sIdx, eIdx);
    const targetMax = Math.max(sIdx, eIdx);

    return Math.max(segMin, targetMin) < Math.min(segMax, targetMax);
  }

  function buildKanZaiMark(result, linesData) {
    if (!result || !result.fullSegments || result.fullSegments.length === 0) {
      return '';
    }

    const lines = Array.isArray(linesData) && linesData.length > 0
      ? linesData
      : (typeof window !== 'undefined' && Array.isArray(window.JR_LINES) ? window.JR_LINES : []);

    const tokaidoShLine = lines.find(l => l.id === 'shinkansen-tokaido');
    const sanyoSLine = lines.find(l => l.id === 'shinkansen-sanyo');
    const tokaidoWestLine = lines.find(l => l.id === 'tokaido-west');
    const kagoshimaLine = lines.find(l => l.id === 'kyushu-kagoshima');

    let b1Sh = false, b1Z = false;
    let b2Sh = false, b2Z = false;
    let b3Sh = false, b3Z = false;

    const shTokaidoTokyoAtami = new Set(['tokyo', 'shinagawa', 'shin-yokohama', 'odawara', 'atami']);
    const shTokaidoMaibaraOsaka = new Set(['maibara', 'kyoto', 'shin-osaka']);
    const shSanyoShimonosekiHakata = new Set(['shin-shimonoseki', 'kokura', 'hakata']);

    result.fullSegments.forEach(seg => {
      // 1. 東京〜熱海
      if (seg.lineId === 'shinkansen-tokaido') {
        if (segmentOverlapsRange(tokaidoShLine, seg.from, seg.to, 'tokyo', 'atami') ||
            (shTokaidoTokyoAtami.has(seg.from) && shTokaidoTokyoAtami.has(seg.to))) {
          b1Sh = true;
        }
      } else if (seg.lineId === 'tokaido') {
        b1Z = true;
      }

      // 2. 米原〜新大阪
      if (seg.lineId === 'shinkansen-tokaido') {
        if (segmentOverlapsRange(tokaidoShLine, seg.from, seg.to, 'maibara', 'shin-osaka') ||
            (shTokaidoMaibaraOsaka.has(seg.from) && shTokaidoMaibaraOsaka.has(seg.to))) {
          b2Sh = true;
        }
      } else if (seg.lineId === 'tokaido-west') {
        let osakaId = 'st-fzkz';
        if (tokaidoWestLine && tokaidoWestLine.stations.indexOf(osakaId) === -1) osakaId = 'osaka';
        if (segmentOverlapsRange(tokaidoWestLine, seg.from, seg.to, 'maibara', osakaId)) {
          b2Z = true;
        }
      }

      // 3. 新下関〜博多
      if (seg.lineId === 'shinkansen-sanyo') {
        if (segmentOverlapsRange(sanyoSLine, seg.from, seg.to, 'shin-shimonoseki', 'hakata') ||
            (shSanyoShimonosekiHakata.has(seg.from) && shSanyoShimonosekiHakata.has(seg.to))) {
          b3Sh = true;
        }
      } else if (seg.lineId === 'kyushu-sanyo') {
        b3Z = true;
      } else if (seg.lineId === 'kyushu-kagoshima') {
        let mojiId = 'st-pw1k';
        if (kagoshimaLine && kagoshimaLine.stations.indexOf(mojiId) === -1) mojiId = 'moji';
        if (segmentOverlapsRange(kagoshimaLine, seg.from, seg.to, mojiId, 'hakata')) {
          b3Z = true;
        }
      }
    });

    if (!b1Sh && !b1Z && !b2Sh && !b2Z && !b3Sh && !b3Z) {
      return '';
    }

    const part1 = b1Sh ? '■■■■' : (b1Z ? '□□□□' : '・・・・');
    const part2 = b2Sh ? '■■■■' : (b2Z ? '□□□□' : '・・・・');
    const part3 = b3Sh ? '■■■■' : (b3Z ? '□□□□' : '・・・・');

    return part1 + part2 + part3;
  }

  const RulesMarsUi = {
    MARS_LINE_NAMES,
    MARS_DUPLICATE_STATION_MAP,
    MARS_STATION_DISPLAY_MAP,
    SUBURBAN_BYPASS_SHINKANSEN_PAIRS,
    SEPARATE_SHINKANSEN_BYPASS_PAIR_KEYS,
    MARS_LINE_SHORT_NAMES,
    MARS_OMIT_PRINT_LINE_IDS,
    classifyMarsSegment,
    MARS_SPECIAL_VIA_LINES,
    MARS_SHINKANSEN_CONV_JUNCTIONS,
    calcMarsViaBytes,
    applyMarsShortNames,
    splitMarsViaByBytes,
    segmentOverlapsRange,
    buildKanZaiMark
  };

  if (typeof window !== 'undefined') window.JR_RULES_MARS_UI = RulesMarsUi;
  if (typeof module !== 'undefined' && module.exports) module.exports = RulesMarsUi;
})();
