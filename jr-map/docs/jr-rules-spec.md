# JR旅客営業規則 実装台帳（仕様書）

本書は `C:\takatowakuda.github.io\jr-map`（JR路線図・マルス経路探索・運賃計算・最安きっぷ最適化アプリ）を、JR旅客営業規則へ厳密準拠させるための第1段階として、**公式規則と現行コードの実装状況・ギャップ・構造的課題を全ファイル実読に基づき棚卸しした実装台帳**である。

- **監査対象ファイル**:
  - `route-engine.js`（3,592行）
  - `fare-engine.js`（1,660行）
  - `optimizer-engine.js`（2,923行）
  - `data/fare-rules-data.js`（648行）
  - `data/official-kilos.js`（272行）
  - `data/build-data.js`（59,714行 / 189路線・4,322駅）
  - `app.js`（11,405行）
  - `cli.js`（774行）
  - `index.html`（UIフラグ・券面DOM確認）

---

## 1. アプリの前提・対象スコープ

### 1.1 基準運賃体系（2026年3月14日改定前提と公式仕様との差）
`fare-engine.js`（L3）および `route-engine.js`（L631, L2833）は、**2026年3月14日施行のJR東日本運賃改定およびJRグループ制度改定**を前提として設計されている。

| 制度項目 | 2026年3月14日 公式仕様 | 現状コードでの前提・再現状況 | 公式仕様とのギャップ |
| :--- | :--- | :--- | :--- |
| JR東日本 普通運賃改定 | 電車特定区間・山手線内運賃区分を廃止し幹線に統合（600kmまで賃率引上、601km以上据置） | `JREAST_BASE_FARE_TABLE`（`fare-engine.js:18-70`）でA表を実装、601km以上〜1000kmも改定値反映済 | 1001km超は `calculateCentralWestBaseFare(roundedKm) + 440`（`fare-engine.js:1212`）として簡易計算 |
| 通算加算方式（跨線利用） | JR東日本または三島3社を跨ぐ場合、本州3社基準額に各社営業キロに応じた加算額（E表等）を加算 | `isInterCompany` 分岐（`fare-engine.js:1182-1190`）および `JREAST_ADDON_TABLE`（L94-107）・三島加算額表（`fare-rules-data.js:264-277`）で実装 | 地方交通線のみ10km以下跨線時に基準額が本州幹線表になるケース、第69条/第86・87条補正との会社別キロ連動にバグあり |
| 東海道新幹線 東京〜熱海 別線化 | 東京〜熱海間の東海道新幹線（JR東海）と東海道本線（JR東日本）を完全別線化、第70条からも東海道新幹線を除外 | `TOKAIDO_SHINKANSEN_SEPARATE_STATIONS`（`route-engine.js:632`）、第70条除外（`route-engine.js:3278`）、品川境界JR東海振替（`fare-engine.js:1409-1441`）を実装 | 原則準拠。ただし品川境界振替時に地方交通線キロ調整がない等の一般ゾーン補正バグの影響を受ける |
| 往復割引・連続乗車券の廃止 | 2026年3月13日限りで往復乗車券（601km超1割引）・連続乗車券を発売終了 | 往復割引ロジックを実装せず、`optimizer-engine.js`（L2343, L2464）の別途往復は `oneWayFare * 2` で計算 | 計算値は準拠。ただしUI上に「2026年3月改定により往復割引廃止済」の明示的案内なし |
| 鉄道駅バリアフリー料金 | 2026年3月14日運賃改定に伴いJR東日本管内の加算を廃止 | 運賃表・計算式ともにバリアフリー料金加算なし（`fare-engine.js:3`） | ギャップなし（準拠） |
| 特定区間運賃（私鉄競合等） | JR東日本は18区間廃止後も品川〜横浜・渋谷〜横浜・新宿〜八王子等を継続。JR東海・西日本・九州にも幹線内特定区間運賃あり | JR西日本 電車特定区間（C表）・大阪環状線内（D表）のみ実装（`fare-rules-data.js:193-206`） | **JR東日本・東海・西日本（幹線内特定）・九州の特定区間運賃は全面未実装** |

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
  2. **新幹線・在来線特急料金、グリーン料金、指定席料金等の料金本体**（※例外として `optimizer-engine.js:1179, 1358, 2630` のみ、東京〜熱海／新下関〜博多の完全別線新幹線バイパス比較時、実質コスト `effectiveFare` に自由席特急料金概算 `870円` を参考加算する）
  3. **会社線（私鉄・第三セクター・BRT等）との連絡運輸および通過連絡運輸**（※なお、データ上JR線ネットワークは `build-data.js` の189路線のみを収録）
  4. **ICカード（Suica/ICOCA等）専用運賃、および2026年3月廃止済の連続乗車券・往復割引乗車券**

---

## 2. JR旅客営業規則 実装台帳（網羅ステータス表）

### ステータス別件数サマリー
| 現状ステータス | 定義 | 件数 |
| :--- | :--- | :---: |
| `実装済` | 公式ルール通りに動作し、主要エッジケースも対応済 | **8** |
| `一部実装・要修正` | ロジックはあるが抜け漏れ・バグ・条件不足がある | **28** |
| `未実装` | ロジックが存在しない、またはUI側フラグのみで未接続 | **0** |
| `対象外` | 本アプリのスコープ外として明示的に除外 | **4** |
| **合計** | **全7カテゴリ（A〜G）** | **40** |

---

### A. 経路成立・重複・選択乗車

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `A-01` | 片道乗車券の連続性・折り返し禁止・一周（旅規第68条） | 発駅〜着駅を連続1経路で結び、折り返しや同一駅の2度通過（6の字・8の字）を不可とする。ただし第68条第4号により発駅＝着駅の一周は途中同一駅を通らなければ成立（環状線一周） | `一部実装・要修正` | `route-engine.js`: `findLeg` (L781-794), `searchMarsRoute` (L2317, L2435-2811, L2937-2970, L3048-3055); `fare-engine.js`: `evaluateRouteFareAndRules` (L1469-1471, L1563-1571) | ①`requireOneWay` のバックトラック上限が `MAX_BACKTRACK_ATTEMPTS = 8`（L2322）のため、複雑な一筆書きで解があっても探索失敗する可能性。②一周乗車券で `totalKm <= 100` かつ非近郊区間の場合、`fare-engine.js:1569` で注意文言を出すが `isAvailable` は `true` のまま運賃返却する。 |
| `A-02` | 新幹線と並行在来線の同一線扱い原則（旅規第16条の2 第1項・第16条の3） | 列挙された別線・条件付別線以外の並行区間では新幹線と在来線を同一線路とみなし、同一方向の折り返し・並走往復を禁止 | `一部実装・要修正` | `route-engine.js`: `getSameLineParallelCorridors` (L1706-1874), `getSameLineParallelEdgeMap` (L1906-1970), `findLeg` (L798-828), `searchMarsRoute` (L2484-2521, L2567-2578, L2603-2630, L2880-2930, L2976-3032) | ①`ueno-omiya` コリドーの `cSts`（L1797-1801）に `tohoku-main` の **`鶯谷`・`上中里`・`王子`・`東十条` が欠落**し、これら経由の並走重複検知が漏れる。②`shinkansen-yamagata`/`shinkansen-akita` や `kyushu-nagasaki-nagayo` との並行判定が未考慮。 |
| `A-03` | 新幹線と並行在来線の条件付き別線扱い15区間（旅規第16条の2 第2項） | 三島〜静岡・名古屋〜米原・新大阪〜西明石・福山〜三原・三原〜広島・広島〜徳山・福島〜仙台・仙台〜一ノ関・一ノ関〜北上・北上〜盛岡・熊谷〜高崎・高崎〜越後湯沢・長岡〜新潟・博多〜久留米・筑後船小屋〜熊本の15区間は、途中駅発着または途中駅での他線接続時に限り別線扱い | `一部実装・要修正` | `route-engine.js`: `getSameLineParallelCorridors` (`isParagraph2: true` 15区間, L1754-1831), `searchMarsRoute` (`cond1`/`cond2` 判定 L2891-2919, L2985-3011) | ①15区間自体は網羅されているが、`nagoya-maibara`（L1760）の `cLines` に `tokai-minoakasaka` が入る一方 `cSts` は `名古屋〜米原` のみで支線分岐の挙動が不整合。②同一線区間で複数回往復する場合や、`cond2` の「途中駅接続後さらに同じ区間を戻る」特殊ケースの厳密検証が不足。 |
| `A-04` | 完全別線扱い区間（東京〜熱海・新下関〜博多） | 2026年3月14日改定により東海道新幹線（東京〜熱海）は東海道本線と、山陽新幹線（新下関〜博多）は山陽本線・鹿児島本線と完全別線扱い（運賃別計算・選択乗車不可・両線往復可） | `実装済` | `route-engine.js`: `TOKAIDO_SHINKANSEN_SEPARATE_STATIONS` (L632), `SANYO_SHINKANSEN_SEPARATE_STATIONS` (L633), `isSeparateShinkansen` (L649-664), `getSeparateShinkansenTrackType` (L666-681), `searchMarsRoute` (L2833-2879, L2942-2943, L3440-3469) | 物理駅ID（東京・品川・新横浜・小田原・熱海・新下関・小倉・博多）を共有しつつトラック種別を分離し、新在乗り分けを合法判定。同一物理駅を中間で2度通過する8の字交差は禁止を維持（L2942-2970）。 |
| `A-05` | 分岐駅を通過する列車に乗車する場合の特例（旅規第160条の4 全45区間） | 例：代々木〜新宿（中央線・山手線）、金山〜名古屋（中央線・東海道線）、西小倉〜小倉（日豊線・鹿児島線）等、分岐駅を通過する列車に乗車し分岐先駅まで往復する区間のキロ数除外・区間外乗車特例（※日暮里〜上野は `A-06` 側） | `一部実装・要修正` | `data/fare-rules-data.js`: `BRANCH_PASS_EXEMPTIONS` (45区間, L625-671); `route-engine.js`: `detectBranchAndTurnaroundExemptions` (L2089), L3382; `fare-engine.js`: L1388-1421, `hasBranchShortening` (L1700); `app.js`: L8175 | 45区間マスタ・明示折り返し/新幹線通過乗継（例：`東京→多治見` 395.6km）の重複免除・キロ控除・`hasBranchShortening` 返却は実装済。ただし ①`shinkansenBypassConfigs` が45区間中12区間のみ定義、②`optimizer-engine.js` `canStopoverAll` が折り返し区間内駅（`nonStopoverStationIds`）での途中下車不可を未検査。 |
| `A-06` | 特定の列車による折り返し区間外乗車（旅規第160条の6 全15区間） | 例：西小倉〜小倉（特急ソニック等）、日暮里〜上野（特定列車の上野折り返し等）、札幌〜白石、岡山〜倉敷等、指定列車で分岐駅を越えて折り返す際の区間外乗車特例（15区間） | `一部実装・要修正` | `data/fare-rules-data.js`: `SPECIFIC_TRAIN_TURNAROUND_EXEMPTIONS` (15区間, L674-690); `route-engine.js`: `detectBranchAndTurnaroundExemptions` (L2089) | 15区間マスタと `博多→小倉→大分`（`--oneway` 198.5km）等の基本折り返しは実装済。ただし `大宮→上野→日暮里→松戸` のような `日暮里〜上野` 区間は `futureStops` 制約により新宿経由（55.5km）へ大迂回し特例発動しないエッジケースが残存。 |
| `A-07` | 選択乗車（旅規第157条第1項） | 並行する新幹線・在来線（第16条の2対象区間等）や複乗・特定路線ペアにおいて、片方の経路の乗車券で他方を選択乗車できる特例 | `一部実装・要修正` | `route-engine.js`: `searchMarsRoute` (`parallelRuleBadges` 内 `optional-riding` 判定, L3509-3526) | 第16条の2第2項の15区間（片側通過時）のみ「選択乗車可」バッジを出力。第157条第1項各号に規定される一般の選択乗車区間（例：横浜〜大船間の横須賀線/東海道本線以外の別線選択、東海道・山陽・東北の原則同一線区間における選択乗車バッジ、特定路線間選択乗車）は網羅されていない。 |
| `A-08` | 共用新幹線区間（東北・上越・北陸・山形・秋田）の扱いと営業キロ | 東北・上越新幹線（東京〜大宮）、北陸新幹線（大宮〜高崎）の線路共用、および山形（福島〜新庄）・秋田（盛岡〜秋田）のミニ新幹線在来線扱い（奥羽本線・田沢湖線） | `一部実装・要修正` | `route-engine.js`: `SHARED_SHINKANSEN_EXCLUDE_STATIONS` (L522-527), `MARS_LINE_NAMES` (L17-18); `data/official-kilos.js` (L8-15) | ①東京〜盛岡/福島/高崎/大宮の重複エッジ除外は実装済。②しかし `shinkansen-yamagata`・`shinkansen-akita` は `category: 'shinkansen'` のため、`isShinkansen: true` 扱いとなり、マルス経由が `奥羽`/`田沢湖線・奥羽` でなく `新幹線` と印字され（L2188）、秋田新幹線（盛岡〜大曲）が地方交通線でなく幹線運賃になり、山形新幹線（福島〜新庄）が仙台近郊区間から誤って除外される。 |

---

### B. 営業キロ補正・短縮特例

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `B-01` | 特定区間を通過する場合の最短キロ計算（旅規第69条 全9区間） | 大沼〜森、日暮里〜赤羽、赤羽〜大宮、品川〜鶴見、東京〜蘇我、山科〜近江塩津、大阪〜天王寺、三原〜海田市、岩国〜櫛ケ浜の9区間で長い方の経路を通っても短い方のキロ数で計算 | `一部実装・要修正` | `data/fare-rules-data.js`: `ARTICLE_69_CORRIDORS` (L548-622); `fare-engine.js`: `evaluateArticle69Rules` (L639-747, L1328-1352) | ①**公式9区間のうち4区間（大沼〜森、東京〜蘇我、山科〜近江塩津、大阪〜天王寺）が欠落**。②**第69条対象外の2区間（新大阪〜尼崎、香椎〜博多）が誤登録**。③`indexOf` による単純位置検出（L667-668）のため `shortest` モード複数通過に非対応。④第70条との二重控除・特定都区市内適用時の控除消失バグあり（`千葉→尾久→赤羽→大宮`、`東京→呉→広島` で実測確認）。 |
| `B-02` | 東京付近特定区間（太線区間）を通過する場合の最短キロ計算（旅規第70条） | 山手線・赤羽線・東北（東京〜赤羽）・中央（神田〜代々木）・総武（御茶ノ水・東京〜錦糸町）の太線区間外相互発着時、区間内を最短営業キロで計算（2026年3月改定で東海道新幹線 東京〜品川は除外） | `一部実装・要修正` | `route-engine.js`: `RULE_70_STATION_NAMES` (L2060-2067, L3241-3254), `searchMarsRoute` (L3258-3371); `fare-engine.js`: L1356-1360 | ①東海道新幹線除外・東北新幹線赤羽境界（13.2km / 9.6km）は実装済。②**`RULE_70_STATION_NAMES` に東北本線（京浜東北線）`上中里`・`王子`・`東十条` が欠落**しており、`川口→王子→新宿→三鷹` 等で第70条が発動しない（実測確認済）。③`route-engine.js` と `fare-engine.js` に計算が分断され、第69条との二重控除や `buildExactSubTicket` での適用漏れ（`article70ShortenKm: 0` 固定）が発生。 |
| `B-03` | 大都市近郊区間内のみを利用する場合の最短経路計算（旅規第157条第2項・第156条第2号・別表第2号、5エリア） | 東京・大阪・福岡・仙台・新潟の5近郊区間内完結時は経路にかかわらず最安経路の運賃を適用（発着同一駅は発売不可） | `一部実装・要修正` | `fare-engine.js`: `SUBURBAN_DEFINITION` (L281-358), `buildSuburbanStationSets` (L362-441), `evaluateSuburbanArea` (L443-494), L1469-1471, L1492-1494; `route-engine.js`: `directShortestKm` (L3374-3390) | ①`SUBURBAN_DEFINITION.tokyo.fullLines` に `shinonoi-line` 全線が入っており松本〜長野の区間外駅（篠ノ井・長野等）まで東京近郊区間と誤判定される。②`osaka` で `sanin-main`（京都〜園部）が丸ごと欠落し、`kansai-west` が柘植でなく亀山まで、`ako-line` が播州赤穂でなく全線になっている。福岡（筑肥線等）も含め5エリア境界精査が必要。③`directShortestKm` が第69/70条・地方交通線1.1倍・会社別キロを再計算せず `fareKm` だけ上書きするため運賃誤算が発生（`奈良→桜井→王寺` で実測確認）。④特定都区市内/山手線内が先に適用されると近郊区間最短適用がスキップされる致命的バグ（`B-02`/`C-02`干渉）。 |
| `B-04` | 大都市近郊区間と新幹線の関係（新幹線1区間利用による特例解除の条件） | 東京・仙台・新潟・福岡近郊区間では並行新幹線が原則除外されるため新幹線利用で特例解除。一方、大阪近郊区間（旅規第156条第2号ロ・JR西日本公式案内）では**山陽新幹線「新大阪〜西明石」のみ除外**され、**東海道新幹線「米原〜新大阪」および山陽新幹線「西明石〜相生」は近郊区間に含まれる**（特例解除されない） | `一部実装・要修正` | `fare-engine.js`: `evaluateSuburbanArea` (L448-457) | L448 で `s.isShinkansen || s.lineId.startsWith('shinkansen-')` が1つでもあれば無条件で `isSuburbanOnly: false` にしており、**大阪近郊区間に含まれる東海道新幹線「米原〜新大阪」・山陽新幹線「西明石〜相生」利用時にも誤って大阪近郊区間解除扱い**になる。 |
| `B-05` | 経路外・未登録路線フォールバック（直線距離概算）の有無 | 全JR区間の営業キロが公式データに基づき登録され、概算（直線距離フォールバック）が混入しないこと | `実装済` | `route-engine.js`: `getEdgeDistance` (L420-451), L3092-3100; `data/official-kilos.js` (189路線全登録); `app.js`: L8201-8211 | 全189路線・グラフ全エッジで `isEstimated === false`（未登録路線0件）をスクリプト検証で確認済。万一の未登録時にも `hasEstimatedDistance` と警告UI（`ticket-kilo-warning`）で明示する仕組みを具備。 |

---

### C. 特定都区市内・東京山手線内

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `C-01` | 特定都区市内（旅規第86条：11都市、200km超判定、中心駅計算） | 札幌・仙台・東京（区）・横浜・名古屋・京都・大阪・神戸・広島・北九州・福岡の11都市発着で中心駅営業キロ200km超の場合、中心駅発着として運賃計算 | `一部実装・要修正` | `data/fare-rules-data.js`: `SPECIFIC_CITY_ZONES` (L347-545); `fare-engine.js`: `evaluateZoneRules` (L826-1161), L1366-1443 | ①11都市・駅名セットは網羅されているが、`evaluateZoneRules` が第69条控除前の `totalKm` を基準に計算するため第69条併用時に短縮が消える。②近郊区間最短適用より優先されるため、近郊区間内200km超の大回りで都区市内が誤発動する恐れ。 |
| `C-02` | 東京山手線内（旅規第87条：100km超〜200km以下判定、中心駅計算） | 東京山手線内発着で中心駅（東京）基準の営業キロが100km超〜200km以下の場合、東京駅発着として運賃計算 | `一部実装・要修正` | `data/fare-rules-data.js`: `SPECIFIC_CITY_ZONES.yamanote` (L349-363); `fare-engine.js`: `evaluateZoneRules` (L1054-1129) | `品川→千葉→成田→我孫子→大宮→上野`（近郊区間完結・最短10.4km）で中心駅キロ176.8kmが100〜200kmに入るため山手線内が誤適用され、近郊区間最短運賃（210円）が効かず3,190円になるバグを確認。 |
| `C-03` | ゾーン再通過時の適用除外（旅規第86条・第87条ただし書） | ゾーン発（または着）後、一旦ゾーン外へ出て再び同ゾーン内に進入・通過（`IN→OUT→IN` の片道発着等）する場合は特例を適用しない | `一部実装・要修正` | `fare-engine.js`: `getZoneTransitions` (L870-883), `isZoneReentry` (L887-906) | `isZoneReentry` により発側/着側 `trans.length > 2`・同一ゾーン `> 3` を除外している。ただし、`isStationInZone` の近接判定が緯度経度差 `< 0.8` 頼みである点、および同一ゾーン発着で `centerFareKm <= 200`（都区市内不成立）時に `isSameCityZone` フラグが L1080 で片側判定へのフォールバックをブロックする条件整理が必要。 |
| `C-04` | 境界駅〜中心駅の営業キロマスタ（`BORDER_TO_CENTER_KILOS` 網羅性・欠落） | 各ゾーンの境界駅〜中心駅間の公式営業キロ（在来線・新幹線別）を正確に保持すること | `一部実装・要修正` | `fare-engine.js`: `BORDER_TO_CENTER_KILOS` (L548-604), `getBorderToCenterDistance` (L609-634), L940-944, L992-996 | **重大なデータ不整合**：44件中 **23件の駅IDが `build-data.js` の `st-xxxx` ID と不一致**（例: `osaka::tsukamoto`, `nagoya::kanayama`, `kobe::hyogo` 等）、**5件のゾーンキーが不一致**（`kokura::*`, `hakata::*` vs `zone.id` は `kitakyushu`, `fukuoka`）、**ゾーン外駅3件が誤登録**（`tokyo::omiya`, `tokyo::mitaka`, `osaka::amagasaki`）、`tokyo::kasai-rinkai-koen` ハイフン誤記。結果ほぼ全件が `findLeg` フォールバックに依存している。 |
| `C-05` | ゾーン適用時の会社別営業キロ振り替え（東京〜品川の東海道新幹線境界等） | ゾーン適用時は実乗車区間を除去し、境界駅〜中心駅間のキロを所属会社別キロへ計上（東京都区内品川〜東海道新幹線はJR東海） | `一部実装・要修正` | `fare-engine.js`: `ZONE_COMPANY_MAP` (L1371-1384), L1395-1443 | ①東京・山手線内で品川境界＋東海道新幹線時にJR東海へ振り替えるロジックは実装済。②しかし**会社別キロのみ調整し `effectiveTrunkKm` / `effectiveLocalKm` を調整していない**ため、ゾーン内の地方交通線（可部線・札沼線・香椎線・仙石線等）利用時に換算キロがズレる。 |
| `C-06` | 発着が同一ゾーンで一旦外に出て戻る場合の扱い | 発着が同一の特定都区市内／山手線内で一度外に出て戻る（`IN→OUT→IN`、例：新宿〜大月〜八王子〜品川や環状的大回り）場合の特例適用・中心駅基準計算 | `一部実装・要修正` | `fare-engine.js`: L1026-1077 (`trans.length === 3 && trans[0] === 'IN' && trans[1] === 'OUT' && trans[2] === 'IN'`) | `IN→OUT→IN` の3遷移を許可し `totalKm + deptDelta + destDelta` で計算する枠組みはあるが、`totalKm` に第69条控除が含まれない点、および近郊区間内では適用対象外とすべき順序制御が抜けている点にバグあり。 |

---

### D. 運賃計算・路線区分・各種割引

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `D-01` | 幹線・地方交通線の区分と換算キロ計算（旅規第84条・別表第1号） | 別表第1号の地方交通線は10km以下は固有表、11km以上・混在時は営業キロ×1.1の換算キロで計算し、合計を1km未満切り上げ | `一部実装・要修正` | `data/fare-rules-data.js`: `LOCAL_LINE_IDS` (L7-111), `isLocalLineSegment` (L117-153); `fare-engine.js`: `calculateBaseFare` (L1194-1205), L1480-1490 | ①`kesennuma-line`（気仙沼線）が `LOCAL_LINE_IDS` から欠落し幹線扱いになっている。②`shinkansen-akita`（盛岡〜大曲＝田沢湖線）が幹線扱いになっている。③`oito-west` がオーファンID。④第84条の換算キロ端数処理（`trunkKm + localKm * 1.1` の合算後切り上げ）は概ね一致するが、JR西日本電車特定区間内の地方交通線（桜井線・和歌山線）を誤って1.1倍するバグあり。 |
| `D-02` | 本州3社・三島3社の運賃表および長距離賃率計算 | 東・海・西・北・四・九の6社運賃表および601km超・1001km超の長距離対キロ賃率式による計算 | `実装済` | `fare-engine.js`: `JREAST_BASE_FARE_TABLE` (L18-70), `JR_CENTRAL_WEST_FARE_TABLE` (L73-91), `calculateCentralWestBaseFare` (L223-233), `calculateKyushuBaseFare` (L238-248), `calculateHokkaidoBaseFare` (L253-263), `calculateShikokuBaseFare` (L268-278), `calculateBaseFare` (L1208-1241); `data/fare-rules-data.js`: L209-261 | 6社運賃表および長距離計算式を完備（ただしJR東日本1001km超は `centralWest + 440` 式を使用、JR北海道601-1000km・JR九州600kmまでテーブル搭載）。 |
| `D-03` | 跨線利用時の通算加算方式（2026年3月改定 JR東日本加算額表 + 三島3社加算額表） | 複数社を跨ぐ場合、全社合算キロの本州3社基準額に、JR東日本・北海道・四国・九州の自社営業キロに対応する加算額を加算 | `一部実装・要修正` | `fare-engine.js`: `JREAST_ADDON_TABLE` (L94-107), `calculateEastAddOn` (L109-116), `calculateMishimaAddOn` (L129-136), `calculateBaseFare` (L1182-1190); `data/fare-rules-data.js`: L264-277 | ①JR東日本・三島3社それぞれの加算額テーブル自体は実装済。②`isInterCompany` 分岐が `isLocalOnly` より前にあるため、地方交通線のみ10km以下で社界を跨ぐ区間（大糸線等）で基準額に地方10km以下表でなく本州幹線表が使われる。③第69条・都区市内・近郊区間適用時の各社別キロ再配分に不整合あり。 |
| `D-04` | 電車特定区間・大阪環状線運賃・その他特定区間運賃 | JR西日本C表（電車特定区間）・D表（大阪環状線内）のほか、JR東日本（品川〜横浜等）、JR西日本（大阪〜三ノ宮、京都〜大阪等）、JR東海、JR九州の特定区間割引運賃 | `一部実装・要修正` | `data/fare-rules-data.js`: `WEST_DENSHA_TOKUTEI_TABLE` (L193-200), `WEST_OSAKA_LOOP_TABLE` (L203-206), `WEST_DENSHA_TOKUTEI_STATIONS` (L280-344); `fare-engine.js`: L1219-1226, L1497-1512 | ①JR西日本C表・D表は実装済だが、`isDenshaTokuteiOnly` が線区でなく駅名包含のみで判定しているため新幹線等に誤適用の余地があるほか、地方交通線（桜井線・和歌山線）では `calculateBaseFare` L1203 が `isDenshaTokuteiOnly: false` にリセットし幹線運賃になるバグがある。②**JR東日本・東海・西（幹線特定）・九州の特定区間運賃はすべて未実装**。 |
| `D-05` | 小児運賃・学生割引（旅規第28条：100km超判定基準・端数処理） | 小児は大人運賃の半額（10円未満切捨）、学割は運賃計算の基準となる営業キロ100km超で2割引（10円未満切捨） | `一部実装・要修正` | `fare-engine.js`: L1531-1539; `app.js`: L7962-7969 | ①端数処理ロジックは正確。②しかし `evalBasisKm`（L1534）が近郊区間最短適用時にも迂回実キロ `totalKm` を参照するため、近郊区間内100km超の大回りで本来100km以下運賃となる切符にも `isStudentEligible: true` となり誤って2割引になるバグあり。 |
| `D-06` | 往復割引（2026年3月廃止への対応） | 2026年3月13日限りで往復乗車券・往復割引（601km以上1割引）を完全廃止 | `実装済` | `fare-engine.js`: 往復割引なし; `optimizer-engine.js`: L2343, L2464 (`branchOneWayFare * 2`) | 往復割引を適用せず片道運賃×2で統一計算しており、2026年3月14日以降の新規則に完全準拠。 |
| `D-07` | 運賃改定による各種特例・端数処理（10円単位切上/切捨/四捨五入） | 営業キロ1km未満切上、長距離賃率額×1.1の10円未満四捨五入、小児/学割の10円未満切捨、バリアフリー料金廃止 | `実装済` | `fare-engine.js`: `Math.ceil(km)` (L111, L121, L131, L1169), `Math.round((calcBase * 1.10) / 10) * 10` (L232, L247, L262, L277), `Math.floor(... / 10) * 10` (L1531, L1538) | 各段階の端数処理が公式規則通りに実装されている。 |

---

### E. 効力・マルス券面・発券制限

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `E-01` | 有効期間日数（旅規第154条：基準キロの妥当性、近郊区間完結時の当日限り） | 100km以下および大都市近郊区間内完結は当日限り（1日）、101〜200kmは2日、以降200kmごとに+1日（特定都区市内・山手線内適用時は中心駅基準キロ） | `実装済` | `fare-engine.js`: `calculateValidityDays` (L500-504), L1542 | 計算式 `Math.floor((km - 1) / 200) + 2`、100km以下・近郊区間完結時の1日制限、都区市内適用時の `evalBasisKm` 使用が準拠（※ただし `B-04` の近郊区間内新幹線判定バグおよび `C-02` の順序バグの影響は間接的に受ける）。 |
| `E-02` | 途中下車可否（旅規第156条） | 100km以下・近郊区間完結・特定都区市内/山手線内各駅・分岐駅特例区間内・一周発着駅では途中下車不可、それ以外で有効期間内なら途中下車可 | `一部実装・要修正` | `fare-engine.js`: `evaluateStopover` (L509-543), L1545-1552; `optimizer-engine.js`: `canStopoverAll` (L151-182); `app.js`: L8027-8039 | ①100km以下・近郊区間・特定都区市内（券面表示）・一周発着駅は対応済。②未実装の分岐駅通過/特定列車折り返し特例区間内の途中下車不可判定が欠落。③`B-04`（大阪近郊区間内新幹線）のバグにより、`米原〜新大阪` 新幹線経由時に誤って途中下車可能と判定される。 |
| `E-03` | マルス16経路制限（出札補充券判定） | マルス端末の経路入力上限16経路を超過する場合は出札補充券での手書き発券扱い | `一部実装・要修正` | `fare-engine.js`: L1555-1559; `app.js`: L8042-8080, L8110-8120 | `marsRouteCount` が `lineRuns.length`（省略前ラン数）でカウントされており、`buildMarsTicketViaString` での第70条省略・都区市内省略・新幹線乗換駅挿入後の実マルス入力経路数（駅名含む16枠／字数制限）と必ずしも一致しない。 |
| `E-04` | マルス経由印字ルール（略称、中央東統合、第70条省略、都区市内完結省略、新幹線乗換駅印字・省略、東京乗換分離） | JRマルス券面の経由印字規約に沿った路線略称変換、中央東統合（神田〜東京・代々木〜新宿）、第70条・都区市内省略、新幹線前後の接続駅印字、東海道/東北系東京乗換分離 | `一部実装・要修正` | `route-engine.js`: `MARS_LINE_NAMES` (L7-216), `getMarsLineName` (L400-409), `buildMarsTicketViaString` (L1976-2254) | ①`kesennuma-line` が `MARS_LINE_NAMES` に未登録（オーファン5件あり）。②ミニ新幹線（山形・秋田）が「新幹線」と印字される（公式は `奥羽`/`田沢湖線・奥羽`）。③L2060 `RULE_70_STATION_NAMES` にも `上中里・王子・東十条` が欠落。④L2179-2180 の `centerName` フォールバックが東京・京都のみ列挙（他都市は `fareRules.deptZone` 等があれば動作）。 |
| `E-05` | 幹在識別記号12桁（東京〜熱海、米原〜新大阪、新下関〜博多） | 券面「乗車券」直下に3区間各4桁（計12桁：`■` 新幹線 / `□` 在来線 / `・` 対象外）の識別記号を印字 | `実装済` | `app.js`: `segmentOverlapsRange` (L7563-7579), `buildKanZaiMark` (L7581-7655), L7928-7940, L8302-8322 | Web券面・PNG出力ともに3区間12桁を厳密判定して描画（ただし `cli.js` のJSON出力には未収録）。 |
| `E-06` | 同名駅略号（`MARS_DUPLICATE_STATION_MAP` 網羅性） | 郡山（(北)/(関)）、福島（(北)/(環)）、大久保（(中)/(陽)/(奥)）等の同名駅に正式線名略号を付与 | `実装済` | `route-engine.js`: `MARS_DUPLICATE_STATION_MAP` (L219-388), `getMarsStationName` (L390-398); `app.js`: `getStationMarsName` (L210-220) | `build-data.js` 内の全54同名駅グループの該当駅IDが100% `MARS_DUPLICATE_STATION_MAP` に収録されていることをスクリプト検証済。 |
| `E-07` | 券サイズ（85mm / 120mm）および6社地紋 | 経由数・文字数に応じた85mm/120mm自動切替、および発売社に応じた6社地紋（E/C/W/北/S/K）表示 | `一部実装・要修正` | `app.js`: `MARS_COMPANY_MARKS` (L7658-7665), `getMarsJimonDataUri` (L7668-7681), `getStationCompanyKey` (L4579-4596), L8042-8080 | 120mm判定が `marsCount >= 7 || marsStrLen >= 28` の簡易閾値。また6社地紋の判定関数 `getStationCompanyKey` が発駅の都道府県マップ中心のため、境界駅（例: 下関や京都・新大阪の東海道新幹線発着）の発券会社切替を詳細には反映しない。 |

---

### F. 最適化エンジン（最安きっぷ・分割購入）と規則の整合

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・未対応エッジケース・既知バグ |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `F-01` | 分割購入DP（`findOptimalSplitTickets`）の概算運賃と厳密運賃の乖離リスク | 経路上の各駅で分割購入した合算運賃の最安探索が、第69/70条・特定都区市内・特定区間運賃等を反映した厳密運賃と一致すること | `一部実装・要修正` | `optimizer-engine.js`: `estimateSubFare` (L654-720), 2次元DP (L732-770), `buildExactSubTicket` (L313-539), 局所最適化 (L810-841) | ①DP表を作る `estimateSubFare` が第69条・第70条・特定都区市内・近郊区間短縮・特定区間運賃を一切考慮しないため、±2駅局所探索の範囲外にある最適分割点（例: 都区市内境界や第70条境目）を見逃すリスクがある。②厳密評価関数 `buildExactSubTicket` L456 が `article70Applied: false, article70ShortenKm: 0` 固定のため、東京跨ぎの分割切符が実態より高額に評価されるバグあり。 |
| `F-02` | 延長先買い（101km超え・近郊区間脱出）の適法性・前途放棄の扱い | 目的地の手前で途中下車したい場合に、101km超または近郊区間外の駅まで通し購入して目的地で前途放棄下車する手法の適法性・正確性 | `一部実装・要修正` | `optimizer-engine.js`: `findExtensionTargets` (L961-1075), 戦略4 (L1812-1866), 戦略5内延長 (L2025-2051, L2182-2208) | 途中下車不可条件の解消手段としては有効に動作するが、①近郊区間脱出判定が `evaluateSuburbanArea`（`B-03`/`B-04` の不整合あり）に依存、②特定都区市内ゾーン内の駅が目的地のときの前途放棄可否・ゾーン適用との併用案内が簡易的。 |
| `F-03` | 新幹線1区間組み込みによる近郊区間解除（完全別線区間と同一線区間の扱い） | 近郊区間内完結で100km超時に、近郊区間から除外されている新幹線区間を1区間挟んで途中下車可能にする戦略（完全別線は別途特急券必須・同一線区間は在来線乗車可。大阪近郊区間では `新大阪〜西明石` のみ除外対象） | `一部実装・要修正` | `optimizer-engine.js`: `SUBURBAN_BYPASS_SHINKANSEN_PAIRS` (L47-75), `isSeparateShinkansenBypassPair` (L94-103), `getShinkansenBypassDetails` (L108-129), `findSuburbanBypassesWithShinkansen` (L1080-1374) | ①東京〜熱海・新下関〜博多の完全別線区間での要特急券判定・870円加算は実装済。②**`SUBURBAN_BYPASS_SHINKANSEN_PAIRS` および `insertCandidatePatterns` に、旅規第156条第2号ロ上大阪近郊区間に含まれる `新大阪〜京都`（L62-63, L1218-1219）が組み込まれており**、`B-04` バグと相まって「大阪近郊区間から脱出できる」と誤提案される（正しくは `新大阪〜新神戸` 等のみが有効）。 |

---

### G. 意図的対象外スコープ（明示的除外）

| ID | ルール名・根拠条文 | 公式ルール概要 | 現状ステータス | 実装箇所（ファイル・関数/定数） | 現状の課題・除外理由 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `G-01` | 定期乗車券・回数乗車券・特別企画乗車券 | 通勤/通学定期券・回数券・週末パス等の企画券の運賃計算および特例除外 | `対象外` | 該当実装なし | 本アプリは普通乗車券（片道マルス券）特化のため明示的に除外（`fare-engine.js:4`）。 |
| `G-02` | 新幹線/特急料金・グリーン料金等の料金本体 | 特急券・指定席券・グリーン券の距離帯別料金および乗継割引等 | `対象外` | `optimizer-engine.js`: L1179, L1358, L2630（完全別線比較用の固定870円のみ参考加算） | 運賃（乗車券）計算特化アプリのため料金本体は対象外。ただし別線新幹線バイパス比較用概算870円のみ例外的に参照。 |
| `G-03` | 会社線（私鉄・第三セクター・BRT等）連絡運輸・通過連絡運輸 | 並行在来線三セク（IGR・青い森・しなの・えちごトキめき等）や私鉄との連絡運賃・通過連絡特例 | `対象外` | `build-data.js`（JR 189路線のみ収録） | 会社線データを持たずJR線完結のみを対象としている（分断区間は `optimizer-engine.js:1615` で新幹線救済）。 |
| `G-04` | 連続乗車券・ICカード専用運賃 | 2026年3月廃止の連続乗車券、およびJR東日本・西日本・九州等のICカード1円単位運賃 | `対象外` | 該当実装なし | 連続乗車券は制度廃止済、IC運賃は紙のマルス普通乗車券仕様とは別体系のため除外。 |

---

## 3. 処理パイプラインの現状分析と理想設計

### 3.1 現状の計算フローと責務の分断

現状は **経路探索エンジン（`route-engine.js`）**、**運賃・規則エンジン（`fare-engine.js`）**、**マルス経由整形（`route-engine.js`）** の間でキロ補正と規則適用が往復・分断されている。

```mermaid
flowchart TD
    Start["入力: deptId, viaIds, destId, options"] --> S1["1. 経路探索<br/>route-engine.js: searchMarsRoute / findLeg<br/>・第16条の2 第1項/第2項重複判定<br/>・第68条ノード/エッジ重複判定"]
    S1 --> S2["2. 第70条 太線区間短縮<br/>route-engine.js: L3258-3371<br/>→ article70ShortenKm を totalDist から控除<br/>→ effectiveTotalKm 確定"]
    S1 --> S3["3. 近郊区間用 最短距離計算<br/>route-engine.js: directShortestKm L3374-3390<br/>※第69/70条・換算キロ・会社別キロなし"]
    S2 --> S4["4. 総合運賃・規則判定<br/>fare-engine.js: evaluateRouteFareAndRules L1247<br/>4a. evaluateSuburbanArea (L1287)<br/>4b. 会社別・幹地別キロ集計 (L1301)<br/>4c. evaluateArticle69Rules (L1328) ※第70条と重複控除<br/>4d. article70ShortenKm 控除 (L1356)<br/>4e. evaluateZoneRules (L1366) ※第69条控除前totalKm使用<br/>4f. ゾーン会社別キロ振替 (L1395) ※localKm未調整<br/>4g. fareKm算出 & 近郊短縮上書き (L1466-1495)<br/>4h. calculateBaseFare / 学割 / 有効期間 / 途中下車"]
    S3 --> S4
    S4 --> S5["5. マルス経由文字列生成<br/>route-engine.js: buildMarsTicketViaString L1976<br/>・中央東統合 / 第70条省略 / ゾーン省略"]
    S5 --> End["結果返却 & app.js / cli.js / optimizer-engine.js 描画"]
```

### 3.2 ルール間の干渉・二重控除・順序不整合（実コード検証済）

1. **【二重控除】第70条（`route-engine.js:3346`）× 第69条（`fare-engine.js:1328`）**
   - **現象**: `千葉 → 尾久 → 赤羽 → 大宮`（`chiba -> oku -> omiya`）を探索すると、`route-engine.js` が太線区間内（`浅草橋〜赤羽`）の最短計算で `日暮里→尾久→赤羽 (7.6km)` を `田端経由 (7.4km)` に短縮して `article70ShortenKm = 0.2` を控除する（`66.3km → 66.1km`）。しかし `fullSegments` は尾久経由のまま `fare-engine.js` へ渡るため、`evaluateArticle69Rules` が再度 `art69::nippori-akabane` を検出し `0.2km` を二重控除する（実測 `fareKm = 65.9km`）。
2. **【控除消失】第69条（`fare-engine.js:1328`）× 特定都区市内（`fare-engine.js:1366, 1476`）**
   - **現象**: `evaluateZoneRules` に渡される `totalKm` は `routeResult.totalKm`（第70条控除後・**第69条控除前**）である。その後 L1476 で `if (zoneResult.deptApplied || zoneResult.destApplied) calcTrunkKm = zoneResult.fareBasisKm - calcLocalKm;` を実行するため、`東京 → 呉 → 広島`（実測：`actualKm=916.6`, `art69短縮=15.6km`, `trunkKm=901.0`, `広島市内適用`）において `fareKm` が **`916.6km` に戻ってしまい第69条短縮が完全に消滅**する。
3. **【順序逆転】大都市近郊区間最短特例 × 東京山手線内・特定都区市内 × 学割（`fare-engine.js:1366, 1492, 1534`）**
   - **現象**: `品川 → 千葉 → 成田 → 我孫子 → 大宮 → 上野`（近郊区間完結・`totalKm=180.0km`, `directShortestKm=10.4km`）において、迂回キロ基準で `evaluateZoneRules` が先に実行され `東京山手線内`（中心駅キロ `176.8km`）が `deptApplied = true, destApplied = true` となる。すると L1492 の `if (suburbanInfo.isSuburbanOnly && !zoneResult.deptApplied && !zoneResult.destApplied ...)` が偽となり、**近郊区間最短（10.4km / 210円）が適用されず 176.8km / 3,190円が請求される**。さらに L1534 の `evalBasisKm` が `176.8km` になるため `isStudentEligible: true` となり、本来対象外の10.4km相当乗車に学割が誤適用される。
4. **【未再計算】大都市近郊区間最短適用時の会社別キロ・地方交通線・特定運賃のズレ（`fare-engine.js:1492-1494`）**
   - **現象**: 近郊区間完結時に `fareKm = routeResult.directShortestKm` のみ上書きし、最短経路の `eastKm/westKm/kyushuKm`・`trunkKm/localKm`・`isLocalOnly`・`isDenshaTokuteiOnly` を再計算しない。そのため `奈良 → 桜井 → 王寺`（実測：桜井線経由 40.9km・大和路線最短 15.4km）で、`fareKm = 15.4` なのに `isLocalOnly = true` が残り、`calculateBaseFare` L1203 が `isDenshaTokuteiOnly: false` にしてしまい **320円ではなく幹線330円が算出される**。
5. **【幹地不整合】特定都区市内適用時の `effectiveLocalKm` 未補正（`fare-engine.js:1395-1443`）**
   - **現象**: ゾーン内区間の実乗セグメントを除去して中心駅〜境界駅キロを足し直す際、`eastKm` 等の会社別キロのみ調整し、`effectiveLocalKm` を調整しない。広島市内（可部線）・福岡市内（香椎線）・札幌市内（札沼線）などゾーン内に地方交通線を含む発着で、L1477 の `calcTrunkKm = fareBasisKm - calcLocalKm` が破綻する。
6. **【最適化乖離】`buildExactSubTicket` での第70条未計算（`optimizer-engine.js:456`）**
   - **現象**: 分割乗車券の厳密評価時、`article70Applied: false, article70ShortenKm: 0` をハードコードしているため、分割後の1枚が東京付近太線区間を通過しても第70条短縮が反映されない。

### 3.3 次フェーズ向け「5段階パイプライン」設計案

すべてのルール干渉を排除するため、計算処理を `route-engine.js` / `fare-engine.js` 間で以下の純粋な5段階パイプラインへ整理する。

```text
[Stage 1: 経路探索] ──▶ [Stage 2: 経路成立・重複判定] ──▶ [Stage 3: 営業キロ補正] ──▶ [Stage 4: 運賃計算] ──▶ [Stage 5: 効力・券面生成]
```

| 段階 | 責務と適用ルール | 入力インターフェース（主要フィールド） | 出力インターフェース（主要フィールド） |
| :--- | :--- | :--- | :--- |
| **① 経路探索**<br>(`PathFinder`) | ・グラフ構築・最短/一筆書き探索<br>・共用新幹線除外<br>・`shinkansenSegments` 展開 | `{ deptId, viaIds[], destId, searchMode, useShinkansen, shinkansenSegments[] }` | `{ fullSegments[], stops[], allStationIds[], hasEstimatedDistance }` |
| **② 経路成立・重複判定**<br>(`ValidityChecker`) | ・第68条（連続・折り返し・一周）<br>・第16条の2 第1項/第2項・第16条の3<br>・完全別線（東京〜熱海/新下関〜博多）<br>・第160条の4/6（分岐・折り返し特例） | `{ fullSegments[], stops[], deptId, destId }` | `{ isOneWayTrip, isLoopRoute, hasDuplicate, duplicateStationIds[], branchSpecialsApplied[], parallelRuleBadges[] }` |
| **③ 営業キロ補正**<br>(`DistanceCorrector`) | **適用順序を厳密固定**:<br>1. 近郊区間判定（第157条第2項：大阪新幹線例外含む）→ 完結なら最短経路 `shortestSegments` に置換し以後の補正を最短経路へ適用<br>2. 第69条（9区間：セグメント置換により第70条との二重控除を根絶）<br>3. 第70条（太線区間置換：完全網羅駅セット使用）<br>4. 第86条・第87条（特定都区市内/山手線内：境界駅置換を会社別・幹地別双方に反映） | `{ fullSegments[], isLoopRoute, deptId, destId }` | `{ isSuburbanOnly, suburbanAreaName, effectiveSegments[], actualKm, effectiveTotalKm, zoneResult, article69Details[], article70ShortenKm, trunkKm, localKm, companyKms }` |
| **④ 運賃計算**<br>(`FareCalculator`) | ・第84条換算キロ（電車特定区間内地方線例外含む）<br>・6社運賃表・長距離賃率・通算加算<br>・電車特定(C/D表)・特定区間運賃<br>・小児・学割（補正後 `fareBasisKm` 基準） | `{ trunkKm, localKm, companyKms, effectiveSegments[], fareBasisKm, isSuburbanOnly, isLoopRoute }` | `{ isAvailable, fareKm, adultFare, childFare, studentFare, isStudentEligible, primaryCompany, isInterCompany, appliedSpecialFare }` |
| **⑤ 効力・券面生成**<br>(`TicketRenderer`) | ・第154条 有効期間<br>・第156条 途中下車可否（分岐特例区間内不可含む）<br>・マルス経由印字（ミニ新幹線在来線印字等）<br>・16経路・120mm・幹在12桁・地紋・CLI整形 | `{ effectiveSegments[], fareRules, validityInputs }` | `{ validityDays, stopoverAllowed, stopoverSummary, marsString, marsRouteCount, isMarsIssuable, is120mm, kanzaiMark, ticketCompanyKey }` |

> [!IMPORTANT]
> Stage 3 の「セグメント（実体区間）レベルでの仮想置換」により、**第69条と第70条の二重控除**、**第69条と都区市内の順序矛盾**、**都区市内適用時の地方交通線キロ不整合**、および **近郊区間最短適用時の会社別・幹地別キロ未再計算** を一括で解消できる。

---

## 4. コード監査で発見した不整合・未接続箇所（デッドコード含む）リスト

| No. | 対象ファイル・行番号 | 定数・関数・プロパティ名 | 発見された不整合・欠陥・デッドコードの内容 | 影響度 |
| :--- | :--- | :--- | :--- | :---: |
| 1 | `optimizer-engine.js:151-182` | `canStopoverAll`, `branchExemptions` | `fare-engine.js:1700` で `hasBranchShortening` が返却されるようになり `app.js:8175` と接続されたが、`optimizer-engine.js` の `canStopoverAll` が `branchExemptions[].nonStopoverStationIds`（折り返し区間内途中下車不可）を参照していない。 | 中 |
| 2 | `fare-engine.js:548-604` | `BORDER_TO_CENTER_KILOS` | 44エントリのうち **23件が `build-data.js` に存在しない駅ID**（例：`osaka::tsukamoto`, `nagoya::kanayama`, `kobe::hyogo`, `sendai::iwakiri` 等は実IDが `st-xxxx`）、**5件がゾーンID不一致**（`kokura::*`, `hakata::*` を定義しているが `zone.id` は `kitakyushu`, `fukuoka`）、**3件がゾーン外の駅**（`tokyo::omiya`, `tokyo::mitaka`, `osaka::amagasaki`）、`tokyo::kasai-rinkai-koen` は実ID `kasairinkai-koen` とハイフン不一致。さらに全12ゾーンの多数の実境界駅（例：`葛西臨海公園`, `西大井`, `浮間舟渡`, `羽沢横浜国大`, `南大高`, `新守山`, `春田`, `山科`, `桂川`, `保津峡`, `舞子`, `瀬野`, `五日市`, `門司`, `折尾`, `吉塚`, `森林公園`, `ほしみ` 等）が欠落。 | 高 |
| 3 | `data/fare-rules-data.js:548-622` | `ARTICLE_69_CORRIDORS` | 公式第69条9区間のうち **4区間（大沼〜森、東京〜蘇我、山科〜近江塩津、大阪〜天王寺）が欠落**。逆に第69条ではない **2区間（`art69::shinosaka-amagasaki`, `art69::kashii-hakata`）が誤登録**。また `art69::nippori-akabane` の `detourLineIds` に `build-data.js` に存在しない `'keihin-tohoku'` が含まれている（オーファンID）。 | 高 |
| 4 | `route-engine.js:2060-2067, 3241-3254` | `RULE_70_STATION_NAMES` | 第70条太線区間の東北本線（東京〜赤羽）の途中駅 **`上中里`・`王子`・`東十条` が2箇所とも欠落**。第70条短縮計算およびマルス印字省略が該当駅経由時に発動しない。 | 高 |
| 5 | `route-engine.js:1797-1801` | `ueno-omiya` コリドー `cSts` | 原則同一線コリドー（第16条の2第1項）の上野〜大宮在来線駅リストに **`鶯谷`・`上中里`・`王子`・`東十条` が欠落**し、東北新幹線との並行重複チェックに抜けがある。 | 中 |
| 6 | `data/fare-rules-data.js:7-111`, `route-engine.js:7-216` | `LOCAL_LINE_IDS`, `MARS_LINE_NAMES` | ①`kesennuma-line`（気仙沼線）が `LOCAL_LINE_IDS` と `MARS_LINE_NAMES` の両方から欠落（幹線扱い＋略称フォールバック）。②`LOCAL_LINE_IDS` の `'oito-west'`、および `MARS_LINE_NAMES` の `'oito-west'`, `'sanin-wadayama'`, `'akaho-line'`, `'inbi-line'`, `'kyushu-miyazaki-kuko'` が `JR_LINES` に存在しないオーファン定義。 | 中 |
| 7 | `fare-engine.js:281-358` | `SUBURBAN_DEFINITION` | ①`tokyo.fullLines` に `shinonoi-line` 全線（篠ノ井〜長野まで包含）。②`osaka` に `sanin-main`（京都〜園部）が欠落、`kansai-west` が亀山まで、`ako-line` が全線（播州赤穂以西含む）。③`evaluateSuburbanArea` (L448) が新幹線利用を一律区間外扱いするため、旅規第156条第2号ロで大阪近郊区間に含まれる東海道新幹線 `米原〜新大阪`・山陽新幹線 `西明石〜相生` と矛盾。 | 高 |
| 8 | `fare-engine.js:1194-1205, 1498-1512` | `isDenshaTokuteiOnly`, `calculateBaseFare` | ①`isDenshaTokuteiOnly` が線区でなく通過駅名のみで判定。②`桜井線`・`和歌山線`（王寺〜高田）は電車特定区間内の地方交通線だが、L1486で1.1倍換算された上に L1203 で `isDenshaTokuteiOnly: false` に強制上書きされ幹線運賃となる。 | 高 |
| 9 | `fare-engine.js:1492-1494, 1534` | `directShortestKm`, `evalBasisKm` | ①近郊区間適用時に `fareKm` しか差し替えず、会社別キロ・幹地別キロを再計算しない。②`evalBasisKm` が迂回キロ `totalKm` を参照するため近郊区間内大回りで100km以下の運賃に学割（2割引）が誤適用される。 | 高 |
| 10 | `optimizer-engine.js:47-75, 456, 654-720` | `SUBURBAN_BYPASS_SHINKANSEN_PAIRS`, `buildExactSubTicket`, `estimateSubFare` | ①大阪近郊区間に含まれる `新大阪〜京都` を近郊解除バイパス候補に収録（L62-63, L1218-1219）。②`buildExactSubTicket` L456 が `article70ShortenKm: 0` 固定。③DP用 `estimateSubFare` が第69/70条・特定都区市内を未考慮。 | 高 |
| 11 | `cli.js:335-356` | `formatFareRules` | CLIのJSON出力において、`fareRules` の `article69Details`, `article70ShortenKm`, `isLocalOnly`, `isOsakaLoopOnly`, `isDenshaTokuteiOnly`, `primaryCompany`, `isInterCompany`, `eastKm` 等が整形オブジェクトから省略されている。 | 低 |
| 12 | `route-engine.js:1609` | `resolveStation` | 同名駅解決のフォールバックが「新幹線駅優先→最初の1件」となっており、同名異駅の意図しない選択を防ぐには常に駅IDまたは都道府県指定が前提となる（`cli.js` は都道府県フィルタ対応済）。 | 低 |

---

## 5. 今後の実装ロードマップ（優先度順）

### Phase P0: 基盤整理・重大運賃/判定バグ修正（最優先）
1. **ゴールデンテスト基盤の構築**:
   - 主要路線・特例（第69条、第70条、第86/87条、近郊区間、2026年3月跨線加算、東京〜熱海別線、第16条の2第2項、マルス印字）の検証ケース群を `cli.js` / Nodeテストとして整備。
2. **5段階パイプラインへの責務再編（Section 3.3準拠）**:
   - `route-engine.js` 内の第70条・`directShortestKm` 計算を `fare-engine.js`（または独立ステージ）へ整理し、**近郊区間最短置換 → 第69条 → 第70条 → 第86/87条 → 運賃計算** の単一方向データフローを確立。
   - **同時修正対象**:
     - 第70条×第69条の二重控除解消
     - 第69条×特定都区市内の控除消失解消
     - 近郊区間最短適用×東京山手線内/学割誤適用解消、および最短経路の会社別・幹地別キロ再計算
     - 特定都区市内適用時の `effectiveLocalKm` 補正対応

### Phase P1: 規則・マスタの抜け漏れ是正と未実装特例の基盤導入
1. **既存マスタデータの正確化**:
   - `RULE_70_STATION_NAMES` および `ueno-omiya` コリドーに `上中里`・`王子`・`東十条`（および `鶯谷`）を追加。
   - `BORDER_TO_CENTER_KILOS` の全駅ID（`st-xxxx` 解決）・ゾーンキー（`kitakyushu` / `fukuoka`）統一、ゾーン外3駅削除、全12ゾーン全境界駅の完全登録。
   - `ARTICLE_69_CORRIDORS` に欠落4区間（`大沼〜森`, `東京〜蘇我`, `山科〜近江塩津`, `大阪〜天王寺`）を追加、規則外2区間（`新大阪〜尼崎`, `香椎〜博多`）およびオーファンIDを削除し、複数回通過対応ロジックへ改修。
   - `SUBURBAN_DEFINITION` の5エリア境界精査（`shinonoi-line` を塩尻〜松本のみに制限、`osaka` へ `sanin-main` 京都〜園部追加・`kansai-west` 柘植境界化・`ako-line` 播州赤穂境界化等）と、旅規第156条第2号ロ準拠の大阪近郊区間新幹線（`米原〜新大阪`, `西明石〜相生` は非解除、`新大阪〜西明石` のみ解除）実装。
   - `LOCAL_LINE_IDS` へ `kesennuma-line` 追加・オーファン削除、ミニ新幹線（`shinkansen-yamagata`・`shinkansen-akita`）の在来線/地方交通線扱い整理。
   - JR西日本電車特定区間内地方交通線（桜井線・和歌山線）の換算キロ非適用修正。
2. **未実装特例の実装（`hasBranchShortening` 接続）**:
   - 旅規第160条の4（分岐駅通過列車45区間）および第160条の6（特定列車折り返し15区間）の特例マスタ整備・経路許容・キロ控除・区間内途中下車不可判定、`fareRules.hasBranchShortening` 返却。

### Phase P2: 運賃精度・マルス券面・発券判定の向上
1. **特定区間運賃マスタの導入**:
   - 2026年3月14日改定後のJR東日本継続特定区間（品川〜横浜、渋谷〜横浜、新宿〜八王子等）およびJR東海・西日本（幹線内特定）・九州の主要特定区間運賃テーブルを実装。
2. **マルス券面・発券判定の厳密化**:
   - `buildMarsTicketViaString` の省略後経路に基づく16経路カウント、ミニ新幹線の在来線印字（`奥羽`/`田沢湖線・奥羽`）、`kesennuma-line` 追加。
   - `app.js` `getStationCompanyKey` の境界駅発券会社判定・120mm券判定基準の精緻化。
3. **一般選択乗車（第157条第1項）および第16条の2第2項エッジケース拡充**:
   - 特定路線間選択乗車と分岐重複エッジケースの補完。

### Phase P3: 最適化エンジンとの完全整合
1. **分割DP・厳密評価の整合**:
   - `optimizer-engine.js` `buildExactSubTicket` で第70条・第69条を再評価するパイプライン呼び出しへ統一（`article70ShortenKm: 0` ハードコード廃止）。
   - `estimateSubFare` への第69/70条・特定都区市内境界ヒント組み込み、または厳密評価キャッシュによる最適解見逃し防止。
2. **近郊区間バイパス候補の是正**:
   - `SUBURBAN_BYPASS_SHINKANSEN_PAIRS` から大阪近郊区間内の `新大阪〜京都` を削除し、大阪近郊脱出候補を `新大阪〜新神戸` 等へ統一。
3. **CLI（`cli.js`）出力・回帰テスト拡充**:
   - `formatFareRules` の情報拡充および全戦略（分割・分岐往復・延長・新幹線バイパス）の規則整合自動テスト整備。
