# JR旅客営業規則 実装台帳（仕様書）

本書は `C:\takatowakuda.github.io\jr-map`（JR路線図・マルス経路探索・運賃計算・最安きっぷ最適化アプリ）を、JR旅客営業規則へ厳密準拠させるための第1段階として、**公式規則と現行コードの実装状況・ギャップ・構造的課題を全ファイル実読に基づき棚卸しした実装台帳**である。

- **監査対象ファイル**:
  - `route-engine.js`（3,915行）
  - `fare-engine.js`（2,932行）
  - `optimizer-engine.js`（3,321行）
  - `data/fare-rules-data.js`（41行 / 後方互換ファサード `window.JR_FARE_RULES_DATA`・`module.exports`）
  - `data/rules/rules-network.js`（259行 / 会社管轄・別表第1号 地方交通線・完全別線・BRT）
  - `data/rules/rules-fare-tables.js`（984行 / 6社基本運賃表・特定額・加算運賃・別表第2号イの7 233区間＋最短距離判定）
  - `data/rules/rules-distance-specials.js`（501行 / 第69条・第70条・第86/87条特定都区市内＆境界キロ）
  - `data/rules/rules-riding-exemptions.js`（254行 / 5近郊区間・第157/158/160条の2/4/5/6）
  - `data/rules/rules-mars-ui.js`（304行 / マルス路線略称・同名駅略号・新幹線バイパス候補）
  - `data/official-kilos.js`（281行）
  - `data/build-data.js`（59,644行 / 188路線・4,317駅）
  - `app.js`（11,497行）
  - `cli.js`（797行）
  - `index.html`（UIフラグ・券面DOM・`data/rules/`読込確認）

---

## 1. アプリの前提・対象スコープ

### 1.1 基準運賃体系（2026年3月14日改定前提と公式仕様との差）
`fare-engine.js`（L3）および `route-engine.js`（L631, L2833）は、**2026年3月14日施行のJR東日本運賃改定およびJRグループ制度改定**を前提として設計されている。

| 制度項目 | 2026年3月14日 公式仕様 | 現状コードでの前提・再現状況 | 公式仕様とのギャップ |
| :--- | :--- | :--- | :--- |
| JR東日本 普通運賃改定 | 電車特定区間・山手線内運賃区分を廃止し幹線に統合（600kmまで賃率引上、601km以上据置） | `JREAST_BASE_FARE_TABLE`（`fare-engine.js:18-70`）でA表を実装、601〜1000km改定値反映済。1001km超は第77条の3（16.96/13.45/7.05円・整数消費税演算）で直接算出 | ギャップなし（準拠：`D-02` 監査修正にて1001km超直接計算化済） |
| 通算加算方式（跨線利用） | JR東日本または三島3社を跨ぐ場合、全社合算キロの本州3社基準額に、各社の単独運賃と同一キロ本州3社基準額との差額（第85条第1項）を加算 | `calculateCompanyAddOn`（`fare-engine.js`）により会社別幹線・地方交通線キロ追跡に基づく厳密差額で算出（10km以下・九州混在ただし書・幹地混在・地方単独含む、`optimizer-engine.js` 同期済） | ギャップなし（準拠：`D-03` 監査修正にて固定テーブル依存を解消済） |
| 東海道新幹線 東京〜熱海 別線化 | 東京〜熱海間の東海道新幹線（JR東海）と東海道本線（JR東日本）を完全別線化、第70条からも東海道新幹線を除外 | `TOKAIDO_SHINKANSEN_SEPARATE_STATIONS`（`route-engine.js`）、第70条除外・第70条第4項実乗判定（`fare-engine.js`）、品川境界JR東海振替（`stripAndReplaceZoneEndpoint`）を実装 | ギャップなし（準拠：`C-05` で品川境界振替・幹地別キロ同期まで解消済） |
| 往復割引・連続乗車券の廃止 | 2026年3月13日限りで往復乗車券（601km超1割引）・連続乗車券を発売終了 | 往復割引ロジックを実装せず、`optimizer-engine.js` の別途片道2枚計算も `oneWayFare * 2` で統一し、UI・券面表記も「片道乗車券（2枚）」「片道×2」へ統一 | ギャップなし（準拠：計算値・UI表記とも2026年3月改定に整合済） |
| 鉄道駅バリアフリー料金 | 2026年3月14日運賃改定でJR東日本管内は廃止（0円）。JR西日本・JR東海の対象区間内相互発着は大人片道 +10円 をあわせ収受（第140条・第74条第4項・第79条第2項） | JR東日本 0円、JR西日本（第78条第2項・第80条区間）・JR東海（第140条第1項第2号対象区間＋逆転防止調整）に +10円加算（`fare-engine.js` / `optimizer-engine.js`） | ギャップなし（準拠） |
| 特定区間運賃（私鉄競合等） | JR東日本・東海・西日本に特定区間運賃（別表第2号イの7 全233区間）および第79条の2（東京〜品川新幹線170円+BF10円）・第80条（京阪神新幹線特例）・JR西日本電車特定区間C表あり。特定区間運賃は最安・最短在来線経路（±0.1km以内）に限り適用 | `SPECIAL_SECTION_FARES`（`data/rules/rules-fare-tables.js` 全233区間収録・最短経路距離照合）＋ `WEST_DENSHA_TOKUTEI_TABLE`（C表・101km超賃率計算含む）＋ `calculateTokyoShinagawa` / `evaluateWestDenshaAndArt80` を `fare-engine.js` Stage 4 で適用（`optimizer-engine.js` 同期） | ギャップなし（準拠：2026年3月14日公式別表全233区間に完全同期） |

### 1.2 対象乗車券種別・対象外スコープ
- **本アプリの対象**:
  1. **JR線完結の片道普通乗車券**（大人・小児・学生割引：マルス85mm/120mm券および16経路超の出札補充券判定）
  2. **最安きっぷ探索（`optimizer-engine.js`）で扱う複数乗車券の組み合わせ**:
     - 区間分割購入（`findOptimalSplitTickets`: 2〜8分割）
     - 一筆書き本線＋分岐駅からの別途往復（`role: 'branch-roundtrip'`）
     - 101km超え・近郊区間脱出を目的とした延長先買い（`role: 'extension'` / 前途放棄）
     - 大都市近郊区間解除のための新幹線1区間組み込み（`findSuburbanBypassesWithShinkansen`）
- **意図的に対象外とするもの**:
  1. **定期乗車券・回数乗車券・企画乗車券（トクトクきっぷ）**
  2. **新幹線・在来線特急料金、グリーン料金、指定席料金等の料金本体**（※例外として `optimizer-engine.js` の要特急券扱い新幹線バイパス区間（東京〜熱海・小倉〜博多・新幹線単独駅連絡ペア `isSeparateShinkansenBypassPair`）比較時のみ、実質コスト `effectiveFare` に自由席特急料金概算 `870円` を参考加算する）
  3. **会社線（私鉄・第三セクター・BRT等）との連絡運輸および通過連絡運輸**（※なお、データ上JR線ネットワークは `build-data.js` の188路線のみを収録。旅規第17条の気仙沼線BRT 柳津〜気仙沼および大船渡線BRT 気仙沼〜盛については別体系のBRT区間としてJR鉄道乗車券の合算・通算対象外）
  4. **ICカード（Suica/ICOCA等）専用運賃、および2026年3月廃止済の連続乗車券・往復割引乗車券**

---

## 2. JR旅客営業規則 実装台帳（網羅ステータス表）

### ステータス別件数サマリー
| 現状ステータス | 定義 | 件数 |
| :--- | :--- | :---: |
| `実装済` | 公式ルール通りに動作し、主要エッジケースも対応済 | **36** |
| `一部実装・要修正` | ロジックはあるが抜け漏れ・バグ・条件不足がある | **0** |
| `未実装` | ロジックが存在しない、またはUI側フラグのみで未接続 | **0** |
| `対象外` | 本アプリのスコープ外として明示的に除外 | **4** |
| **合計** | **全7カテゴリ（A〜G）** | **40** |

---

### A. 経路成立・重複・選択乗車

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `A-01` | 片道乗車券の連続性・折り返し禁止・一周・発売不可区間（旅規第26条・第68条・第16条の5・第16条の6） | 発駅〜着駅を連続1経路で結び折り返しや同一駅2度通過を不可とし、発着同一駅の一周は近郊区間外であれば100km以下でも発売可（大都市近郊区間内完結は発売不可）。さらに第16条の5（常磐線 北千住〜綾瀬間相互発着）および第16条の6（日田彦山線 添田〜夜明間BRT）はJR普通乗車券を発売不可とする | `実装済` | `route-engine.js`: `findLeg`, `searchMarsRoute` (`MAX_BACKTRACK_ATTEMPTS = 24`); `data/fare-rules-data.js`: `BRT_SOEDA_YOAKE_STATION_NAMES`; `fare-engine.js`: `evaluateRouteFareAndRules`; `optimizer-engine.js`: `estimateSubFare` | `[監査修正済]` 近郊区間外の発着同一駅 `<= 100km`（例：`岡山〜倉敷〜総社〜岡山`）を第26条・第68条第4項第1号に基づき発売可能へ是正。第16条の5および第16条の6は `isAvailable: false`, `adultFare: 0` として厳密遮断し最適化エンジンとも同期済。 |
| `A-02` | 新幹線と並行在来線の同一線扱い原則（旅規第16条の2 第1項・第16条の3） | 列挙された別線・条件付別線以外の並行区間では新幹線と在来線を同一線路とみなし、同一方向の折り返し・並走往復を禁止 | `実装済` | `route-engine.js`: `getSameLineParallelCorridors`, `getSameLineParallelEdgeMap`, `findLeg`, `searchMarsRoute` | `[P1-B実装済]` ①`ueno-omiya` コリドー `cSts` 補完（P1-A済）。②`shinkansen-yamagata`（奥羽本線 10区間）および `shinkansen-akita`（田沢湖線・奥羽本線 5区間）との並行同一線重複判定を実装。③長与支線（`kyushu-nagasaki-nagayo`）は旅規第16条の2第1項第5号上別線扱いであることを確認・回帰テスト化済。 |
| `A-03` | 新幹線と並行在来線の条件付き別線扱い15区間（旅規第16条の2 第2項） | 三島〜静岡・名古屋〜米原・新大阪〜西明石・福山〜三原・三原〜広島・広島〜徳山・福島〜仙台・仙台〜一ノ関・一ノ関〜北上・北上〜盛岡・熊谷〜高崎・高崎〜越後湯沢・長岡〜新潟・博多〜久留米・筑後船小屋〜熊本の15区間は、途中駅発着または途中駅での他線接続時に限り別線扱い | `実装済` | `route-engine.js`: `getSameLineParallelCorridors` (`isParagraph2: true` 15区間), `evaluateParagraph2Conditions`, `searchMarsRoute` | `[P2/Part2実装済]` `evaluateParagraph2Conditions` を `searchMarsRoute` の一筆書きバックトラック（結合重複チェックおよびコリドー衝突解消）へ組み込み、条件不成立時（例: `名古屋→米原→名古屋`・`新大阪→西明石→新大阪`）も迂回一筆書きルートを自動探索可能化。 |
| `A-04` | 完全別線扱い（東京〜熱海）と新下関〜博多間の新在直接乗継打切り（旅規第16条の3・第68条第4項第3号） | 2026年3月14日改定で東海道新幹線（東京〜熱海）は東海道本線と完全別線扱い（運賃別計算・選択乗車不可・両線往復可）。一方、山陽新幹線（新下関〜博多）は他社別線扱いとなり、新下関〜小倉または小倉〜博多での新在直接乗継は1枚の片道乗車券として打切り（選択乗車対象外） | `実装済` | `route-engine.js`: `TOKAIDO_SHINKANSEN_SEPARATE_STATIONS`, `corridorDefs`, `searchMarsRoute` (`parallelRuleBadges`); `optimizer-engine.js`: `isSeparateShinkansenBypassPair` | `[Part2実装済]` `parallelRuleBadges` から第16条の3区間（`新下関〜小倉`, `小倉〜博多`）を除外して `選択乗車可` 誤バッジを抑止し、`isSeparateShinkansenBypassPair` に `小倉〜博多`・単独駅連絡ペアを追加して近郊バイパス時 `要特急券` を明示。 |
| `A-05` | 分岐駅を通過する列車に乗車する場合の特例（旅規第160条の4 全45区間） | 例：代々木〜新宿（中央線・山手線）、金山〜名古屋（中央線・東海道線）、西小倉〜小倉（日豊線・鹿児島線）等、分岐駅を通過する列車に乗車し分岐先駅まで往復する区間のキロ数除外・区間外乗車特例（※日暮里〜上野は `A-06` 側） | `実装済` | `data/fare-rules-data.js`: `BRANCH_PASS_EXEMPTIONS` (45区間); `data/official-kilos.js`; `route-engine.js`: `detectBranchAndTurnaroundExemptions`, `searchMarsRoute`; `fare-engine.js`: Stage 3 Step 2; `optimizer-engine.js`: `canStopoverAll`; `tests/run-tests.js`: `validateExemptionOneWayKms` | `[監査修正済]` 全45区間＋新幹線停車駅（基準規程第43条の2対象2区間含む）を実装。`official-kilos.js` の海田市〜広島(6.4km)・北宇和島〜宇和島(1.5km)・東神奈川〜横浜(1.8km)の誤記修正および `oneWayKm` 全件自動照合を `tests/run-tests.js` へ組み込み済。 |
| `A-06` | 特定の列車による折り返し・分岐区間・小倉〜門司港の区間外乗車（旅規第160条の2・第160条の5・第160条の6） | 第160条の6の指定列車15区間に加え、第160条の2（日暮里〜東京、日暮里/鶯谷〜上野、品川〜大崎、鶴見/新川崎〜武蔵小杉、鶴見/新子安/東神奈川〜横浜、武蔵白石〜安善、今宮〜新今宮、松島〜塩釜、宇多津〜坂出の全11系統）および第160条の5（門司〜小倉/門司港間・小倉駅以外下車不可）で折り返し・区間外乗車を認める特例 | `実装済` | `data/fare-rules-data.js`: `SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS` (15区間), `ARTICLE_160_2_EXEMPTIONS` (11系統), `ARTICLE_160_5_EXEMPTIONS`; `data/official-kilos.js`; `route-engine.js`: `detectBranchAndTurnaroundExemptions`, `isRuleEndpointsAllowedForRoute`, `searchMarsRoute`; `fare-engine.js`: Stage 3 Step 2 (`ruleId: 'A-06'`) | `[P11厳密化済]` 15区間マスタ・第160条の2（11系統）・第160条の5を実装。P11にて `ARTICLE_160_2_EXEMPTIONS` の各号（第2号a/b・第3号・第4号・第5号・第6号a・第8号・第9号・第11号）へ `allowEndpointIds`・`requiredEndpointIds`・`requiredEndpointPair`・`sideANeighborNames`/`sideBNeighborNames` を条文通り補完し、`isRuleEndpointsAllowedForRoute` で発着ペア/必須端駅制約を検証済。 |
| `A-07` | 選択乗車・う回乗車（旅規第157条第1項・第158条・第160条第2項・第16条の2第1項） | 並行する新幹線・在来線（第16条の2対象区間）、第157条第1項の在来線指定区間（辰野〜塩尻・相生〜東岡山・向井原〜伊予大洲・居能〜小野田・新山口〜宇部・喜々津〜浦上・名古屋〜岐阜/岐阜羽島等）、および第158条の第69条特定区間別経路う回乗車、ならびに第160条第2項の太線区間内・東京〜上野間東北新幹線う回不可を厳密区別する | `実装済` | `route-engine.js`: `searchMarsRoute` (`parallelRuleBadges` 内 `optional-riding` / `detour-riding` / `art160-2-no-shinkansen-detour` 判定, `CONVENTIONAL_OPTIONAL_RIDING_CORRIDORS`, `ARTICLE_158_DETOUR_CORRIDORS`) | `[P4-B実装済]` 誤登録 `横浜〜大船` を撤去し、第69条9区間を第158条 `う回乗車可`（`type: 'detour-riding'`）へ分離。在来線第157条6区間＋第23号 `名古屋〜岐阜・岐阜羽島`（`{金山,尾頭橋,名古屋}⇔{岐阜,岐阜羽島}`除外）を実装し、第16条の2第1項詳細文言分離および第160条第2項太線内東京〜上野東北新幹線う回不可バッジに対応済。 |
| `A-08` | 共用新幹線区間（東北・上越・北陸・山形・秋田）の扱いと営業キロ | 東北・上越新幹線（東京〜大宮）、北陸新幹線（大宮〜高崎）の線路共用、および山形（福島〜新庄）・秋田（盛岡〜秋田）のミニ新幹線在来線扱い（奥羽本線・田沢湖線） | `実装済` | `data/fare-rules-data.js`: `MINI_SHINKANSEN_LINE_IDS`, `isRuleShinkansenSegment`, `isLocalLineSegment`; `route-engine.js`: `SHARED_SHINKANSEN_EXCLUDE_STATIONS`, `buildMarsTicketViaString`, `getSameLineParallelCorridors`, `parallelRuleBadges`; `fare-engine.js`: `evaluateSuburbanArea` | `[P1-B/Part2実装済]` 運転系統上の `isShinkansen` と規則上の新幹線（`isRuleShinkansenSegment`）を分離し、秋田新幹線（盛岡〜大曲＝地方交通線・大曲〜秋田＝幹線）換算、山形新幹線の仙台近郊扱い、マルス印字を実装。また同一線路であるミニ新幹線に `選択乗車可` バッジを出さないよう `parallelRuleBadges` を是正。 |

---

### B. 営業キロ補正・短縮特例

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `B-01` | 特定区間を通過する場合の最短キロ・岩徳線経由計算（旅規第69条 全9区間＋第3項） | 大沼〜森、日暮里〜赤羽、赤羽〜大宮、品川〜鶴見、東京〜蘇我（〇総武・外房/迂回京葉）、山科〜近江塩津、大阪〜天王寺、三原〜海田市（65.0km）、岩国〜櫛ケ浜の9区間（端駅発着含む「A以遠とC以遠の相互間」・通過時指定方面条件・第9号ただし書含む）、および第69条第3項（山陽新幹線 新岩国以遠⇔徳山以遠の新幹線経由時における岩徳線43.7km地方＋山陽本線3.4km幹線＝47.1km経由計算）で短縮計算する | `実装済` | `data/fare-rules-data.js`: `ARTICLE_69_CORRIDORS` (`endAspectNeighbors`); `fare-engine.js`: `evaluateArticle69Rules`, `evaluateSteps2to4`; `optimizer-engine.js`: `estimateSubFare` | `[P11厳密化済]` P11にて第69条第1項「以遠」に基準端駅自身の発着を含める条文準拠へ是正し、端駅通過時のみかっこ内指定方面（`endAspectNeighbors`）を検証。さらにスパン内全セグメントの `detourLineIds` 所属検証を追加し、迂回線外の大回り経路での誤適用を防止済。 |
| `B-02` | 東京付近特定区間（太線区間）を通過する場合の最短キロ計算（旅規第70条第1〜4項） | 山手線・赤羽線・東北（東京〜赤羽）・中央（神田〜代々木）・総武（御茶ノ水・東京〜錦糸町）の太線区間外相互発着時、区間内を最短営業キロで計算（2026年3月改定で東海道新幹線 東京〜品川は除外）。さらに第70条第2項（蘇我以遠⇔大久保/三河島/川口/北赤羽以遠の京葉線経由時）、第70条第3項（東海道新幹線東京〜品川経由で太線区間を通過する他経路乗車時）、および第70条第4項（東海道新幹線経由＋京葉線八丁堀〜千葉みなと発着時実乗計算）を適用 | `実装済` | `data/rules/rules-distance-specials.js`: `RULE_70_STATION_NAMES`; `fare-engine.js`: `evaluateArticle70Rules` (`article70Paragraph3Applied`), `evaluateSteps2to4`; `route-engine.js`: `buildMarsTicketViaString` | `[P4-B/P7実装済]` 第70条第1項・東海道新幹線除外・赤羽境界補正、第70条第2項・第4項に加え、P7にて第70条第3項の明示判定・適用トレース（`article70Paragraph3Applied`・ラベル「東京付近特定区間通過最短計算（旅規第70条第3項）」）を拡充済。 |
| `B-03` | 大都市近郊区間内のみを利用する場合の最短経路計算（旅規第157条第2項・第156条第2号・別表第2号、5エリア） | 東京・大阪・福岡・仙台・新潟の5近郊区間内完結時は経路にかかわらず最安経路の運賃を適用（発着同一駅は発売不可） | `実装済` | `fare-engine.js`: `SUBURBAN_DEFINITION`, `buildSuburbanStationSets`, `evaluateSuburbanArea`, `evaluateRouteFareAndRules` (Stage 3 Step 1 最短セグメント置換) | `[2026-03-14公式準拠]` 東京（信越線 篠ノ井〜長野追加）・大阪（紀勢線 和歌山〜和歌山市および播但線 姫路〜寺前除外）・福岡（山陽線 下関〜門司除外、日田彦山線 城野〜添田、博多南線追加）・新潟（上越線 小千谷〜宮内、羽越線 新津〜村上）・仙台（奥羽本線 福島〜新庄の特別急行列車＝山形新幹線除外、在来線のみ近郊内）を条文完全一致化。 |
| `B-04` | 大都市近郊区間と新幹線の関係（新幹線1区間利用による特例解除の条件） | 東京・仙台・新潟・福岡近郊区間では並行新幹線が原則除外されるため新幹線利用で特例解除。一方、大阪近郊区間（旅規第156条第2号ロ・JR西日本公式案内）では**山陽新幹線「新大阪〜西明石」のみ除外**され、**東海道新幹線「米原〜新大阪」および山陽新幹線「西明石〜相生」は近郊区間に含まれる**（特例解除されない） | `実装済` | `fare-engine.js`: `OSAKA_INCLUDED_TOKAIDO_SHINKANSEN`, `OSAKA_INCLUDED_SANYO_SHINKANSEN`, `evaluateSuburbanArea` | `[P1-A実装済]` `evaluateSuburbanArea` が大阪近郊区間の新幹線特例（東海道新幹線 `米原〜新大阪`・山陽新幹線 `西明石〜相生` は近郊区間内として非解除、`新大阪〜西明石` のみ近郊区間外・解除対象）に厳密準拠（`optimizer-engine.js` 側も整合済）。 |
| `B-05` | 経路外・未登録路線フォールバック（直線距離概算）の有無・公式営業キロ整合 | 全JR区間の営業キロが公式データに基づき登録され、概算（直線距離フォールバック）および実キロ混入・中間駅累計キロ誤りがないこと | `実装済` | `route-engine.js`: `getEdgeDistance` (L420-451), L3092-3100; `data/official-kilos.js` (188路線全登録); `data/rules/rules-riding-exemptions.js`; `app.js`: L8201-8211 | `[2026-12監査修正済]` `xkikeg/ares` および公式値との全隣接駅突合により、`data/official-kilos.js` の93路線・368件（山陽本線新下関〜幡生3.7km、山陽新幹線新下関〜小倉19.0km/博多86.2km、東北新幹線二戸601.0km、上越新幹線営業キロ333.9km、北陸新幹線越前たけふ〜敦賀30.1km/575.6km、九州新幹線川内242.8km、西九州新幹線営業キロ69.6km、信越本線直江津〜新潟136.3km、南武線矢川〜西国立1.3km、紀勢本線・山陰本線・関西本線等）と `rules-riding-exemptions.js` の `oneWayKm` 2件（安積永盛〜郡山4.9km・江北〜肥前浜18.0km）を公式営業キロへ是正。残存差分は2007〜2018年移設区間・`ares`側誤記・`tohoku-main`埼京支線（`北与野-大宮`1.8km上書き済、他は本線共用stationKilos構造上の除外）のみ。全188路線で `isEstimated === false` を確認済。 |

---

### C. 特定都区市内・東京山手線内

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `C-01` | 特定都区市内および大阪起点特例（旅規第86条・第88条・第89条・第187条第6号） | 11都市発着で中心駅営業キロ200km超の場合の中心駅計算（第86条横浜市内・新横浜新幹線特例／単独駅発着特例／第86条第2項東京〜品川・道場除外、神戸市内 和田岬含む全19駅・広島市内 下祇園/下祗園含む全39駅）。加えて第88条および第89条を適用 | `実装済` | `data/rules/rules-distance-specials.js`: `SPECIFIC_CITY_ZONES`; `fare-engine.js`: `isStationInZone`, `evaluateZoneRules`, `stripAndReplaceZoneEndpoint`, `evaluateRouteFareAndRules`; `app.js`: `renderMarsTicket`, `exportMarsTicketPng` | `[P4-B/Part2/P7/P8実装済]` 異なる特定都区市内相互発着 `bothCenterKm > 200.0`、`東京〜品川`保護、第88条経由限定、神戸市内`和田岬`補完・`祗/祇`正規化（全12ゾーン1次ソース照合過不足0件）に加え、P8にて尼崎複数回通過時の第88条/第89条探索位置（発側 `indexOf`／着側 `lastIndexOf`）の往路・復路対称化を完了。 |
| `C-02` | 東京山手線内（旅規第87条：100km超〜200km以下判定、中心駅計算・第2項） | 東京山手線内発着で中心駅（東京）基準の営業キロが100km超〜200km以下の場合、東京駅発着として運賃計算（東京〜品川間東海道新幹線含む） | `実装済` | `data/fare-rules-data.js`: `SPECIFIC_CITY_ZONES.yamanote`; `fare-engine.js`: `evaluateZoneRules` | 第87条第2項（東京〜品川間東海道新幹線時の山手線内適用）を保護し、近郊区間最短置換後セグメント上で `100km < km <= 200km` を評価。 |
| `C-03` | ゾーン再通過時の適用除外および第160条の3第2項免除（旅規第86条・第87条ただし書・第160条の3第2項） | ゾーン発（または着）後、一旦ゾーン外へ出て再び同ゾーン内に進入・通過（`IN→OUT→IN` の片道発着等）する場合は特例を適用しない。ただし第160条の3第2項（横浜市内：鶴見〜新川崎・武蔵小杉〜羽沢横浜国大、大阪市内：塚本〜尼崎〜加島および加美〜久宝寺〜新加美）は通過再進入扱いから除外する | `実装済` | `fare-engine.js`: `isStationInZone`, `buildEffectiveInZoneMask`, `getZoneTransitions`, `isZoneReentry`, `calcDeptBorder`, `calcDestBorder`, `evaluateZoneRules` | `[P4-B実装済]` `buildEffectiveInZoneMask` により横浜市内（鶴見〜新川崎・武蔵小杉〜羽沢横浜国大）および大阪市内（塚本〜尼崎〜加島、加美〜久宝寺〜新加美）を連続ゾーン内扱いとし、再進入誤判定と境界駅誤検出を解消済。 |
| `C-04` | 境界駅〜中心駅の営業キロマスタ（`BORDER_TO_CENTER_KILOS` 網羅性・欠落） | 各ゾーンの境界駅〜中心駅間の公式営業キロ（在来線・新幹線別）を正確に保持すること | `実装済` | `fare-engine.js`: `BORDER_TO_CENTER_KILOS` (72件), `getBorderToCenterDistance`; `tests/run-tests.js`: `validateBorderToCenterKilos` | `[P1-A/Part2実装済]` `yokohama::nagatsuta` (`19.7`) / `yokohama::shin-yokohama` (`7.9`) と神戸市内コメント（`中心駅: 神戸`）を修正し、`tests/run-tests.js` にグラフ最短距離との全件自動照合テストを組み込み済。 |
| `C-05` | ゾーン適用時の会社別・幹地別営業キロ振り替え（東京〜品川の東海道新幹線境界・地方交通線除外） | ゾーン適用時は実乗車区間を除去し、境界駅〜中心駅間のキロを所属会社別・幹線別キロへ計上（東京都区内品川〜東海道新幹線はJR東海） | `実装済` | `fare-engine.js`: `ZONE_COMPANY_MAP`, `stripAndReplaceZoneEndpoint` | 品川境界＋東海道新幹線時のJR東海振替に加え、P0でゾーン内実乗区間の除去を会社別キロだけでなく `effectiveTrunkKm`/`effectiveLocalKm` にも同期反映（例：`東京→古市橋` で可部線4.8km除去、`東京→呉→広島` の第69条跨ぎでも誤差ゼロ）。 |
| `C-06` | 発着が同一ゾーンで一旦外に出て戻る場合の扱い | 発着が同一の特定都区市内／山手線内で一度外に出て戻る（`IN→OUT→IN`、例：`東京→郡山→いわき→錦糸町`）場合の特例適用・中心駅基準計算 | `実装済` | `fare-engine.js`: `evaluateZoneRules`, `evaluateRouteFareAndRules` (Stage 3 Step 1 -> Step 5) | Stage 3 Step 1（近郊区間最短置換）後に `IN→OUT→IN` の3遷移と `postArt70Km + deptDelta + destDelta` を評価するため、近郊区間内大回りは最短運賃、近郊区間外経由200km超のみ双方都区市内が正しく適用される。 |

---

### D. 運賃計算・路線区分・各種割引

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D-01` | 幹線・地方交通線の区分と換算キロ・地方単独専用運賃表（旅規第14条の2/3・第77条の6〜8・第84条・別表第1/2号） | 公式別表第1号（87路線）に基づき幹線・地方交通線を厳密区分。地方交通線は10km以下固有表、混在時および四国・九州地方単独は1.1倍換算キロ、本州3社・北海道地方単独11km以上は第77条の6〜8専用表＋別表第2号イの4〜6特定額で計算する | `実装済` | `data/rules/rules-network.js`: `LOCAL_LINE_IDS` (88線区ID / 87公式路線完全一致), `isLocalLineSegment`; `data/rules/rules-fare-tables.js`: `LOCAL_UNDER_10KM_TABLES`, `LOCAL_OVER_10_BASE_BRACKETS`, `EAST_LOCAL_SPECIAL` (26区分), `HOKKAIDO_LOCAL_OVER_100_SPECIAL`, `calculateLocalOnlyOver10Fare`; `fare-engine.js`; `optimizer-engine.js` | `[P7完全準拠]` 別表第1号87路線と100%突合（誤登録9路線除外、`ako-line`/`hokkaido-kaikyo`追加、宗谷線/筑豊線境界分割撤廃）。別表第2号イの4切上げ式 `(t*10)/11`、イの5・イの6全26区分を完全一致化済。 |
| `D-02` | 本州3社・三島3社の運賃表および長距離賃率計算（第77条の2/3/4/5・別表第2号イ〜イの3） | 東・海・西・北・四・九の6社運賃表・長距離対キロ賃率式および別表第2号イ（北海道2区分）・イの2（東日本14区分・1001km超8区分含む）・イの3（九州33区分）特定額による計算 | `実装済` | `data/rules/rules-fare-tables.js`: `JREAST_BASE_FARE_TABLE`, `EAST_MAIN_SPECIAL_FARES` (14区分), `HOKKAIDO_MAIN_SPECIAL_FARES` (2区分), `KYUSHU_MAIN_FARE_TABLE`, `KYUSHU_MAIN_SPECIAL_FARES` (33区分), `lookupRangeSpecialFare`, `calculateBaseFare`; `fare-engine.js` | `[P7完全準拠]` 1次ソース別表第2号イ（2区分）・イの2（14区分）・イの3（33区分）全特定額を `lookupRangeSpecialFare` で統合し、整数消費税演算 `base + (base / 10)` とともに `data/rules/rules-fare-tables.js` へ一元化済。 |
| `D-03` | 跨線利用時の通算加算方式（旅規第85条第1項 差額算出） | 複数社を跨ぐ場合、全社合算キロの本州3社基準額に、JR東日本・北海道・四国・九州の自社線内乗車区間（幹地別・10km以下・地方単独・混在）の単独運賃から同一キロ本州3社基準額を控除した差額を加算 | `実装済` | `fare-engine.js`: `calculateCompanyAddOn`, `computeSegmentBreakdown`, `evaluateSteps2to4`, `stripAndReplaceZoneEndpoint`, `calculateBaseFare`, Stage 4; `optimizer-engine.js`: `estimateSubFare`; `tests/run-tests.js`: `validateArt85AddOnRules` | `[2026-12是正済]` JR九州（第85条第1項第4号ロ・ハただし書）に加え、JR四国（第3号ロ: `第81条の4 − 第81条`）およびJR北海道（第1号ハ: `第81条の2 − 第81条`）の幹地混在 `roundedTotal <= 10` 分岐を条文通りの `giseiTotalKm` 基準へ是正。東日本（第2号ハ(ロ)）のみ営業キロ10km以下表差額を維持。 |
| `D-04` | 電車特定区間（C表）・特定区間運賃（別表第2号イの7 全233区間）・加算運賃・第79条の2・第80条・バリアフリー料金 | 電車特定区間C表、JR西日本第78条第2項・第80条、東海道新幹線東京〜品川第79条の2（170円）、第85条の2/3加算運賃6区間、JR西日本・東海BF料金+10円（第140条・第79条第2項逆転防止調整）、および別表第2号イの7全233区間（最短在来線距離±0.1km一致時限定・非近郊時も可・BF+10円後加算） | `実装済` | `data/rules/rules-fare-tables.js`: `SPECIAL_SECTION_FARES` (233区間), `findSpecialSectionFare`, `matchesSpecialSectionDistance`, `WEST_DENSHA_TOKUTEI_TABLE`, `WEST_DENSHA_TOKUTEI_STATIONS`, `evaluateWestDenshaAndArt80`, `findArticle80SpecialFare`; `fare-engine.js`: Stage 4 (`collectOutFaresFromEndpoint`); `optimizer-engine.js` | `[Part2/P7/P8実装済]` 別表第2号イの7全233区間（`山崎〜神戸`1100円是正、`三宮→三ノ宮`正規化）、最短営業キロ一致判定、`optimizer-engine.js` 同期に加え、P8にてJR東海第79条第2項BF逆転防止調整を発駅・着駅双方の外方独立BFSへ是正し往路・復路対称化。 |
| `D-05` | 小児運賃・学生割引（旅規第28条・第74条第4項・第74条の2：100km超判定基準・端数処理） | 小児は大人運賃（加算運賃＋バリアフリー料金合算額）の半額（10円未満切捨）、学割は基準営業キロ100km超で合算額の2割引（10円未満切捨） | `実装済` | `fare-engine.js`: `evaluateRouteFareAndRules` (`evalBasisKm`, `isStudentEligible`, `childFare`, `studentFare`) | 加算運賃・バリアフリー料金合算後に小児折半・学割2割引（各10円未満切捨て）を計算する公式順序に完全準拠（例: 東京〜品川 180円→小児90円）。 |
| `D-06` | 往復割引（2026年3月廃止への対応） | 2026年3月13日限りで往復乗車券・往復割引（601km以上1割引）を完全廃止 | `実装済` | `fare-engine.js`: 往復割引なし; `optimizer-engine.js`: `findCheapestTicketPlan`; `app.js`: `renderCheapest` | `[Part2実装済]` 運賃を片道運賃×2で計算することに加え、`optimizer-engine.js`（`summaryNote`/チケットラベル/`typeName`）および `app.js` バッジの表記を「片道乗車券（2枚）」「片道×2」へ全面統一。 |
| `D-07` | 運賃改定による各種特例・端数処理（10円単位切上/切捨/四捨五入・バリアフリー料金） | 営業キロ1km未満切上、地方線換算キロ小数第1位未満四捨五入、長距離賃率額×1.1の10円未満四捨五入、加算+BF合算後の小児/学割10円未満切捨、JR東日本BF廃止・JR西/海BF+10円 | `実装済` | `fare-engine.js`: `Math.ceil`, `Math.round(localKm * 1.1 * 10) / 10`, `Math.round((calcBase * 1.10) / 10) * 10`, `Math.floor(... / 10) * 10` | 第14条の2第2項の換算キロ端数処理・第77条四捨五入・第74条の2小児/学割端数処理・JR東日本BF0円およびJR西日本/東海BF+10円（第140条）が公式規則通りに実装されている。 |

---

### E. 効力・マルス券面・発券制限

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `E-01` | 有効期間日数（旅規第154条・第8条：1km未満切上げ・近郊区間完結時の当日限り） | 1km未満切上げ（`Math.ceil(km)`）後、100km以下および大都市近郊区間内完結は当日限り（1日）、101〜200kmは2日、以降200kmごとに+1日（特定都区市内・山手線内適用時は中心駅基準キロ） | `実装済` | `fare-engine.js`: `calculateValidityDays` | `[監査修正済]` 第8条に基づく `const ceilKm = Math.ceil(km)` を適用し、`200.1〜200.9km`（例：`東京→藤枝` 200.3km）が3日間有効になるよう境界バグを修正済。 |
| `E-02` | 途中下車可否（旅規第156条） | 100km以下・近郊区間完結・特定都区市内/山手線内各駅・分岐駅特例区間内・一周発着駅では途中下車不可、それ以外で有効期間内なら途中下車可 | `実装済` | `fare-engine.js`: `evaluateStopover`, Stage 4 (`evalBasisKm`); `optimizer-engine.js`: `canStopoverAll`; `app.js`: L8027-8039 | `[P1-A/B・Part2実装済]` `evaluateStopover` の100km判定基準を `actualRouteTotalKm` から `evalBasisKm`（第88条・第86/87条特例後の運賃計算営業キロ）へ統一し、実乗100km超でも特例後100km以下（例: `新大阪→姫路→香呂` 98.0km）は途中下車不可として整合済。 |
| `E-03` | マルス16経路制限（出札補充券判定） | マルス端末の経路入力上限16経路を超過する場合は出札補充券での手書き発券扱い | `実装済` | `route-engine.js`: `buildMarsTicketViaString`, `searchMarsRoute`; `fare-engine.js`: Stage 4; `optimizer-engine.js`: `populateSliceMarsString`; `cli.js`: `formatFareRules`; `app.js`: `renderMarsTicket` | `[P12実装済]` 実マルス6-d規則準拠へ刷新。第69/70条最短補正・中央東統合・特殊経由線展開後かつ分岐駅通過特例除外**前**のラン列（特定都区市内先頭/末尾除外・連続新幹線統合・東京乗換1回加算・非印字支線/第70条内路線含む）で `marsRouteCount` と `isMarsIssuable`（`<= 16`）を算出。 |
| `E-04` | マルス経由印字ルール（略称、中央東統合、第70条3区分省略、第69条補正、都区市内・大阪新大阪省略、内浦湾線省略、特殊経由線、非印字支線・同名称重複維持、6経路以上一律略示・末尾カット） | JRマルス券面の経由印字規約に沿った路線分類（`classifyMarsSegment`）、第69条/第70条最短補正、中央東/山手統合、第70条3区分フィルタ、都区市内完結＆特定駅限定新幹線乗換省略、第88条「大阪・新大阪」省略、総称線「内浦湾線」函館線省略、特殊経由線12路線（`applySpecialViaLines`）、非印字支線（桜島線・ガーラ支線等）除去＆別線同名称重複維持、6経路以上一律経由略示（`MARS_LINE_SHORT_NAMES`）＆バイト上限項目単位カット（`splitMarsViaByBytes`） | `実装済` | `data/rules/rules-mars-ui.js`: `MARS_LINE_NAMES`, `MARS_LINE_SHORT_NAMES`, `MARS_OMIT_PRINT_LINE_IDS`, `classifyMarsSegment`, `MARS_SPECIAL_VIA_LINES`, `MARS_SHINKANSEN_CONV_JUNCTIONS`, `calcMarsViaBytes`, `applyMarsShortNames`, `splitMarsViaByBytes`; `route-engine.js`: `getParentStationKilo`, `isInsideParent`, `applySpecialViaLines`, `buildMarsTicketViaString` | `[P12実装済]` 4段階改修＋実マルス経由略示・末尾カット＋残差準拠（品鶴線「新川崎」・都区市内非中心駅維持・大阪新大阪省略・内浦湾線・ガーラ支線・`marsPrintedTokens`/`marsPrintedBytes`）完了。品鶴線（新川崎）・埼京線・東北2・山手2・総武2・予讃海回り等のセグメント細分類、第69条実運賃経路差し替え、第70条通過最短補正＆3区分フィルタ、都区市内非中心駅乗換維持（中心駅＆新大阪/新横浜/新神戸のみ省略）、大阪・新大阪省略、内浦湾線省略、特殊経由線の折り返し2ラン展開/通常通過判定、入力経路6以上での一律短縮略示と85mm(49B)/120mm(75B)超過時の項目単位末尾カットまで完全対応。 |
| `E-05` | 幹在識別記号12桁（東京〜熱海、米原〜新大阪、新下関〜博多） | 券面「乗車券」直下に3区間各4桁（計12桁：`■` 新幹線 / `□` 在来線 / `・` 対象外）の識別記号を印字 | `実装済` | `data/rules/rules-mars-ui.js`: `segmentOverlapsRange`, `buildKanZaiMark`; `app.js`: `buildKanZaiMark`（委譲）; `cli.js`: `computeKanZaiMark`, `formatFareRules`, `formatTicketSummary` | Web券面・PNG出力・`cli.js` JSON出力（`kanzaiMark`）ともに単一真実源で3区間12桁を厳密判定して出力。 |
| `E-06` | 同名駅略号・マルス駅名表記（`MARS_DUPLICATE_STATION_MAP` / `MARS_STATION_DISPLAY_MAP`） | 郡山（(北)/(関)）、福島（(北)/(環)）、大久保（(中)/(陽)/(奥)）等の同名駅に正式線名略号を付与し、マルス券面上の「新函館北斗」表記を「新函館」へ略称化 | `実装済` | `data/rules/rules-mars-ui.js`: `MARS_DUPLICATE_STATION_MAP`, `MARS_STATION_DISPLAY_MAP`; `route-engine.js`: `getMarsStationName`; `app.js`: `getStationMarsName` | `build-data.js` 内の全54同名駅グループの該当駅IDが100% `MARS_DUPLICATE_STATION_MAP` に収録されていることをスクリプト検証済。マルス券面（発着駅・経由印字・PNG・コピー）における `新函館北斗` は `新函館` として印字。 |
| `E-07` | 券サイズ（85mm / 120mm / 補充券）・印字バイト上限末尾カット・6社地紋 | 接続駅符号数（11以上で120mm、山陽新幹線「神戸」は西明石以西跨ぎ時のみ加算）および16経路制限（17以上で出札補充券）による券種判定、85mm(49B)/120mm(75B)超過時の項目単位末尾カット＆手書き追記対象分離（補充券はカットなし）、発売社に応じた6社地紋（E/C/W/北/S/K）表示 | `実装済` | `route-engine.js`: `buildMarsTicketViaString`; `fare-engine.js`: `evaluateRouteFareAndRules`; `optimizer-engine.js`: `populateSliceMarsString`; `cli.js`: `formatFareRules`; `app.js`: `MARS_COMPANY_MARKS`, `getMarsJimonDataUri`, `getStationCompanyKey`, `getTicketIssuingCompanyKey`, `renderMarsTicket`, `exportMarsTicketPng` | `[P12実装済]` 85mm/120mm/出札補充券の判定を `marsConnectionCodeCount`（6-a準拠・新神戸止まり除外）へ刷新し、`marsPrintedString`（印字文字列）・`marsPrintedTokens`・`marsPrintedBytes`・`marsOverflowTokens`（手書き追記対象）・`marsUsedShortNames`（6経路以上一律短縮フラグ）を全エンジン・CLI・UI（85mm/120mm実寸比券面＋ツールチップ全文＋手書き追記対象警告）へ同期。 |

---

### F. 最適化エンジン（最安きっぷ・分割購入）と規則の整合

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `F-01` | 分割購入DP（`findOptimalSplitTickets` / `findAllSplitPatterns` / `evaluateManualSplitAtStations`）の概算運賃と厳密運賃の乖離リスク | 経路上の各駅で分割購入した合算運賃の最安探索（パレート最適・0分割〜最大分割の厳密単調減少段階および同額複数パターン列挙・任意途中駅（最大50駅・51枚構成）での手動複数区間分割比較・`stopoverRanges` による途中下車し放題区間制約付き最適分割・特定都区市内/東京山手線内適用範囲を加味した境界駅自動調整）が、第69/70条・特定都区市内・特定区間運賃233区間（最短営業キロ検証含む）・加算運賃・バリアフリー料金・第80条・第85条会社別幹地キロ差額・地方単独表・発売不可区間・第156条途中下車可否を反映した厳密運賃と一致すること | `実装済` | `optimizer-engine.js`: `prepareSplitSearchContext`, `snapSplitBoundariesToZones`, `refineSplitBoundariesLocally`, `findOptimalSplitTickets`, `findAllSplitPatterns`, `evaluateManualSplitAtStations`, `evaluateManualSplitAtStation`, `buildExactSubTicket`, `resolveStopoverRanges`; `data/rules/rules-fare-tables.js`: `matchesSpecialSectionDistance`; `app.js`: `renderSplitModalManualResult` | `[P3/P4-B/監査/P7/分割比較拡充/途中下車し放題区間制約/ゾーン境界自動調整実装済]` `estimateSubFare` へ会社別幹地キロ累積和、別表第2号イ〜イの6・イの7全233区間＋在来線最短営業キロ一致検証（`matchesSpecialSectionDistance`）を同期済。さらに `findAllSplitPatterns`・`evaluateManualSplitAtStations`・`stopoverRanges` に加え、`snapSplitBoundariesToZones` により着側（`destZoneApplied`）/発側（`deptZoneApplied`）の特定都区市内（第86条）・東京山手線内（第87条）適用時に合計運賃が厳密に安くなる場合のみ分割境界を連続ゾーン最外端駅へ自動調整（安全ガード・手動分割 `adjustForCityZones` オプション・UI注記・重複排除キー同期）済。 |
| `F-02` | 延長先買い（101km超え・近郊区間脱出）の適法性・前途放棄の扱い | 目的地の手前で途中下車したい場合に、101km超または近郊区間外の駅まで通し購入して目的地で前途放棄下車する手法の適法性・正確性 | `実装済` | `optimizer-engine.js`: `canStopoverAndDrop`, `evaluatePlanMetrics`, `collectBranchNonStopoverSet`, `findExtensionTargets`, `findCheapestTicketPlan` | `[P3/2026-03-14実装済]` ①`canStopoverAndDrop(routeResult, midStops, dropId, stations)` により「途中下車駅は可」「最終降車駅は着ゾーン内なら前途放棄・回収扱いとして許可」を厳密分離判定。②`evaluatePlanMetrics` および `topPlans` 整理でも `ticket.role === 'extension'` 時は `canStopoverAndDrop` を使用し `preferStopover` で `stopoverTier = 2` を正しく評価。 |
| `F-03` | 新幹線1区間組み込みによる近郊区間解除（要特急券区間と在来線乗車可区間の扱い） | 近郊区間内完結で100km超時に、近郊区間から除外されている新幹線区間を1区間挟んで途中下車可能にする戦略（東京〜熱海・小倉〜博多および新幹線単独駅連絡ペアは並行在来線代用不可＝要特急券、その他は同一線扱い＝在来線乗車可。大阪近郊区間では `新大阪〜西明石` のみ除外対象） | `実装済` | `optimizer-engine.js`: `SUBURBAN_BYPASS_SHINKANSEN_PAIRS`, `isSeparateShinkansenBypassPair`, `getShinkansenBypassDetails`, `findSuburbanBypassesWithShinkansen` | `[P1-A/Part2実装済]` `SUBURBAN_BYPASS_SHINKANSEN_PAIRS` の駅ID実在化（`st-h22od` 統一）、`京都〜新大阪` 除外、および `isSeparateShinkansenBypassPair` への `小倉〜博多`（第16条の3）＋新幹線単独駅連絡ペア（`新大阪〜新神戸`, `仙台〜白石蔵王`, `新潟〜燕三条`）追加に対応済。 |

---

### G. 意図的対象外スコープ（明示的除外）

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・除外理由 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `G-01` | 定期乗車券・回数乗車券・特別企画乗車券 | 通勤/通学定期券・回数券・週末パス等の企画券の運賃計算および特例除外 | `対象外` | 該当実装なし | 本アプリは普通乗車券（片道マルス券）特化のため明示的に除外（`fare-engine.js:4`）。 |
| `G-02` | 新幹線/特急料金・グリーン料金等の料金本体 | 特急券・指定席券・グリーン券の距離帯別料金および乗継割引等 | `対象外` | `optimizer-engine.js`: L1179, L1358, L2630（完全別線比較用の固定870円のみ参考加算） | 運賃（乗車券）計算特化アプリのため料金本体は対象外。ただし別線新幹線バイパス比較用概算870円のみ例外的に参照。 |
| `G-03` | 会社線（私鉄・第三セクター・BRT等）連絡運輸・通過連絡運輸 | 並行在来線三セク（IGR・青い森・しなの・えちごトキめき等）や私鉄との連絡運賃・通過連絡特例 | `対象外` | `build-data.js`（JR 188路線のみ収録） | 会社線データを持たずJR線完結のみを対象としている（分断区間は `optimizer-engine.js:1615` で新幹線救済）。 |
| `G-04` | 連続乗車券・ICカード専用運賃 | 2026年3月廃止の連続乗車券、およびJR東日本・西日本・九州等のICカード1円単位運賃 | `対象外` | 該当実装なし | 連続乗車券は制度廃止済、IC運賃は紙のマルス普通乗車券仕様とは別体系のため除外。 |

---

## 3. 処理パイプラインの現状分析と整備状況

### 3.1 P0完了後の計算フロー（Stage 3 単一方向パイプライン化済）

Phase P0 により、`route-engine.js` に分断されていた第70条短縮計算および数値上書きのみの `directShortestKm` ロジックを `fare-engine.js` の Stage 3 単一方向パイプラインへ統合・一本化した。

```mermaid
flowchart TD
    Start["入力: deptId, viaIds, destId, options"] --> S1["Stage 1-2: 経路探索・重複判定<br/>route-engine.js: searchMarsRoute / findLeg<br/>・第16条の2 第1項/第2項・第68条重複判定<br/>・第160条の4/6 分岐駅・特定列車控除抽出<br/>・directShortestSegments 取得"]
    S1 --> S3["Stage 3: 営業キロ補正パイプライン (fare-engine.js: evaluateRouteFareAndRules)<br/>1. 近郊区間完結判定 → 最短経路 shortestSegments へ作業セグメント置換<br/>2. 分岐駅・特定列車控除反映 (evaluateSteps2to4)<br/>3. 旅規第69条 最短キロ・幹地別/会社別調整 (evaluateArticle69Rules)<br/>4. 旅規第70条 太線区間短縮 (evaluateArticle70Rules: 分岐+第69条重複除外)<br/>5. 旅規第86/87条 特定都区市内/山手線内 (evaluateZoneRules + stripAndReplaceZoneEndpoint)<br/>→ appliedRules トレース記録"]
    S3 --> S4["Stage 4: 会社別配分・地方交通線換算・特定運賃・運賃決定<br/>・幹線+地方×1.1換算キロ / JR西 C・D表 / 学割(evalBasisKm) / 有効期間 / 途中下車"]
    S3 --> S5["Stage 5: マルス経由文字列生成<br/>route-engine.js: buildMarsTicketViaString<br/>・中央東統合 / 第70条省略 / ゾーン省略"]
    S4 --> End["結果返却 & app.js / cli.js / optimizer-engine.js 描画"]
    S5 --> End
```

### 3.2 P0で解消したルール間の干渉・二重控除・順序不整合

以下の6項目のうち #1〜#5（および `#6` のうち `buildExactSubTicket` での第70条自動評価）は **Phase P0 にて解消済**。

1. **【解消済】第70条 × 第69条の二重控除（`fare-engine.js: evaluateArticle70Rules`）**
   - Step 3（第69条）の適用区間（`startSegIdx..endSegIdx`）を Step 4（第70条）へ引き渡し、ブロック内重複分を除外することで、`千葉 → 尾久 → 大宮`（`fareKm = 66.1km`）および `千葉 → 尾久 → 新白河`（`fareKm = 221.2km`）の 0.2km 二重控除を解消。
2. **【解消済】第69条 × 特定都区市内の控除消失（`fare-engine.js: evaluateZoneRules`）**
   - Step 5 のゾーン判定へ Step 1〜4 反映済の `postArt70Km` を渡すよう修正し、`東京 → 呉 → 広島` で三原〜海田市の第69条短縮（22.4km：`87.0km → 64.6km`）が保持され `fareKm = 894.2km` となることを検証済。
3. **【解消済】大都市近郊区間最短特例 × 東京山手線内・特定都区市内 × 学割（`fare-engine.js: evaluateRouteFareAndRules`）**
   - Step 1 で `directShortestSegments` に作業セグメントを差し替えてから Step 5（第86/87条）および `evalBasisKm` を評価するため、`品川 → 千葉 → 成田 → 我孫子 → 大宮 → 上野` は `10.4km / 260円 / 学割対象外`、一方最短経路自体が100km超となる `東京 → 横浜 → 八王子 → 高崎 → 小山 → 黒磯` は `163.3km / 東京山手線内 / 3,190円` として正しく判定される。
4. **【解消済】大都市近郊区間最短適用時の会社別キロ・地方交通線・特定運賃のズレ**
   - セグメント単位置換と数値上書き廃止により、`奈良 → 桜井 → 王寺`（大和路線15.4km・C表 `320円`）および `高麗川 → 丹荘`（八高線地方48.8km → 換算 `54km` / `1,040円`）を修正。
5. **【解消済】特定都区市内適用時の `effectiveLocalKm` 未補正（`fare-engine.js: stripAndReplaceZoneEndpoint`）**
   - ゾーン内実乗セグメント除去を会社別キロだけでなく `effectiveTrunkKm`/`effectiveLocalKm` にも適用し、`東京 → 古市橋` で可部線 `4.8km` が除去され `localKm = 0 / fareKm = 894.2km` となることを確認済。
6. **【一部解消・残課題P3】`buildExactSubTicket` での第70条自動評価（`optimizer-engine.js:523`）**
   - `FareEngine.evaluateRouteFareAndRules` 内で第70条を動的評価するため分割切符でも第70条・第69条が自動適用されるようになった（DP表概算 `estimateSubFare` の精度向上は P3 対象）。

### 3.3 5段階パイプライン設計と P0 反映状況

計算処理を以下の5段階パイプラインへ整理した（Stage 3 を P0 で実装完了）。

```text
[Stage 1: 経路探索] ──▶ [Stage 2: 経路成立・重複判定] ──▶ [Stage 3: 営業キロ補正 (P0完了)] ──▶ [Stage 4: 運賃計算] ──▶ [Stage 5: 効力・券面生成]
```

| 段階 | 責務と適用ルール | 入力インターフェース（主要フィールド） | 出力インターフェース（主要フィールド） |
| :--- | :--- | :--- | :--- |
| **① 経路探索**<br>(`PathFinder`) | ・グラフ構築・最短/一筆書き探索<br>・共用新幹線除外<br>・`shinkansenSegments` 展開 | `{ deptId, viaIds[], destId, searchMode, useShinkansen, shinkansenSegments[] }` | `{ fullSegments[], stops[], allStationIds[], hasEstimatedDistance, directShortestSegments[] }` |
| **② 経路成立・重複判定**<br>(`ValidityChecker`) | ・第68条（連続・折り返し・一周・新下関〜博多新在直接乗継打切り）<br>・第16条の2 第1項/第2項・第16条の3<br>・完全別線（東京〜熱海）<br>・第160条の4/6（分岐・折り返し特例） | `{ fullSegments[], stops[], deptId, destId }` | `{ isOneWayTrip, isLoopRoute, hasDuplicate, duplicateStationIds[], branchExemptions[], parallelRuleBadges[] }` |
| **③ 営業キロ補正（P0/P1-A実装済）**<br>(`DistanceCorrector`) | **適用順序を厳密固定**:<br>1. 近郊区間判定（第157条第2項）→ 完結なら `shortestSegments` に置換し以後を評価（5エリア境界・大阪新幹線/山形新幹線例外）<br>2. 分岐駅/特定列車控除反映<br>3. 第69条（`evaluateArticle69Rules` 全9区間・複数回通過）<br>4. 第70条（`evaluateArticle70Rules` `上中里・王子・東十条` 含む全駅）<br>5. 第86/87条（`evaluateZoneRules` + `stripAndReplaceZoneEndpoint` 全12ゾーン、横浜中心駅・単独駅特例・道場除外含む） | `{ fullSegments[], directShortestSegments[], branchExemptions[], isLoopRoute, deptId, destId, graph }` | `{ isSuburbanOnly, suburbanAreaName, totalKm (actualRouteTotalKm), fareBasisKm, effectiveBasisKm, zoneResult, article69Details[], article70ShortenKm, trunkKm, localKm, companyKms, appliedRules[] }` |
| **④ 運賃計算**<br>(`FareCalculator`) | ・第14条の2第2項換算キロ四捨五入・四国210/九州320特例・第77条の10<br>・6社運賃表・三島3社最新賃率・通算加算<br>・JR西電特(C表統合/101km超賃率・第80条)・第79条の2(170円)・第79条特定区間<br>・第85条の2/3加算運賃6区間・第140条BF料金+10円(西/海)・逆転防止調整・小児/学割 | `{ trunkKm, localKm, companyKms, workingSegments[], evalBasisKm, isSuburbanOnly, isLoopRoute }` | `{ isAvailable, fareKm, adultFare, childFare, studentFare, isStudentEligible, appliedSpecialFare, addonFare, appliedAddonFares[], barrierFreeFee, primaryCompany, isInterCompany }` |
| **⑤ 効力・券面生成**<br>(`TicketRenderer`) | ・第154条 有効期間・第156条 途中下車可否（`P1-B済`）<br>・マルス経由印字（ミニ新幹線・全12ゾーン省略汎用化 `[P2済]`）<br>・省略後16経路カウント(`[P2済]`)・120mm・境界駅6社地紋(`[P2済]`) | `{ workingSegments[], fareRules, validityInputs }` | `{ validityDays, stopoverAllowed, stopoverSummary, marsString, marsRouteCount, isMarsIssuable, appliedRules[] }` |

---

## 4. コード監査で発見した不整合・未接続箇所（デッドコード含む）リスト

| No. | 対象ファイル・行番号 | 定数・関数・プロパティ名 | 発見された不整合・欠陥・デッドコードの内容 | 影響度 |
| :--- | :--- | :--- | :--- | :---: |
| 1 | `optimizer-engine.js`, `fare-engine.js` | `canStopoverAll`, `branchExemptions` | **[P1-B解消済]** `canStopoverAll` での `nonStopoverStationIds` 途中下車不可判定（フォールバック含め）・Step 2 `ruleId: 'A-06'`・`tests/golden-cases.json` 回帰テストを検証完了。 | 済 |
| 2 | `fare-engine.js` | `BORDER_TO_CENTER_KILOS` | **[P1-A解消済]** 全12ゾーン（`kitakyushu`/`fukuoka` キー統一・筑肥線除外・実駅ID `st-xxxx` 解決・誤登録削除・`kobe::shin-kobe: 0` 等）72件を再構築し未カバー境界0件を検証済。 | 済 |
| 3 | `data/fare-rules-data.js`, `fare-engine.js` | `ARTICLE_69_CORRIDORS`, `evaluateArticle69Rules` | **[P1-A解消済]** 公式9区間（欠落4区間追加・三原〜海田市 `64.6km`・`櫛ヶ浜` / 東京〜蘇我同距離対応）を揃え、誤登録2区間とオーファン削除、非重複最小スパン複数回通過対応へ刷新。 | 済 |
| 4 | `data/fare-rules-data.js`, `fare-engine.js`, `route-engine.js` | `RULE_70_STATION_NAMES` | **[P1-A解消済]** `FareRulesData.RULE_70_STATION_NAMES` を単一真実源として統合し、`上中里`・`王子`・`東十条` を補完。 | 済 |
| 5 | `route-engine.js` | `ueno-omiya` コリドー `cSts`, ミニ新幹線コリドー | **[P1-A/B解消済]** 上野〜大宮 `cSts` 補完（P1-A）および山形・秋田ミニ新幹線15コリドー追加・長与支線別線確定・美濃赤坂支線整理（P1-B）を完了。 | 済 |
| 6 | `data/fare-rules-data.js`, `route-engine.js` | `LOCAL_LINE_IDS`, `MARS_LINE_NAMES`, `MINI_SHINKANSEN_LINE_IDS` | **[P1-A/B解消済]** `kesennuma-line` 追加＆オーファン削除（P1-A）および秋田新幹線 盛岡〜大曲地方交通線扱い・山形/秋田在来線扱い分離（P1-B）を完了。 | 済 |
| 7 | `fare-engine.js` | `SUBURBAN_DEFINITION`, `evaluateSuburbanArea` | **[P1-A解消済]** 5エリア境界精査（`shinonoi-line` 塩尻〜松本限定・大阪 `sanin-main`/`kansai-west`/`ako-line`）および大阪近郊区間新幹線（`米原〜新大阪`, `西明石〜相生` 非解除／`新大阪〜西明石` のみ解除）を実装。 | 済 |
| 8 | `data/fare-rules-data.js`, `fare-engine.js` | `WEST_DENSHA_TOKUTEI_LINES`, `isDenshaTokuteiOnly`, `calculateBaseFare` | **[P1-A解消済]** 線区判定追加（新幹線除外）・1.1倍換算前判定・`company === 'west'` C/D表の地方線優先適用を実装（他社特定区間運賃は P2）。 | 済 |
| 9 | `fare-engine.js` (`evaluateRouteFareAndRules`) | Stage 3 Pipeline | **[P0解消済]** 近郊区間適用時に最短セグメント置換および `evalBasisKm` の Stage 3 同期を実装。 | 済 |
| 10 | `optimizer-engine.js` | `SUBURBAN_BYPASS_SHINKANSEN_PAIRS`, `buildExactSubTicket`, `estimateSubFare`, `canStopoverAndDrop` | **[P3全解消済]** 大阪近郊 `京都〜新大阪` バイパス除外（P1-A）、厳密評価第70条（P0）、`estimateSubFare` 規則整合・`keySplitIndices` + `exactCache`・`marsRouteCount` 同期・`canStopoverAndDrop` 延長先買い判定を実装（P3）。 | 中 |
| 11 | `cli.js` / `app.js` | `formatFareRules` / `renderMarsTicket` | `[P3完了]` `cli.js` `formatFareRules` に `isAvailable`, `primaryCompany`, `isInterCompany`, `trunkKm`, `localKm`, `eastKm`〜`kyushuKm`, `article69Details` を追加、`app.js` `renderMarsTicket` に `特定区間運賃` ルールタグを表示。 | 低 |
| 12 | `route-engine.js:1609` | `resolveStation` | 同名駅解決のフォールバックが「新幹線駅優先→最初の1件」となっており、同名異駅の意図しない選択を防ぐには常に駅IDまたは都道府県指定が前提となる（`cli.js` は都道府県フィルタ対応済）。 | 低 |

---

## 5. 今後の実装ロードマップ（優先度順）

### Phase P0: 基盤整理・重大運賃/判定バグ修正（✅ 完了）
1. **ゴールデンテスト基盤の構築（完了）**:
   - `tests/golden-cases.json` および `tests/run-tests.js` を構築（`Active Regression: 44 / 44 PASS`, `XFAIL: 9 / 9` 継続追跡中）。
2. **Stage 3 営業キロ補正パイプラインへの責務再編（完了）**:
   - `route-engine.js` 内の第70条重複計算を削除し、`fare-engine.js`（`evaluateArticle70Rules`, `evaluateSteps2to4`, `stripAndReplaceZoneEndpoint`, `evaluateRouteFareAndRules`）へ集約。
   - **近郊区間最短セグメント置換 → 分岐駅/特定列車控除 → 第69条 → 第70条 → 第86/87条 → 運賃計算** の単一方向パイプラインと `fareRules.appliedRules` トレースを実装し、第70条×第69条二重控除・第69条×都区市内控除消失・近郊区間×山手線/学割/地方換算/電特ズレ・都区市内内 `effectiveLocalKm` 未補正を一括解消。

### Phase P1-A: 既存マスタ＆基本判定の正確化（✅ 完了）
1. **既存マスタデータ・基本判定の完全準拠（完了）**:
   - `RULE_70_STATION_NAMES` を `data/fare-rules-data.js` 単一真実源へ統一し `上中里`・`王子`・`東十条` を補完、`ueno-omiya` コリドーへ `鶯谷`・`上中里`・`王子`・`東十条` を追加。
   - `BORDER_TO_CENTER_KILOS` の全12ゾーン・72件の境界駅公式キロ（`kitakyushu`/`fukuoka` 統一、筑肥線5駅除外、実駅ID `st-xxxx` 解決、`kobe::shin-kobe: 0` 等）を再構築し未カバー境界0件を検証。
   - `ARTICLE_69_CORRIDORS` を公式全9区間（三原〜海田市 `64.6km`・`櫛ヶ浜`・東京〜蘇我同距離対応）に統一、誤登録2区間とオーファンを削除し、`evaluateArticle69Rules` を非重複最小スパン複数回通過対応へ改修。
   - `SUBURBAN_DEFINITION` の5エリア境界精査（`shinonoi-line` 塩尻〜松本限定、`osaka` `sanin-main`/`kansai-west`/`ako-line`）および大阪近郊区間新幹線特例（`米原〜新大阪`, `西明石〜相生` 非解除／`新大阪〜西明石` のみ解除／`optimizer-engine.js` `京都〜新大阪` 削除）を実装。
   - `LOCAL_LINE_IDS`・`MARS_LINE_NAMES` への `kesennuma-line` 追加＆オーファン削除、および JR西日本電車特定区間内地方交通線（桜井線・和歌山線）の換算キロ非適用修正を完了（`Active Regression: 71 / 71 PASS`, `XFAIL: 1 / 1`）。

### Phase P1-B: ミニ新幹線・分岐/特定列車特例の残課題（✅ 完了 → Phase P1 全完了）
1. **分岐駅通過・特定列車折り返し特例の完全化（完了）**:
   - `searchMarsRoute` の `relaxFutureStopsForTurnaroundEntry` および累積 `combinedPrevSegs` 遡り改修により `日暮里〜上野`（`active-turnaround-nippori-ueno` 昇格、`[R,L]`/`[L,R]` 両順）を解消、`fare-engine.js` の `appliedRules.ruleId` を `'A-06'` へ修正。
   - 45区間マスタの `shinkansenBypassConfigs` を全点検し基準規程第43条の2対象2区間（`西小倉〜小倉`, `吉塚〜博多`）を補完、`optimizer-engine.js` `canStopoverAll` の途中下車不可判定と併せて検証。
2. **ミニ新幹線（山形・秋田新幹線）＆ `A-02` / `A-03` 整理（完了）**:
   - `MINI_SHINKANSEN_LINE_IDS` / `isRuleShinkansenSegment` により UI/地図と規則判定を分離し、秋田新幹線 盛岡〜大曲の地方交通線換算（大曲〜秋田は幹線）、山形新幹線の仙台近郊区間在来線扱い、マルス印字（`奥羽` / `田沢湖線・奥羽`）、および並行在来線との同一線15コリドー重複判定を実装。
   - `nagoya-maibara` の `cLines` から `tokai-minoakasaka` を削除・整理し、長与支線の別線扱い確認テストを追加（`Active Regression: 91 / 91 PASS`, `XFAIL: 0 / 0`）。

### Phase P2: 運賃精度・マルス券面・発券判定の向上（✅ 完了）
1. **特定区間運賃マスタの導入（完了）**:
   - `data/fare-rules-data.js` に `SPECIAL_SECTION_FARES`（2026年3月14日改定後のJR東日本継続12区間・18区間廃止除外、JR東海6区間、JR西日本京阪神6区間、計24区間：JR九州は旅規上なし）および `findSpecialSectionFare` を実装。
   - `fare-engine.js` Stage 4 にてゾーン非適用・非跨線・新幹線非利用・発着＆経由路線完全一致時のみ適用し、`appliedSpecialFare`・`ruleId: 'D-04'` を返却（`cli.js` JSON出力にも対応）。
2. **運賃・経路エッジケースの解消（完了）**:
   - `D-03`: 合計10km以下の地方交通線単独／幹地混在跨線（大糸線 `中土〜白馬大池` 等）で基準額を `LOCAL_UNDER_10KM_TABLES` から算出。
   - `A-01`: `MAX_BACKTRACK_ATTEMPTS` を `24` へ引き上げ、非近郊区間100km以下一周（`岡山〜倉敷〜総社〜岡山` 47km）の `isAvailable: false`・`adultFare: 0` を厳密化。
   - `C-03`: `isStationInZone` に `ヶ/ケ` 正規化・都道府県一致・近接閾値 `< 0.6` を実装し全12ゾーンの他県同名駅誤判定を排除、`evaluateZoneRules` の同一都区市内 `<= 200km` 時第87条フォールバックも整理。
   - `A-03` / `A-07`: 第16条の2第2項 `evaluateParagraph2Conditions` 一元化＆セグメント粒度判定化、および第157条第1項選択乗車バッジ（原則同一線新幹線＋在来線10区間）を拡充。
3. **マルス券面・発券判定の厳密化（完了）**:
   - `buildMarsTicketViaString` の `centerName` 省略フォールバックを全12ゾーン対応へ汎用化し、省略後実要素数 `finalMarsNamesList.length` で `marsRouteCount` / `isMarsIssuable` を算出（第70条省略後15経路の発券可能化を確認）。
   - `app.js` に `getTicketIssuingCompanyKey` を新設し、境界駅（東京・品川・新横浜・小田原・熱海・米原・京都・新大阪・小倉・博多・新青森・下関等）の発売会社地紋判定と120mm判定を精緻化（`Active Regression: 109 / 109 PASS`, `XFAIL: 0 / 0`）。

### Phase P3: 最適化エンジンとの完全整合（✅ 完了 → Phase P0〜P3 全完了）
1. **分割DP・厳密評価の規則完全整合（✅ P3完了：`F-01`）**:
   - `estimateSubFare` へ `D-04`（特定区間運賃）、`WEST_DENSHA_TOKUTEI_LINES` + 換算前100km以下判定、`D-03`（10km以下跨線）を組み込み、`keySplitIndices` 抽出 + `exactCache` 付き厳密評価を統合。
   - `buildExactSubTicket` の `isRuleShinkansenSegment` 適用、`evaluateSuburbanArea` への区間渡し、発券除外後 `marsNamesList` と `fareRules.marsRouteCount` / `isMarsIssuable` 同期を実装。
2. **延長先買い・前途放棄判定と近郊バイパス是正（✅ P1-A / P3完了：`F-02`, `F-03`）**:
   - `canStopoverAndDrop` により途中下車可否と着ゾーン内最終降車（前途放棄・回収）を厳密分離し、`findExtensionTargets` と戦略4/5へ統合。
3. **UI・CLI仕上げ＆全項目回帰完了（✅ P3完了：`app.js`, `cli.js`, `tests/`）**:
   - `app.js` 特定区間運賃タグ、`cli.js` `formatFareRules` 全詳細項目追加、ゴールデンテスト `Active Regression: 118 / 118 PASS, XFAIL: 0 / 0`（台帳全対象 36/36 項目実装完了）。

### Phase P4: 2026年3月14日改定公式規則完全準拠＆既存バグ・駅ID整合（✅ 完了）
1. **既存バグ・駅ID表記ゆれ・クリーンアップ（1-1〜1-3）**:
   - `optimizer-engine.js` の `evaluatePlanMetrics` / `topPlans` にて `ticket.role === 'extension'` 時 `canStopoverAndDrop` を使用し、着ゾーン内前途放棄の延長購入を `preferStopover` で `stopoverTier = 2` と正しく評価。
   - `app.js`・`optimizer-engine.js` 内の非存在新幹線駅ID（`tsubamesanjo`・`joetsumyoko` 等）を `build-data.js` の実駅IDへ完全統一し、`tests/run-tests.js` へ `validateHardcodedStationIds` 自動実在検証を追加（不整合0件）。
   - `fare-engine.js` 未使用変数除去、`app.js` `updateViaStationNumbers` の最安往復時経由削除ボタン非活性同期、`renderMarsTicket` の特定区間運賃詳細文言整備を実施。
2. **公式旅客営業規則 優先度・高 8項目の完全準拠（2-1〜2-8）**:
   - **2-1**: 新下関〜博多間の新在直接乗継打切り（第16条の3・第68条第4項第3号）実装および `完全別線適用（新下関〜博多）` バッジ撤廃（東京〜熱海別線および基準規程第43条の2は維持）。
   - **2-2**: 5大都市近郊区間の範囲・例外を第156条第2号と完全一致化（東京: 篠ノ井〜長野追加、大阪: 和歌山〜和歌山市・姫路〜寺前除外、福岡: 下関〜門司除外・城野〜添田・博多南線追加、新潟: 小千谷〜宮内・新津〜村上、仙台: 山形新幹線乗車時除外）。
   - **2-3**: 加算普通旅客運賃6区間（南千歳〜新千歳空港20 / 日根野〜りんくうタウン160 / 日根野〜関空220非重複 / りんくうタウン〜関空170 / 児島〜宇多津110 / 田吉〜宮崎空港130）を実装。
   - **2-4**: JR西日本・JR東海バリアフリー料金 +10円（第140条・JR東日本は0円維持）、第79条第2項逆転防止調整、および小児/学割端数処理前の合算（第74条第4項・第74条の2）を実装。
   - **2-5**: 廃止済大阪環状線単独区分（`WEST_OSAKA_LOOP_TABLE`）撤廃、JR西日本電車特定区間100km上限撤廃＋第78条第2項範囲一致化・第80条第1項/第2項新幹線特例実装。
   - **2-6**: 東海道新幹線 東京〜品川間第79条の2特定運賃 `170円`（BF+10円=180円・小児90円）実装。
   - **2-7**: 三島3社公式長距離賃率、地方線換算キロ第14条の2第2項端数処理（小数第1位未満四捨五入）、四国（210円）/九州（320円）最低額、第77条の10・最新6社運賃表へ更新。
   - **2-8**: 特定都区市内（`道場`除外、横浜市内の東海道新幹線`新横浜`中心駅切替、指定新幹線経路がゾーン内単独駅接続時の単独駅適用）実装。
   - `tests/golden-cases.json` の旧仕様期待値を公式規則ベースへ更新＋新規回帰36件追加し、`Active Regression: 155 / 155 PASS, XFAIL: 0 / 0` を達成。

### Phase P4-B: 公式旅客営業規則（2026年3月14日改定基準）完全準拠仕上げ（✅ 完了）
1. **本州3社・北海道 地方交通線単独11km以上専用運賃表・賃率（第77条の6・第77条の7・第77条の8）**:
   - `data/fare-rules-data.js` に `LOCAL_OVER_10_BASE_BRACKETS`, `HOKKAIDO_LOCAL_11_TO_100_TABLE`, `HOKKAIDO_LOCAL_OVER_100_SPECIAL`, `CW_LOCAL_SPECIAL`, `EAST_LOCAL_SPECIAL`, `calculateLocalOnlyOver10Fare` を実装（四国・九州の第14条の3擬制キロ制、および幹線＋地方混在時の第81条換算キロ制は維持）。
   - `fare-engine.js` および `optimizer-engine.js`（`estimateSubFare`）の地方交通線単独時 `fareKm` を営業キロへ統一。
2. **山陽新幹線 新岩国〜徳山間の岩徳線経由計算（第69条第3項）**:
   - 新岩国以遠⇔徳山以遠の新幹線経由時に、岩徳線43.7km地方＋山陽本線3.4km幹線＝47.1km（運賃計算キロ51.5→52km）へ差し替える `B-01` ロジックを `fare-engine.js` と `optimizer-engine.js` に実装。
3. **東京付近太線区間 × 京葉線の特例（第70条第2項・第4項）**:
   - 第70条第2項（蘇我以遠⇔大久保/三河島/川口/北赤羽以遠の京葉線経由時：外房線・総武線経由錦糸町＋太線内最短）および第70条第4項（東海道新幹線東京〜品川経由＋八丁堀〜千葉みなと発着時の太線内実乗キロ計算）を `evaluateArticle70Rules` に実装。
4. **大阪起点特例（第88条・第89条・第187条第6号）**:
   - 第88条（新大阪/大阪⇔姫路以遠・姫路経由時の大阪起点計算、差し替え区間外 `branchExemptions` のインデックスオフセット引き継ぎ含む）および第187条第6号（特定都区市内不適用時の券面/PNG/CLI表示 `"大阪・新大阪"`）、第89条（北新地⇔尼崎以遠加島経由時の大阪塚本経由計算、`branchExemptions` 引き継ぎ・第86条大阪市内適用時除外および尼崎隣接駅判定）を `fare-engine.js` と `app.js` に実装。
5. **発売不可区間（第16条の5・第16条の6）**:
   - 常磐線北千住〜綾瀬間相互発着（第16条の5）および日田彦山線添田〜夜明間BRT区間（第16条の6：`BRT_SOEDA_YOAKE_STATION_NAMES`）の `isAvailable: false`, `adultFare: 0`, `UNAVAILABLE_SECTION_ART16_5` / `UNAVAILABLE_SECTION_ART16_6` と最適化エンジン `Infinity` ガードを実装。
6. **分岐・ゾーン再進入・小倉〜門司港区間外乗車特例（第160条の2・第160条の3第2項・第160条の5）**:
   - 第160条の2全11系統（`ARTICLE_160_2_EXEMPTIONS`）および第160条の5小倉〜門司港（`ARTICLE_160_5_EXEMPTIONS`）の探索解放・控除・下車制限を `route-engine.js` と `data/fare-rules-data.js` に実装。
   - 第160条の3第2項（横浜市内 鶴見〜新川崎/武蔵小杉〜羽沢横浜国大、大阪市内 塚本〜尼崎〜加島および加美〜久宝寺〜新加美）のゾーン連続マスク `buildEffectiveInZoneMask` を `fare-engine.js` に実装。
7. **選択乗車・う回乗車バッジの公式規則準拠（第157条第1項・第158条・第16条の2第1項・第160条第2項）**:
   - 誤登録 `横浜〜大船` を削除し、第69条9区間を第158条 `う回乗車可（...）` へ分離、在来線第157条6区間＋第23号 `名古屋〜岐阜・岐阜羽島`（相互発着除外）を追加、第16条の2第1項詳細文言分離、第160条第2項太線内東京〜上野東北新幹線う回不可表示（`app.js` で `tag-accent` スタイル適用）を実装。
8. **検証・台帳同期**:
   - `tests/golden-cases.json` にPhase P4-B回帰33件追加・8件更新・1件差替を行い、`Active Regression: 194 / 194 PASS, XFAIL: 0 / 0` および実在駅ID整合エラー0件を達成。CLIスモーク・実ブラウザUI（Desktop / 375px）動作確認完了。

### Phase P5: 監査検出重大バグ6件の是正＆公式営業キロ同期（✅ 完了）
1. **JR九州 幹線運賃表（第77条の5）数値修正**: `KYUSHU_MAIN_FARE_TABLE` の `71〜80km` を `1730`、`91〜100km` を `2130` に是正。
2. **有効期間日数（第154条・第8条）小数キロ境界修正**: `calculateValidityDays` に `Math.ceil(km)` 1km未満切上げを適用し、`200.1〜200.9km` の有効日数を3日間へ是正。
3. **第85条跨線加算額の厳密差額算出化＆JR東日本1,001km超直接計算化**:
   - `calculateCompanyAddOn` と会社別幹地キロ追跡（Stage 3 全ステップおよび `optimizer-engine.js` `estimateSubFare` 累積和同期、整数0.1km換算・九州10km以下混在ただし書含む）を実装。
   - JR東日本 1,001km超を第77条の3賃率直接計算＋整数消費税演算へ移行（浮動小数点+10円ズレ解消、地方単独計算含む）。
4. **第69条（特定区間短縮）の指定方面・ただし書・第5号逆転是正**:
   - `ARTICLE_69_CORRIDORS` に `endAspectNeighbors` を整備し、両端通過＋指定方面条件チェック、第9号ただし書（岩国〜櫛ヶ浜間相互発着のみ例外）、第5号（東京〜蘇我）〇総武・外房/迂回京葉是正、第8号（三原〜海田市 `65.0km`）を実装。
5. **`data/official-kilos.js` 4路線誤記修正＆`oneWayKm` 全件自動照合**:
   - `sanyo-main`（海田市〜広島 `6.4km`）、`shikoku-yosan`（北宇和島〜宇和島 `1.5km`）、`tokaido`（東神奈川〜横浜 `1.8km`）、`osaka-loop`（今宮〜新今宮 `1.2km`）および `BORDER_TO_CENTER_KILOS['hiroshima::st-l6wc']` (`9.0km`) を公式キロへ修正し、`tests/run-tests.js` に `validateExemptionOneWayKms` を追加。
6. **大都市近郊区間外における100km以下一周片道乗車券の発売許可（第26条・第68条第4項第1号）**:
   - 非近郊区間の発着同一駅 `<= 100km` の一律発売不可判定を解除。
   - `Active Regression: 213 / 213 PASS, XFAIL: 0 / 0`、実在駅ID整合・`oneWayKm` 全件照合エラー 0件を達成。

### Phase P6: 監査 Part 2（項目0〜8）修正＆規格整合仕上げ（✅ 完了）
1. **Part 1 仕上げ（項目0）**:
   - `calculateCompanyAddOn` の JR九州幹地混在ただし書（`giseiTotalKm <= 10` に限り第84条の5第2号 − 第84条第1号、`>= 11` は第4号ロフォールバック）および `calculateBaseFare` の地方交通線相互跨線（`roundedKm > 10` で第77条の6参照）を厳密化し、`tests/golden-cases.json` の `ruleId`・説明文を整理。
2. **特定都区市内・山手線内（項目1）**:
   - `BORDER_TO_CENTER_KILOS` の `yokohama::nagatsuta` (`19.7`), `yokohama::shin-yokohama` (`7.9`) と神戸市内中心駅コメント（`神戸`）を修正し、`tests/run-tests.js` へ `validateBorderToCenterKilos` 自動照合を追加。
   - 異なる特定都区市内相互発着の中心駅間距離 `bothCenterKm > 200.0` 統合判定を追加し、`hasExplicitShinkansenWhollyInZone` から `東京〜品川`（第86条第2項・第87条第2項）を保護。
3. **第16条の3・ミニ新幹線・近郊バイパス案内（項目2）**:
   - `route-engine.js` `parallelRuleBadges` から第16条の3（新下関〜博多）および山形・秋田ミニ新幹線を除外して誤バッジを抑止。`optimizer-engine.js` `isSeparateShinkansenBypassPair` へ `小倉〜博多`・単独駅連絡ペアを追加。
4. **途中下車基準キロ（項目3）**:
   - `evaluateStopover` へ渡す距離を `evalBasisKm` へ変更し、第88条等適用後 100km以下における途中下車不可判定を第156条第1号へ完全整合。
5. **第80条・第88条大回り誤適用防止（項目4）**:
   - `findArticle80SpecialFare` に東海道・山陽経路チェックを追加（`fare-engine.js`・`optimizer-engine.js` 同期）、`article88Applied` に `tokaido-west`/`sanyo-main`/`shinkansen-sanyo` 経由チェックを追加。
6. **第16条の2第2項 `oneway` バックトラック連携（項目5）**:
   - `evaluateParagraph2Conditions` を `searchMarsRoute` のバックトラックループ外へ繰り上げ、結合重複チェックおよび衝突解消へ組み込み。
7. **JR東海バリアフリー料金逆転防止調整の地方線換算（項目6）**:
   - `LOCAL_LINE_IDS` に `tokai-takayama` を追加し、`bfQueue` にて幹線・地方交通線別の 1.1 倍換算キロ追跡を実装。
8. **`ヶ/ケ` 正規化・UI表記統一・対象外特例明文化（項目7・8）**:
   - `WEST_DENSHA_TOKUTEI_STATIONS` 等の `ヶ/ケ` 正規化、`optimizer-engine.js`・`app.js` の「片道乗車券（2枚）/ 片道×2」表記統一、および第17条（気仙沼線・大船渡線BRT）・第70条の2（特定直通列車特例）のスコープ明記を完了。
   - `Active Regression: 224 / 224 PASS, XFAIL: 0 / 0`、全自動整合監査エラー0件、CLIスモーク・実ブラウザUI（Desktop `1280x800` / Mobile `375x812`）確認完了。

### Phase P7: 一次ソース全件照合バグ5件是正 ＆ ルールマスタ5ファイル宣言的一元化（✅ 完了）
1. **`.gitignore` 整備**: 親リポジトリ `.gitignore` に `jr-map/docs/sources/` を維持し、一次ソース3ファイルの未追跡除外を確認。
2. **別表第1号（87地方交通線）100%準拠**:
   - `LOCAL_LINE_IDS` から9路線（`banetsu-west`, `senzan-line`, `senseki-line`, `kure-line`, `ube-line`, `mine-line`, `kyushu-chikuhi`, `kyushu-miyazaki-airport`, `hokkaido-rumoi`）を幹線へ戻し、`ako-line`・`hokkaido-kaikyo`・`hokkaido-soya`・`kyushu-chikuho` 全線を地方交通線へ是正（`isLocalLineSegment` の宗谷線・筑豊線境界分岐撤廃、秋田新幹線盛岡〜大曲のみ維持）。
3. **別表第2号イの7（全233区間特定区間運賃）網羅＆最短営業キロ一致・BF順序適正化**:
   - `SPECIAL_SECTION_FARES` を全233区間（東京29・名古屋32・大阪172）へ拡充し、`三宮→三ノ宮` 正規化・`山崎〜神戸` 誤記 (`820`→`1100`) 是正、在来線最短営業キロ（±0.1km）照合 `matchesSpecialSectionDistance` 導入による大回り迂回誤適用防止（`fare-engine.js`・`optimizer-engine.js` 同期）、および後段 BF+10円加算順序を実装。
4. **別表第2号イ〜イの6 全区分・特定額反映**:
   - `EAST_MAIN_SPECIAL_FARES`（14区分・1001km超8区分含む）、`HOKKAIDO_MAIN_SPECIAL_FARES`（2区分）、`KYUSHU_MAIN_SPECIAL_FARES`（33区分）、`EAST_LOCAL_SPECIAL`（26区分）、`HOKKAIDO_LOCAL_OVER_100_SPECIAL`（2区分）、およびイの4換算境界式を `data/rules/rules-fare-tables.js` へ一元化（整数消費税演算と統合）。
5. **特定都区市内（第86条）および第70条第3項の厳密化**:
   - `SPECIFIC_CITY_ZONES.kobe` へ `和田岬` を追加（19駅）し、`isStationInZone` に `祗/祇` 正規化を追加（全12ゾーン・第70条49駅過不足0件）。
   - `evaluateArticle70Rules` に `isArticle70Paragraph3` / `article70Paragraph3Applied` トレースを実装。
6. **ルールマスタ5ファイル一元化＋一次ソース自動監査統合**:
   - `data/rules/` 配下5ファイル（`rules-network.js`, `rules-fare-tables.js`, `rules-distance-specials.js`, `rules-riding-exemptions.js`, `rules-mars-ui.js`）へ全ルール定数・特定運賃関数を宣言的に分離し、`data/fare-rules-data.js` を後方互換ファサードへ再編、`index.html` に `<script>` 読込順を追加、各エンジン側の重複定数を除去。
   - `tests/run-tests.js` にローカル `docs/sources/` 存在時自動実行の `validateAgainstOfficialSources()` を組み込み、`tests/golden-cases.json` へ16件追加・8件境界更新して **`Active Regression: 240 / 240 PASS, XFAIL: 0 / 0`、実在駅ID・営業キロ・一次ソース整合監査エラー0件** を達成。

### Phase P8: レビュー残件3点解消 ＆ 決定論的ファジング導入・非対称バグ2種是正（✅ 完了）
1. **Phase P7 レビュー軽微残件 3 点のクリーンアップ**:
   - `data/rules/rules-fare-tables.js`: `LOCAL_OVER_10_BASE_BRACKETS` の生成上限を先頭 57 区分（別表第2号イの4）不変のまま `t <= 2400` へ拡張し、1,200km 超の地方交通線単独区分張り付きを解消。同ファイル `findSpecialSectionFare` から旧 `entry.allowedLineSet` の dead branch を除去し、`!opts.graph` 時は安全側（`continue`/`null`）へ倒すよう整理。
   - `data/rules/rules-riding-exemptions.js`: `CONVENTIONAL_OPTIONAL_RIDING_CORRIDORS` の `喜々津〜浦上` 条文番号を `旅規第157条第1項第52号` へ修正。
   - `docs/jr-rules-spec.md`: `C-01` 欄の広島市内駅数を公式図準拠の「全39駅」へ修正。
2. **決定論的ファジングテスト `tests/fuzz-invariants.js` の構築（4大不変条件）**:
   - 全国 4,322 駅から決定論的 PRNG（デフォルト `--seed 20260314 --count 1500`）で純ランダム 2 駅（40%）・3 駅（20%）・重点ホットゾーン境界（40%）を生成し、①異常値/クラッシュゼロ、②幹線+地方/会社別キロ保存則、③厳密経路反転（Exact Path Reversal）往復対称性、④最適化エンジン `findOptimalSplitTickets` との整合性を自動検証。
3. **ファジングで検出された往復非対称バグ 2 種の TDD 是正**:
   - **第89条（および第88条）通過複数回時の探索位置（`fare-engine.js`）**: 発駅が `北新地` のときは先頭側（`indexOf`）、着駅が `北新地` のときは末尾側（`lastIndexOf`）の `加島`〜`尼崎` 隣接ペアを参照するよう修正し、`富田浜→大久保→北新地` 等（`258.1km`）で往路・復路を完全対称化。
   - **JR東海 第79条第2項 BF 逆転防止調整の両端対称化（`fare-engine.js`）**: `collectOutFaresFromEndpoint` を新設し、着側（`destId` 外方）と発側（`deptId` 外方）それぞれ独立した `visitedInBf` で区間外駅を BFS 探索し、双方の最小運賃で上限比較するよう修正（`豊橋→笠寺` 1,170円、`四日市→金山` 770円、`西小坂井→桑名` 1,690円、`豊橋→桑名→西小坂井` 3,410円が往復同額に一致）。
   - `tests/golden-cases.json` に新規再現テスト 5 件を追加し、**`node tests/run-tests.js`: `Active Regression: 245 / 245 PASS, XFAIL: 0 / 0`** および **`node tests/fuzz-invariants.js --count 2000`: 違反 0 件（終了コード 0）** を達成。

### Phase P9: マスタデータ整合・分岐/キロ是正・表記ゆれ/廃止路線整理（✅ 完了）
1. **鶴見線・大川支線の分岐駅と営業キロの是正**:
   - `data/build-data.js`: `tsurumi-line` の `branches` を `['anzen', 'st-fogm']` から正式分岐駅である武蔵白石分岐 `['st-e3qsx1', 'st-fogm']` へ修正。
   - `data/official-kilos.js`: `tsurumi-line` の `大川`（`st-fogm`）を公式営業キロ `5.1`（武蔵白石 `4.1` + `1.0`）へ是正し、`art160-2::8-musashi-shiraishi--anzen`（武蔵白石・浜川崎以遠⇔大川の安善折り返し特例）の動作を回帰テストで検証。
2. **南武線・浜川崎支線の営業キロ＆駅ID補完**:
   - `data/official-kilos.js`: `nambu` の浜川崎支線を公式営業キロへ修正（`八丁畷: 2.8`, `川崎新町: 3.7`, `小田栄: 4.4`, `浜川崎 / hamakawasaki: 5.8`）。
3. **旅規第69条（岩国〜櫛ヶ浜）の「ヶ/ケ」表記ゆれ防御**:
   - `fare-engine.js` (`evaluateArticle69Rules`): `endAspectNeighbors` 照合時にキーと許可隣接駅セット双方を `normalizeName`（`ヶ→ケ`）で正規化する防御を実装。
   - `data/rules/rules-distance-specials.js`: `art69::iwakuni-kushigahama` の `endStationNames`・`endAspectNeighbors` 表記を `'櫛ヶ浜'` に統一し、通過正常系・非指定方面非該当系を検証。
4. **旅規第158条・区間外乗車特例・廃止路線/駅整理**:
   - `data/rules/rules-riding-exemptions.js`: `ARTICLE_158_DETOUR_CORRIDORS` から非存在路線ID（`keihin-tohoku`, `saikyo-line`）を削除。あわせて区間外乗車特例（`oiwake--akita`, `shiojiri--matsumoto`, `st-e64u--okayama` [分岐・特定列車双方], `st-fqgw--kokura`, `st-g1o8--kumamoto`, `st-dudjm--st-qwme`, `st-kl40p--st-mb73r`）の `intermediateStationIds` を正順化。
   - 廃止路線・廃止駅削除: 留萌本線（`hokkaido-rumoi` および単独所属4駅 `石狩沼田`, `北秩父別`, `秩父別`, `北一已`）と根室本線 `東根室`（`st-fnoak`）を `data/build-data.js`, `data/official-kilos.js`, `data/tracks.js`, `data/rules/rules-mars-ui.js` から削除（189→188路線・4,322→4,317駅、西和田〜根室直結 `10.2km`）。
5. **データ表現統一・防御ガード・クリーンアップ**:
   - `data/build-data.js` / `data/official-kilos.js`: `tohoku-main`（北与野〜大宮）と `osaka-loop`（新今宮〜天王寺）の `edgeDistances` 逆方向キーを双方向補完。
   - `data/rules/rules-mars-ui.js`: `MARS_DUPLICATE_STATION_MAP` の非存在旧駅IDキー（`p5f4`, `mucs-1`, `mucs`）を削除。
   - `data/rules/rules-fare-tables.js`: `calculateLocalOnlyOver10Fare` 冒頭へ四国・九州の `return null;` 防御ガードを追加。
   - `data/build-data.js`: `chuo-main`, `oito-line`, `joban`, `tohoku-main`, `uetsu-main`, `ou-main`, `kesennuma-line` の `category` を `JR_CATEGORIES` 準拠値へ統一。
   - `route-engine.js` / `fare-engine.js`: `isStationInZone`（フォールバック含む）による同名駅8グループ（大久保・根岸・桂川・福島・住吉・横川・大町・白石）の非誤判定を全件検証。
   - `tests/fuzz-invariants.js`: `evalSubExact` 内の未使用 `subRes` 探索呼び出しを削除。
6. **検証結果**:
   - `tests/golden-cases.json` へ新規回帰テスト 24 件を追加し、**`node tests/run-tests.js`: `Active Regression: 269 / 269 PASS, XFAIL: 0 / 0`**（一次ソース・駅ID・`oneWayKm`・`BORDER_TO_CENTER_KILOS` 監査エラー 0 件）、**`node tests/fuzz-invariants.js --count 2000`: 違反 0 件（1,684成功経路・終了コード 0）**、および実ブラウザ（Desktop `1280x800` / Mobile `375x812`）動作確認を完了。

### 2026-12-07 マルス券面表記・文字サイズ調整（✅ 完了）
- `data/rules/rules-mars-ui.js` / `route-engine.js` / `app.js`: マルス券面固有駅名略号辞書 `MARS_STATION_DISPLAY_MAP`（`'shin-hakodate-hokuto': '新函館'`）を追加し、マルス券面（発着駅・経由印字・テキストコピー・PNG出力）上の「新函館北斗」表記を「新函館」のみに変更（入力UI・経路履歴の駅名は「新函館北斗」を維持し、終着駅省略判定も維持）。
- `style.css` / `app.js`: マルス券面の途中下車文言（`.stopover-line` / `下車前途無効`）のフォントサイズを、上段の「日当日限り有効」（`.validity-date-line .v-txt`：`23u`、PNG：`20px`）と同じ大きさへ拡大し、長文「券面表示の都区市内各駅下車前途無効」が運賃欄と重ならないよう `fitStopoverWidth` および PNG 横幅スケーリングを追加。
- `tests/golden-cases.json`: `mars-shinhakodate-hokuto-via-abbr`・`mars-shinhakodate-hokuto-terminal-omit` を追加し、**`node tests/run-tests.js`: `Active Regression: 271 / 271 PASS, XFAIL: 0 / 0`** を確認。

### 2026-12-08 経路検索UI整理・分割比較一覧（パレート最適）＆途中駅区切り比較機能追加（✅ 完了）
- `optimizer-engine.js`: 共通コンテキスト `prepareSplitSearchContext` と局所最適化ヘルパー `refineSplitBoundariesLocally` を抽出し、既存の `findOptimalSplitTickets` の後方互換性を維持したまま、`findAllSplitPatterns`（0分割を基準に直前段階より厳密に安くなるパレート最適段階のみ採用し、各採用段階の同額最安パターンを最大20件列挙）および `evaluateManualSplitAtStation`（任意途中駅での前半・後半2枚厳密比較）を実装。
- `index.html` / `style.css` / `app.js`: モード切替UIを「経路検索」と「周遊・お得プラン」（内部 `data-mode="cheapest"` 維持）へ整理して1行補助説明を追加。結果画面での自動分割パネル常時表示を廃止し、「分割・区切り比較」モーダル（PC中央モーダル／スマホ768px以下下部シート）に「自動分割一覧」タブ（最安バッジ・`前段より -¥XX` 併記・割安分割なし時案内）および「途中駅区切り」タブを実装、選択した分割パターンの地図色分けハイライト・マルス券面切替・運賃種別（大人/小児/学割）連動に対応。
- `tests/run-tests.js` / `tests/golden-cases.json`: `split-all` / `split-manual` コマンド（厳密単調減少不変条件チェック・複数駅手動区切り正規化含む）および回帰テスト10件を追加し、**`node tests/run-tests.js`: `Active Regression: 281 / 281 PASS, XFAIL: 0 / 0`** および実ブラウザ（Desktop `1280x800` / Mobile `375x812`）動作確認を完了。
- **実用機能3点追加（2026-12-08）**:
  - `app.js` / `index.html` / `style.css`: 2枚以上表示時の「全枚まとめてコピー（`buildMultiTicketCopyText`）」機能（運賃種別・乗車日・数量・延長下車注記・合計差額対応）、手動区切り最大3駅（4枚構成）対応（`evaluateManualSplitAtStations`・チップ管理・大人/小児/学割連動）、および経路のお気に入り保存・名前編集・削除・永続化（`localStorage: jr_map_route_favorites_v1`・最大30件）を実装。

### 2026-12-14 指定区間の途中下車し放題対応・制約付き最安分割最適化（✅ 完了）
- `optimizer-engine.js`: `findOptimalSplitTickets` / `findAllSplitPatterns` / `prepareSplitSearchContext` に `stopoverRanges`（配列）および `allowSplitInsideStopoverRange`（デフォルト `false`：指定区間 `B〜C` 内での途中駅分割を禁止し1枚の途中下車可能切符へまとめる）を追加。区間 `[i, j]` に途中駅 `k ∈ S` が含まれる場合は `stopoverAllowed === true` かつ `canStopoverAll`（特定都区市内・山手線内・区間外乗車特例の非衝突）を満たす遷移のみ許可。解なし時は構造化理由（`DISTANCE_UNDER_100KM` / `SUBURBAN_ONLY` / `ZONE_OR_EXEMPTION_CONFLICT`）と `findSuburbanBypassesWithShinkansen` 連携の新幹線1区間組み込み提案を返却。`buildExactSubTicket` に `skipMarsString` 遅延構築を導入して探索を高速化。
- `index.html` / `style.css` / `app.js`: 経路検索結果内に「途中下車し放題区間」指定バー（開始駅B〜終了駅C選択・適用・解除）、乗車券カードの「途中下車し放題（B〜C対応）」バッジ・まとめ営業キロ表示・制約なし最安との差額表示、解なし理由＆ワンクリック新幹線組込再検索、URLハッシュ（`&stopover=from:to`）・履歴・お気に入り連携を実装。
- `cli.js` / `tests/run-tests.js` / `tests/golden-cases.json`: `cli.js split` へ `--stopover-range 開始駅:終了駅` オプションを追加し、回帰テスト6件を追加して **`node tests/run-tests.js`: `Active Regression: 287 / 287 PASS, XFAIL: 0 / 0`** を確認。

### Phase P10: 公式営業キロ修正・第69/70/85/140/157/160条の2・最適化エンジン整合修正（✅ 完了）
1. **公式営業キロ・距離特例マスタ是正**:
   - `data/official-kilos.js`: `shinkansen-sanyo`（小倉 `576.8`・博多 `644`）および `sanyo-main`（神戸〜竜野）を公式営業キロへ修正。
   - `data/rules/rules-distance-specials.js`: `art69::tokyo-soga` の東京側隣接駅へ `'上野'` を追加し、`BORDER_TO_CENTER_KILOS` の `'kobe::st-mmsy'`（舞子）を `15.1` へ更新。
   - `data/rules/rules-riding-exemptions.js`: `art160-2::10-matsushima--shiogama` に方面条件 `sideBNeighborNames: ['高城町']` を追加。
2. **経路・運賃・最適化エンジンのエッジケース整合**:
   - `route-engine.js`: `findLeg` に `allowedEdgeFilter` オプションを追加し、`getSameLineParallelCorridors` をエクスポートへ追加。
   - `fare-engine.js`: `evaluateSuburbanArea` に `areaKey` を追加し Stage 3 Step 1 の近郊区間最短探索を当該近郊区間内のみに限定。第69条第3項（新岩国〜徳山）を端駅・相互発着対応へ拡張、第70条第2項×第69条第5号の二重控除防止、JR九州の幹地混在10km以下控除是正、広島市内×矢野境界駅×呉線三原通過時の第69条第8号補正、JR東海BF逆転防止調整の幹地混在10km以下対応を反映。
   - `optimizer-engine.js`: `FareRulesData` 依存初期化順序バグを修正、`estimateSubFare` の第69条第3項を端駅発着に対応、`computeMaxValidEnd` で第16条の2原則同一線コリドー重複を禁止、戦略6（最適分割購入）の途中下車文言を動的化。
3. **検証結果**:
   - `tests/golden-cases.json` へ新規回帰テスト10件を追加・公式キロ/改定後仕様に合わせ既存期待値を更新し、`tests/run-tests.js` へ `OptimizerEngine.isSeparateShinkansenBypassPair('kokura', 'hakata')` 初期化監査アサートを追加。
   - **`node tests/run-tests.js`: `Active Regression: 301 / 301 PASS, XFAIL: 0 / 0`** および **`node tests/fuzz-invariants.js --count 2000`: `Invariant Violations: 0`（1,684成功経路・終了コード 0）** を達成。

### Phase P11: 旅客営業規則（2026年3月14日改定基準）厳密照合3点是正（✅ 完了）
1. **旅規第69条第1項（特定区間9区間・`B-01`）の端駅発着許可＆迂回線検証厳密化**:
   - `fare-engine.js` (`evaluateArticle69Rules`): 「A以遠（B方面）とC以遠（D方面）の相互間」は基準端駅A・C自身の発着を含むため端駅発着を許可し、端駅を通過する場合のみ `endAspectNeighbors` で指定方面を検証するよう変更。
   - 端駅発着許可に伴い決定論的ファジング（Case #1909 `近江塩津→八丁堀→新大阪`）で顕在化した迂回線外の大回り誤適用を解消するため、スパン内全セグメントが `corridor.detourLineIds` に属する検証を追加。
2. **旅規第85条第1項第4号ロ・ハただし書（JR九州・幹地混在加算額・`D-03`）訂正**:
   - `fare-engine.js` (`calculateCompanyAddOn`): JR九州・幹地混在時の `aloneFare` / `honshuRefFare` を運賃計算キロ `giseiTotalKm` 基準の `calculateKyushuBaseFare(giseiTotalKm)` / `calculateCentralWestBaseFare(giseiTotalKm)` へ統一（10km以下控除対象も第84条第1号の基準額へ訂正）。
3. **旅規第160条の2（特定の分岐区間に対する区間外乗車特例・`A-06`）適用条件厳密化**:
   - `data/rules/rules-riding-exemptions.js` (`ARTICLE_160_2_EXEMPTIONS`, `ALL_BRANCH_TURNAROUND_EXEMPTIONS`): 第2号a/b・第3号・第4号・第5号・第6号a・第8号・第9号・第11号の `allowEndpointIds`・`requiredEndpointIds`・`requiredEndpointPair`・`sideANeighborNames` / `sideBNeighborNames` を条文通り補完し、`requiredEndpointSet` を付与。
   - `route-engine.js` (`isRuleEndpointsAllowedForRoute`): `requiredEndpointPair` および `requiredEndpointSet` の検証を実装。
4. **検証結果**:
   - `tests/golden-cases.json`: `kyushu-intercompany-mixed-under-10km-addon` の期待値訂正（`1400` → `1410`）、第69条端駅発着許可に伴う旧除外テスト4件の期待値更新、および新規回帰テスト8件（`B-01` 4件＋ファズ回帰1件、`A-06` 3件）を追加。
   - **`node tests/run-tests.js`: `Active Regression: 309 / 309 PASS, XFAIL: 0 / 0`** および **`node tests/fuzz-invariants.js --count 2000`: `Invariant Violations: 0`（1,684成功経路・終了コード 0）** を達成。

### Phase P12: マルス経由印字・特殊経由線・3系統カウント分離改修（`E-03`・`E-04`・`E-07`、✅ 完了）
1. **マスタ定義・セグメント細分類・バイト数ヘルパー整備（`data/rules/rules-mars-ui.js`）**:
   - `MARS_LINE_NAMES['kyushu-chikuhi']` を `'筑肥線'` へ統一（`sakurajima-line` は探索状態キー整合のため `'桜島線'` を維持）。
   - `MARS_LINE_SHORT_NAMES`（短縮略称マスタ）、`MARS_OMIT_PRINT_LINE_IDS`（印字省略7路線）、`classifyMarsSegment`（南武支線・鶴見支線・京葉西船橋支線・水郡太田支線・阪和羽衣支線・小野田本山支線・成田空港支線・成田線我孫子支線・函館線砂原支線・香椎線西戸崎支線・大阪環状2・品鶴線「新川崎」・埼京線・東北尾久・東北2・山手2・東北利府支線・総武2・予讃線海回り・上越線ガーラ支線）、`MARS_SPECIAL_VIA_LINES`（特殊経由線12件）、`MARS_SHINKANSEN_CONV_JUNCTIONS`、`calcMarsViaBytes` / `applyMarsShortNames` を追加。
2. **基本経由印字ルール刷新（`route-engine.js`: `buildMarsTicketViaString`）**:
   - 第69条適用時の運賃計算経路差し替え（新幹線岩徳特例除外・`ヶ/ケ` 正規化検証・`tokyo-soga` 総武＋外房2セグメント化）、第70条通過の最短補正（単一ブロック大回り時）、中央東・山手統合、分岐駅通過特例による新幹線乗換駅省略、第70条太線区間3区分フィルタ（相互発着/通過2回以上・通過1回・片側発着）、特定都区市内省略（中心駅および大阪=新大阪・横浜=新横浜・神戸=新神戸のみ新幹線乗換省略し品川/上野等の非中心駅乗換は印字維持）、第88条「大阪・新大阪」発着の新大阪乗換・大阪〜新大阪東海道線省略、総称線「内浦湾線」（長万部〜沼ノ端〜白石）前後の函館〜長万部・白石〜小樽函館線省略、非印字支線除去および別線同名称重複維持（成田線・香椎線・函館線）を実装。
3. **特殊経由線判定・展開（`route-engine.js`: `getParentStationKilo`, `isInsideParent`, `applySpecialViaLines`）**:
   - 御殿場線・赤穂線・越後線・呉線・岩徳線・宇部線・長与支線・砂原支線・成田線・常磐線・根岸線・予讃線海回りについて、親線累計キロによる両端内外判定・折り返し2ラン展開・通常通過判定・片側他路線接続を実装。
4. **3系統カウント分離・6経路以上一律短縮・末尾カットと全システム同期（`data/rules/rules-mars-ui.js`, `route-engine.js`, `fare-engine.js`, `optimizer-engine.js`, `cli.js`, `app.js`）**:
   - `marsRouteCount` / `isMarsIssuable`（16経路制限: 6-d準拠）、`marsConnectionCodeCount` / `marsTicketSize`（85mm/120mm/補充券: 6-a準拠＋新幹線並行在来線境界駅展開、山陽新幹線「神戸」は西明石以西跨ぎ時のみ加算）を分離算出。
   - `MARS_LINE_SHORT_NAMES` を実マルス6経路以上略称マスタ（在来線15・特殊経由線3・新幹線乗換駅/同名駅カッコ省略17）へ刷新し、`marsRouteCount >= 6` で一律短縮（`marsUsedShortNames`）を適用。
   - `splitMarsViaByBytes` により 85mm(49B)/120mm(75B) 超過時は末尾から項目単位でカットし（補充券はカットなし）、`marsFormatString`（短縮後全文）と `marsPrintedString` / `marsPrintedTokens` / `marsPrintedBytes`（券面印字）・`marsOverflowTokens`（窓口手書き追記対象）を分離して全エンジン・CLI・UI（85mm/120mm実寸比券面＋券面長体圧縮＋3行ベースライン同期＋あふれ警告）へ反映。
5. **検証結果**:
   - `tests/golden-cases.json` へ新規回帰テスト37件（`E-04` 30件、`E-03` 2件、`E-07` 5件）を追加し、実マルス規則に合わせて既存期待値を更新、`tests/run-tests.js` へ `marsConnectionCodeCount`, `marsTicketSize`, `marsViaBytes`, `marsPrintOverflow`, `marsPrintedString`, `marsPrintedTokens`, `marsPrintedBytes`, `marsUsedShortNames`, `marsOverflowTokens` アサーションを追加。
   - **`node tests/run-tests.js`: `Active Regression: 346 / 346 PASS, XFAIL: 0 / 0`** および **`node tests/fuzz-invariants.js --count 2000`: `Invariant Violations: 0`（終了コード 0）** を確認。

### 2026-12-22 分割購入における特定都区市内（旅規第86条）・東京山手線内（旅規第87条）境界自動調整（`F-01`、✅ 完了）
1. **共通ヘルパー新設（`optimizer-engine.js`）**:
   - `snapSplitBoundariesToZones(routeResult, boundaries, options)` を追加（エクスポート済）。最大2パスで各分割境界 `m` の前後切符を評価し、前切符 `destZoneApplied`（前方連続ゾーン最遠駅）および後切符 `deptZoneApplied`（後方連続ゾーン最遠駅）の候補を収集。`maxValidEnd`・`constraintState.forbiddenSplitNode`・`isTicketValidForStopover`・発売可否・厳密な合計運賃低下（`newPairFare < curPairFare`）をすべて満たす場合のみ採用し、`adjustments`（`savedFare`, `side`, `zoneId`, `zoneDisplayName`, 駅ID/駅名等）を返却。
2. **手動分割・自動分割への組み込み（`optimizer-engine.js`）**:
   - `evaluateManualSplitAtStations`: `adjustForCityZones`（デフォルト `true`）を追加し、調整後の境界で `tickets` / `totalFare` / `diffFromThrough` / `savings` を算出。返却値に `requestedSplitIndices` / `requestedSplitStationIds` / `requestedSplitStationNames` / `zoneAdjustments` / `hasZoneAdjustment` を追加。
   - `prepareSplitSearchContext` の返却値に `maxValidEnd` を追加し、`refineSplitBoundariesLocally`・`findOptimalSplitTickets`（`k === 2` 含む）・`findAllSplitPatterns`（`candidateMap` 登録前のゾーン調整後 `boundaries.join(',')` 重複排除）へ統合。
3. **手動区切りUIへの調整注記表示（`app.js`, `style.css`）**:
   - `renderSplitModalManualResult` にて `mRes.hasZoneAdjustment` が `true` の場合に `.split-manual-zone-note` で調整内容（例：`東京都区内適用により分割駅を自動調整：新宿 → 西荻窪（-60円 / 分割駅で改札を出ない場合）`）を1〜2行表示。
4. **検証結果**:
   - `tests/run-tests.js`（`split-manual` の `hasZoneAdjustment`・`requestedSplitStationNames`・`first/secondDisplayDept/DestName` アサート追加・`adjustForCityZones` 受け渡し）および `tests/golden-cases.json`（新規6件：着側東京都区内・発側東京都区内・101〜200km東京山手線内・200km以下非適用・`adjustForCityZones: false`・東京都区内再進入非適用）を追加し Red → Green を確認。
   - **`node tests/run-tests.js`: `Active Regression: 352 / 352 PASS, XFAIL: 0 / 0`**（18.1s、終了コード `0`）
   - **`node tests/fuzz-invariants.js --count 2000`: `Invariant Violations: 0`（1,684成功経路、145最適化検証、見逃し0件、終了コード `0`）**

### 2026-12-24 エンジン整合修正・デッドコード整理・キャッシュ安全性向上（`A-01`・`A-08`・`D-04`・`G-02`、✅ 完了）
1. **`optimizer-engine.js`（単一真実源同期・フォールバック統一・定数化）**:
   - `estimateSubFare` の北千住〜綾瀬（旅規第16条の5）判定に `cumJobanCount` 累積和を導入し、`fare-engine.js` と同じ「駅名一致（`北千住`⇔`綾瀬`）かつ全セグメント `lineId === 'joban'`」へ統一。
   - `estimateSubFare` の加算運賃（旅規第85条の2/3）直書き（駅ID・`+20/+220/+160/+170/+110/+130`）を撤去し、`FareRulesData.ADDON_FARE_SECTIONS`（`rules-fare-tables.js`）から O(1) 参照するよう統一。
   - 完全別線新幹線バイパス比較用の参考加算特急料金（`G-02`）`870` の6箇所直書きを `SEPARATE_SHINKANSEN_EXPRESS_FEE = 870` へ定数化。
   - `isRuleShinkansenSeg(seg)` を共通化し、山形・秋田新幹線除外が漏れていたフォールバック3箇所（`buildExactSubTicket` / `prepareSplitSearchContext` / `evaluateExtendedRoute`）および `cumEd` 内判定を統一。
2. **`fare-engine.js`（フォールバック統一・キャッシュ参照検証）**:
   - `hasRuleShinkansenInWorking` を既存の `isRuleShinkansenSeg(s)` 呼び出しへ統一。
   - `buildSuburbanStationSets` に `CACHED_SUBURBAN_LINES_REF` / `CACHED_SUBURBAN_STATIONS_REF` を追加し、前回と異なる `lines`/`stations` 参照が渡された場合に再構築するよう修正（`JREAST_ADDON_TABLE` / `calculateEastAddOn` は後方互換公開エクスポートとして維持）。
3. **`route-engine.js`（キャッシュ参照検証・完全デッドコード削除）**:
   - `getGraph` に引数（`lines`/`stations`）と `cachedLines`/`cachedStations` の参照一致チェックを追加し、別参照が渡された場合に再構築するよう修正。
   - 未エクスポート・未参照のデッドコード2関数（`isTokaidoSeparateShinkansen`, `findClosestTrackIdx`）を削除。
4. **検証結果**:
   - **`node jr-map/tests/run-tests.js`: `Active Regression: 355 / 355 PASS, XFAIL: 0 / 0`**（30.1s、終了コード `0`）
   - **`node jr-map/tests/fuzz-invariants.js --count 2000`: `Invariant Violations: 0`（1,684成功経路、145最適化検証、見逃し0件、クラッシュ0件、終了コード `0`）**
   - `getGraph` および `buildSuburbanStationSets` の別参照渡し再構築スモークテスト通過。

### 2026-12-24 CLI整合・幹在識別記号単一真実源化・新サブコマンド3種追加（`E-05`、✅ 完了）
1. **`data/rules/rules-mars-ui.js` / `app.js`**:
   - `segmentOverlapsRange` および `buildKanZaiMark(result, linesData)` を `data/rules/rules-mars-ui.js` へ移動してエクスポート（`fare-rules-data.js` 経由で自動公開）。`app.js` 側は `window.JR_FARE_RULES_DATA.buildKanZaiMark` へ委譲し、Web・CLI の単一真実源化を完了。
2. **`cli.js`**:
   - `engineWarnings` を全コマンド出力の `warnings`（`{ type: 'engine_warning', message }`）へ反映し、警告の握りつぶしを解消。
   - `formatFareRules` / `route` / `formatTicketSummary` に `kanzaiMark`（12桁 `■/□/・`）を追加。
   - 共通ヘルパー `formatTicketSummary` により `cheapest` / `split` / `split-all` / `split-manual` のチケット JSON スキーマ（`marsPrintedString`, `marsRouteCount`, `isMarsIssuable`, `marsTicketSize`, `marsPrintedBytes`, `kanzaiMark` 等）を統一。
   - 新サブコマンド `split-all`（`--max-splits`, `--max-patterns`, `--allow-split-inside-stopover`）、`split-manual`（`--at`, `--no-zone-adjust`）、`same-fare-area`（`--max-extra-km`, `--max-hops`, `--max-evals`）を追加。
   - `cheapest` に `--max-plans N` 対応を追加、`split` に発着同一駅・経由なしガードを追加、`parseArgs` でサブコマンド後の `-h` / `--help` に対応。
3. **検証結果**:
   - `node --check`（`rules-mars-ui.js`, `app.js`, `cli.js`）：エラー 0 件。
   - CLI サブプロセススモークテスト 7 種（`route`, `route -h`, `split-all`, `split-manual`, `same-fare-area`, `cheapest`, `split` 同一駅ガード）：すべて期待通り。
   - **`node jr-map/tests/run-tests.js`: `Active Regression: 355 / 355 PASS, XFAIL: 0 / 0`**（20.5s、終了コード `0`）
