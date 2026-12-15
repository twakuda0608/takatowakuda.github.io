/**
 * JR Rules Master: 距離補正・特定区間・中心駅特例
 * 根拠: JR旅客営業規則 第69条・第70条・第86条・第87条（2026年3月14日改定基準）
 */
(function() {
  // 1. 旅規第69条 (特定区間通過の最短営業キロ計算) 公式全9区間定義
  const ARTICLE_69_CORRIDORS = [
    {
      id: 'art69::onuma-mori',
      article: '旅規第69条第1項第1号',
      source: 'ryokaku',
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
      article: '旅規第69条第1項第2号',
      source: 'ryokaku',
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
      article: '旅規第69条第1項第3号',
      source: 'ryokaku',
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
      article: '旅規第69条第1項第4号',
      source: 'ryokaku',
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
      article: '旅規第69条第1項第5号',
      source: 'ryokaku',
      name: '東京〜蘇我（京葉線迂回・総武本線・外房線経由計算）',
      company: 'east',
      endStationNames: ['東京', '蘇我'],
      endAspectNeighbors: {
        '東京': new Set(['品川', '有楽町', '神田', '上野']),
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
      article: '旅規第69条第1項第6号',
      source: 'ryokaku',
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
      article: '旅規第69条第1項第7号',
      source: 'ryokaku',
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
      article: '旅規第69条第1項第8号',
      source: 'ryokaku',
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
      article: '旅規第69条第1項第9号',
      source: 'ryokaku',
      name: '岩国〜櫛ケ浜（山陽本線柳井迂回）',
      company: 'west',
      endStationNames: ['岩国', '櫛ヶ浜'],
      endAspectNeighbors: {
        '岩国': new Set(['和木']),
        '櫛ヶ浜': new Set(['徳山'])
      },
      detourLineIds: new Set(['sanyo-main']),
      detourStationNames: new Set(['柳井']),
      shortcutLineId: 'gantoku-line',
      shortcutKm: 43.7,
      detourKm: 65.4
    }
  ];

  // 2. 旅規第70条特定区間 (東京付近太線区間 49駅)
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

  const KEIYO_HATCHOBORI_TO_CHIBAMINATO = new Set([
    '八丁堀', '越中島', '潮見', '新木場', '葛西臨海公園', '舞浜',
    '新浦安', '市川塩浜', '二俣新町', '南船橋', '新習志野',
    '幕張豊砂', '海浜幕張', '検見川浜', '稲毛海岸', '千葉みなと'
  ]);
  const ART70_4_EXITS = new Set(['大久保', '北赤羽', '川口', '三河島', '亀戸']);
  const ART70_2_EXITS = new Set(['大久保', '三河島', '川口', '北赤羽']);
  const ART70_3_SHINAGAWA_NEIGHBORS = new Set(['新横浜', '大井町', '西大井']);
  const ART70_3_TOKYO_BLOCK_ENDPOINTS = new Set(['新宿', '赤羽', '日暮里', '錦糸町']);

  // 3. 特定都区市内 (旅規第86条) & 東京山手線内 (旅規第87条) 全12ゾーン
  const SPECIFIC_CITY_ZONES = {
    yamanote: {
      id: 'yamanote',
      article: '旅規第87条',
      source: 'ryokaku',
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
    tokyo: {
      id: 'tokyo',
      article: '旅規第86条第1項第1号',
      source: 'ryokaku',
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
    yokohama: {
      id: 'yokohama',
      article: '旅規第86条第1項第2号',
      source: 'ryokaku',
      displayName: '横浜市内',
      centerName: '横浜',
      centerId: 'yokohama',
      minKm: 201,
      stationNames: new Set([
        '川崎', '鶴見', '新子安', '東神奈川', '横浜', '保土ケ谷', '保土ヶ谷', '東戸塚', '戸塚', '羽沢横浜国大',
        '桜木町', '関内', '石川町', '山手', '根岸', '磯子', '新杉田', '洋光台', '港南台', '本郷台',
        '大口', '菊名', '新横浜', '小机', '鴨居', '中山', '十日市場', '長津田',
        '矢向', '尻手', '八丁畷', '川崎新町', '小田栄', '浜川崎',
        '国道', '鶴見小野', '弁天橋', '浅野', '安善', '武蔵白石', '昭和', '扇町', '新芝浦', '海芝浦', '大川'
      ])
    },
    nagoya: {
      id: 'nagoya',
      article: '旅規第86条第1項第3号',
      source: 'ryokaku',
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
    kyoto: {
      id: 'kyoto',
      article: '旅規第86条第1項第4号',
      source: 'ryokaku',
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
    osaka: {
      id: 'osaka',
      article: '旅規第86条第1項第5号',
      source: 'ryokaku',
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
        '美章園', '南田辺', '鶴ヶ丘', '鶴ケ丘', '長居', '我孫子町', '杉本町'
      ])
    },
    kobe: {
      id: 'kobe',
      article: '旅規第86条第1項第6号',
      source: 'ryokaku',
      displayName: '神戸市内',
      centerName: '神戸',
      centerId: 'st-l6l6',
      minKm: 201,
      stationNames: new Set([
        '神戸', '元町', '三ノ宮', '灘', '摩耶', '六甲道', '住吉', '摂津本山', '甲南山手',
        '兵庫', '和田岬', '新長田', '鷹取', '須磨海浜公園', '須磨', '塩屋', '垂水', '舞子',
        '新神戸'
      ])
    },
    hiroshima: {
      id: 'hiroshima',
      article: '旅規第86条第1項第7号',
      source: 'ryokaku',
      displayName: '広島市内',
      centerName: '広島',
      centerId: 'hiroshima',
      minKm: 201,
      stationNames: new Set([
        '広島', '天神川', '向洋', '海田市', '安芸中野', '中野東', '瀬野', '矢野',
        '横川', '西広島', '新井口', '五日市',
        '新白島', '三滝', '安芸長束', '下祗園', '下祇園', '古市橋', '大町', '緑井', '七軒茶屋', '梅林', '上八木', '中島', '可部', '河戸帆待川', 'あき亀山',
        '矢賀', '戸坂', '安芸矢口', '玖村', '下深川', '中深川', '上深川', '狩留家', '白木山', '中三田', '上三田', '志和口', '井原市'
      ])
    },
    kitakyushu: {
      id: 'kitakyushu',
      article: '旅規第86条第1項第8号',
      source: 'ryokaku',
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
    fukuoka: {
      id: 'fukuoka',
      article: '旅規第86条第1項第9号',
      source: 'ryokaku',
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
    sendai: {
      id: 'sendai',
      article: '旅規第86条第1項第10号',
      source: 'ryokaku',
      displayName: '仙台市内',
      centerName: '仙台',
      centerId: 'sendai',
      minKm: 201,
      stationNames: new Set([
        '仙台', '東仙台', '岩切', '南仙台', '太子堂', '長町',
        '東照宮', '北仙台', '北山', '東北福祉大前', '国見', '葛岡', '陸前落合', '愛子', '陸前白沢', '熊ヶ根', '熊ケ根', '作並', '奥新川',
        'あおば通', '榴ヶ岡', '榴ケ岡', '宮城野原', '陸前原ノ町', '苦竹', '小鶴新田', '福田町', '陸前高砂', '中野栄'
      ])
    },
    sapporo: {
      id: 'sapporo',
      article: '旅規第86条第1項第11号',
      source: 'ryokaku',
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

  // 境界駅と中心駅の公式営業キロ辞書（特定都区市内・山手線内中心駅計算用）
  const BORDER_TO_CENTER_KILOS = {
    'yamanote::tokyo': 0,
    'yamanote::shinagawa': 6.8,
    'yamanote::shinjuku': 10.3,
    'yamanote::ikebukuro': 12.3,
    'yamanote::tabata': 7.1,
    'yamanote::ueno': 3.6,
    'yamanote::akihabara': 2.0,
    'yamanote::nippori': 5.8,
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
    'yokohama::hongodai': 18.5,
    'yokohama::kawasaki': 10.6,
    'yokohama::tsurumi': 7.1,
    'yokohama::totsuka': 12.1,
    'yokohama::st-aqqxtt': 31.5,
    'yokohama::nagatsuta': 19.7,
    'yokohama::shin-yokohama': 7.9,
    'yokohama::yako': 13.2,
    'nagoya::nagoya': 0,
    'nagoya::st-cngo8': 14.2,
    'nagoya::st-fc9sp': 12.3,
    'nagoya::st-i0mj': 7.5,
    'kyoto::kyoto': 0,
    'kyoto::st-ge4g': 5.5,
    'kyoto::st-i8yj-1': 5.3,
    'kyoto::st-i8pa': 7.2,
    'kyoto::st-c86wp': 14.3,
    'osaka::shin-osaka': 3.8,
    'osaka::st-fomku': 4.5,
    'osaka::st-flea': 3.4,
    'osaka::st-ekba': 9.9,
    'osaka::st-ho58': 7.4,
    'osaka::st-fay72': 15.3,
    'osaka::st-fmt93': 17.6,
    'osaka::st-er5a': 16.1,
    'kobe::shin-kobe': 0,
    'kobe::st-f4sq3j': 12.5,
    'kobe::st-edhy': 1.8,
    'kobe::st-mmsy': 15.1,
    'hiroshima::hiroshima': 0,
    'hiroshima::st-jvoi': 15.2,
    'hiroshima::st-c06s1': 12.1,
    'hiroshima::st-l6wc': 9.0,
    'hiroshima::st-bx3mg': 37.1,
    'kitakyushu::kokura': 0,
    'kitakyushu::st-pw1k': 5.5,
    'kitakyushu::st-h9ye': 19.1,
    'kitakyushu::st-i905': 15.0,
    'kitakyushu::st-f64y': 18.4,
    'fukuoka::hakata': 0,
    'fukuoka::st-fq4ypo': 13.1,
    'fukuoka::st-es1d': 1.8,
    'fukuoka::st-csmtl': 6.7,
    'fukuoka::st-f906': 10.3,
    'sendai::sendai': 0,
    'sendai::st-c5l9f': 9.8,
    'sendai::st-dl6qa': 33.8,
    'sendai::st-clbke': 7.7,
    'sendai::st-g7lq': 8.1,
    'sapporo::st-do0llb': 12.2,
    'sapporo::st-7c4hv': 15.3,
    'sapporo::st-c4te0': 13.8,
    'sapporo::st-73jq4m': 16.7
  };

  const RulesDistanceSpecials = {
    ARTICLE_69_CORRIDORS,
    RULE_70_STATION_NAMES,
    KEIYO_HATCHOBORI_TO_CHIBAMINATO,
    ART70_4_EXITS,
    ART70_2_EXITS,
    ART70_3_SHINAGAWA_NEIGHBORS,
    ART70_3_TOKYO_BLOCK_ENDPOINTS,
    SPECIFIC_CITY_ZONES,
    ZONE_MARK_MAP,
    ZONE_COMPANY_MAP,
    BORDER_TO_CENTER_KILOS
  };

  if (typeof window !== 'undefined') window.JR_RULES_DISTANCE_SPECIALS = RulesDistanceSpecials;
  if (typeof module !== 'undefined' && module.exports) module.exports = RulesDistanceSpecials;
})();
