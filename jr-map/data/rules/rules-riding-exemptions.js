/**
 * JR Rules Master: 選択乗車・う回乗車・大都市近郊区間・区間外乗車特例
 * 根拠: JR旅客営業規則 第156条第2号（別表第2号）・第157条第1項・第158条・第160条の2〜6（2026年3月14日改定基準）
 */
(function() {
  // 1. 大都市近郊区間定義 (旅規別表第2号・第156条第2号)
  const SUBURBAN_DEFINITION = {
    tokyo: {
      name: '東京近郊区間',
      article: '旅規第156条第2号イ・別表第2号',
      source: 'ryokaku',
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
      article: '旅規第156条第2号ホ・別表第2号',
      source: 'ryokaku',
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
      article: '旅規第156条第2号ニ・別表第2号',
      source: 'ryokaku',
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
      article: '旅規第156条第2号ロ・別表第2号',
      source: 'ryokaku',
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
      article: '旅規第156条第2号ハ・別表第2号',
      source: 'ryokaku',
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

  // 大阪近郊区間に例外的に含まれる新幹線区間 (旅規第156条第2号ロ: 東海道新幹線 米原〜新大阪、山陽新幹線 西明石〜相生)
  const OSAKA_INCLUDED_TOKAIDO_SHINKANSEN = new Set(['米原', '京都', '新大阪']);
  const OSAKA_INCLUDED_SANYO_SHINKANSEN = new Set(['西明石', '姫路', '相生']);

  // 2. 選択乗車・う回乗車 (旅規第157条・第158条)
  const ARTICLE_158_DETOUR_CORRIDORS = [
    { endpoints: ['日暮里', '赤羽'], label: '日暮里〜赤羽（田端・尾久経由）', lines: new Set(['tohoku-main']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['赤羽', '大宮'], label: '赤羽〜大宮（浦和・武蔵浦和経由）', lines: new Set(['tohoku-main']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['品川', '鶴見'], label: '品川〜鶴見（川崎・武蔵小杉経由）', lines: new Set(['tokaido', 'yokosuka-line']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['東京', '蘇我'], label: '東京〜蘇我（総武・京葉線）', lines: new Set(['sobu-main', 'sotobo-line', 'keiyo']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['山科', '近江塩津'], label: '山科〜近江塩津（米原・湖西線）', lines: new Set(['tokaido-west', 'hokuriku-main', 'kosei-line']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['大阪', '天王寺'], label: '大阪〜天王寺（環状線内・外回り）', lines: new Set(['osaka-loop']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['三原', '海田市'], label: '三原〜海田市（山陽・呉線）', lines: new Set(['sanyo-main', 'kure-line']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['岩国', '櫛ヶ浜'], label: '岩国〜櫛ヶ浜（山陽・岩徳線）', lines: new Set(['sanyo-main', 'gantoku-line']), article: '旅規第158条', source: 'ryokaku' },
    { endpoints: ['大沼', '森'], label: '大沼〜森（大沼公園・渡島砂原経由）', lines: new Set(['hokkaido-hakodate', 'hokkaido-hakodate-sawara']), article: '旅規第158条', source: 'ryokaku' }
  ];

  const CONVENTIONAL_OPTIONAL_RIDING_CORRIDORS = [
    { endpoints: ['辰野', '塩尻'], label: '辰野〜塩尻（みどり湖・辰野経由）', lines: new Set(['chuo-main', 'chuo-tatsuno']), article: '旅規第157条第1項第19号', source: 'ryokaku' },
    { endpoints: ['相生', '東岡山'], label: '相生〜東岡山（山陽・赤穂線）', lines: new Set(['sanyo-main', 'ako-line']), article: '旅規第157条第1項第30号', source: 'ryokaku' },
    { endpoints: ['向井原', '伊予大洲'], label: '向井原〜伊予大洲（海回り・内子経由）', lines: new Set(['shikoku-yosan', 'shikoku-uchiko', 'shikoku-yosan-new']), article: '旅規第157条第1項第31号', source: 'ryokaku' },
    { endpoints: ['居能', '小野田'], label: '居能〜小野田（宇部・小野田線）', lines: new Set(['onoda-line', 'sanyo-main', 'ube-line']), article: '旅規第157条第1項第41号', source: 'ryokaku' },
    { endpoints: ['新山口', '宇部'], label: '新山口〜宇部（山陽・宇部線）', lines: new Set(['sanyo-main', 'ube-line']), article: '旅規第157条第1項第42号', source: 'ryokaku' },
    { endpoints: ['喜々津', '浦上'], label: '喜々津〜浦上・長崎（現川・長与経由）', lines: new Set(['kyushu-nagasaki', 'kyushu-nagasaki-nagayo']), article: '旅規第157条第1項第52号', source: 'ryokaku' }
  ];

  // 3. 分岐駅を通過する列車に乗車する場合の特例 (旅規第160条の4 全45区間)
  const BRANCH_PASS_EXEMPTIONS = [
    { id: 'branch-pass::st-fv1g9--st-plgo', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-fv1g9', branchStationName: '東釧路', turnaroundStationId: 'st-plgo', turnaroundStationName: '釧路', intermediateStationIds: [], lineIds: ['hokkaido-nemuro'], oneWayKm: 2.9, company: 'hokkaido', isLocal: false },
    { id: 'branch-pass::st-fe1q8--st-huog', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-fe1q8', branchStationName: '新旭川', turnaroundStationId: 'st-huog', turnaroundStationName: '旭川', intermediateStationIds: ['st-d8zat2'], lineIds: ['hokkaido-soya'], oneWayKm: 3.7, company: 'hokkaido', isLocal: true },
    { id: 'branch-pass::st-kt92-2--sapporo', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-kt92-2', branchStationName: '白石', turnaroundStationId: 'sapporo', turnaroundStationName: '札幌', intermediateStationIds: ['st-mxcb'], lineIds: ['hokkaido-hakodate'], oneWayKm: 5.8, company: 'hokkaido', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::st-i7z5--sapporo', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-i7z5', branchStationName: '桑園', turnaroundStationId: 'sapporo', turnaroundStationName: '札幌', intermediateStationIds: [], lineIds: ['hokkaido-hakodate'], oneWayKm: 1.6, company: 'hokkaido', isLocal: false },
    { id: 'branch-pass::st-g6bvh--st-jmm3n', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-g6bvh', branchStationName: '沼ノ端', turnaroundStationId: 'st-jmm3n', turnaroundStationName: '苫小牧', intermediateStationIds: [], lineIds: ['hokkaido-muroran'], oneWayKm: 8.8, company: 'hokkaido', isLocal: false },
    { id: 'branch-pass::kawabe--hirosaki', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'kawabe', branchStationName: '川部', turnaroundStationId: 'hirosaki', turnaroundStationName: '弘前', intermediateStationIds: ['st-farsw'], lineIds: ['ou-main'], oneWayKm: 6.3, company: 'east', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::oiwake--akita', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'oiwake', branchStationName: '追分', turnaroundStationId: 'akita', turnaroundStationName: '秋田', intermediateStationIds: ['st-c60s1', 'st-fbv3', 'st-e3hvb1'], lineIds: ['ou-main'], oneWayKm: 13.0, company: 'east', isLocal: false },
    { id: 'branch-pass::uzen-chitose--yamagata', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'uzen-chitose', branchStationName: '羽前千歳', turnaroundStationId: 'yamagata', turnaroundStationName: '山形', intermediateStationIds: ['st-cmdm0'], lineIds: ['ou-main'], oneWayKm: 4.8, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-yamagata'], adjStationId: 'st-fu8s', passedMainNeighborIds: ['st-cm3dm'] }] },
    { id: 'branch-pass::st-cmdm0--yamagata', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-cmdm0', branchStationName: '北山形', turnaroundStationId: 'yamagata', turnaroundStationName: '山形', intermediateStationIds: [], lineIds: ['ou-main'], oneWayKm: 1.9, company: 'east', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-yamagata'], adjStationId: 'st-fu8s', passedMainNeighborIds: ['uzen-chitose'] }] },
    { id: 'branch-pass::asaka-nagamori--koriyama', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'asaka-nagamori', branchStationName: '安積永盛', turnaroundStationId: 'koriyama', turnaroundStationName: '郡山', intermediateStationIds: [], lineIds: ['tohoku-main'], oneWayKm: 4.9, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tohoku', 'shinkansen-yamagata'], adjStationId: 'shin-shirakawa', passedMainNeighborIds: ['st-my42t'] }] },
    { id: 'branch-pass::amarume--sakata', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'amarume', branchStationName: '余目', turnaroundStationId: 'sakata', turnaroundStationName: '酒田', intermediateStationIds: ['st-cka30', 'st-l6tk', 'st-fuszz'], lineIds: ['uetsu-main'], oneWayKm: 12.2, company: 'east', isLocal: false },
    { id: 'branch-pass::miyauchi--nagaoka', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'miyauchi', branchStationName: '宮内', turnaroundStationId: 'nagaoka', turnaroundStationName: '長岡', intermediateStationIds: [], lineIds: ['shinetsu-line'], oneWayKm: 3.0, company: 'east', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-joetsu'], adjStationId: 'st-j1ka', passedMainNeighborIds: ['st-i97qnw'] }] },
    { id: 'branch-pass::hoshakuji--utsunomiya', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'hoshakuji', branchStationName: '宝積寺', turnaroundStationId: 'utsunomiya', turnaroundStationName: '宇都宮', intermediateStationIds: ['st-gbl7'], lineIds: ['tohoku-main'], oneWayKm: 11.7, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tohoku', 'shinkansen-yamagata'], adjStationId: 'nasushiobara', passedMainNeighborIds: ['ujiie'] }] },
    { id: 'branch-pass::shin-maebashi--takasaki', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'shin-maebashi', branchStationName: '新前橋', turnaroundStationId: 'takasaki', turnaroundStationName: '高崎', intermediateStationIds: ['st-e5zt', 'st-1da94vc'], lineIds: ['joetsu-line'], oneWayKm: 7.3, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-joetsu'], adjStationId: 'jomokogen', passedMainNeighborIds: ['st-gqost3'] }] },
    { id: 'branch-pass::kuragano--takasaki', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'kuragano', branchStationName: '倉賀野', turnaroundStationId: 'takasaki', turnaroundStationName: '高崎', intermediateStationIds: [], lineIds: ['takasaki-line'], oneWayKm: 4.4, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-joetsu', 'shinkansen-hokuriku'], adjStationId: 'honjowaseda', passedMainNeighborIds: ['shimmachi'] }] },
    { id: 'branch-pass::higashi-kanagawa--yokohama', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'higashi-kanagawa', branchStationName: '東神奈川', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: [], lineIds: ['tokaido'], oneWayKm: 1.8, company: 'east', isLocal: false },
    { id: 'branch-pass::kanda--tokyo', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'kanda', branchStationName: '神田', turnaroundStationId: 'tokyo', turnaroundStationName: '東京', intermediateStationIds: [], lineIds: ['tohoku-main', 'chuo-main'], oneWayKm: 1.3, company: 'east', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tohoku', 'shinkansen-joetsu', 'shinkansen-hokuriku', 'shinkansen-yamagata', 'shinkansen-akita'], adjStationId: 'ueno', passedMainNeighborIds: ['akihabara'] }] },
    { id: 'branch-pass::yoyogi--shinjuku', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'yoyogi', branchStationName: '代々木', turnaroundStationId: 'shinjuku', turnaroundStationName: '新宿', intermediateStationIds: [], lineIds: ['yamanote', 'chuo-main'], oneWayKm: 0.7, company: 'east', isLocal: false },
    { id: 'branch-pass::shiojiri--matsumoto', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'shiojiri', branchStationName: '塩尻', turnaroundStationId: 'matsumoto', turnaroundStationName: '松本', intermediateStationIds: ['st-gi5x', 'st-i06c', 'st-gpi5', 'st-cpm9x'], lineIds: ['shinonoi-line'], oneWayKm: 13.3, company: 'east', isLocal: false },
    { id: 'branch-pass::st-pb5s--nagoya', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-pb5s', branchStationName: '金山', turnaroundStationId: 'nagoya', turnaroundStationName: '名古屋', intermediateStationIds: ['st-e8uws'], lineIds: ['tokai-tokaido', 'tokai-chuo'], oneWayKm: 3.3, company: 'central', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tokaido'], adjStationId: 'mikawa-anjo', passedMainNeighborIds: ['st-jzbz'] }] },
    { id: 'branch-pass::st-ilbmru--tsuruga', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-ilbmru', branchStationName: '近江塩津', turnaroundStationId: 'tsuruga', turnaroundStationName: '敦賀', intermediateStationIds: ['st-fgtyt'], lineIds: ['hokuriku-main'], oneWayKm: 14.5, company: 'west', isLocal: false },
    { id: 'branch-pass::st-ge4g--kyoto', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-ge4g', branchStationName: '山科', turnaroundStationId: 'kyoto', turnaroundStationName: '京都', intermediateStationIds: [], lineIds: ['tokaido-west'], oneWayKm: 5.5, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-tokaido'], adjStationId: 'maibara', passedMainNeighborIds: ['st-frha'] }] },
    { id: 'branch-pass::shin-osaka--st-fzkz', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'shin-osaka', branchStationName: '新大阪', turnaroundStationId: 'st-fzkz', turnaroundStationName: '大阪', intermediateStationIds: [], lineIds: ['tokaido-west'], oneWayKm: 3.8, company: 'west', isLocal: false },
    { id: 'branch-pass::st-g76a--st-fzkz', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-g76a', branchStationName: '尼崎', turnaroundStationId: 'st-fzkz', turnaroundStationName: '大阪', intermediateStationIds: ['st-flea'], lineIds: ['tokaido-west'], oneWayKm: 7.7, company: 'west', isLocal: false },
    { id: 'branch-pass::st-flpgh--okayama', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-flpgh', branchStationName: '東岡山', turnaroundStationId: 'okayama', turnaroundStationName: '岡山', intermediateStationIds: ['st-quji', 'st-klfs1'], lineIds: ['sanyo-main'], oneWayKm: 7.3, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'aioi', passedMainNeighborIds: ['st-e2dl-1'] }] },
    { id: 'branch-pass::st-e64u--okayama', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-e64u', branchStationName: '倉敷', turnaroundStationId: 'okayama', turnaroundStationName: '岡山', intermediateStationIds: ['st-dtdj', 'st-gpwf', 'st-cw63w'], lineIds: ['sanyo-main'], oneWayKm: 15.9, company: 'west', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'shin-kurashiki', passedMainNeighborIds: ['st-kv879'] }] },
    { id: 'branch-pass::st-ahzz09--st-i1uj', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-ahzz09', branchStationName: '備中神代', turnaroundStationId: 'st-i1uj', turnaroundStationName: '新見', intermediateStationIds: ['st-gg70'], lineIds: ['hakubi-line'], oneWayKm: 6.4, company: 'west', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::st-aiq9lt--st-lo3h', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-aiq9lt', branchStationName: '伯耆大山', turnaroundStationId: 'st-lo3h', turnaroundStationName: '米子', intermediateStationIds: ['st-dfmjba'], lineIds: ['sanin-main'], oneWayKm: 4.8, company: 'west', isLocal: false },
    { id: 'branch-pass::st-dudjm--st-dqh4', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-dudjm', branchStationName: '宇多津', turnaroundStationId: 'st-dqh4', turnaroundStationName: '丸亀', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 2.6, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-dij15--st-dqh4', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-dij15', branchStationName: '多度津', turnaroundStationId: 'st-dqh4', turnaroundStationName: '丸亀', intermediateStationIds: ['st-hzgizz'], lineIds: ['shikoku-yosan'], oneWayKm: 4.2, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-j7br--st-eqe9', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-j7br', branchStationName: '池谷', turnaroundStationId: 'st-eqe9', turnaroundStationName: '勝瑞', intermediateStationIds: [], lineIds: ['shikoku-kotoku'], oneWayKm: 2.7, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-dy8k--st-gsdf', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-dy8k', branchStationName: '佐古', turnaroundStationId: 'st-gsdf', turnaroundStationName: '徳島', intermediateStationIds: [], lineIds: ['shikoku-kotoku'], oneWayKm: 1.4, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-fnn--st-jeos5v', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-fnn', branchStationName: '佃', turnaroundStationId: 'st-jeos5v', turnaroundStationName: '阿波池田', intermediateStationIds: [], lineIds: ['shikoku-dosan'], oneWayKm: 5.1, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-cp3sr--st-byn7o', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-cp3sr', branchStationName: '向井原', turnaroundStationId: 'st-byn7o', turnaroundStationName: '伊予市', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 2.5, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-av3kfu--st-dtigh', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-av3kfu', branchStationName: '北宇和島', turnaroundStationId: 'st-dtigh', turnaroundStationName: '宇和島', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 1.5, company: 'shikoku', isLocal: false },
    { id: 'branch-pass::st-glnk9--hiroshima', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-glnk9', branchStationName: '海田市', turnaroundStationId: 'hiroshima', turnaroundStationName: '広島', intermediateStationIds: ['st-ewbe', 'st-dnaqw'], lineIds: ['sanyo-main'], oneWayKm: 6.4, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'higashi-hiroshima', passedMainNeighborIds: ['st-c35x3k'] }] },
    { id: 'branch-pass::st-ikmr-1--hiroshima', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-ikmr-1', branchStationName: '横川', turnaroundStationId: 'hiroshima', turnaroundStationName: '広島', intermediateStationIds: ['st-fguyx'], lineIds: ['sanyo-main'], oneWayKm: 3.0, company: 'west', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'shin-iwakuni', passedMainNeighborIds: ['st-kllle'] }] },
    { id: 'branch-pass::st-gp26--st-e3g7', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-gp26', branchStationName: '幡生', turnaroundStationId: 'st-e3g7', turnaroundStationName: '下関', intermediateStationIds: [], lineIds: ['sanyo-main'], oneWayKm: 3.5, company: 'west', isLocal: false, alsoSpecificTrainTurnaround: true },
    { id: 'branch-pass::st-kl40p--kokura', type: 'branch-pass', article: '旅規第160条の4・基準規程第43条の2', source: 'ryokaku', branchStationId: 'st-kl40p', branchStationName: '西小倉', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: [], lineIds: ['kyushu-kagoshima', 'kyushu-nippo'], oneWayKm: 0.8, company: 'kyushu', isLocal: false, alsoSpecificTrainTurnaround: true, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'hakata', passedMainNeighborIds: ['st-yiawa2'], allowSeparateShinkansen: true, separateConvOnlyDeduction: true }] },
    { id: 'branch-pass::st-es1d--hakata', type: 'branch-pass', article: '旅規第160条の4・基準規程第43条の2', source: 'ryokaku', branchStationId: 'st-es1d', branchStationName: '吉塚', turnaroundStationId: 'hakata', turnaroundStationName: '博多', intermediateStationIds: [], lineIds: ['kyushu-kagoshima'], oneWayKm: 1.8, company: 'kyushu', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-sanyo'], adjStationId: 'kokura', passedMainNeighborIds: ['st-ljst'], allowSeparateShinkansen: true, separateConvOnlyDeduction: true }] },
    { id: 'branch-pass::st-buxvc--st-e9gw', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-buxvc', branchStationName: '久保田', turnaroundStationId: 'st-e9gw', turnaroundStationName: '佐賀', intermediateStationIds: ['st-pkaz'], lineIds: ['kyushu-nagasaki'], oneWayKm: 6.4, company: 'kyushu', isLocal: false },
    { id: 'branch-pass::st-fqgw--kokura', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-fqgw', branchStationName: '城野', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: ['st-cnjox', 'st-kl40p'], lineIds: ['kyushu-nippo'], oneWayKm: 6.1, company: 'kyushu', isLocal: false },
    { id: 'branch-pass::st-j1b8--nagasaki', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-j1b8', branchStationName: '浦上', turnaroundStationId: 'nagasaki', turnaroundStationName: '長崎', intermediateStationIds: [], lineIds: ['kyushu-nagasaki'], oneWayKm: 1.6, company: 'kyushu', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-nishi-kyushu'], adjStationId: 'isahaya', passedMainNeighborIds: ['st-k8tb'] }] },
    { id: 'branch-pass::st-g1o8--kumamoto', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-g1o8', branchStationName: '宇土', turnaroundStationId: 'kumamoto', turnaroundStationName: '熊本', intermediateStationIds: ['st-g2po', 'st-ggzi', 'st-kow4h'], lineIds: ['kyushu-kagoshima'], oneWayKm: 10.9, company: 'kyushu', isLocal: false, shinkansenBypassConfigs: [{ lineIds: ['shinkansen-kyushu'], adjStationId: 'shin-yatsushiro', passedMainNeighborIds: ['st-i6q5'] }] },
    { id: 'branch-pass::st-ke6x--st-cnjxz', type: 'branch-pass', article: '旅規第160条の4', source: 'ryokaku', branchStationId: 'st-ke6x', branchStationName: '田吉', turnaroundStationId: 'st-cnjxz', turnaroundStationName: '南宮崎', intermediateStationIds: [], lineIds: ['kyushu-nichinan'], oneWayKm: 2.0, company: 'kyushu', isLocal: true }
  ];

  // 4. 特定の列車による折り返し区間外乗車 (旅規第160条の6 全15区間)
  const SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS = [
    { id: 'specific-train-turnaround::st-kt92-2--sapporo', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-kt92-2', branchStationName: '白石', turnaroundStationId: 'sapporo', turnaroundStationName: '札幌', intermediateStationIds: ['st-mxcb'], lineIds: ['hokkaido-hakodate'], oneWayKm: 5.8, company: 'hokkaido', isLocal: false },
    { id: 'specific-train-turnaround::kawabe--hirosaki', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'kawabe', branchStationName: '川部', turnaroundStationId: 'hirosaki', turnaroundStationName: '弘前', intermediateStationIds: ['st-farsw'], lineIds: ['ou-main'], oneWayKm: 6.3, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::st-cmdm0--yamagata', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-cmdm0', branchStationName: '北山形', turnaroundStationId: 'yamagata', turnaroundStationName: '山形', intermediateStationIds: [], lineIds: ['ou-main'], oneWayKm: 1.9, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::miyauchi--nagaoka', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'miyauchi', branchStationName: '宮内', turnaroundStationId: 'nagaoka', turnaroundStationName: '長岡', intermediateStationIds: [], lineIds: ['shinetsu-line'], oneWayKm: 3.0, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::nippori--ueno', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'nippori', branchStationName: '日暮里', turnaroundStationId: 'ueno', turnaroundStationName: '上野', intermediateStationIds: ['uguisudani'], lineIds: ['tohoku-main'], oneWayKm: 2.2, company: 'east', isLocal: false },
    { id: 'specific-train-turnaround::st-pb5s--nagoya', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-pb5s', branchStationName: '金山', turnaroundStationId: 'nagoya', turnaroundStationName: '名古屋', intermediateStationIds: ['st-e8uws'], lineIds: ['tokai-tokaido', 'tokai-chuo'], oneWayKm: 3.3, company: 'central', isLocal: false },
    { id: 'specific-train-turnaround::st-e64u--okayama', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-e64u', branchStationName: '倉敷', turnaroundStationId: 'okayama', turnaroundStationName: '岡山', intermediateStationIds: ['st-dtdj', 'st-gpwf', 'st-cw63w'], lineIds: ['sanyo-main'], oneWayKm: 15.9, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-ahzz09--st-i1uj', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-ahzz09', branchStationName: '備中神代', turnaroundStationId: 'st-i1uj', turnaroundStationName: '新見', intermediateStationIds: ['st-gg70'], lineIds: ['hakubi-line'], oneWayKm: 6.4, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-dudjm--st-qwme', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-dudjm', branchStationName: '宇多津', turnaroundStationId: 'st-qwme', turnaroundStationName: '高松', intermediateStationIds: ['st-faig', 'st-cbyke', 'st-r8vp', 'st-hzhi66', 'st-f8vd-1', 'st-lf2q', 'st-r0x1', 'st-qvpi'], lineIds: ['shikoku-yosan'], oneWayKm: 25.9, company: 'shikoku', isLocal: false },
    { id: 'specific-train-turnaround::st-mm2ih--st-dx79', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-mm2ih', branchStationName: '長門市', turnaroundStationId: 'st-dx79', turnaroundStationName: '仙崎', intermediateStationIds: [], lineIds: ['sanin-senzaki'], oneWayKm: 2.2, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-gp26--st-e3g7', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-gp26', branchStationName: '幡生', turnaroundStationId: 'st-e3g7', turnaroundStationName: '下関', intermediateStationIds: [], lineIds: ['sanyo-main'], oneWayKm: 3.5, company: 'west', isLocal: false },
    { id: 'specific-train-turnaround::st-kl40p--st-mb73r', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-kl40p', branchStationName: '西小倉', turnaroundStationId: 'st-mb73r', turnaroundStationName: '門司港', intermediateStationIds: ['kokura', 'st-pw1k', 'st-dzv5s'], lineIds: ['kyushu-kagoshima'], oneWayKm: 11.8, company: 'kyushu', isLocal: false },
    { id: 'specific-train-turnaround::st-kl40p--kokura', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-kl40p', branchStationName: '西小倉', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: [], lineIds: ['kyushu-kagoshima', 'kyushu-nippo'], oneWayKm: 0.8, company: 'kyushu', isLocal: false },
    { id: 'specific-train-turnaround::st-iw0o--st-j8xsk', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-iw0o', branchStationName: '江北', turnaroundStationId: 'st-j8xsk', turnaroundStationName: '肥前浜', intermediateStationIds: ['st-gkrb6m', 'st-gks12v', 'st-gkxyu7'], lineIds: ['kyushu-nagasaki'], oneWayKm: 18.0, company: 'kyushu', isLocal: false },
    { id: 'specific-train-turnaround::st-ke6x--st-byia6t', type: 'specific-train-turnaround', article: '旅規第160条の6', source: 'ryokaku', branchStationId: 'st-ke6x', branchStationName: '田吉', turnaroundStationId: 'st-byia6t', turnaroundStationName: '宮崎空港', intermediateStationIds: [], lineIds: ['kyushu-miyazaki-airport'], oneWayKm: 1.4, company: 'kyushu', isLocal: false }
  ];

  // 5. 旅規第160条の2 特定の分岐区間に対する区間外乗車特例 (全11系統)
  const ARTICLE_160_2_EXEMPTIONS = [
    { id: 'art160-2::1-nippori--tokyo', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'nippori', branchStationName: '日暮里', turnaroundStationId: 'tokyo', turnaroundStationName: '東京', intermediateStationIds: ['uguisudani', 'ueno', 'okachimachi', 'akihabara', 'kanda'], lineIds: ['tohoku-main'], oneWayKm: 5.8, company: 'east', isLocal: false, sideANeighborNames: ['西日暮里'], sideBNeighborNames: ['三河島'] },
    { id: 'art160-2::2a-nippori--ueno', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'nippori', branchStationName: '日暮里', turnaroundStationId: 'ueno', turnaroundStationName: '上野', intermediateStationIds: ['uguisudani'], lineIds: ['tohoku-main'], oneWayKm: 2.2, company: 'east', isLocal: false, allowEndpointIds: ['nippori', 'oku'], requiredEndpointIds: ['oku'], sideANeighborNames: ['西日暮里', '三河島'], sideBNeighborNames: ['尾久'] },
    { id: 'art160-2::2b-uguisudani--ueno', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'uguisudani', branchStationName: '鶯谷', turnaroundStationId: 'ueno', turnaroundStationName: '上野', intermediateStationIds: [], lineIds: ['tohoku-main'], oneWayKm: 1.1, company: 'east', isLocal: false, allowEndpointIds: ['uguisudani', 'oku'], requiredEndpointIds: ['oku'], sideBNeighborNames: ['日暮里'] },
    { id: 'art160-2::3-shinagawa--osaki', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'shinagawa', branchStationName: '品川', turnaroundStationId: 'osaki', turnaroundStationName: '大崎', intermediateStationIds: [], lineIds: ['yamanote'], oneWayKm: 2.0, company: 'east', isLocal: false, allowEndpointIds: ['shinagawa'], sideANeighborNames: ['高輪ゲートウェイ', '東京'], sideBNeighborNames: ['西大井'] },
    { id: 'art160-2::4-tsurumi--musashi-kosugi', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'tsurumi', branchStationName: '鶴見', turnaroundStationId: 'musashi-kosugi', turnaroundStationName: '武蔵小杉', intermediateStationIds: ['shin-kawasaki'], lineIds: ['tokaido'], oneWayKm: 7.8, company: 'east', isLocal: false, allowEndpointIds: ['tsurumi', 'yokohama', 'st-aqqxtt'], requiredEndpointIds: ['st-aqqxtt'], sideBNeighborNames: ['羽沢横浜国大'] },
    { id: 'art160-2::5-shin-kawasaki--musashi-kosugi', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'shin-kawasaki', branchStationName: '新川崎', turnaroundStationId: 'musashi-kosugi', turnaroundStationName: '武蔵小杉', intermediateStationIds: [], lineIds: ['tokaido'], oneWayKm: 2.7, company: 'east', isLocal: false, allowEndpointIds: ['shin-kawasaki', 'st-aqqxtt'], requiredEndpointPair: ['shin-kawasaki', 'st-aqqxtt'] },
    { id: 'art160-2::6a-tsurumi--yokohama', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'tsurumi', branchStationName: '鶴見', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: ['shin-koyasu', 'higashi-kanagawa'], lineIds: ['tokaido'], oneWayKm: 7.1, company: 'east', isLocal: false, allowEndpointIds: ['tsurumi'], sideBNeighborNames: ['新川崎', '羽沢横浜国大'] },
    { id: 'art160-2::6b-shin-koyasu--yokohama', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'shin-koyasu', branchStationName: '新子安', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: ['higashi-kanagawa'], lineIds: ['tokaido'], oneWayKm: 4.0, company: 'east', isLocal: false, allowEndpointIds: ['shin-koyasu'] },
    { id: 'art160-2::6c-higashi-kanagawa--yokohama', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'higashi-kanagawa', branchStationName: '東神奈川', turnaroundStationId: 'yokohama', turnaroundStationName: '横浜', intermediateStationIds: [], lineIds: ['tokaido'], oneWayKm: 1.8, company: 'east', isLocal: false, allowEndpointIds: ['higashi-kanagawa'] },
    { id: 'art160-2::8-musashi-shiraishi--anzen', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'st-e3qsx1', branchStationName: '武蔵白石', turnaroundStationId: 'anzen', turnaroundStationName: '安善', intermediateStationIds: [], lineIds: ['tsurumi-line'], oneWayKm: 0.6, company: 'east', isLocal: false, allowEndpointIds: ['st-e3qsx1', 'st-fogm'], requiredEndpointIds: ['st-fogm'], sideBNeighborNames: ['大川'] },
    { id: 'art160-2::9-imamiya--shin-imamiya', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'st-dwkk', branchStationName: '今宮', turnaroundStationId: 'st-fa3mc', turnaroundStationName: '新今宮', intermediateStationIds: [], lineIds: ['osaka-loop', 'kansai-west'], oneWayKm: 1.2, company: 'west', isLocal: false, allowEndpointIds: ['st-dwkk', 'st-237af'], requiredEndpointIds: ['st-237af'], sideANeighborNames: ['芦原橋'], sideBNeighborNames: ['JR難波'] },
    { id: 'art160-2::10-matsushima--shiogama', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'st-i43c', branchStationName: '松島', turnaroundStationId: 'st-fu6r', turnaroundStationName: '塩釜', intermediateStationIds: [], lineIds: ['tohoku-main'], oneWayKm: 10.0, company: 'east', isLocal: false, allowEndpointIds: ['st-i43c'], sideBNeighborNames: ['高城町'] },
    { id: 'art160-2::11-utazu--sakaide', type: 'specific-train-turnaround', article: '旅規第160条の2', source: 'ryokaku', isArticle160_2: true, branchStationId: 'st-dudjm', branchStationName: '宇多津', turnaroundStationId: 'st-faig', turnaroundStationName: '坂出', intermediateStationIds: [], lineIds: ['shikoku-yosan'], oneWayKm: 4.6, company: 'shikoku', isLocal: false, allowEndpointIds: ['st-dudjm'], sideBNeighborNames: ['児島'] }
  ];

  // 6. 旅規第160条の5 小倉・門司港間の区間外乗車特例
  const ARTICLE_160_5_EXEMPTIONS = [
    { id: 'art160-5::moji--kokura', type: 'specific-train-turnaround', article: '旅規第160条の5', source: 'ryokaku', isArticle160_5: true, branchStationId: 'st-pw1k', branchStationName: '門司', turnaroundStationId: 'kokura', turnaroundStationName: '小倉', intermediateStationIds: [], lineIds: ['kyushu-kagoshima'], oneWayKm: 5.5, company: 'kyushu', isLocal: false, allowEndpointIds: ['st-mb73r'], explicitNonStopoverStationIds: ['st-pw1k'] },
    { id: 'art160-5::moji--mojiko', type: 'specific-train-turnaround', article: '旅規第160条の5', source: 'ryokaku', isArticle160_5: true, branchStationId: 'st-pw1k', branchStationName: '門司', turnaroundStationId: 'st-mb73r', turnaroundStationName: '門司港', intermediateStationIds: ['st-dzv5s'], lineIds: ['kyushu-kagoshima'], oneWayKm: 5.5, company: 'kyushu', isLocal: false, allowEndpointIds: ['kokura'], explicitNonStopoverStationIds: ['st-pw1k', 'st-dzv5s', 'st-mb73r'] }
  ];

  const ALL_BRANCH_TURNAROUND_EXEMPTIONS = (() => {
    const map = new Map();
    const attachSets = (item) => {
      const corridorStationIds = [item.branchStationId, ...(item.intermediateStationIds || []), item.turnaroundStationId];
      return {
        ...item,
        corridorStationIds,
        corridorStationSet: new Set(corridorStationIds),
        allowedEndpointSet: item.allowEndpointIds ? new Set(item.allowEndpointIds) : null,
        requiredEndpointSet: item.requiredEndpointIds ? new Set(item.requiredEndpointIds) : null,
        sideANeighborSet: item.sideANeighborNames ? new Set(item.sideANeighborNames) : null,
        sideBNeighborSet: item.sideBNeighborNames ? new Set(item.sideBNeighborNames) : null,
        nonStopoverStationIds: item.explicitNonStopoverStationIds
          ? [...item.explicitNonStopoverStationIds]
          : [...(item.intermediateStationIds || []), item.turnaroundStationId],
        lineIdSet: new Set(item.lineIds || [])
      };
    };
    BRANCH_PASS_EXEMPTIONS.forEach(item => {
      map.set(`${item.branchStationId}::${item.turnaroundStationId}`, attachSets(item));
    });
    SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS.forEach(item => {
      const key = `${item.branchStationId}::${item.turnaroundStationId}`;
      if (!map.has(key)) map.set(key, attachSets(item));
    });
    ARTICLE_160_2_EXEMPTIONS.forEach(item => map.set(item.id, attachSets(item)));
    ARTICLE_160_5_EXEMPTIONS.forEach(item => map.set(item.id, attachSets(item)));
    return Array.from(map.values());
  })();

  const RulesRidingExemptions = {
    SUBURBAN_DEFINITION,
    OSAKA_INCLUDED_TOKAIDO_SHINKANSEN,
    OSAKA_INCLUDED_SANYO_SHINKANSEN,
    ARTICLE_158_DETOUR_CORRIDORS,
    CONVENTIONAL_OPTIONAL_RIDING_CORRIDORS,
    BRANCH_PASS_EXEMPTIONS,
    SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS,
    ARTICLE_160_2_EXEMPTIONS,
    ARTICLE_160_5_EXEMPTIONS,
    ALL_BRANCH_TURNAROUND_EXEMPTIONS
  };

  if (typeof window !== 'undefined') window.JR_RULES_RIDING_EXEMPTIONS = RulesRidingExemptions;
  if (typeof module !== 'undefined' && module.exports) module.exports = RulesRidingExemptions;
})();
