# スタイルガイド & サイト設計仕様書 (STYLE_GUIDE.md)

本リポジトリ (`takatowakuda.github.io`) の全体構成、デザインシステム、タイポグラフィ、コンポーネント仕様、および開発規約のまとめです。今後のタスク・機能追加・改修時はこのドキュメントに準拠してください。

---

## 1. サイトの基本方針 & セキュリティ

- **個人専用・非公開インデックス前提**:
  - 本サイトは `takatowakuda.com` で個人利用向けに公開されており、Google 等の検索エンジンには載せない（[robots.txt](robots.txt) で `Disallow: /`、全 HTML の `<head>` に `<meta name="robots" content="noindex, nofollow">` を必ず記載する）。
  - Google Analytics（`G-5XPYDMQ921`）は [common.js](common.js) 内で本番ドメイン（`takatowakuda.com` / `www.takatowakuda.com`）限定で一元読み込みする（各 HTML にインラインスニペットを重複記載しない）。SPA 風の URL 同期には `history.replaceState` の `?query` 変更ではなく `#hash` を使い、不要な `page_view` 計上を防ぐ。
  - **氏名・住所・電話番号・秘密鍵・個人メモ・私的な条件等の個人情報はコード・静的ファイル上に直接記述しない**。
  - 個人に紐づくデータ保存（内見メモ、月々の支払い、単語帳など）は Firebase Authentication（Google ログイン）を使用し、`auth.currentUser.uid` ごとに Firestore でアクセス制御・分離する。Firebase 設定は [firebase-config.js](firebase-config.js) に一元化し、各ページから `import { firebaseConfig } from "/firebase-config.js"` で参照する。
  - 共有ルーム機能は推測困難なランダムコード（`crypto.getRandomValues`、英数字 8 文字以上推奨）とサニタイズを行い、Firestore 由来データを `innerHTML` に展開する際は必ず HTML エスケープ関数を通す。
- **軽量・Vanilla 構成**:
  - HTML / CSS / Vanilla JavaScript で完結させ、ビルドツール（Webpack, Vite 等）や過度な外部ライブラリを導入しない。
  - ライブラリが必要な場合は CDN（ES Modules または公式 CDN スクリプト）から直接読み込む。
- **文字コード**:
  - すべて UTF-8（BOM なし）。日本語ファイルが文字化けして見える場合は UTF-8 を明示して読み直す。

---

## 2. サイト構造 & 収録ツール一覧

### ポータル
- `/` (`index.html`, `index.css`): 個人ポータル。カード型グリッドによるツール一覧。

### ツール・アプリ一覧
| パス | ツール名 | 説明 | 主な技術 |
| :--- | :--- | :--- | :--- |
| `/jr-map/` | JR路線図 | 全国新幹線・関東JR路線のインタラクティブ路線図 | Leaflet, Vanilla JS |
| `/mahjong/` | 麻雀ツール | ウマオカ精算、総合ポイント、戦績保存、逆転計算 | Firebase Firestore, Auth |
| `/mahjong-table/` | 麻雀テーブル | 卓用フルスクリーンデジタル表示、サイコロ、QR連携 | Firebase, Wake Lock, SVG |
| `/clip/` | クリップボード | デバイス間テキスト瞬時共有（3分TTL自動消去） | Firebase Firestore, QRコード |
| `/getsugaku/` | 月々の支払い | 家賃・保険・サブスク月額管理、支払元フィルタ | Firebase Firestore, Auth |
| `/naiken/` | 内見チェック | 物件内見チェックリスト、採点、写真、回線確認 | Firebase Firestore, Auth |
| `/flashcards/` | 単語カード | 単語帳の作成、めくり学習、テストモード | Firebase Firestore, Auth |
| `/buzzer/` | 早押しボタン | PC親機・スマホ子機参加型の早押しクイズ | Firebase Realtime/Firestore, Audio, QR |
| `/currency/` | 為替変換 | 複数通貨の同時為替レート計算 | Exchange API, flag-icons |
| `/dateCalculator/` | 日数計算 | 基準日からの経過日数、期間計算 | Vanilla JS |
| `/timeCalculator/` | 時刻計算 | 指定時刻の加減算（日付繰り上がり対応） | Vanilla JS |
| `/kanji/` | 漢字の学習年 | 漢字の習得学年チェッカー（小学校1〜6年・中高） | 独自データ (`kanji.txt`) |
| `/remaining-time/` | 残り時間計算 | 目標日時までのパタパタ時計風カウントダウン | CSS 3D Transforms, Vanilla JS |
| `/scaleMeasure/` | 図面スケール計測 | 間取り図・図面の縮尺キャリブレーションと実寸計測 | HTML Canvas API |
| `/shxtUI/` | クソUI選手権 | あえて使いづらいUIコレクション | Leaflet, jsQR, Vanilla JS |
| `/test/` | 練習用プレイグラウンド | 各種HTML/JS UIコンポーネントの動作実験場 | Vanilla JS |
| `/timer/` | タイマー | カレンダー連動・時給/経過時間収益計算（**意図的な隠しURL・トップ非掲載**） | Google Calendar API |
| `/learn/` | 学習ポータル | プログラミング・IT知識を図解するインタラクティブ集 | SVG / Canvas / DOM アニメーション |
| `/fll2025/` | FLL 2025 | ロボットゲームのミッション点数計算 & タイマー（**意図的な隠しURL・トップ非掲載**） | Vanilla JS |
| `/scoring/` | 採点カウンター | 試験・テストのマルバツ採点と正解率リアルタイム計算 | Vanilla JS, Web Audio API |

> **ホームページ方針**: `/timer/` と `/fll2025/` は意図的な隠し URL としてトップページ（[index.html](index.html)）のツール一覧には掲載しない。また、[index.css](index.css) の `.emoji-zone { margin-top: 300px; }` による最下部の余白は意図されたデザインとして維持する。

---

## 3. デザインシステム & デザイントークン

共通スタイルは [`common.css`](file:///C:/takatowakuda.github.io/common.css) に集約されています。

### 3.1 CSS 変数（トークン一覧）
```css
:root {
  --brand:        #0078d7;  /* プライマリブランドブルー */
  --brand-dark:   #005bb5;  /* ホバー・アクセント用濃ブルー */
  --brand-darker: #003f88;  /* アクティブ用ダークブルー */
  --border:       #ddd;     /* 標準ボーダー */
  --border-soft:  #e4e4e4;  /* 柔らかい境界線・カード枠 */
  --muted-color:  #64748b;  /* 補助テキスト（Slate） */
  --shadow:       0 4px 6px -1px rgba(0,0,0,.10), 0 2px 4px -1px rgba(0,0,0,.06);
  --radius:       12px;     /* 基本角丸 */
  --font:         'Noto Sans JP', 'Helvetica Neue', system-ui, -apple-system,
                  "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif;
}
```

### 3.2 カラーパレット
| トークン / 用途 | カラーコード | 備考 |
| :--- | :--- | :--- |
| ブランドカラー (`--brand`) | `#0078d7` | 主要ボタン、見出し、アクティブタブ |
| ブランド濃色 (`--brand-dark`) | `#005bb5` | ボタンホバー時 |
| テキスト基本色 | `#1a202c` / `#111` | 視認性の高いダークチャコール |
| 補助テキスト (`--muted-color`) | `#64748b` | 補足説明、ラベル、日時 |
| 背景グラデーション (サブページ) | `radial-gradient(circle at top left, #ffffff, #e2e8f0)` | `html` タグに適用 |
| トップページ背景 | `#fafafa` | クリーンなオフホワイト |
| カード背景 | `#ffffff` | 白背景カード |
| 成功 / アクセント | `#16a34a` (Green) | 完了ステータス・正解表示など |
| 危険 / 削除 | `#ef4444` (Red) | 削除ボタン・エラー通知など |

### 3.3 タイポグラフィ & フォント
- **フォントスタック**:
  ```css
  font-family: 'Noto Sans JP', 'Helvetica Neue', system-ui, -apple-system, "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif;
  ```
- **見出し (`h1`)**:
  - `font-size: 1.4rem;`
  - `color: var(--brand);`
  - `letter-spacing: 2px;`
  - `text-shadow: 1px 1px 3px rgba(0,0,0,.10);`
- **サブページヘッダータイトル (`.page-header-title`)**:
  - `font-size: 1rem;`
  - `font-weight: 700;`
  - `color: #1a202c;`
- **セクション見出し・ラベル (`.section-label`, `.eyebrow`)**:
  - `font-size: 0.72rem ~ 0.76rem;`
  - `font-weight: 700 ~ 800;`
  - `text-transform: uppercase;`
  - `letter-spacing: 1.2px ~ 1.5px;`
  - `color: #aaa` または `var(--muted-color);`

---

## 4. コンポーネント規約 & 統一レイアウト規格

すべてのサブページは、以下の **パターン A（標準ページ）** または **パターン B（フルスクリーン専用アプリ）** のどちらかに必ず分類して構築する。

### 4.1 パターン A：標準ツール・学習ページ（原則こちらを使用）
新規ツール・学習ページはすべてこのテンプレートに従う（`/common.css` と `/common.js` の読み込み必須）。
```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>ページ名 | Takato Wakuda</title>
  <link rel="icon" type="image/jpeg" href="/Wave.jpg">
  <link rel="apple-touch-icon" href="/icon-192.png">
  <!-- Google Analytics は /common.js が本番ドメイン限定で自動読み込み -->
  <link rel="stylesheet" href="/common.css">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <!-- 戻るボタンは common.js が左上に自動挿入 (.back-fab) -->
  <header class="page-header">
    <span class="page-header-title">ページ名</span>
    <!-- 右側要素がある場合のみ (.page-header-auth または .page-header-actions) -->
  </header>

  <main class="wrap"> <!-- 広幅は class="wrap wrap-wide" -->
    <div class="page-card">
      <!-- ページ固有のUI -->
    </div>
  </main>

  <!-- 共通フッターは common.js が自動挿入 (.site-footer) -->
  <!-- ページ固有のクレジット・注記がある場合のみ <footer class="site-footer"> を明示記述 -->
  <script src="app.js" defer></script>
  <script src="/common.js"></script>
</body>
</html>
```

- **`.wrap` / `.wrap-wide`**:
  - `common.css` で定義済み（`.wrap`: `max-width: 720px`、`.wrap-wide`: `max-width: 960px`、中央配置、`padding: 20px 16px 40px`）。
- **ログイン画面を持つアプリ（`clip`, `naiken`, `flashcards`, `getsugaku` 等）**:
  - `<header class="page-header">` はログイン前でも常に表示し、認証情報ブロック（`.page-header-auth`）だけをログイン状態に応じて出し分ける。

### 4.2 パターン B：フルスクリーン専用アプリ（`jr-map`, `mahjong-table`, `timer`）
- 地図や卓盤など `100dvh` 全体を常時占有するアプリのみ適用。
- `.site-footer` は置かない。
- 戻るボタン（`.back-fab`）の **左上固定・40×40px 円形デザイン** は統一する（例外は `mahjong-table` の個人卓ビュー非表示のみ）。

### 4.3 共通ヘッダー (`.page-header`)
- `box-sizing: border-box; position: sticky; top: 0; z-index: 100; height: 52px;`
- `background: rgba(255,255,255,0.95); backdrop-filter: saturate(1.2) blur(6px);`
- `border-bottom: 1px solid var(--border-soft); padding: 0 16px 0 68px;`
- **タイトル文言規約**: `.page-header-title` に **絵文字を入れない**（プレーンテキストのみ）。右側の要素がない場合、左右対称の `68px` 余白で常に中央揃えとする（`common.css` が自動適用）。
- **右側アクション**: 認証 UI は `.page-header-auth`、ページ操作ボタン群は `.page-header-actions` を使う。

### 4.4 戻るボタン (`.back-fab`)
- 左上固定の円形ボタン（`left: 16px; top: 6px; width: 40px; height: 40px; border-radius: 999px; z-index: 1000;`）。
- 背景: `#ffffffcc; backdrop-filter: saturate(1.2) blur(4px); border: 1px solid #e4e4e4;`
- `common.js` が自動挿入する（`/`, `/404.html`, `/mahjong-table` を除く）。**通常ページで `.back-fab` を非表示にしたり独自ヘッダーで代替してはならない**。

### 4.5 共通フッター (`.site-footer`)
- パターン A の全ページ末尾に統一表示する（`margin-top: auto` により画面下端へ揃う）。
- 基本文言は `© 2026 Takato Wakuda`。通常ページでクレジットが不要なら HTML に書かず `common.js` の自動挿入に任せる。
- 素材クレジット・免責注記等を追加する場合は、ページ独自の別クラスにせず必ず `<footer class="site-footer">` 内に `<p class="site-footer-note">...</p>` ＋ `<p class="site-footer-copy">© 2026 Takato Wakuda</p>` の形式で記述する。

### 4.6 白カードコンテナ (`.page-card`)
- `background: #ffffff; border: 1px solid var(--border-soft); border-radius: 16px; padding: 24px; box-shadow: var(--shadow);`

### 4.7 ボタン設計 & 文言ルール
- **【重要ルール】ボタン文言は必ず体言止めにする**:
  - ○：`保存`, `追加`, `削除`, `実行`, `入室`, `リセット`, `設定`, `コピー`, `自動生成`, `ログアウト`
  - ×：`保存する`, `追加してください`, `データを消去する`
- **操作名は名詞句を優先**:
  - 短く簡潔にする。
- **ボタンバリエーション（`common.css` 定義済み）**:
  - **プライマリ (`.primary-btn`)**: 背景 `var(--brand)`、文字色 `#ffffff`、角丸 `8px`、最小高さ `40px`。
  - **セカンダリ (`.secondary-btn`)**: 背景 `#ffffff`、境界線 `1px solid var(--border)`、文字色 `#1a202c`、最小高さ `40px`。
  - **Google ログインボタン (`.google-btn`)**: 背景 `#ffffff`、境界線 `1.5px solid #dadce0`、4色GマークSVG入り。

### 4.8 オートコンプリート (`makeAutocomplete`) とトースト通知 (`showToast`) / PWA アイコン
- **オートコンプリート (`makeAutocomplete`)**: `common.js` に実装済み（ドロップダウンクラス名: `.ac-list`, `.ac-item`, `.ac-active`）。
- **トースト通知 (`showToast`)**: `common.js` の `showToast(message, type = 'info', duration = 3200)` を利用し、原則ブラウザ標準の `alert()` を使用しない（`type`: `'info'` / `'error'` / `'success'`、見た目: `.site-toast-container` / `.site-toast`）。
- **PWA・ホームアイコン**: 正方形 PNG アイコン（[icon-192.png](icon-192.png) / [icon-512.png](icon-512.png)）を [manifest.json](manifest.json) および `apple-touch-icon` で使用する。
- **`<title>` 書式**: トップページ（[index.html](index.html)）は `Takato Wakuda`、各サブページは `ツール名 | Takato Wakuda` に統一する。

---

## 5. レスポンシブ対応基準（スマホ必須規格）

- **ビューポート設定**:
  - `<meta name="viewport" content="width=device-width, initial-scale=1.0">` を使用する。**`user-scalable=no` / `maximum-scale=1.0` は禁止**（誤タップ拡大防止には CSS の `touch-action: manipulation;` を使用する）。
- **ブレークポイント**:
  - 標準モバイル: `@media (max-width: 600px)`（小型端末微調整は `@media (max-width: 480px)`、地図等の 2 カラム切替は `@media (max-width: 768px)`）。
- **モバイル表示時の必須基準（375px 幅で横スクロール `0px`）**:
  - `scrollWidth <= innerWidth` を必ず満たすこと。
  - CSS Grid / Flex の子要素には `min-width: 0;` を付け、広い表・図解・コードブロックは親コンテナごと広げず `max-width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;` で内側スクロールさせる。
  - `.wrap` / `.page-card` のパディングを縮小（`common.css` で `16px 12px 32px` / `18px 14px` に統一済み）。
  - タップターゲット（ボタン・入力欄）は最小 `40px` 以上の高さを維持する。

---

## 6. 改修・新規追加時のチェックリスト

1. [ ] **UTF-8 エンコーディング**: 文字化けがないか確認。
2. [ ] **検索除外・本番限定計測**: `<meta name="robots" content="noindex, nofollow">` と `/common.js` 読み込み（GA4 本番ドメイン限定自動挿入）、`<title>ページ名 | Takato Wakuda</title>` になっているか確認。
3. [ ] **体言止め**: 新規追加したボタンやアクションが体言止め（名詞句）になっているか確認。
4. [ ] **統一レイアウト準拠**: `.page-header`（絵文字なし）・`.back-fab`（左上統一）・`.site-footer`・`common.css` 変数を正しく使用しているか確認。
5. [ ] **無駄な依存の排除**: 不要な NPM パッケージやビルド設定を追加していないか確認。
6. [ ] **個人情報・XSS の保護**: 個人情報・秘密情報が直書きされていないか、ユーザー入力／DB 値を適切にエスケープしているか確認。
7. [ ] **スマホ表示検証（375px）**: 入力欄・ボタン・グリッドがスマホ幅 375px で横はみ出しゼロかつ崩れていないか確認。
